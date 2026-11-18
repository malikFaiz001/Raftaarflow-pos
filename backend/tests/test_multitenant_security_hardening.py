"""Security and integrity tests for Phase 1 multi-tenancy hardening.

Validates:
1. fn_mutate_product_stock cross-shop rejection and session setting verification:
   - Caller shop mismatch against session shop (42501)
   - Foreign product ID from another shop (P0002)
2. Database-level composite foreign key enforcement:
   - products(shop_id, category_id) -> categories(shop_id, id)
   - sale_items(shop_id, sale_id) -> sales(shop_id, id)
   - sale_items(shop_id, product_id) -> products(shop_id, id)
   - stock_movements(shop_id, product_id) -> products(shop_id, id)
3. Inactive shop token rejection (401).
4. Logo retrieval security:
   - Valid uploads served at /uploads/{filename}
   - Invalid / path traversal / nonexistent files return 404
   - Authenticated GET /api/v1/settings/logo returns 200 or 404
"""

import io
import pytest
from PIL import Image
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import create_access_token
from app.main import app

pytestmark = pytest.mark.asyncio


# ---------------------------------------------------------------------------
# 1. Stored Function ADR-0004 Cross-Shop Protection Tests
# ---------------------------------------------------------------------------

async def test_fn_mutate_product_stock_rejects_mismatched_session_shop():
    """Calling fn_mutate_product_stock with p_shop_id != app.current_shop_id must fail with 42501."""
    engine = create_async_engine(settings.database_url)
    async with engine.connect() as conn:
        # Set session to shop 1, but call function with shop 2
        await conn.execute(text("SELECT set_config('app.current_shop_id', '1', true);"))
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(
                text("""
                    SELECT public.fn_mutate_product_stock(
                        100, 2, 10, 'COUNT_CORRECTION', 'Cross-shop spoof', NULL, 'test'
                    );
                """)
            )
        assert "Cross-shop mutation prohibited" in str(exc_info.value) or "42501" in str(exc_info.value)
    await engine.dispose()


async def test_fn_mutate_product_stock_rejects_foreign_product():
    """Calling fn_mutate_product_stock on a product belonging to another shop must fail with P0002."""
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        # Create Shop 10 and Shop 20
        await conn.execute(text("INSERT INTO shops (id, name, timezone) OVERRIDING SYSTEM VALUE VALUES (10, 'Shop 10', 'UTC'), (20, 'Shop 20', 'UTC') ON CONFLICT DO NOTHING;"))
        # Product 100 belongs to Shop 10
        await conn.execute(text("""
            INSERT INTO products (id, shop_id, name, sku, stock, min_stock, cost_price, sale_price)
            OVERRIDING SYSTEM VALUE
            VALUES (100, 10, 'Shop 10 Product', 'SKU-10', 10, 2, 5.0, 10.0)
            ON CONFLICT DO NOTHING;
        """))
    await admin_engine.dispose()

    engine = create_async_engine(settings.database_url)
    async with engine.connect() as conn:
        # Attacker authenticated in Shop 20 trying to mutate Product 100 belonging to Shop 10
        await conn.execute(text("SELECT set_config('app.current_shop_id', '20', true);"))
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(
                text("""
                    SELECT public.fn_mutate_product_stock(
                        100, 20, 5, 'COUNT_CORRECTION', 'Steal Stock', NULL, 'shop20_cashier'
                    );
                """)
            )
        assert "not found in shop" in str(exc_info.value) or "P0002" in str(exc_info.value)
    await engine.dispose()


async def test_fn_mutate_product_stock_6param_compatibility():
    """Verify 6-parameter compatibility signature works within session shop."""
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(text("INSERT INTO shops (id, name, timezone) OVERRIDING SYSTEM VALUE VALUES (10, 'Shop 10', 'UTC') ON CONFLICT DO NOTHING;"))
        await conn.execute(text("""
            INSERT INTO products (id, shop_id, name, sku, stock, min_stock, cost_price, sale_price)
            OVERRIDING SYSTEM VALUE
            VALUES (105, 10, 'Compat Prod', 'SKU-COMPAT', 10, 2, 5.0, 10.0)
            ON CONFLICT DO NOTHING;
        """))
    await admin_engine.dispose()

    engine = create_async_engine(settings.database_url)
    async with engine.connect() as conn:
        await conn.execute(text("SELECT set_config('app.current_shop_id', '10', true);"))
        result = await conn.execute(
            text("""
                SELECT public.fn_mutate_product_stock(
                    105, 15, 'COUNT_CORRECTION', 'Correction by test', NULL, 'test_actor'
                );
            """)
        )
        assert result.scalar() == 15
    await engine.dispose()


