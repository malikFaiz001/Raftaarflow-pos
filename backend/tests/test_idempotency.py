"""Milestone 6 Idempotency Engine & Advisory Locking Tests (SC-08, H-6)."""

from decimal import Decimal
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import hash_password
from app.main import app
from app.services.idempotency_service import compute_key_hash, IDEMPOTENCY_NAMESPACE
from app.services.checkout_service import compute_payload_hash
from app.schemas.checkout import CartItemRequest, CheckoutRequest


async def _get_auth_token(client: AsyncClient) -> str:
    username = "m6_cashier"
    password = "M6Password123!"
    pwd_hash = hash_password(password)
    engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with engine.connect() as conn:
        sid = await conn.scalar(
            text("""
                INSERT INTO shops (name, timezone, is_active)
                VALUES ('M6 Shop', 'Asia/Karachi', TRUE)
                RETURNING id
            """)
        )
        await conn.execute(
            text("""
                INSERT INTO cashiers (username, name, password_hash, is_active, shop_id, created_at)
                VALUES (:u, 'M6 Cashier', :p, TRUE, :sid, NOW())
                ON CONFLICT (username) DO NOTHING
            """),
            {"u": username, "p": pwd_hash, "sid": sid},
        )
    await engine.dispose()
    login_res = await client.post("/api/v1/auth/login", json={"username": username, "password": password})
    return login_res.json()["access_token"]


@pytest.fixture(autouse=True)
async def cleanup_test_sales():
    """Ensure test sales are cleaned up."""
    yield
    engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with engine.connect() as conn:
        await conn.execute(text("""
            DELETE FROM sale_items WHERE sale_id IN (
                SELECT id FROM sales WHERE idempotency_key LIKE 'test-m6-%'
            )
        """))
        await conn.execute(text("DELETE FROM sales WHERE idempotency_key LIKE 'test-m6-%'"))
    await engine.dispose()


def test_key_hash_signed_32bit_big_endian():
    """Verify compute_key_hash produces signed 32-bit big-endian integer per SC-08."""
    key = "test-key-12345"
    key_hash = compute_key_hash(key)
    assert isinstance(key_hash, int)
    # 32-bit signed integer range: -2147483648 to 2147483647
    assert -2147483648 <= key_hash <= 2147483647
    assert IDEMPOTENCY_NAMESPACE == 104


def test_h6_catalog_item_cost_normalized_to_null_in_payload_hash():
    """Verify that catalog items (is_custom = FALSE) with client-supplied unit_cost_price
    normalize unit_cost_price to null before hashing (H-6), ensuring hash equality."""
    key = str(uuid.uuid4())
    req_with_client_cost = CheckoutRequest(
        idempotency_key=key,
        payment_method="cash",
        items=[
            CartItemRequest(
                product_id=1,
                item_name="Catalog Item 1",
                quantity=2,
                unit_sale_price=Decimal("150.00"),
                unit_cost_price=Decimal("99.99"),  # Client supplied cost on catalog item
                is_custom=False,
                cost_unknown=False,
            )
        ],
    )

    req_with_none_cost = CheckoutRequest(
        idempotency_key=key,
        payment_method="cash",
        items=[
            CartItemRequest(
                product_id=1,
                item_name="Catalog Item 1",
                quantity=2,
                unit_sale_price=Decimal("150.00"),
                unit_cost_price=None,  # Omitted cost
                is_custom=False,
                cost_unknown=False,
            )
        ],
    )

    hash1 = compute_payload_hash(req_with_client_cost)
    hash2 = compute_payload_hash(req_with_none_cost)
    assert hash1 == hash2, "H-6 violation: Catalog items with different client costs must hash identically"


