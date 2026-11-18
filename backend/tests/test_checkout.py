"""Integration and unit tests for M5 Checkout and Sales History.

Validates:
- Itemized checkout with catalog products and custom items (Section 3.2)
- Authoritative server-side financial calculations & client assertion verification
- Unknown cost handling for custom items (DEC-08, AUD-03)
- Concurrency-safe pessimistic row locking (LOCK-01)
- Stock availability enforcement & atomic deduction via ADR-0004 Option B
- Idempotency key protection and payload mismatch detection (AUD-01)
- Cashier attribution on sales and stock movements
- Transaction rollback on validation or stock failure
- Sales history listing and detailed receipt queries
- Sales immutability triggers (AUD-02)
"""

import asyncio
from decimal import Decimal
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import hash_password
from app.main import app

pytestmark = pytest.mark.asyncio


async def _create_cashier_and_login(client: AsyncClient, username: str = "checkout_cashier", password: str = "Pass123!") -> str:
    """Helper to create a cashier and obtain an access token."""
    pwd_hash = hash_password(password)
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        sid = await conn.scalar(
            text("""
                INSERT INTO shops (name, timezone, is_active)
                VALUES (:n, 'Asia/Karachi', TRUE)
                RETURNING id
            """),
            {"n": f"{username}'s Shop"},
        )
        await conn.execute(
            text("""
                INSERT INTO cashiers (username, password_hash, is_active, shop_id, created_at)
                VALUES (:u, :p, TRUE, :sid, NOW())
                ON CONFLICT (username) DO NOTHING
            """),
            {"u": username, "p": pwd_hash, "sid": sid},
        )
        await conn.commit()
    await engine.dispose()

    res = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert res.status_code == 200
    return res.json()["access_token"]


async def _create_test_product(client: AsyncClient, token: str, name: str, stock: int = 20, sale_price: str = "50.00", cost_price: str = "25.00") -> int:
    """Helper to create a catalog product."""
    headers = {"Authorization": f"Bearer {token}"}
    cat_res = await client.get("/api/v1/categories", headers=headers)
    categories = cat_res.json() if cat_res.status_code == 200 else []
    if categories:
        cat_id = categories[0]["id"]
    else:
        new_cat = await client.post("/api/v1/categories", headers=headers, json={"name": "Checkout Cat"})
        cat_id = new_cat.json()["id"]

    res = await client.post(
        "/api/v1/products",
        headers=headers,
        json={
            "name": name,
            "category_id": cat_id,
            "cost_price": cost_price,
            "sale_price": sale_price,
            "stock": stock,
            "min_stock": 5,
        },
    )
    assert res.status_code == 201
    return res.json()["id"]


