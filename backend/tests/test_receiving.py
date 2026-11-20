"""Integration tests for stock receiving and weighted-average purchasing (REC-01..05)."""

from decimal import Decimal
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def _get_auth_headers(client: AsyncClient, username: str = "cashier_receiving") -> dict:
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
                "VALUES (:u, :p, 'Receiving Tester', :sid, TRUE) "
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


async def test_receive_stock_success_and_weighted_average_cost():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _get_auth_headers(client, "cashier_rec_1")

        # Create category and product with initial stock 10 @ cost 100.00
        cat_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Receiving Cat"})
        cat_id = cat_res.json()["id"]

        prod_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={
                "name": "Sunflower Cooking Oil 1L",
                "category_id": cat_id,
                "cost_price": "100.00",
                "sale_price": "150.00",
                "stock": 10,
                "min_stock": 2,
                "unit": "Bottle",
            },
        )
        assert prod_res.status_code == 201
        prod_id = prod_res.json()["id"]

        # Receive 20 units @ cost 130.00
        # Expected new stock = 10 + 20 = 30
        # Expected new cost = ((10 * 100) + (20 * 130)) / 30 = (1000 + 2600) / 30 = 3600 / 30 = 120.00
        idem_key = str(uuid.uuid4())
        rec_res = await client.post(
            "/api/v1/receiving",
            headers=headers,
            json={
                "product_id": prod_id,
                "quantity": "20.000",
                "unit_cost": "130.00",
                "supplier_name": "Metro Cash & Carry",
                "invoice_reference": "INV-2026-9901",
                "idempotency_key": idem_key,
            },
        )
        assert rec_res.status_code == 201
        rec_data = rec_res.json()
        assert Decimal(str(rec_data["quantity"])) == Decimal("20.000")
        assert Decimal(str(rec_data["unit_cost"])) == Decimal("130.00")
        assert Decimal(str(rec_data["total_cost"])) == Decimal("2600.00")

        # Verify updated product stock and cost
        get_prod = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
        assert get_prod.status_code == 200
        p_data = get_prod.json()
        assert Decimal(str(p_data["stock"])) == Decimal("30.000")
        assert Decimal(str(p_data["cost_price"])) == Decimal("120.00")

        # Verify stock movement ledger has RECEIVING_STOCK
        mov_res = await client.get(f"/api/v1/products/{prod_id}/movements", headers=headers)
        assert mov_res.status_code == 200
        movements = mov_res.json()
        rec_mov = next((m for m in movements if m["movement_type"] == "RECEIVING_STOCK"), None)
        assert rec_mov is not None
        assert Decimal(str(rec_mov["quantity_delta"])) == Decimal("20.000")
        assert Decimal(str(rec_mov["new_stock"])) == Decimal("30.000")

        # Test idempotency: repeat same request with same key
        rec_res_dup = await client.post(
            "/api/v1/receiving",
            headers=headers,
            json={
                "product_id": prod_id,
                "quantity": "20.000",
                "unit_cost": "130.00",
                "idempotency_key": idem_key,
            },
        )
        assert rec_res_dup.status_code == 201
        # Stock must NOT be incremented a second time
        get_prod_dup = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
        assert Decimal(str(get_prod_dup.json()["stock"])) == Decimal("30.000")


async def test_receive_archived_product_blocked():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _get_auth_headers(client, "cashier_rec_arch")

        cat_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Archived Cat"})
        cat_id = cat_res.json()["id"]

        prod_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Archived Biscuit", "category_id": cat_id, "sale_price": "20.00", "stock": 5},
        )
        prod_id = prod_res.json()["id"]

        # Archive product
        await client.patch(f"/api/v1/products/{prod_id}", headers=headers, json={"is_active": False})

        # Receiving to archived product must be rejected with 409
        rec_res = await client.post(
            "/api/v1/receiving",
            headers=headers,
            json={"product_id": prod_id, "quantity": "10.000", "unit_cost": "15.00"},
        )
        assert rec_res.status_code == 409
        assert "archived" in rec_res.json()["detail"].lower()
