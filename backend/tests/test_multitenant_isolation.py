"""Comprehensive integration tests for Phase 1 Multi-Tenancy and Data Isolation."""

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.main import app

pytestmark = pytest.mark.asyncio


async def _register_and_login(client: AsyncClient, name: str, username: str, password: str = "SecurePass123!", shop_name: str = None):
    reg_payload = {
        "name": name,
        "username": username,
        "password": password,
        "confirm_password": password,
    }
    if shop_name:
        reg_payload["shop_name"] = shop_name

    res_reg = await client.post("/api/v1/auth/register", json=reg_payload)
    assert res_reg.status_code == 201, res_reg.text
    reg_data = res_reg.json()

    res_login = await client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res_login.status_code == 200, res_login.text
    login_data = res_login.json()
    token = login_data["access_token"]
    shop_id = login_data["shop"]["id"]

    return token, shop_id, reg_data


async def test_atomic_registration_creates_independent_shops():
    """Verify registration creates independent shop and cashier atomically."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token_a, shop_a_id, reg_a = await _register_and_login(
            client, name="Alice Operator", username="alice_pos", shop_name="Alice General Store"
        )
        token_b, shop_b_id, reg_b = await _register_and_login(
            client, name="Bob Operator", username="bob_pos", shop_name="Bob Supermart"
        )

        assert shop_a_id != shop_b_id
        assert reg_a["shop"]["name"] == "Alice General Store"
        assert reg_b["shop"]["name"] == "Bob Supermart"


async def test_duplicate_username_registration_rollback():
    """Verify duplicate username rolls back both cashier and shop creation."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "name": "First User",
            "username": "unique_clash_user",
            "password": "Password123!",
            "confirm_password": "Password123!",
            "shop_name": "Clash Store 1",
        }
        res1 = await client.post("/api/v1/auth/register", json=payload)
        assert res1.status_code == 201

        # Attempt duplicate
        payload2 = {
            "name": "Second User",
            "username": "unique_clash_user",
            "password": "Password123!",
            "confirm_password": "Password123!",
            "shop_name": "Clash Store 2",
        }
        res2 = await client.post("/api/v1/auth/register", json=payload2)
        assert res2.status_code == 409

        # Verify in database that 'Clash Store 2' was not created as an orphan
        engine = create_async_engine(settings.database_admin_url)
        async with engine.connect() as conn:
            cnt = await conn.scalar(text("SELECT COUNT(*) FROM shops WHERE name = 'Clash Store 2'"))
            assert cnt == 0
        await engine.dispose()