async def test_valid_checkout_with_catalog_and_custom_items():
    """Verify standard itemized checkout with catalog products and custom service items."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_jane")
        headers = {"Authorization": f"Bearer {token}"}

        pid1 = await _create_test_product(client, token, name="Fast Charging Cable", stock=10, sale_price="15.00", cost_price="7.00")
        pid2 = await _create_test_product(client, token, name="Screen Protector", stock=15, sale_price="20.00", cost_price="8.00")

        key = str(uuid.uuid4())
        checkout_payload = {
            "idempotency_key": key,
            "payment_method": "cash",
            "items": [
                {
                    "product_id": pid1,
                    "item_name": "Fast Charging Cable",
                    "quantity": 2,
                    "unit_sale_price": "15.00",
                    "is_custom": False,
                },
                {
                    "product_id": pid2,
                    "item_name": "Screen Protector",
                    "quantity": 1,
                    "unit_sale_price": "20.00",
                    "is_custom": False,
                },
                {
                    "product_id": None,
                    "item_name": "Installation Labor Fee",
                    "quantity": 1,
                    "unit_sale_price": "10.00",
                    "unit_cost_price": "0.00",
                    "cost_unknown": False,
                    "is_custom": True,
                },
            ],
        }

        res = await client.post("/api/v1/checkout", headers=headers, json=checkout_payload)
        assert res.status_code == 201
        data = res.json()
        assert data["status"] == "completed"
        assert Decimal(str(data["total_amount"])) == Decimal("60.00")  # (2*15) + (1*20) + (1*10) = 60.00
        assert data["items_count"] == 4
        assert data["cashier_reference"] == "cashier:cashier_jane"
        assert data["sale_number"].startswith("SALE-")

        # Verify stock was deducted via ADR-0004
        p1 = (await client.get(f"/api/v1/products/{pid1}", headers=headers)).json()
        assert p1["stock"] == 8  # 10 - 2 = 8

        p2 = (await client.get(f"/api/v1/products/{pid2}", headers=headers)).json()
        assert p2["stock"] == 14  # 15 - 1 = 14

        # Verify stock_movements ledger entry
        movs = (await client.get(f"/api/v1/products/{pid1}/movements", headers=headers)).json()
        sale_mov = movs[0]
        assert sale_mov["movement_type"] == "SALE_DEDUCTION"
        assert sale_mov["quantity_delta"] == -2
        assert sale_mov["previous_stock"] == 10
        assert sale_mov["new_stock"] == 8
        assert sale_mov["actor_reference"] == "cashier:cashier_jane"


async def test_checkout_with_unknown_cost_custom_item():
    """DEC-08 / AUD-03: Custom items with cost_unknown=True record NULL total_cost and gross_profit."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_mark")
        headers = {"Authorization": f"Bearer {token}"}

        pid = await _create_test_product(client, token, name="Hardware Widget", stock=10, sale_price="30.00", cost_price="10.00")

        key = str(uuid.uuid4())
        checkout_payload = {
            "idempotency_key": key,
            "items": [
                {
                    "product_id": pid,
                    "item_name": "Hardware Widget",
                    "quantity": 1,
                    "unit_sale_price": "30.00",
                    "is_custom": False,
                },
                {
                    "product_id": None,
                    "item_name": "Emergency Repair Service",
                    "quantity": 1,
                    "unit_sale_price": "50.00",
                    "cost_unknown": True,
                    "is_custom": True,
                },
            ],
        }

        res = await client.post("/api/v1/checkout", headers=headers, json=checkout_payload)
        assert res.status_code == 201
        sale_id = res.json()["id"]

        # Retrieve detailed sale receipt
        detail_res = await client.get(f"/api/v1/sales/{sale_id}", headers=headers)
        assert detail_res.status_code == 200
        detail = detail_res.json()
        assert Decimal(str(detail["total_amount"])) == Decimal("80.00")
        assert detail["has_unknown_costs"] is True
        assert detail["total_cost"] is None
        assert detail["gross_profit"] is None

        # Check line items
        items = detail["items"]
        assert len(items) == 2
        custom_line = [i for i in items if i["is_custom"]][0]
        assert custom_line["cost_unknown"] is True
        assert custom_line["line_cost"] is None
        assert custom_line["line_gross_profit"] is None


