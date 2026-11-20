"""Integration tests for sales returns, refunds, and restock mutations (SALES-03..06)."""

from decimal import Decimal
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def _get_auth_headers(client: AsyncClient, username: str = "cashier_returns") -> dict:
    from app.core.config import settings
    from app.core.security import hash_password
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy import text

    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        pwd_hash = hash_password("SecurePass123!")
        sid = await conn.scalar(
            text("INSERT INTO shops (name, timezone, is_active) VALUES (:n, 'Asia/Karachi', TRUE) RETURNING id"),
            {"n": f"{username}'s Shop"},
        )
        await conn.execute(
            text(
                "INSERT INTO cashiers (username, password_hash, name, shop_id, is_active) "
                "VALUES (:u, :p, 'Returns Tester', :sid, TRUE) "
                "ON CONFLICT (username) DO NOTHING"
            ),
            {"u": username, "p": pwd_hash, "sid": sid},
        )
        await conn.commit()
    await engine.dispose()

    res = await client.post("/api/v1/auth/login", json={"username": username, "password": "SecurePass123!"})
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_full_and_partial_return_with_restock():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _get_auth_headers(client, "cashier_ret_1")

        # 1. Create category and product with initial stock 10
        cat_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Rice Category"})
        cat_id = cat_res.json()["id"]

        prod_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={
                "name": "Basmati Rice 1kg Pack",
                "category_id": cat_id,
                "sale_price": "250.00",
                "cost_price": "180.00",
                "stock": 10,
            },
        )
        prod_id = prod_res.json()["id"]

        # 2. Checkout 3 packs (Price overridden to 240.00)
        checkout_key = str(uuid.uuid4())
        co_res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": checkout_key,
                "payment_method": "cash",
                "items": [
                    {
                        "product_id": prod_id,
                        "item_name": "Basmati Rice 1kg Pack",
                        "quantity": 3,
                        "unit_sale_price": "240.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert co_res.status_code == 201
        sale_data = co_res.json()
        sale_id = sale_data["id"]

        # Stock is now 10 - 3 = 7
        p_check = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
        assert Decimal(str(p_check.json()["stock"])) == Decimal("7.000")

        # Get sale items to obtain sale_item_id
        detail_res = await client.get(f"/api/v1/sales/{sale_id}", headers=headers)
        assert detail_res.status_code == 200
        sale_items = detail_res.json()["items"]
        sale_item_id = sale_items[0]["id"]

        # 3. Return 1 pack with restock=True
        ret_key_1 = str(uuid.uuid4())
        ret_res_1 = await client.post(
            "/api/v1/returns",
            headers=headers,
            json={
                "sale_id": sale_id,
                "idempotency_key": ret_key_1,
                "reason": "Customer bought extra",
                "items": [
                    {
                        "sale_item_id": sale_item_id,
                        "quantity": "1.000",
                        "restock": True,
                    }
                ],
            },
        )
        assert ret_res_1.status_code == 201
        ret_data_1 = ret_res_1.json()
        # Refund must use snapshot price 240.00 (not current or default price)
        assert Decimal(str(ret_data_1["refund_total"])) == Decimal("240.00")

        # Stock must increase by 1 via RETURN_RESTOCK: 7 + 1 = 8
        p_check_after_ret = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
        assert Decimal(str(p_check_after_ret.json()["stock"])) == Decimal("8.000")

        # Verify stock movement ledger contains RETURN_RESTOCK
        mov_res = await client.get(f"/api/v1/products/{prod_id}/movements", headers=headers)
        movements = mov_res.json()
        ret_mov = next((m for m in movements if m["movement_type"] == "RETURN_RESTOCK"), None)
        assert ret_mov is not None
        assert Decimal(str(ret_mov["quantity_delta"])) == Decimal("1.000")

        # 4. Return remaining 2 packs as damaged (restock=False)
        ret_key_2 = str(uuid.uuid4())
        ret_res_2 = await client.post(
            "/api/v1/returns",
            headers=headers,
            json={
                "sale_id": sale_id,
                "idempotency_key": ret_key_2,
                "reason": "Damaged packaging",
                "items": [
                    {
                        "sale_item_id": sale_item_id,
                        "quantity": "2.000",
                        "restock": False,
                    }
                ],
            },
        )
        assert ret_res_2.status_code == 201
        assert Decimal(str(ret_res_2.json()["refund_total"])) == Decimal("480.00")

        # Stock must NOT increase because restock=False (still 8)
        p_check_after_damaged = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
        assert Decimal(str(p_check_after_damaged.json()["stock"])) == Decimal("8.000")

        # 5. Attempt return beyond total original quantity (now 0 left) -> Must FAIL with 409
        ret_key_3 = str(uuid.uuid4())
        ret_res_3 = await client.post(
            "/api/v1/returns",
            headers=headers,
            json={
                "sale_id": sale_id,
                "idempotency_key": ret_key_3,
                "items": [
                    {
                        "sale_item_id": sale_item_id,
                        "quantity": "1.000",
                        "restock": True,
                    }
                ],
            },
        )
        assert ret_res_3.status_code == 409
        assert "exceeds" in ret_res_3.json()["detail"].lower()
