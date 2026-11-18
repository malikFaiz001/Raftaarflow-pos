"""Test migration upgrade and data backfill on an isolated database populated with legacy data at revision 6f8a9b0c1d2e."""

import asyncio
from pathlib import Path
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from alembic.config import Config
from alembic import command

from app.core.config import settings

pytestmark = pytest.mark.asyncio

BACKFILL_DB_NAME = "lumapos_backfill_test_db"
backend_dir = Path(__file__).resolve().parent.parent


async def test_migration_backfill_from_legacy_revision():
    """Verify that a legacy database at revision 6f8a9b0c1d2e with populated rows

    upgrades cleanly through 7a8b9c0d1e2f and 8c1d2e3f4a5b, correctly partitioning
    and preserving legacy data integrity.
    """
    postgres_admin_url = settings.database_admin_url.rsplit("/", 1)[0] + "/postgres"
    backfill_admin_url = settings.database_admin_url.rsplit("/", 1)[0] + f"/{BACKFILL_DB_NAME}"

    # 1. Create fresh database for backfill testing
    engine = create_async_engine(postgres_admin_url, isolation_level="AUTOCOMMIT")
    async with engine.connect() as conn:
        await conn.execute(text(f"DROP DATABASE IF EXISTS {BACKFILL_DB_NAME} WITH (FORCE)"))
        await conn.execute(text(f"CREATE DATABASE {BACKFILL_DB_NAME} OWNER lumapos_admin"))
        await conn.execute(text(f"GRANT CONNECT ON DATABASE {BACKFILL_DB_NAME} TO lumapos_app"))
    await engine.dispose()

    orig_admin_url = settings.database_admin_url
    try:
        # Point settings.database_admin_url so alembic/env.py connects to backfill DB
        settings.database_admin_url = backfill_admin_url

        # 2. Configure Alembic to point to backfill test DB and upgrade to 6f8a9b0c1d2e
        alembic_cfg = Config(str(backend_dir / "alembic.ini"))
        alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        alembic_cfg.set_main_option("sqlalchemy.url", backfill_admin_url.replace("+asyncpg", ""))

        # Run Alembic upgrade up to pre-multitenancy revision in a separate thread
        await asyncio.to_thread(command.upgrade, alembic_cfg, "6f8a9b0c1d2e")

        # 3. Populate realistic legacy data matching live lumapos DB
        admin_engine = create_async_engine(backfill_admin_url, isolation_level="AUTOCOMMIT")
        async with admin_engine.connect() as conn:
            # Grant usage to lumapos_app
            await conn.execute(text("GRANT ALL ON SCHEMA public TO lumapos_admin"))
            await conn.execute(text("GRANT USAGE ON SCHEMA public TO lumapos_app"))
            await conn.execute(text("GRANT ALL ON ALL TABLES IN SCHEMA public TO lumapos_admin"))
            await conn.execute(text("GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO lumapos_admin"))

            # Populate legacy shop_settings
            await conn.execute(text("""
                INSERT INTO shop_settings (id, shop_name, phone_number, shop_address, tax_info, timezone)
                OVERRIDING SYSTEM VALUE
                VALUES (1, 'Legacy Lumapos Mart', '+923001234567', '42 Main Boulevard', 'NTN-9876543', 'Asia/Karachi')
                ON CONFLICT (id) DO UPDATE SET
                    shop_name = EXCLUDED.shop_name,
                    phone_number = EXCLUDED.phone_number,
                    shop_address = EXCLUDED.shop_address,
                    tax_info = EXCLUDED.tax_info,
                    timezone = EXCLUDED.timezone;
            """))

            # Populate 2 legacy cashiers
            await conn.execute(text("""
                INSERT INTO cashiers (id, username, password_hash, name, is_active)
                OVERRIDING SYSTEM VALUE
                VALUES
                    (1, 'cashier_1', '$2b$12$e80yqR3D3uP5N9vN1/2PCOk3rZcW.mY5pLqZ5dE0z3a7bC8dE9f0G', 'First Cashier', TRUE),
                    (2, 'cashier_2', '$2b$12$e80yqR3D3uP5N9vN1/2PCOk3rZcW.mY5pLqZ5dE0z3a7bC8dE9f0G', 'Second Cashier', TRUE);
            """))

            # Populate legacy category
            await conn.execute(text("""
                INSERT INTO categories (id, name, is_active)
                OVERRIDING SYSTEM VALUE
                VALUES (35, 'Beverages', TRUE);
            """))

            # Populate legacy products
            await conn.execute(text("""
                INSERT INTO products (id, name, sku, category_id, cost_price, sale_price, stock, min_stock, is_active)
                OVERRIDING SYSTEM VALUE
                VALUES
                    (29, 'Pepsi 500ml', 'PEP-500', 35, 50.00, 70.00, 20, 5, TRUE),
                    (30, 'Coke 500ml', 'COK-500', 35, 50.00, 70.00, 15, 5, TRUE);
            """))

            # Populate legacy sale
            await conn.execute(text("""
                INSERT INTO sales (
                    id, sale_number, total_amount, items_count, total_cost, gross_profit,
                    has_unknown_costs, payment_method, status, idempotency_key, payload_hash,
                    cashier_id, cashier_reference
                )
                OVERRIDING SYSTEM VALUE
                VALUES (
                    1, 'SALE-20261117-000001', 140.00, 2, 100.00, 40.00,
                    FALSE, 'cash', 'completed', 'bbc7a52f-d0ae-45c2-9185-150d6ebf013c',
                    '26b69eb067a9a6c62bf90492c4afb70c906c95ff167afe6fdc7ec30d120e8e5a',
                    1, 'cashier:cashier_1'
                );
            """))

            # Populate legacy sale_items
            await conn.execute(text("""
                INSERT INTO sale_items (
                    id, sale_id, product_id, item_name, sku_snapshot, category_name_snapshot,
                    quantity, unit_sale_price_snapshot, unit_cost_price_snapshot, cost_unknown,
                    line_total, line_cost, line_gross_profit, is_custom
                )
                OVERRIDING SYSTEM VALUE
                VALUES
                    (1, 1, 29, 'Pepsi 500ml', 'PEP-500', 'Beverages', 1, 70.00, 50.00, FALSE, 70.00, 50.00, 20.00, FALSE),
                    (2, 1, 30, 'Coke 500ml', 'COK-500', 'Beverages', 1, 70.00, 50.00, FALSE, 70.00, 50.00, 20.00, FALSE);
            """))

            # Populate legacy stock_movements matching live schema and constraints
            await conn.execute(text("""
                INSERT INTO stock_movements (
                    product_id, product_name_snapshot, sku_snapshot, movement_type,
                    quantity_delta, previous_stock, new_stock, reason, reference_id, actor_reference
                )
                VALUES
                    (29, 'Pepsi 500ml', 'PEP-500', 'INITIAL_STOCK', 20, 0, 20, 'Initial inventory', '29', 'system'),
                    (30, 'Coke 500ml', 'COK-500', 'INITIAL_STOCK', 15, 0, 15, 'Initial inventory', '30', 'cashier:cashier_1');
            """))
        await admin_engine.dispose()

        # 4. Execute Alembic upgrade to HEAD (7a8b9c0d1e2f and 8c1d2e3f4a5b)
        await asyncio.to_thread(command.upgrade, alembic_cfg, "head")

        # 5. Verify the backfill and integrity post-migration
        verify_engine = create_async_engine(backfill_admin_url)
        async with verify_engine.connect() as conn:
            # Check shops count and properties
            shops = (await conn.execute(text("SELECT id, name, phone_number, shop_address, tax_info FROM shops ORDER BY id"))).fetchall()
            assert len(shops) == 2, f"Expected 2 shops, got {len(shops)}"
            shop1, shop2 = shops[0], shops[1]
            assert shop1.name == "Legacy Lumapos Mart"
            assert shop1.phone_number == "+923001234567"
            assert shop1.tax_info == "NTN-9876543"
            assert "Second Cashier's Shop" in shop2.name

            # Check cashier assignments
            cashiers = (await conn.execute(text("SELECT id, username, shop_id FROM cashiers ORDER BY id"))).fetchall()
            assert len(cashiers) == 2
            assert cashiers[0].shop_id == shop1.id
            assert cashiers[1].shop_id == shop2.id

            # Check categories assignment
            categories = (await conn.execute(text("SELECT id, name, shop_id FROM categories ORDER BY id"))).fetchall()
            assert len(categories) == 1
            assert categories[0].shop_id == shop1.id

            # Check products assignment
            products = (await conn.execute(text("SELECT id, name, shop_id FROM products ORDER BY id"))).fetchall()
            assert len(products) == 2
            assert products[0].shop_id == shop1.id
            assert products[1].shop_id == shop1.id

            # Check sales assignment
            sales = (await conn.execute(text("SELECT id, sale_number, shop_id FROM sales ORDER BY id"))).fetchall()
            assert len(sales) == 1
            assert sales[0].shop_id == shop1.id

            # Check sale_items assignment (added in 8c1d2e3f4a5b)
            sale_items = (await conn.execute(text("SELECT id, sale_id, product_id, shop_id FROM sale_items ORDER BY id"))).fetchall()
            assert len(sale_items) == 2
            assert sale_items[0].shop_id == shop1.id
            assert sale_items[1].shop_id == shop1.id

            # Check stock_movements assignment (added in 8c1d2e3f4a5b)
            movements = (await conn.execute(text("SELECT id, product_id, shop_id FROM stock_movements ORDER BY id"))).fetchall()
            assert len(movements) == 2
            assert movements[0].shop_id == shop1.id
            assert movements[1].shop_id == shop1.id

            # Verify that NOT NULL constraints are active
            null_checks = await conn.execute(text("""
                SELECT
                    (SELECT count(*) FROM cashiers WHERE shop_id IS NULL) AS cashiers_null,
                    (SELECT count(*) FROM categories WHERE shop_id IS NULL) AS categories_null,
                    (SELECT count(*) FROM products WHERE shop_id IS NULL) AS products_null,
                    (SELECT count(*) FROM sales WHERE shop_id IS NULL) AS sales_null,
                    (SELECT count(*) FROM sale_items WHERE shop_id IS NULL) AS sale_items_null,
                    (SELECT count(*) FROM stock_movements WHERE shop_id IS NULL) AS movements_null;
            """))
            row = null_checks.fetchone()
            assert row.cashiers_null == 0
            assert row.categories_null == 0
            assert row.products_null == 0
            assert row.sales_null == 0
            assert row.sale_items_null == 0
            assert row.movements_null == 0

        await verify_engine.dispose()

    finally:
        settings.database_admin_url = orig_admin_url
        # Cleanup: Drop the temporary database
        engine = create_async_engine(postgres_admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            try:
                await conn.execute(text(f"DROP DATABASE IF EXISTS {BACKFILL_DB_NAME} WITH (FORCE)"))
            except Exception:
                pass
        await engine.dispose()