async def test_checkout_insufficient_stock_aborts_transaction():
    """Verify that attempting to purchase more stock than available aborts with HTTP 409."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_sarah")
        headers = {"Authorization": f"Bearer {token}"}

        pid = await _create_test_product(client, token, name="Limited Stock Item", stock=3)

        key = str(uuid.uuid4())
        res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": key,
                "items": [
                    {
                        "product_id": pid,
                        "item_name": "Limited Stock Item",
                        "quantity": 5,  # 5 > 3 available
                        "unit_sale_price": "25.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert res.status_code == 409
        assert "Insufficient stock" in res.json()["detail"]

        # Verify stock was untouched
        p = (await client.get(f"/api/v1/products/{pid}", headers=headers)).json()
        assert p["stock"] == 3


async def test_checkout_archived_product_rejected():
    """Verify archived products cannot be checked out (returns HTTP 409)."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_arch")
        headers = {"Authorization": f"Bearer {token}"}

        pid = await _create_test_product(client, token, name="Archived Item", stock=10)

        # Archive product
        patch_res = await client.patch(
            f"/api/v1/products/{pid}",
            headers=headers,
            json={"is_active": False},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["is_active"] is False

        # Attempt checkout
        res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "product_id": pid,
                        "item_name": "Archived Item",
                        "quantity": 1,
                        "unit_sale_price": "25.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert res.status_code == 409
        assert "archived" in res.json()["detail"]


async def test_checkout_client_assertion_mismatch_rejected():
    """Verify that a mismatch in client-calculated total_amount or items_count returns HTTP 422."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_assert")
        headers = {"Authorization": f"Bearer {token}"}

        pid = await _create_test_product(client, token, name="Assertion Item", stock=10, sale_price="20.00")

        # Wrong total assertion (server calculates 40.00, client asserts 39.99)
        res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "total_amount": "39.99",
                "items": [
                    {
                        "product_id": pid,
                        "item_name": "Assertion Item",
                        "quantity": 2,
                        "unit_sale_price": "20.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert res.status_code == 422
        assert "Financial assertion mismatch" in res.json()["detail"]


async def test_idempotency_replay_and_tamper_detection():
    """AUD-01: Replaying identical payload returns original sale without double-deduction; payload tampering returns 409."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_idem")
        headers = {"Authorization": f"Bearer {token}"}

        pid = await _create_test_product(client, token, name="Idempotent Item", stock=20)
        key = str(uuid.uuid4())

        payload1 = {
            "idempotency_key": key,
            "items": [
                {
                    "product_id": pid,
                    "item_name": "Idempotent Item",
                    "quantity": 3,
                    "unit_sale_price": "10.00",
                    "is_custom": False,
                }
            ],
        }

        # First attempt: creates sale
        res1 = await client.post("/api/v1/checkout", headers=headers, json=payload1)
        assert res1.status_code == 201
        sale1 = res1.json()

        # Stock should be 20 - 3 = 17
        p1 = (await client.get(f"/api/v1/products/{pid}", headers=headers)).json()
        assert p1["stock"] == 17

        # Second attempt with identical key and payload: returns existing sale, ZERO stock deducted
        res2 = await client.post("/api/v1/checkout", headers=headers, json=payload1)
        assert res2.status_code == 201 or res2.status_code == 200
        sale2 = res2.json()
        assert sale2["id"] == sale1["id"]
        assert sale2["sale_number"] == sale1["sale_number"]

        p2 = (await client.get(f"/api/v1/products/{pid}", headers=headers)).json()
        assert p2["stock"] == 17  # Still 17! Not double-deducted!

        # Third attempt: SAME key, but modified payload (tampering)
        payload_tampered = {
            "idempotency_key": key,
            "items": [
                {
                    "product_id": pid,
                    "item_name": "Idempotent Item",
                    "quantity": 5,  # Modified quantity!
                    "unit_sale_price": "10.00",
                    "is_custom": False,
                }
            ],
        }
        res3 = await client.post("/api/v1/checkout", headers=headers, json=payload_tampered)
        assert res3.status_code == 409
        assert "Idempotency key reuse violation" in res3.json()["detail"]


async def test_sales_history_listing_and_pagination():
    """Verify GET /api/v1/sales returns historical transactions ordered newest first with pagination."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_history")
        headers = {"Authorization": f"Bearer {token}"}

        pid = await _create_test_product(client, token, name="History Widget", stock=50)

        # Create 3 distinct sales
        for _ in range(3):
            await client.post(
                "/api/v1/checkout",
                headers=headers,
                json={
                    "idempotency_key": str(uuid.uuid4()),
                    "items": [
                        {
                            "product_id": pid,
                            "item_name": "History Widget",
                            "quantity": 1,
                            "unit_sale_price": "15.00",
                            "is_custom": False,
                        }
                    ],
                },
            )

        # List all sales
        res = await client.get("/api/v1/sales", headers=headers)
        assert res.status_code == 200
        sales = res.json()
        assert len(sales) == 3
        # Check ordering: newest first (id descending)
        assert sales[0]["id"] > sales[1]["id"] > sales[2]["id"]

        # Pagination: limit=2
        res_page = await client.get("/api/v1/sales?limit=2&offset=0", headers=headers)
        assert res_page.status_code == 200
        assert len(res_page.json()) == 2


async def test_sale_immutability_triggers():
    """AUD-02: Verify database triggers prevent UPDATE or DELETE on sales and sale_items."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_trigger")
        headers = {"Authorization": f"Bearer {token}"}

        pid = await _create_test_product(client, token, name="Trigger Item", stock=10)

        res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "product_id": pid,
                        "item_name": "Trigger Item",
                        "quantity": 1,
                        "unit_sale_price": "20.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert res.status_code == 201
        sale_id = res.json()["id"]

        # Attempt direct SQL UPDATE on sales using admin engine
        admin_engine = create_async_engine(settings.database_admin_url)
        async with admin_engine.connect() as conn:
            with pytest.raises(Exception) as exc_update:
                await conn.execute(text("UPDATE sales SET total_amount = 0 WHERE id = :id"), {"id": sale_id})
            assert "Sales records are strictly immutable" in str(exc_update.value)

        async with admin_engine.connect() as conn:
            with pytest.raises(Exception) as exc_del:
                await conn.execute(text("DELETE FROM sales WHERE id = :id"), {"id": sale_id})
            assert "Sales records are strictly immutable" in str(exc_del.value)

        async with admin_engine.connect() as conn:
            with pytest.raises(Exception) as exc_item:
                await conn.execute(text("UPDATE sale_items SET quantity = 999 WHERE sale_id = :id"), {"id": sale_id})
            assert "Modifications and deletions of sale line items are strictly prohibited" in str(exc_item.value)

        await admin_engine.dispose()


