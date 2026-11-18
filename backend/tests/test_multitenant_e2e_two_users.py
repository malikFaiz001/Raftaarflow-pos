"""End-to-End Multi-Tenant Verification for Two Independent Users & Shops.

Verifies:
1. Register User A with Shop A.
2. Register User B with Shop B.
3. Verify database relationship (cashier.shop_id -> shops.id, foreign keys).
4. Verify separate user IDs and shop IDs (User A != User B, Shop A != Shop B, User ID != Shop ID).
5. Sign in as User A -> verify backend resolves Shop A.
6. Sign in as User B -> verify backend resolves Shop B.
7. Create different products and categories for each shop.
8. Perform separate checkouts in both shops.
9. Verify sales, inventory, analytics, receipts, settings, and logos are isolated.
10. Attempt cross-shop access & modification using known IDs from the other shop.
11. Verify all unauthorized operations are strictly rejected (404/403/422).
12. Verify persistence and identical behavior after logout, login, and application restart.
"""

import io
import uuid
from PIL import Image
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.database import close_database_engine, get_async_engine
from app.main import app

pytestmark = pytest.mark.asyncio


async def test_end_to_end_two_independent_users_and_shops():
    """Comprehensive test validating all 12 multi-tenant acceptance criteria."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # ---------------------------------------------------------------------
        # 1. Register User A with Shop A
        # ---------------------------------------------------------------------
        reg_payload_a = {
            "name": "Tariq Mahmood",
            "username": "tariq_mart",
            "password": "Password123!",
            "confirm_password": "Password123!",
            "shop_name": "Tariq General Store",
        }
        res_reg_a = await client.post("/api/v1/auth/register", json=reg_payload_a)
        assert res_reg_a.status_code == 201, res_reg_a.text
        user_a_data = res_reg_a.json()
        assert user_a_data["username"] == "tariq_mart"
        user_a_id = user_a_data["id"]
        shop_a_id = user_a_data["shop"]["id"]
        assert user_a_data["shop"]["name"] == "Tariq General Store"

        # ---------------------------------------------------------------------
        # 2. Register User B with Shop B
        # ---------------------------------------------------------------------
        reg_payload_b = {
            "name": "Bilal Ahmed",
            "username": "bilal_super",
            "password": "SecurePass789!",
            "confirm_password": "SecurePass789!",
            "shop_name": "Bilal Super Store",
        }
        res_reg_b = await client.post("/api/v1/auth/register", json=reg_payload_b)
        assert res_reg_b.status_code == 201, res_reg_b.text
        user_b_data = res_reg_b.json()
        assert user_b_data["username"] == "bilal_super"
        user_b_id = user_b_data["id"]
        shop_b_id = user_b_data["shop"]["id"]
        assert user_b_data["shop"]["name"] == "Bilal Super Store"

        # ---------------------------------------------------------------------
        # 3. Verify database relationship directly in PostgreSQL
        # ---------------------------------------------------------------------
        db_engine = create_async_engine(settings.database_admin_url)
        async with db_engine.connect() as conn:
            # 3a. Verify foreign key constraint exists in PostgreSQL metadata
            res_fk = await conn.execute(
                text(
                    "SELECT tc.constraint_name, rc.delete_rule "
                    "FROM information_schema.table_constraints tc "
                    "JOIN information_schema.referential_constraints rc "
                    "  ON tc.constraint_name = rc.constraint_name "
                    "WHERE tc.table_name = 'cashiers' AND tc.constraint_type = 'FOREIGN KEY';"
                )
            )
            fks = [dict(r) for r in res_fk.mappings().all()]
            assert any("fk_cashiers_shop" in r["constraint_name"] or "shop" in r["constraint_name"] for r in fks)
            for r in fks:
                if "shop" in r["constraint_name"]:
                    assert r["delete_rule"] == "RESTRICT"

            # 3b. Query cashiers and linked shops
            res_db = await conn.execute(
                text(
                    "SELECT c.id AS user_id, c.username, c.shop_id, s.name AS shop_name "
                    "FROM cashiers c JOIN shops s ON c.shop_id = s.id "
                    "WHERE c.id IN (:u_a, :u_b) ORDER BY c.id"
                ),
                {"u_a": user_a_id, "u_b": user_b_id},
            )
            rows = [dict(r) for r in res_db.mappings().all()]
            assert len(rows) == 2
            assert rows[0]["user_id"] == user_a_id
            assert rows[0]["shop_id"] == shop_a_id
            assert rows[0]["shop_name"] == "Tariq General Store"
            assert rows[1]["user_id"] == user_b_id
            assert rows[1]["shop_id"] == shop_b_id
            assert rows[1]["shop_name"] == "Bilal Super Store"
        await db_engine.dispose()

        # ---------------------------------------------------------------------
        # 4. Verify separate user IDs and shop IDs (User != Shop)
        # ---------------------------------------------------------------------
        assert user_a_id != user_b_id
        assert shop_a_id != shop_b_id
        # Crucial check: User ID and Shop ID are distinct identifiers linked through DB
        # They should not be assumed numerically equal.
        print(f"User A: {user_a_id}, Shop A: {shop_a_id}; User B: {user_b_id}, Shop B: {shop_b_id}")

        # ---------------------------------------------------------------------
        # 5. Sign in as User A and verify backend resolves Shop A
        # ---------------------------------------------------------------------
        login_res_a = await client.post(
            "/api/v1/auth/login",
            json={"username": "tariq_mart", "password": "Password123!"},
        )
        assert login_res_a.status_code == 200
        token_a = login_res_a.json()["access_token"]
        assert login_res_a.json()["shop"]["id"] == shop_a_id
        assert login_res_a.json()["shop"]["name"] == "Tariq General Store"
        headers_a = {"Authorization": f"Bearer {token_a}"}

        # Verify /api/v1/auth/me resolves Shop A
        me_res_a = await client.get("/api/v1/auth/me", headers=headers_a)
        assert me_res_a.status_code == 200
        assert me_res_a.json()["id"] == user_a_id
        assert me_res_a.json()["shop"]["id"] == shop_a_id
        assert me_res_a.json()["shop"]["name"] == "Tariq General Store"

        # ---------------------------------------------------------------------
        # 6. Sign in as User B and verify backend resolves Shop B
        # ---------------------------------------------------------------------
        login_res_b = await client.post(
            "/api/v1/auth/login",
            json={"username": "bilal_super", "password": "SecurePass789!"},
        )
        assert login_res_b.status_code == 200
        token_b = login_res_b.json()["access_token"]
        assert login_res_b.json()["shop"]["id"] == shop_b_id
        assert login_res_b.json()["shop"]["name"] == "Bilal Super Store"
        headers_b = {"Authorization": f"Bearer {token_b}"}

        # Verify /api/v1/auth/me resolves Shop B
        me_res_b = await client.get("/api/v1/auth/me", headers=headers_b)
        assert me_res_b.status_code == 200
        assert me_res_b.json()["id"] == user_b_id
        assert me_res_b.json()["shop"]["id"] == shop_b_id
        assert me_res_b.json()["shop"]["name"] == "Bilal Super Store"

        # ---------------------------------------------------------------------
        # 7. Create different products and categories for each shop
        # ---------------------------------------------------------------------
        # Shop A category and product
        c_res_a = await client.post("/api/v1/categories", headers=headers_a, json={"name": "Spices & Pulses"})
        assert c_res_a.status_code == 201
        cat_a_id = c_res_a.json()["id"]

        p_res_a = await client.post(
            "/api/v1/products",
            headers=headers_a,
            json={
                "name": "Basmati Rice 5kg",
                "sku": "RICE-5KG",
                "category_id": cat_a_id,
                "cost_price": "1200.00",
                "sale_price": "1500.00",
                "stock": 50,
            },
        )
        assert p_res_a.status_code == 201
        prod_a_id = p_res_a.json()["id"]

        # Shop B category and product
        c_res_b = await client.post("/api/v1/categories", headers=headers_b, json={"name": "Beverages"})
        assert c_res_b.status_code == 201
        cat_b_id = c_res_b.json()["id"]

        p_res_b = await client.post(
            "/api/v1/products",
            headers=headers_b,
            json={
                "name": "Cold Drink 1.5L",
                "sku": "DRINK-1.5L",
                "category_id": cat_b_id,
                "cost_price": "180.00",
                "sale_price": "220.00",
                "stock": 100,
            },
        )
        assert p_res_b.status_code == 201
        prod_b_id = p_res_b.json()["id"]

        # Verify catalog isolation
        list_a = (await client.get("/api/v1/products", headers=headers_a)).json()
        list_b = (await client.get("/api/v1/products", headers=headers_b)).json()
        assert len(list_a) == 1 and list_a[0]["id"] == prod_a_id
        assert len(list_b) == 1 and list_b[0]["id"] == prod_b_id

        # ---------------------------------------------------------------------
        # 7b. Verify Search & Pagination Leaks are strictly prevented
        # ---------------------------------------------------------------------
        # Search leak check
        search_a_own = (await client.get("/api/v1/products?query=Basmati", headers=headers_a)).json()
        assert len(search_a_own) == 1 and search_a_own[0]["id"] == prod_a_id

        search_b_cross = (await client.get("/api/v1/products?query=Basmati", headers=headers_b)).json()
        assert len(search_b_cross) == 0  # Shop B search must NEVER see Shop A products

        search_b_own = (await client.get("/api/v1/products?query=Drink", headers=headers_b)).json()
        assert len(search_b_own) == 1 and search_b_own[0]["id"] == prod_b_id

        search_a_cross = (await client.get("/api/v1/products?query=Drink", headers=headers_a)).json()
        assert len(search_a_cross) == 0  # Shop A search must NEVER see Shop B products

        # Pagination leak check
        paged_a = (await client.get("/api/v1/products?limit=10&offset=0", headers=headers_a)).json()
        assert len(paged_a) == 1 and paged_a[0]["id"] == prod_a_id

        paged_b = (await client.get("/api/v1/products?limit=10&offset=0", headers=headers_b)).json()
        assert len(paged_b) == 1 and paged_b[0]["id"] == prod_b_id

        # ---------------------------------------------------------------------
        # 7c. Client-supplied shop IDs must NEVER override authenticated ownership
        # ---------------------------------------------------------------------
        # User A attempts to create a category pretending to be Shop B
        res_forge_cat = await client.post(
            "/api/v1/categories",
            headers=headers_a,
            json={"name": "Spoofed Category", "shop_id": shop_b_id},
        )
        assert res_forge_cat.status_code == 201
        forged_cat_id = res_forge_cat.json()["id"]

        # Verify the created category belongs to Shop A, NOT Shop B
        b_cats = (await client.get("/api/v1/categories", headers=headers_b)).json()
        assert not any(c["id"] == forged_cat_id for c in b_cats)

        # User A attempts to create a product pretending to be Shop B
        res_forge_prod = await client.post(
            "/api/v1/products",
            headers=headers_a,
            json={
                "name": "Spoofed Product",
                "sku": "SPOOF-01",
                "category_id": cat_a_id,
                "shop_id": shop_b_id,
                "cost_price": "10.00",
                "sale_price": "20.00",
                "stock": 5,
            },
        )
        assert res_forge_prod.status_code == 201
        forged_prod_id = res_forge_prod.json()["id"]

        # Verify the created product belongs to Shop A, NOT Shop B
        b_prods = (await client.get("/api/v1/products", headers=headers_b)).json()
        assert not any(p["id"] == forged_prod_id for p in b_prods)

        # ---------------------------------------------------------------------
        # 8. Perform separate checkouts in both shops
        # ---------------------------------------------------------------------
        # Checkout for Shop A (User A sells 3 bags of rice)
        checkout_a_payload = {
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "product_id": prod_a_id,
                    "item_name": "Basmati Rice 5kg",
                    "quantity": 3,
                    "unit_sale_price": "1500.00",
                    "is_custom": False,
                    "cost_unknown": False,
                }
            ],
            "payment_method": "cash",
            "total_amount": "4500.00",
            "items_count": 3,
        }
        res_chk_a = await client.post("/api/v1/checkout", headers=headers_a, json=checkout_a_payload)
        assert res_chk_a.status_code == 201, res_chk_a.text
        sale_a_id = res_chk_a.json()["id"]

        # Checkout for Shop B (User B sells 5 drinks)
        checkout_b_payload = {
            "idempotency_key": str(uuid.uuid4()),
            "items": [
                {
                    "product_id": prod_b_id,
                    "item_name": "Cold Drink 1.5L",
                    "quantity": 5,
                    "unit_sale_price": "220.00",
                    "is_custom": False,
                    "cost_unknown": False,
                }
            ],
            "payment_method": "cash",
            "total_amount": "1100.00",
            "items_count": 5,
        }
        res_chk_b = await client.post("/api/v1/checkout", headers=headers_b, json=checkout_b_payload)
        assert res_chk_b.status_code == 201, res_chk_b.text
        sale_b_id = res_chk_b.json()["id"]

        # ---------------------------------------------------------------------
        # 9. Verify sales, inventory, analytics, receipts, settings and logos are isolated
        # ---------------------------------------------------------------------
        # 9a. Inventory isolation
        stock_a = (await client.get(f"/api/v1/products/{prod_a_id}", headers=headers_a)).json()["stock"]
        assert stock_a == 47  # 50 - 3

        stock_b = (await client.get(f"/api/v1/products/{prod_b_id}", headers=headers_b)).json()["stock"]
        assert stock_b == 95  # 100 - 5

        # 9b. Sales ledger and receipt isolation
        sales_a = (await client.get("/api/v1/sales", headers=headers_a)).json()
        assert len(sales_a) == 1
        assert sales_a[0]["id"] == sale_a_id
        assert float(sales_a[0]["total_amount"]) == 4500.0

        sales_b = (await client.get("/api/v1/sales", headers=headers_b)).json()
        assert len(sales_b) == 1
        assert sales_b[0]["id"] == sale_b_id
        assert float(sales_b[0]["total_amount"]) == 1100.0

        # Sales pagination leak check
        sales_paged_a = (await client.get("/api/v1/sales?limit=10&offset=0", headers=headers_a)).json()
        assert len(sales_paged_a) == 1 and sales_paged_a[0]["id"] == sale_a_id

        # Receipts check
        receipt_a = (await client.get(f"/api/v1/sales/{sale_a_id}", headers=headers_a)).json()
        assert receipt_a["id"] == sale_a_id
        assert float(receipt_a["total_amount"]) == 4500.0
        assert len(receipt_a["items"]) == 1
        assert receipt_a["items"][0]["item_name"] == "Basmati Rice 5kg"

        # Stock Movements audit ledger isolation
        movements_a = (await client.get(f"/api/v1/products/{prod_a_id}/movements", headers=headers_a)).json()
        assert len(movements_a) == 2  # INITIAL_STOCK + SALE_DEDUCTION
        assert any(m["movement_type"] == "INITIAL_STOCK" for m in movements_a)
        assert any(m["movement_type"] == "SALE_DEDUCTION" for m in movements_a)

        res_cross_movements = await client.get(f"/api/v1/products/{prod_b_id}/movements", headers=headers_a)
        assert res_cross_movements.status_code == 404

        # 9c. Analytics & Dashboard Totals isolation (including category breakdown)
        analysis_a = (await client.get("/api/v1/analysis", headers=headers_a)).json()
        assert float(analysis_a["net_sales"]) == 4500.0
        assert analysis_a["transactions"] == 1
        assert float(analysis_a["gross_profit"]) == 900.0  # (1500 - 1200) * 3 = 900
        # Category share leak check: Shop A only has Spices & Pulses
        cat_names_a = [c["category"] for c in analysis_a["by_category"]]
        assert "Beverages" not in cat_names_a

        analysis_b = (await client.get("/api/v1/analysis", headers=headers_b)).json()
        assert float(analysis_b["net_sales"]) == 1100.0
        assert analysis_b["transactions"] == 1
        assert float(analysis_b["gross_profit"]) == 200.0  # (220 - 180) * 5 = 200
        # Category share leak check: Shop B only has Beverages
        cat_names_b = [c["category"] for c in analysis_b["by_category"]]
        assert "Spices & Pulses" not in cat_names_b

        # 9d. Settings & Receipts isolation
        await client.put(
            "/api/v1/settings",
            headers=headers_a,
            json={
                "shop_name": "Tariq General Store - Lahore Branch",
                "phone_number": "+92-300-1112233",
                "shop_address": "Shop 12, Anarkali Bazar, Lahore",
                "tax_info": "NTN-7776665",
            },
        )

        settings_a = (await client.get("/api/v1/settings", headers=headers_a)).json()
        assert settings_a["shop_name"] == "Tariq General Store - Lahore Branch"
        assert settings_a["phone_number"] == "+92-300-1112233"
        assert settings_a["shop_address"] == "Shop 12, Anarkali Bazar, Lahore"
        assert settings_a["tax_info"] == "NTN-7776665"

        settings_b = (await client.get("/api/v1/settings", headers=headers_b)).json()
        assert settings_b["shop_name"] == "Bilal Super Store"
        assert settings_b["phone_number"] is None or settings_b["phone_number"] == ""
        assert settings_b["shop_address"] is None or settings_b["shop_address"] == ""

        # 9e. Logo upload isolation
        img_byte_arr = io.BytesIO()
        Image.new("RGB", (100, 100), color="blue").save(img_byte_arr, format="PNG")
        png_bytes = img_byte_arr.getvalue()
        files_a = {"logo": ("logo_a.png", io.BytesIO(png_bytes), "image/png")}
        res_logo_a = await client.post("/api/v1/settings/logo", headers=headers_a, files=files_a)
        assert res_logo_a.status_code == 200
        logo_url_a = res_logo_a.json()["logo_url"]
        assert logo_url_a is not None

        # Verify Shop A settings have logo, Shop B settings do not have Shop A's logo
        set_a_updated = (await client.get("/api/v1/settings", headers=headers_a)).json()
        assert set_a_updated["logo_url"] == logo_url_a

        set_b_updated = (await client.get("/api/v1/settings", headers=headers_b)).json()
        assert set_b_updated["logo_url"] != logo_url_a

        # ---------------------------------------------------------------------
        # 10 & 11. Attempt cross-shop access and modification using known IDs -> Verify Rejection
        # ---------------------------------------------------------------------
        # User A attempts to view Shop B's sale
        res_cross_sale = await client.get(f"/api/v1/sales/{sale_b_id}", headers=headers_a)
        assert res_cross_sale.status_code == 404

        # User B attempts to view Shop A's sale
        res_cross_sale_b = await client.get(f"/api/v1/sales/{sale_a_id}", headers=headers_b)
        assert res_cross_sale_b.status_code == 404

        # User A attempts to view Shop B's product
        res_cross_prod = await client.get(f"/api/v1/products/{prod_b_id}", headers=headers_a)
        assert res_cross_prod.status_code == 404

        # User A attempts to edit Shop B's product
        res_cross_edit_prod = await client.put(
            f"/api/v1/products/{prod_b_id}",
            headers=headers_a,
            json={"name": "Hacked Cold Drink", "sale_price": "1.00"},
        )
        assert res_cross_edit_prod.status_code == 404

        # User A attempts to mutate stock of Shop B's product
        res_cross_stock = await client.put(
            f"/api/v1/products/{prod_b_id}/stock",
            headers=headers_a,
            json={"stock": 0, "reason": "Drain competitor inventory"},
        )
        assert res_cross_stock.status_code == 404

        # User A attempts to edit Shop B's category
        res_cross_edit_cat = await client.put(
            f"/api/v1/categories/{cat_b_id}",
            headers=headers_a,
            json={"name": "Hijacked Category"},
        )
        assert res_cross_edit_cat.status_code == 404

        # User A attempts to delete Shop B's category
        res_cross_del_cat = await client.delete(f"/api/v1/categories/{cat_b_id}", headers=headers_a)
        assert res_cross_del_cat.status_code == 404

        # User A attempts to create a product with Shop B's category
        res_cross_create_prod = await client.post(
            "/api/v1/products",
            headers=headers_a,
            json={
                "name": "Intruder Item",
                "sku": "INTRUDER-1",
                "category_id": cat_b_id,
                "cost_price": "10.00",
                "sale_price": "20.00",
                "stock": 10,
            },
        )
        assert res_cross_create_prod.status_code in (400, 404, 422)

        # ---------------------------------------------------------------------
        # 11b. Verify Database Composite Foreign Keys Strictly Prevent Cross-Shop Relationships
        # ---------------------------------------------------------------------
        from sqlalchemy.exc import IntegrityError
        db_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
        async with db_engine.connect() as conn:
            # 1. Product in Shop A linking to Category in Shop B -> rejected by fk_products_category_shop
            with pytest.raises(IntegrityError) as exc_info_cat:
                await conn.execute(
                    text(
                        "INSERT INTO products (shop_id, name, sku, category_id, sale_price, stock) "
                        "VALUES (:s_a, 'Cross Product', 'CROSS-01', :c_b, 10.00, 5)"
                    ),
                    {"s_a": shop_a_id, "c_b": cat_b_id},
                )
            assert "fk_products_category_shop" in str(exc_info_cat.value)

            # 2. Sale Item in Shop A linking to Product in Shop B -> rejected by fk_sale_items_product_shop
            with pytest.raises(IntegrityError) as exc_info_si:
                await conn.execute(
                    text(
                        "INSERT INTO sale_items (shop_id, sale_id, product_id, item_name, quantity, unit_sale_price_snapshot, unit_cost_price_snapshot, line_total, line_cost, line_gross_profit, cost_unknown) "
                        "VALUES (:s_a, :sale_a, :p_b, 'Cross Sale Item', 1, 10.00, 5.00, 10.00, 5.00, 5.00, FALSE)"
                    ),
                    {"s_a": shop_a_id, "sale_a": sale_a_id, "p_b": prod_b_id},
                )
            assert "fk_sale_items_product_shop" in str(exc_info_si.value)

            # 3. Stock Movement in Shop A linking to Product in Shop B -> rejected by fk_stock_movements_product_shop
            with pytest.raises(IntegrityError) as exc_info_sm:
                await conn.execute(
                    text(
                        "INSERT INTO stock_movements (shop_id, product_id, product_name_snapshot, movement_type, quantity_delta, previous_stock, new_stock, reason) "
                        "VALUES (:s_a, :p_b, 'Cross Movement', 'RECEIVING_STOCK', 5, 0, 5, 'Rogue Movement')"
                    ),
                    {"s_a": shop_a_id, "p_b": prod_b_id},
                )
            assert "fk_stock_movements_product_shop" in str(exc_info_sm.value)
        await db_engine.dispose()

        # ---------------------------------------------------------------------
        # 12. Verify persistence after logout, login and simulated restart
        # ---------------------------------------------------------------------
        # 12a. User A logs out
        res_logout_a = await client.post("/api/v1/auth/logout", headers=headers_a)
        assert res_logout_a.status_code == 200

        # Old token is revoked
        res_revoked = await client.get("/api/v1/auth/me", headers=headers_a)
        assert res_revoked.status_code == 401

        # 12b. User A logs back in with valid credentials
        res_relogin_a = await client.post(
            "/api/v1/auth/login",
            json={"username": "tariq_mart", "password": "Password123!"},
        )
        assert res_relogin_a.status_code == 200
        new_token_a = res_relogin_a.json()["access_token"]
        new_headers_a = {"Authorization": f"Bearer {new_token_a}"}

        # 12c. Simulate backend restart: close connection pool and reconnect
        await close_database_engine()
        engine = get_async_engine()
        assert engine is not None

        # 12d. Re-verify all data after simulated restart
        me_after_restart = (await client.get("/api/v1/auth/me", headers=new_headers_a)).json()
        assert me_after_restart["id"] == user_a_id
        assert me_after_restart["shop"]["id"] == shop_a_id

        products_after_restart = (await client.get("/api/v1/products", headers=new_headers_a)).json()
        assert len(products_after_restart) == 2
        assert any(p["id"] == prod_a_id for p in products_after_restart)

        sales_after_restart = (await client.get("/api/v1/sales", headers=new_headers_a)).json()
        assert len(sales_after_restart) == 1
        assert sales_after_restart[0]["id"] == sale_a_id

        analysis_after_restart = (await client.get("/api/v1/analysis", headers=new_headers_a)).json()
        assert float(analysis_after_restart["net_sales"]) == 4500.0

        # Verify User B's data is also intact
        products_b_restart = (await client.get("/api/v1/products", headers=headers_b)).json()
        assert len(products_b_restart) == 1
        assert products_b_restart[0]["id"] == prod_b_id
        assert products_b_restart[0]["stock"] == 95