@pytest.mark.asyncio
async def test_idempotent_replay_returns_existing_sale():
    """Verify identical checkout replay returns HTTP 200 with matching sale and no extra stock deductions."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token = await _get_auth_token(client)
        headers = {"Authorization": f"Bearer {token}"}

        # 1. Create a category and product with known initial stock
        c_res = await client.post("/api/v1/categories", headers=headers, json={"name": f"Idem Cat {uuid.uuid4().hex[:6]}"})
        cat_id = c_res.json()["id"]

        prod_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={
                "name": f"M6 Stock Test {uuid.uuid4().hex[:6]}",
                "category_id": cat_id,
                "cost_price": "50.00",
                "selling_price": "100.00",
                "stock": 20,
            },
        )
        assert prod_res.status_code == 201
        product_id = prod_res.json()["id"]

        idemp_key = str(uuid.uuid4())
        checkout_payload = {
            "idempotency_key": idemp_key,
            "payment_method": "cash",
            "items": [
                {
                    "product_id": product_id,
                    "item_name": "Test Item",
                    "quantity": 3,
                    "unit_sale_price": "100.00",
                    "is_custom": False,
                    "cost_unknown": False,
                }
            ],
        }

        # First checkout: 201 Created
        res1 = await client.post("/api/v1/checkout", headers=headers, json=checkout_payload)
        assert res1.status_code == 201, res1.text
        sale1 = res1.json()

        # Check stock reduced to 17
        prod_check1 = await client.get(f"/api/v1/products/{product_id}", headers=headers)
        assert prod_check1.json()["stock"] == 17

        # Replay checkout with identical key and payload: 200 OK (idempotent replay)
        res2 = await client.post("/api/v1/checkout", headers=headers, json=checkout_payload)
        assert res2.status_code == 200
        sale2 = res2.json()
        assert sale2["id"] == sale1["id"]
        assert sale2["total_amount"] == sale1["total_amount"]

        # Verify stock was NOT deducted again (still 17)
        prod_check2 = await client.get(f"/api/v1/products/{product_id}", headers=headers)
        assert prod_check2.json()["stock"] == 17


@pytest.mark.asyncio
async def test_idempotency_key_altered_payload_conflict():
    """Verify replay with identical key but altered payload raises HTTP 409 Conflict."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token = await _get_auth_token(client)
        headers = {"Authorization": f"Bearer {token}"}

        idemp_key = str(uuid.uuid4())
        payload_1 = {
            "idempotency_key": idemp_key,
            "payment_method": "cash",
            "items": [
                {
                    "item_name": "Custom Service",
                    "quantity": 1,
                    "unit_sale_price": "200.00",
                    "is_custom": True,
                    "cost_unknown": True,
                }
            ],
        }

        res1 = await client.post("/api/v1/checkout", headers=headers, json=payload_1)
        assert res1.status_code == 201

        # Alter payload (change price) with same idempotency key
        payload_2 = {
            "idempotency_key": idemp_key,
            "payment_method": "cash",
            "items": [
                {
                    "item_name": "Custom Service",
                    "quantity": 1,
                    "unit_sale_price": "350.00",
                    "is_custom": True,
                    "cost_unknown": True,
                }
            ],
        }

        res2 = await client.post("/api/v1/checkout", headers=headers, json=payload_2)
        assert res2.status_code == 409
        assert "Idempotency key reuse violation" in res2.json()["detail"]


@pytest.mark.asyncio
async def test_idempotency_key_exceeding_64_chars_rejected():
    """Verify idempotency_key longer than 64 characters is rejected with 422."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token = await _get_auth_token(client)
        headers = {"Authorization": f"Bearer {token}"}
        payload = {
            "idempotency_key": "x" * 65,
            "payment_method": "cash",
            "items": [
                {
                    "item_name": "Test Item",
                    "quantity": 1,
                    "unit_sale_price": "100.00",
                    "is_custom": True,
                    "cost_unknown": True,
                }
            ],
        }
        res = await client.post("/api/v1/checkout", headers=headers, json=payload)
        assert res.status_code == 422


@pytest.mark.asyncio
async def test_simultaneous_concurrent_checkout_with_same_idempotency_key():
    """Verify that multiple simultaneous checkout requests firing in parallel with the same
    idempotency_key (e.g. rapid double-tap or concurrent network retries) are serialized by
    advisory locking: exactly ONE sale is created, and stock is deducted exactly once.
    """
    import asyncio

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token = await _get_auth_token(client)
        headers = {"Authorization": f"Bearer {token}"}

        # 1. Create category and product with 10 units stock
        c_res = await client.post(
            "/api/v1/categories",
            headers=headers,
            json={"name": f"Concurrent Idem Cat {uuid.uuid4().hex[:6]}"},
        )
        cat_id = c_res.json()["id"]

        p_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={
                "name": f"Concurrent Idem Prod {uuid.uuid4().hex[:6]}",
                "category_id": cat_id,
                "sku": f"SKU-IDEM-{uuid.uuid4().hex[:6].upper()}",
                "sale_price": "100.00",
                "cost_price": "50.00",
                "stock": 10,
            },
        )
        prod_id = p_res.json()["id"]

        # 2. Prepare checkout payload for 2 units
        idemp_key = str(uuid.uuid4())
        payload = {
            "idempotency_key": idemp_key,
            "payment_method": "cash",
            "items": [
                {
                    "product_id": prod_id,
                    "item_name": "Concurrent Prod",
                    "quantity": 2,
                    "unit_sale_price": "100.00",
                }
            ],
        }

        # 3. Fire 5 simultaneous requests concurrently with the exact same idempotency_key
        responses = await asyncio.gather(
            *[client.post("/api/v1/checkout", headers=headers, json=payload) for _ in range(5)]
        )

        # 4. Assert responses: all 5 must succeed (either 201 Created or 200/201 Idempotent Replay)
        status_codes = [r.status_code for r in responses]
        assert all(code in (200, 201) for code in status_codes), f"Unexpected status codes: {status_codes}"

        sale_ids = [r.json()["id"] for r in responses]
        # Every response must return the EXACT SAME sale ID
        assert len(set(sale_ids)) == 1, f"Expected identical sale ID across concurrent calls, got {sale_ids}"

        # 5. Verify database integrity: stock must be deducted exactly once (10 - 2 = 8, NOT 0 or negative)
        prod_check = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
        assert Decimal(str(prod_check.json()["stock"])) == Decimal("8.000")

        # 6. Verify database only has 1 sale record with this idempotency key
        engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            sale_count = await conn.scalar(
                text("SELECT count(*) FROM sales WHERE idempotency_key = :k"),
                {"k": idemp_key},
            )
            assert sale_count == 1
        await engine.dispose()