async def test_concurrent_checkout_prevents_overselling():
    """Verify that concurrent checkout requests serialize via row-level locking without overselling."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_conc")
        headers = {"Authorization": f"Bearer {token}"}

        # Product with exactly 3 units
        pid = await _create_test_product(client, token, name="Concurrent Item", stock=3)

        # Launch 5 concurrent checkout requests for 1 unit each
        async def _buy_one():
            return await client.post(
                "/api/v1/checkout",
                headers=headers,
                json={
                    "idempotency_key": str(uuid.uuid4()),
                    "items": [
                        {
                            "product_id": pid,
                            "item_name": "Concurrent Item",
                            "quantity": 1,
                            "unit_sale_price": "20.00",
                            "is_custom": False,
                        }
                    ],
                },
            )

        responses = await asyncio.gather(*[_buy_one() for _ in range(5)])

        successes = [r for r in responses if r.status_code == 201]
        conflicts = [r for r in responses if r.status_code == 409]

        assert len(successes) == 3
        assert len(conflicts) == 2

        # Final stock must be exactly 0
        p = (await client.get(f"/api/v1/products/{pid}", headers=headers)).json()
        assert p["stock"] == 0


async def test_checkout_rollback_when_one_item_fails():
    """Verify that if one item fails in a multi-item cart, the entire transaction rolls back."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_rollback")
        headers = {"Authorization": f"Bearer {token}"}

        pid1 = await _create_test_product(client, token, name="Valid Stock Item", stock=10)
        pid2 = await _create_test_product(client, token, name="Depleted Stock Item", stock=0)

        # Attempt to checkout both items
        res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "product_id": pid1,
                        "item_name": "Valid Stock Item",
                        "quantity": 2,
                        "unit_sale_price": "20.00",
                        "is_custom": False,
                    },
                    {
                        "product_id": pid2,
                        "item_name": "Depleted Stock Item",
                        "quantity": 1,
                        "unit_sale_price": "30.00",
                        "is_custom": False,
                    },
                ],
            },
        )
        assert res.status_code == 409

        # Product 1 must remain untouched (stock 10)
        p1 = (await client.get(f"/api/v1/products/{pid1}", headers=headers)).json()
        assert p1["stock"] == 10

        # No sales records should exist
        sales_res = await client.get("/api/v1/sales", headers=headers)
        assert len(sales_res.json()) == 0


async def test_get_sale_details_and_not_found():
    """Verify GET /api/v1/sales/{id} returns full itemized receipt and 404 on nonexistent ID."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, username="cashier_receipt")
        headers = {"Authorization": f"Bearer {token}"}

        pid = await _create_test_product(client, token, name="Receipt Item", stock=5)

        checkout_res = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "items": [
                    {
                        "product_id": pid,
                        "item_name": "Receipt Item",
                        "quantity": 1,
                        "unit_sale_price": "25.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert checkout_res.status_code == 201
        sale_id = checkout_res.json()["id"]

        # Valid get
        res = await client.get(f"/api/v1/sales/{sale_id}", headers=headers)
        assert res.status_code == 200
        data = res.json()
        assert data["id"] == sale_id
        assert len(data["items"]) == 1
        assert data["items"][0]["item_name"] == "Receipt Item"

        # Missing get
        res_404 = await client.get("/api/v1/sales/999999", headers=headers)
        assert res_404.status_code == 404


async def test_unauthenticated_checkout_and_sales_rejected():
    """Verify unauthenticated access to /checkout and /sales returns HTTP 401."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r1 = await client.post("/api/v1/checkout", json={"idempotency_key": str(uuid.uuid4()), "items": []})
        assert r1.status_code == 401

        r2 = await client.get("/api/v1/sales")
        assert r2.status_code == 401

        r3 = await client.get("/api/v1/sales/1")
        assert r3.status_code == 401