# ---------------------------------------------------------------------------
# 2. Database-Level Composite FK Enforcement Tests
# ---------------------------------------------------------------------------

async def test_composite_fk_rejects_cross_shop_category():
    """A product cannot reference a category belonging to a different shop."""
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(text("INSERT INTO shops (id, name, timezone) OVERRIDING SYSTEM VALUE VALUES (10, 'Shop 10', 'UTC'), (20, 'Shop 20', 'UTC') ON CONFLICT DO NOTHING;"))
        # Category in Shop 10
        await conn.execute(text("INSERT INTO categories (id, shop_id, name) OVERRIDING SYSTEM VALUE VALUES (101, 10, 'Shop 10 Category') ON CONFLICT DO NOTHING;"))

        # Attempt to insert product in Shop 20 referencing Shop 10's category
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(text("""
                INSERT INTO products (shop_id, name, sku, category_id, stock, min_stock, cost_price, sale_price)
                VALUES (20, 'Cross Category Prod', 'SKU-CROSS-CAT', 101, 5, 1, 10.0, 20.0);
            """))
        assert "fk_products_category_shop" in str(exc_info.value) or "23503" in str(exc_info.value)
    await admin_engine.dispose()


async def test_composite_fk_rejects_cross_shop_sale_items():
    """A sale_item cannot reference a sale or product from another shop."""
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(text("INSERT INTO shops (id, name, timezone) OVERRIDING SYSTEM VALUE VALUES (10, 'Shop 10', 'UTC'), (20, 'Shop 20', 'UTC') ON CONFLICT DO NOTHING;"))
        await conn.execute(text("INSERT INTO products (id, shop_id, name, sku, stock, min_stock, cost_price, sale_price) OVERRIDING SYSTEM VALUE VALUES (100, 10, 'Shop 10 Prod', 'SKU-100', 10, 1, 5.0, 10.0) ON CONFLICT DO NOTHING;"))
        await conn.execute(text("INSERT INTO products (id, shop_id, name, sku, stock, min_stock, cost_price, sale_price) OVERRIDING SYSTEM VALUE VALUES (200, 20, 'Shop 20 Prod', 'SKU-200', 10, 1, 5.0, 10.0) ON CONFLICT DO NOTHING;"))

        # Sale in Shop 10
        await conn.execute(text("""
            INSERT INTO sales (id, shop_id, sale_number, total_amount, items_count, total_cost, gross_profit, has_unknown_costs, payment_method, status, idempotency_key, payload_hash)
            OVERRIDING SYSTEM VALUE
            VALUES (1001, 10, 'SALE-10-001', 10.0, 1, 5.0, 5.0, FALSE, 'cash', 'completed', 'key-10-001', 'hash-10-001')
            ON CONFLICT DO NOTHING;
        """))

        # 1. Attempt sale_item in Shop 20 with sale_id from Shop 10 -> rejected
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(text("""
                INSERT INTO sale_items (shop_id, sale_id, product_id, item_name, quantity, unit_sale_price_snapshot, unit_cost_price_snapshot, line_total, line_cost, line_gross_profit)
                VALUES (20, 1001, 200, 'Cross Sale Item', 1, 10.0, 5.0, 10.0, 5.0, 5.0);
            """))
        assert "fk_sale_items_sale_shop" in str(exc_info.value) or "23503" in str(exc_info.value)

        # 2. Attempt sale_item in Shop 10 with product_id from Shop 20 -> rejected
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(text("""
                INSERT INTO sale_items (shop_id, sale_id, product_id, item_name, quantity, unit_sale_price_snapshot, unit_cost_price_snapshot, line_total, line_cost, line_gross_profit)
                VALUES (10, 1001, 200, 'Cross Product Item', 1, 10.0, 5.0, 10.0, 5.0, 5.0);
            """))
        assert "fk_sale_items_product_shop" in str(exc_info.value) or "23503" in str(exc_info.value)
    await admin_engine.dispose()


async def test_composite_fk_rejects_cross_shop_stock_movements():
    """A stock_movement cannot reference a product from another shop."""
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(text("INSERT INTO shops (id, name, timezone) OVERRIDING SYSTEM VALUE VALUES (10, 'Shop 10', 'UTC'), (20, 'Shop 20', 'UTC') ON CONFLICT DO NOTHING;"))
        await conn.execute(text("INSERT INTO products (id, shop_id, name, sku, stock, min_stock, cost_price, sale_price) OVERRIDING SYSTEM VALUE VALUES (100, 10, 'Shop 10 Prod', 'SKU-100', 10, 1, 5.0, 10.0) ON CONFLICT DO NOTHING;"))

        # Attempt stock_movement in Shop 20 for product in Shop 10
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(text("""
                INSERT INTO stock_movements (shop_id, product_id, product_name_snapshot, movement_type, quantity_delta, previous_stock, new_stock, reason)
                VALUES (20, 100, 'Shop 10 Prod', 'INITIAL_STOCK', 10, 0, 10, 'Cross shop movement');
            """))
        assert "fk_stock_movements_product_shop" in str(exc_info.value) or "23503" in str(exc_info.value)
    await admin_engine.dispose()