async def test_two_shop_complete_data_isolation():
    """Verify Shop A and Shop B start completely isolated and can reuse category names and SKUs."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token_a, shop_a_id, _ = await _register_and_login(
            client, name="Operator A", username="operator_a", shop_name="Alpha Mart"
        )
        token_b, shop_b_id, _ = await _register_and_login(
            client, name="Operator B", username="operator_b", shop_name="Beta Mart"
        )

        headers_a = {"Authorization": f"Bearer {token_a}"}
        headers_b = {"Authorization": f"Bearer {token_b}"}

        # 1. Initial state: both shops start with 0 products and 0 categories
        res_prods_a = await client.get("/api/v1/products", headers=headers_a)
        assert res_prods_a.status_code == 200
        assert len(res_prods_a.json()) == 0

        res_prods_b = await client.get("/api/v1/products", headers=headers_b)
        assert res_prods_b.status_code == 200
        assert len(res_prods_b.json()) == 0

        # 2. Shop A creates category "Electronics" and product with SKU "SKU-SHARED-01"
        res_cat_a = await client.post("/api/v1/categories", headers=headers_a, json={"name": "Electronics"})
        assert res_cat_a.status_code == 201
        cat_a_id = res_cat_a.json()["id"]

        res_p_a = await client.post(
            "/api/v1/products",
            headers=headers_a,
            json={
                "name": "Alpha Phone",
                "sku": "SKU-SHARED-01",
                "category_id": cat_a_id,
                "cost_price": "100.00",
                "sale_price": "150.00",
                "stock": 25,
            },
        )
        assert res_p_a.status_code == 201
        prod_a_id = res_p_a.json()["id"]

        # 3. Shop B queries catalog: must be completely empty
        res_b_cats = await client.get("/api/v1/categories", headers=headers_b)
        assert len(res_b_cats.json()) == 0

        res_b_prods = await client.get("/api/v1/products", headers=headers_b)
        assert len(res_b_prods.json()) == 0

        # 4. Shop B creates SAME category name and SAME SKU: must succeed due to shop-scoping
        res_cat_b = await client.post("/api/v1/categories", headers=headers_b, json={"name": "Electronics"})
        assert res_cat_b.status_code == 201
        cat_b_id = res_cat_b.json()["id"]
        assert cat_b_id != cat_a_id

        res_p_b = await client.post(
            "/api/v1/products",
            headers=headers_b,
            json={
                "name": "Beta Phone",
                "sku": "SKU-SHARED-01",
                "category_id": cat_b_id,
                "cost_price": "120.00",
                "sale_price": "170.00",
                "stock": 50,
            },
        )
        assert res_p_b.status_code == 201
        prod_b_id = res_p_b.json()["id"]
        assert prod_b_id != prod_a_id


async def test_cross_shop_tampering_and_mutation_attacks_rejected():
    """Verify Shop B cannot read, update, delete, or mutate Shop A's entities."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token_a, _, _ = await _register_and_login(client, name="Alpha", username="victim_alpha")
        token_b, _, _ = await _register_and_login(client, name="Beta", username="attacker_beta")

        headers_a = {"Authorization": f"Bearer {token_a}"}
        headers_b = {"Authorization": f"Bearer {token_b}"}

        # Setup Shop A product & category
        c_res = await client.post("/api/v1/categories", headers=headers_a, json={"name": "Alpha Cat"})
        cat_a_id = c_res.json()["id"]

        p_res = await client.post(
            "/api/v1/products",
            headers=headers_a,
            json={
                "name": "Alpha Gadget",
                "sku": "GADGET-01",
                "category_id": cat_a_id,
                "cost_price": "10.00",
                "sale_price": "20.00",
                "stock": 30,
            },
        )
        prod_a_id = p_res.json()["id"]

        # Attack 1: Shop B attempts GET /products/{prod_a_id}
        res = await client.get(f"/api/v1/products/{prod_a_id}", headers=headers_b)
        assert res.status_code == 404

        # Attack 2: Shop B attempts PUT /products/{prod_a_id}
        res = await client.put(
            f"/api/v1/products/{prod_a_id}",
            headers=headers_b,
            json={"name": "Hacked Gadget", "sale_price": "1.00"},
        )
        assert res.status_code == 404

        # Attack 3: Shop B attempts PATCH /products/{prod_a_id}
        res = await client.patch(
            f"/api/v1/products/{prod_a_id}",
            headers=headers_b,
            json={"is_active": False},
        )
        assert res.status_code == 404

        # Attack 4: Shop B attempts PUT /products/{prod_a_id}/stock (stock adjustment)
        res = await client.put(
            f"/api/v1/products/{prod_a_id}/stock",
            headers=headers_b,
            json={"stock": 0, "reason": "Drain inventory"},
        )
        assert res.status_code == 404

        # Verify Shop A stock is still 30
        res_verify = await client.get(f"/api/v1/products/{prod_a_id}", headers=headers_a)
        assert res_verify.json()["stock"] == 30

        # Attack 5: Shop B attempts GET /products/{prod_a_id}/movements
        res = await client.get(f"/api/v1/products/{prod_a_id}/movements", headers=headers_b)
        assert res.status_code == 404

        # Attack 6: Shop B attempts to create product with Shop A's category
        res = await client.post(
            "/api/v1/products",
            headers=headers_b,
            json={"name": "Rogue Product", "category_id": cat_a_id, "sale_price": "10.00"},
        )
        assert res.status_code == 422 or res.status_code == 400

        # Attack 7: Shop B attempts to update or delete Shop A's category
        res = await client.put(f"/api/v1/categories/{cat_a_id}", headers=headers_b, json={"name": "Hijacked Cat"})
        assert res.status_code == 404
        res = await client.delete(f"/api/v1/categories/{cat_a_id}", headers=headers_b)
        assert res.status_code == 404


