"""Integration tests for stock movements audit ledger (M3 remediation)."""

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.main import app

pytestmark = pytest.mark.asyncio


async def test_product_creation_with_nonzero_stock_creates_initial_stock_movement():
    """Verify that creating product with stock > 0 atomically inserts an INITIAL_STOCK movement row."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "Movement Test Cat 1"})
        cat_id = c_res.json()["id"]
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Initial Stock Widget",
                "sku": "WIDGET-INIT-01",
                "category_id": cat_id,
                "cost_price": "10.00",
                "sale_price": "20.00",
                "stock": 25,
                "min_stock": 5,
            },
        )
        assert res.status_code == 201
        product_id = res.json()["id"]

        # Verify stock_movements in database
        admin_engine = create_async_engine(settings.database_admin_url)
        async with admin_engine.connect() as conn:
            stmt = text(
                "SELECT product_id, product_name_snapshot, sku_snapshot, movement_type, "
                "quantity_delta, previous_stock, new_stock, reason "
                "FROM stock_movements WHERE product_id = :pid"
            )
            result = await conn.execute(stmt, {"pid": product_id})
            rows = result.fetchall()
            assert len(rows) == 1
            row = rows[0]
            assert row[0] == product_id
            assert row[1] == "Test Initial Stock Widget"
            assert row[2] == "WIDGET-INIT-01"
            assert row[3] == "INITIAL_STOCK"
            assert row[4] == 25
            assert row[5] == 0
            assert row[6] == 25
            assert "Initial inventory" in row[7]
        await admin_engine.dispose()


async def test_product_creation_with_zero_stock_creates_no_movement():
    """Verify that creating product with stock == 0 creates zero movement records."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "Movement Test Cat 2"})
        cat_id = c_res.json()["id"]
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Zero Stock Widget",
                "sku": "WIDGET-ZERO-01",
                "category_id": cat_id,
                "cost_price": "10.00",
                "sale_price": "20.00",
                "stock": 0,
            },
        )
        assert res.status_code == 201
        product_id = res.json()["id"]

        admin_engine = create_async_engine(settings.database_admin_url)
        async with admin_engine.connect() as conn:
            stmt = text("SELECT COUNT(*) FROM stock_movements WHERE product_id = :pid")
            count = await conn.scalar(stmt, {"pid": product_id})
            assert count == 0
        await admin_engine.dispose()


async def test_stock_movement_ledger_immutability_trigger():
    """Verify SEC-01: trg_stock_movements_immutable blocks all UPDATE and DELETE on stock_movements."""
    admin_engine = create_async_engine(settings.database_admin_url)
    async with admin_engine.connect() as conn:
        # Create a test product directly for movement testing
        p_id = await conn.scalar(
            text(
                "INSERT INTO products (shop_id, name, sku, cost_price, sale_price, stock, min_stock, is_active, version) "
                "VALUES (1, 'Immutability Product', 'IMMUT-01', 5, 10, 10, 2, TRUE, 1) RETURNING id"
            )
        )
        # Insert a valid initial movement
        m_id = await conn.scalar(
            text(
                "INSERT INTO stock_movements (shop_id, product_id, product_name_snapshot, sku_snapshot, movement_type, "
                "quantity_delta, previous_stock, new_stock, reason) "
                "VALUES (1, :pid, 'Immutability Product', 'IMMUT-01', 'INITIAL_STOCK', 10, 0, 10, 'Initial setup') RETURNING id"
            ),
            {"pid": p_id},
        )
        await conn.commit()

        # Attempt UPDATE -> must be rejected by trigger
        with pytest.raises(DBAPIError) as exc_up:
            await conn.execute(
                text("UPDATE stock_movements SET quantity_delta = 99 WHERE id = :mid"),
                {"mid": m_id},
            )
        assert "Stock movement records are strictly immutable" in str(exc_up.value)
        await conn.rollback()

        # Attempt DELETE -> must be rejected by trigger
        with pytest.raises(DBAPIError) as exc_del:
            await conn.execute(
                text("DELETE FROM stock_movements WHERE id = :mid"),
                {"mid": m_id},
            )
        assert "Stock movement records are strictly immutable" in str(exc_del.value)
        await conn.rollback()

    await admin_engine.dispose()


async def test_lumapos_app_privilege_boundaries_on_stock_movements():
    """Verify runtime role lumapos_app cannot UPDATE or DELETE stock_movements."""
    app_engine = create_async_engine(settings.database_url)
    async with app_engine.connect() as conn:
        # Attempt update as lumapos_app
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(text("UPDATE stock_movements SET reason = 'hacked' WHERE id = 1"))
        assert "permission denied" in str(exc_info.value).lower()
        await conn.rollback()

        # Attempt delete as lumapos_app
        with pytest.raises(DBAPIError) as exc_del:
            await conn.execute(text("DELETE FROM stock_movements WHERE id = 1"))
        assert "permission denied" in str(exc_del.value).lower()
        await conn.rollback()

    await app_engine.dispose()