# ---------------------------------------------------------------------------
# 3. Authentication Inactive Shop Defense
# ---------------------------------------------------------------------------

async def test_inactive_shop_token_rejected_401():
    """An active cashier whose shop is deactivated must be rejected with 401."""
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        # Create an inactive shop and associated cashier
        await conn.execute(text("INSERT INTO shops (id, name, timezone, is_active) OVERRIDING SYSTEM VALUE VALUES (99, 'Deactivated Shop', 'UTC', FALSE) ON CONFLICT (id) DO UPDATE SET is_active = FALSE;"))
        await conn.execute(text("""
            INSERT INTO cashiers (id, shop_id, username, password_hash, is_active)
            OVERRIDING SYSTEM VALUE
            VALUES (99, 99, 'inactive_shop_user', '$2b$12$e80yqR3D3uP5N9vN1/2PCOk3rZcW.mY5pLqZ5dE0z3a7bC8dE9f0G', TRUE)
            ON CONFLICT (id) DO UPDATE SET shop_id = 99, is_active = TRUE;
        """))
    await admin_engine.dispose()

    token, _ = create_access_token(data={"sub": str(99), "username": "inactive_shop_user", "shop_id": 99})

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/products", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 401
        assert "inactive" in res.json().get("detail", "").lower() or "shop" in res.json().get("detail", "").lower()


# ---------------------------------------------------------------------------
# 4. Logo Retrieval and Security Tests
# ---------------------------------------------------------------------------

async def test_logo_retrieval_and_path_traversal_defense():
    """Test logo upload, valid retrieval, path traversal blocking, and missing file 404."""
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Register and login User A
        r1 = await client.post("/api/v1/auth/register", json={"username": "logouser_a", "password": "Password123!", "name": "Shop A User"})
        assert r1.status_code == 201

        login_a = await client.post("/api/v1/auth/login", json={"username": "logouser_a", "password": "Password123!"})
        assert login_a.status_code == 200
        token_a = login_a.json()["access_token"]

        # 2. Register and login User B
        r2 = await client.post("/api/v1/auth/register", json={"username": "logouser_b", "password": "Password123!", "name": "Shop B User"})
        assert r2.status_code == 201

        login_b = await client.post("/api/v1/auth/login", json={"username": "logouser_b", "password": "Password123!"})
        assert login_b.status_code == 200
        token_b = login_b.json()["access_token"]

        # 3. Create a valid 100x100 PNG image in memory
        img_byte_arr = io.BytesIO()
        Image.new("RGB", (100, 100), color="blue").save(img_byte_arr, format="PNG")
        png_bytes = img_byte_arr.getvalue()

        # 4. Upload logo for Shop A
        upload_res = await client.post(
            "/api/v1/settings/logo",
            headers={"Authorization": f"Bearer {token_a}"},
            files={"logo": ("logo.png", png_bytes, "image/png")},
        )
        assert upload_res.status_code == 200
        logo_url = upload_res.json()["logo_url"]
        assert logo_url.startswith("/uploads/")

        # 5. Public /uploads/{filename} endpoint serves the image
        img_res = await client.get(logo_url)
        assert img_res.status_code == 200
        assert img_res.headers["content-type"] == "image/png"
        assert img_res.content == png_bytes

        # 6. Path traversal attempts are rejected with 404
        bad_paths = [
            "/uploads/../app/main.py",
            "/uploads/%2e%2e/app/main.py",
            "/uploads/nonexistent.png",
            "/uploads/not-a-uuid.jpg",
            "/uploads/00000000000000000000000000000000.png",  # valid format, but does not exist
        ]
        for path in bad_paths:
            res = await client.get(path)
            assert res.status_code == 404

        # 7. Authenticated GET /api/v1/settings/logo for Shop A
        logo_endpoint_res = await client.get("/api/v1/settings/logo", headers={"Authorization": f"Bearer {token_a}"})
        assert logo_endpoint_res.status_code == 200
        assert logo_endpoint_res.headers["content-type"] == "image/png"
        assert logo_endpoint_res.content == png_bytes

        # 8. Authenticated GET /api/v1/settings/logo for Shop B (has no logo) returns 404
        logo_b_res = await client.get("/api/v1/settings/logo", headers={"Authorization": f"Bearer {token_b}"})
        assert logo_b_res.status_code == 404
        assert "no logo configured" in logo_b_res.json().get("detail", "").lower()
