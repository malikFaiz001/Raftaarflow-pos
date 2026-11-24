"""Integration tests for single-shop cash drawer sessions and daily closing (CASH-01..06)."""

from decimal import Decimal
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def _get_auth_headers(client: AsyncClient, username: str = "cashier_drawer") -> dict:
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
                "VALUES (:u, :p, 'Drawer Tester', :sid, TRUE) "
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


async def test_cash_session_full_lifecycle():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _get_auth_headers(client, "cashier_drawer_1")

        # 1. Open new cash session with float Rs. 5,000.00
        open_res = await client.post(
            "/api/v1/cash-sessions/open",
            headers=headers,
            json={"opening_float": "5000.00", "notes": "Morning float"},
        )
        assert open_res.status_code == 201
        session_data = open_res.json()
        session_id = session_data["id"]
        assert session_data["status"] == "open"
        assert Decimal(str(session_data["opening_float"])) == Decimal("5000.00")

        # 2. Attempting to open a second session while one is active must be rejected with 409
        dup_open = await client.post(
            "/api/v1/cash-sessions/open",
            headers=headers,
            json={"opening_float": "1000.00"},
        )
        assert dup_open.status_code == 409

        # 3. Check current open session (must show live expected drawer cash = opening float)
        cur_res = await client.get("/api/v1/cash-sessions/current", headers=headers)
        assert cur_res.status_code == 200
        assert cur_res.json()["id"] == session_id
        assert Decimal(str(cur_res.json()["expected_cash"])) == Decimal("5000.00")
        assert Decimal(str(cur_res.json()["expected_drawer_cash"])) == Decimal("5000.00")

        # 4. Record PAY_IN (e.g. additional coins: Rs. 500.00)
        pay_in_res = await client.post(
            f"/api/v1/cash-sessions/{session_id}/movements",
            headers=headers,
            json={
                "movement_type": "PAY_IN",
                "amount": "500.00",
                "reason": "Added 10-rupee coins float",
            },
        )
        assert pay_in_res.status_code == 201

        # 5. Record PAY_OUT (e.g. petty cash for tea: Rs. 150.00)
        pay_out_res = await client.post(
            f"/api/v1/cash-sessions/{session_id}/movements",
            headers=headers,
            json={
                "movement_type": "PAY_OUT",
                "amount": "150.00",
                "reason": "Staff tea and biscuits",
            },
        )
        assert pay_out_res.status_code == 201

        # 6. Make a cash sale of Rs. 1,000.00 linked to this session
        cat_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Dry Fruits"})
        cat_id = cat_res.json()["id"]

        prod_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Dry Fruit Mix 500g", "category_id": cat_id, "sale_price": "1000.00", "stock": 10},
        )
        prod_id = prod_res.json()["id"]

        checkout_key = str(uuid.uuid4())
        co_res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": checkout_key,
                "payment_method": "cash",
                "cash_received": "1000.00",
                "change_due": "0.00",
                "cash_session_id": session_id,
                "items": [
                    {
                        "product_id": prod_id,
                        "item_name": "Dry Fruit Mix 500g",
                        "quantity": 1,
                        "unit_sale_price": "1000.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert co_res.status_code == 201

        # Expected cash calculation:
        # Float (5000) + Sale (1000) + Pay-in (500) - Pay-out (150) = 6350.00
        # If cashier counts Rs. 6340.00 (short by 10.00):
        close_res = await client.post(
            f"/api/v1/cash-sessions/{session_id}/close",
            headers=headers,
            json={"closing_counted_cash": "6340.00", "notes": "Counted end of day"},
        )
        assert close_res.status_code == 200
        closed_data = close_res.json()
        assert closed_data["status"] == "closed"
        assert Decimal(str(closed_data["expected_closing_cash"])) == Decimal("6350.00")
        assert Decimal(str(closed_data["closing_counted_cash"])) == Decimal("6340.00")
        assert Decimal(str(closed_data["closing_difference"])) == Decimal("-10.00")

        # 7. Attempting new cash movement on closed session must FAIL with 409
        closed_mov = await client.post(
            f"/api/v1/cash-sessions/{session_id}/movements",
            headers=headers,
            json={
                "movement_type": "PAY_IN",
                "amount": "100.00",
                "reason": "Late cash addition",
            },
        )
        assert closed_mov.status_code == 409


async def test_concurrent_session_number_generation_uniqueness():
    """Verify concurrent next_session_number invocations produce distinct, shop-scoped session numbers."""
    import asyncio
    from app.core.database import get_session_factory
    from app.repositories.cash_session_repo import CashSessionRepository
    from app.repositories.sale_return_repo import SaleReturnRepository

    factory = get_session_factory()

    async def get_cs_num():
        async with factory() as s:
            repo = CashSessionRepository(s)
            return await repo.next_session_number(shop_id=42)

    async def get_ret_num():
        async with factory() as s:
            repo = SaleReturnRepository(s)
            return await repo.next_return_number(shop_id=42)

    tasks_cs = [get_cs_num() for _ in range(50)]
    cs_numbers = await asyncio.gather(*tasks_cs)
    assert len(cs_numbers) == 50
    assert len(set(cs_numbers)) == 50, "Duplicate session numbers generated concurrently!"
    for num in cs_numbers:
        assert num.startswith("CS-0042-")

    tasks_ret = [get_ret_num() for _ in range(50)]
    ret_numbers = await asyncio.gather(*tasks_ret)
    assert len(ret_numbers) == 50
    assert len(set(ret_numbers)) == 50, "Duplicate return numbers generated concurrently!"
    for num in ret_numbers:
        assert num.startswith("RET-0042-")


async def test_cash_movement_idempotency_enforcement():
    """Verify that cash movements with idempotency_key prevent duplicate money writes (PROP-13)."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _get_auth_headers(client, "cashier_idem_drawer")

        # 1. Open session
        open_res = await client.post(
            "/api/v1/cash-sessions/open",
            headers=headers,
            json={"opening_float": "1000.00", "notes": "Idempotency test float"},
        )
        assert open_res.status_code == 201
        session_id = open_res.json()["id"]

        # 2. Record PAY_IN with idempotency_key
        idemp_key = str(uuid.uuid4())
        payload = {
            "movement_type": "PAY_IN",
            "amount": "500.00",
            "reason": "Customer float topup",
            "idempotency_key": idemp_key,
        }
        res1 = await client.post(
            f"/api/v1/cash-sessions/{session_id}/movements",
            headers=headers,
            json=payload,
        )
        assert res1.status_code == 201
        mov1_id = res1.json()["id"]

        # 3. Duplicate request with identical key (simulating network retry or double-click)
        res2 = await client.post(
            f"/api/v1/cash-sessions/{session_id}/movements",
            headers=headers,
            json=payload,
        )
        assert res2.status_code in (200, 201)
        assert res2.json()["id"] == mov1_id, "Replay must return original movement ID"

        # 4. Check session details: pay_in_total must be 500.00 (NOT 1000.00)
        detail_res = await client.get(f"/api/v1/cash-sessions/{session_id}", headers=headers)
        assert detail_res.status_code == 200
        assert Decimal(str(detail_res.json()["pay_in_total"])) == Decimal("500.00")

        # 5. Same idempotency key with conflicting amount must be rejected with 409 Conflict
        conflicting_payload = {
            "movement_type": "PAY_IN",
            "amount": "750.00",  # Different amount
            "reason": "Conflicting payload",
            "idempotency_key": idemp_key,
        }
        res3 = await client.post(
            f"/api/v1/cash-sessions/{session_id}/movements",
            headers=headers,
            json=conflicting_payload,
        )
        assert res3.status_code == 409
        assert "reuse violation" in res3.json()["detail"].lower()