async def test_cross_shop_checkout_rejection_and_atomicity():
    """Verify checkout strictly rejects products from another shop and leaves stock intact."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token_a, _, _ = await _register_and_login(client, name="Store A", username="store_a_user")
        token_b, _, _ = await _register_and_login(client, name="Store B", username="store_b_user")

        headers_a = {"Authorization": f"Bearer {token_a}"}
        headers_b = {"Authorization": f"Bearer {token_b}"}

        # Store A creates category and product
        res_cat = await client.post("/api/v1/categories", headers=headers_a, json={"name": "Valuable Category"})
        cat_a_id = res_cat.json()["id"]
        res_p = await client.post(
            "/api/v1/products",
            headers=headers_a,
            json={
                "name": "Valuable Inventory Item",
                "sku": "VAL-001",
                "category_id": cat_a_id,
                "cost_price": "500.00",
                "sale_price": "1000.00",
                "stock": 10,
            },
        )
        prod_a_id = res_p.json()["id"]

        # Store B tries to checkout Store A's product
        checkout_payload = {
            "idempotency_key": "cross-shop-attack-key-001",
            "items": [
                {
                    "product_id": prod_a_id,
                    "item_name": "Valuable Inventory Item",
                    "quantity": 5,
                    "unit_sale_price": "1000.00",
                    "is_custom": False,
                    "cost_unknown": False,
                }
            ],
            "payment_method": "cash",
            "total_amount": "5000.00",
            "items_count": 5,
        }
        res_checkout = await client.post("/api/v1/checkout", headers=headers_b, json=checkout_payload)
        assert res_checkout.status_code in (400, 404, 422)

        # Verify Store A stock was NOT deducted (still 10)
        res_check = await client.get(f"/api/v1/products/{prod_a_id}", headers=headers_a)
        assert res_check.json()["stock"] == 10

        # Verify Store B has 0 sales
        res_sales_b = await client.get("/api/v1/sales", headers=headers_b)
        assert len(res_sales_b.json()) == 0


async def test_shop_settings_isolation():
    """Verify Shop A and Shop B settings are completely isolated."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token_a, _, _ = await _register_and_login(client, name="Owner A", username="owner_a_settings")
        token_b, _, _ = await _register_and_login(client, name="Owner B", username="owner_b_settings")

        headers_a = {"Authorization": f"Bearer {token_a}"}
        headers_b = {"Authorization": f"Bearer {token_b}"}

        # Owner A updates settings
        await client.put(
            "/api/v1/settings",
            headers=headers_a,
            json={
                "shop_name": "Alpha Exclusive Boutique",
                "phone_number": "+92-300-1111111",
                "shop_address": "Lahore Mall",
                "tax_info": "NTN-111",
                "timezone": "Asia/Karachi",
            },
        )

        # Owner B updates settings
        await client.put(
            "/api/v1/settings",
            headers=headers_b,
            json={
                "shop_name": "Beta Electronics Depot",
                "phone_number": "+92-300-2222222",
                "shop_address": "Karachi Centre",
                "tax_info": "NTN-222",
                "timezone": "Asia/Karachi",
            },
        )

        # Verify Owner A gets Alpha settings
        res_a = await client.get("/api/v1/settings", headers=headers_a)
        assert res_a.json()["shop_name"] == "Alpha Exclusive Boutique"
        assert res_a.json()["phone_number"] == "+92-300-1111111"

        # Verify Owner B gets Beta settings
        res_b = await client.get("/api/v1/settings", headers=headers_b)
        assert res_b.json()["shop_name"] == "Beta Electronics Depot"
        assert res_b.json()["phone_number"] == "+92-300-2222222"


async def test_cross_shop_category_usage_rejected():
    """Verify Part 2.5/6: User B cannot use User A's category ID to create products."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        token_a, shop_a, _ = await _register_and_login(client, name="Owner Cat A", username="owner_cat_a")
        token_b, shop_b, _ = await _register_and_login(client, name="Owner Cat B", username="owner_cat_b")

        headers_a = {"Authorization": f"Bearer {token_a}"}
        headers_b = {"Authorization": f"Bearer {token_b}"}

        # Owner A creates category in Shop A
        res_cat_a = await client.post("/api/v1/categories", headers=headers_a, json={"name": "Shop A Secret Cat"})
        assert res_cat_a.status_code == 201
        cat_a_id = res_cat_a.json()["id"]

        # Owner B attempts to create product referencing Shop A's category ID
        res_prod_b = await client.post(
            "/api/v1/products",
            headers=headers_b,
            json={
                "name": "Intruder Product",
                "category_id": cat_a_id,
                "sale_price": "99.00",
                "stock": 10,
            },
        )
        assert res_prod_b.status_code == 422
        assert "does not exist" in res_prod_b.json()["detail"]

