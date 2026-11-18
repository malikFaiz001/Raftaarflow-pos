"""Comprehensive automated tests for ADR-0004 Option B stock mutation enforcement.

Covers:
1. Successful positive stock adjustment via trusted function.
2. Successful negative stock adjustment via trusted function.
3. Correct previous and resulting stock values.
4. Correct ledger quantity and movement metadata.
5. Insufficient-stock rejection (negative stock check).
6. Missing-product rejection (P0002).
7. Invalid quantity or movement metadata rejection.
8. Atomic rollback if ledger insertion fails / transaction fails.
9. Runtime role (lumapos_app) CANNOT directly UPDATE products.stock.
10. Runtime role (lumapos_app) CANNOT directly INSERT into stock_movements.
11. Runtime role (lumapos_app) CANNOT UPDATE or DELETE stock movements (trg_stock_movements_immutable).
12. Runtime role (lumapos_app) CAN execute the approved function.
13. Function execution does not grant unintended permissions (cannot drop tables, bypass security).
14. Concurrent stock mutations do not lose updates (SELECT FOR UPDATE serializes changes).
15. Product creation with positive initial stock records exactly one valid initial movement.
16. Product creation with zero stock does not create an unnecessary movement.
17. Product creation rolls back if initial stock recording fails.
18. Existing product version concurrency tests still pass and function increments version.
"""

import asyncio
from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.main import app

pytestmark = pytest.mark.asyncio


# ---------------------------------------------------------------------------
# Helper to create product for tests
# ---------------------------------------------------------------------------

async def _create_test_product(client: AsyncClient, name: str, sku: str, stock: int = 0) -> dict:
    cat_res = await client.get("/api/v1/categories")
    categories = cat_res.json() if cat_res.status_code == 200 else []
    if categories:
        cat_id = categories[0]["id"]
    else:
        new_cat = await client.post("/api/v1/categories", json={"name": "SecDef Category"})
        cat_id = new_cat.json()["id"]

    res = await client.post(
        "/api/v1/products",
        json={
            "name": name,
            "sku": sku,
            "category_id": cat_id,
            "cost_price": "10.00",
            "sale_price": "25.00",
            "stock": stock,
            "min_stock": 5,
        },
    )
    assert res.status_code == 201, f"Failed to create test product: {res.text}"
    return res.json()


# ---------------------------------------------------------------------------
# Tests 1-4: Basic Positive/Negative Mutation and Ledger Verification
# ---------------------------------------------------------------------------

async def test_01_successful_positive_stock_adjustment():
    """1. Successful positive stock adjustment via approved function."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Pos Adjust Item", "SKU-POS-01", stock=10)
        p_id = prod["id"]

        # Call trusted function as lumapos_app
        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            new_stock = await conn.scalar(
                text("SELECT public.fn_mutate_product_stock(:pid, 25, 'RECEIVING_STOCK', 'Received shipment', 'PO-100', 'wh_staff')"),
                {"pid": p_id},
            )
            await conn.commit()
            assert new_stock == 25

            # Verify product table
            res = await conn.execute(text("SELECT stock, version FROM products WHERE id = :pid"), {"pid": p_id})
            row = res.fetchone()
            assert row[0] == 25
            assert row[1] == prod["version"] + 1

        await app_engine.dispose()


async def test_02_successful_negative_stock_adjustment():
    """2. Successful negative stock adjustment via approved function."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Neg Adjust Item", "SKU-NEG-01", stock=20)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            new_stock = await conn.scalar(
                text("SELECT public.fn_mutate_product_stock(:pid, 15, 'DAMAGE_OR_LOSS', 'Broken in transit', 'DMG-01', 'inspector')"),
                {"pid": p_id},
            )
            await conn.commit()
            assert new_stock == 15

            res = await conn.execute(text("SELECT stock, version FROM products WHERE id = :pid"), {"pid": p_id})
            row = res.fetchone()
            assert row[0] == 15

        await app_engine.dispose()


async def test_03_and_04_correct_previous_new_stock_and_ledger_metadata():
    """3 & 4. Correct previous and resulting stock values and ledger metadata."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Ledger Meta Item", "SKU-LMETA-01", stock=5)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            await conn.execute(
                text("SELECT public.fn_mutate_product_stock(:pid, 12, 'COUNT_CORRECTION', 'Inventory audit reconciliation', 'AUD-401', 'auditor_1')"),
                {"pid": p_id},
            )
            await conn.commit()

            # Verify stock_movements ledger
            res = await conn.execute(
                text("""
                    SELECT product_id, product_name_snapshot, sku_snapshot, movement_type,
                           quantity_delta, previous_stock, new_stock, reason, reference_id, actor_reference
                    FROM stock_movements
                    WHERE product_id = :pid AND movement_type = 'COUNT_CORRECTION'
                """),
                {"pid": p_id},
            )
            row = res.fetchone()
            assert row is not None
            assert row[0] == p_id
            assert row[1] == "Ledger Meta Item"
            assert row[2] == "SKU-LMETA-01"
            assert row[3] == "COUNT_CORRECTION"
            assert row[4] == 7  # delta: 12 - 5 = 7
            assert row[5] == 5  # previous_stock
            assert row[6] == 12  # new_stock
            assert row[7] == "Inventory audit reconciliation"
            assert row[8] == "AUD-401"
            assert row[9] == "auditor_1"

        await app_engine.dispose()


# ---------------------------------------------------------------------------
# Tests 5-7: Validation & Rejection
# ---------------------------------------------------------------------------

async def test_05_insufficient_stock_rejection():
    """5. Insufficient-stock rejection (stock < 0 blocked)."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Low Stock Item", "SKU-LOW-01", stock=3)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            with pytest.raises(DBAPIError) as exc_info:
                await conn.execute(
                    text("SELECT public.fn_mutate_product_stock(:pid, -1, 'SALE_DEDUCTION', 'Overselling attempt')"),
                    {"pid": p_id},
                )
            assert "cannot be negative" in str(exc_info.value).lower() or "22003" in str(exc_info.value)
            await conn.rollback()

        await app_engine.dispose()


async def test_06_missing_product_rejection():
    """6. Missing-product rejection (P0002)."""
    app_engine = create_async_engine(settings.database_url)
    async with app_engine.connect() as conn:
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(
                text("SELECT public.fn_mutate_product_stock(999999, 10, 'COUNT_CORRECTION', 'Nonexistent product')")
            )
        assert "not found" in str(exc_info.value).lower() or "P0002" in str(exc_info.value)
        await conn.rollback()
    await app_engine.dispose()


async def test_07_invalid_quantity_or_movement_metadata_rejection():
    """7. Invalid quantity or movement metadata rejection."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Invalid Meta Item", "SKU-INVM-01", stock=10)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            # Empty reason
            with pytest.raises(DBAPIError) as exc_reason:
                await conn.execute(
                    text("SELECT public.fn_mutate_product_stock(:pid, 15, 'COUNT_CORRECTION', '   ')"),
                    {"pid": p_id},
                )
            assert "reason cannot be empty" in str(exc_reason.value).lower()
            await conn.rollback()

            # Empty movement type
            with pytest.raises(DBAPIError) as exc_type:
                await conn.execute(
                    text("SELECT public.fn_mutate_product_stock(:pid, 15, '', 'Valid reason')"),
                    {"pid": p_id},
                )
            assert "type cannot be empty" in str(exc_type.value).lower()
            await conn.rollback()

            # Invalid direction: RECEIVING_STOCK with negative delta
            with pytest.raises(DBAPIError) as exc_dir:
                await conn.execute(
                    text("SELECT public.fn_mutate_product_stock(:pid, 5, 'RECEIVING_STOCK', 'Decreasing stock with receiving')"),
                    {"pid": p_id},
                )
            assert "invalid stock movement type" in str(exc_dir.value).lower()
            await conn.rollback()

        await app_engine.dispose()


# ---------------------------------------------------------------------------
# Test 8: Atomic Rollback
# ---------------------------------------------------------------------------

async def test_08_atomic_rollback_if_operation_aborts():
    """8. Atomic rollback if transaction aborts."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Rollback Item", "SKU-RB-01", stock=10)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            try:
                # Begin a transaction block
                async with conn.begin():
                    # Mutate stock to 20
                    await conn.execute(
                        text("SELECT public.fn_mutate_product_stock(:pid, 20, 'COUNT_CORRECTION', 'Correction step 1')"),
                        {"pid": p_id},
                    )
                    # Trigger an intentional error to force transaction abort
                    await conn.execute(text("SELECT 1 / 0"))
            except DBAPIError:
                pass  # Transaction was rolled back

            # Verify stock remained at 10 and no movement record was persisted
            res = await conn.execute(text("SELECT stock FROM products WHERE id = :pid"), {"pid": p_id})
            assert res.scalar_one() == 10

            mov_count = await conn.scalar(
                text("SELECT count(*) FROM stock_movements WHERE product_id = :pid AND reason = 'Correction step 1'"),
                {"pid": p_id},
            )
            assert mov_count == 0

        await app_engine.dispose()


# ---------------------------------------------------------------------------
# Tests 9-13: Security & Permission Boundary Verification (Real lumapos_app)
# ---------------------------------------------------------------------------

async def test_09_runtime_role_cannot_directly_update_products_stock():
    """9. Runtime role (lumapos_app) CANNOT directly UPDATE products.stock."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Sec Bypass Test", "SKU-SEC-01", stock=10)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            # Direct UPDATE on stock column must be rejected with permission denied!
            with pytest.raises(DBAPIError) as exc_info:
                await conn.execute(
                    text("UPDATE products SET stock = 999 WHERE id = :pid"),
                    {"pid": p_id},
                )
            err_msg = str(exc_info.value).lower()
            assert "permission denied" in err_msg
            assert "stock" in err_msg or "products" in err_msg
            await conn.rollback()

            # But direct UPDATE on name or sale_price must succeed!
            await conn.execute(
                text("UPDATE products SET name = 'Sec Bypass Renamed' WHERE id = :pid"),
                {"pid": p_id},
            )
            await conn.commit()

            res = await conn.scalar(text("SELECT name FROM products WHERE id = :pid"), {"pid": p_id})
            assert res == "Sec Bypass Renamed"

        await app_engine.dispose()


async def test_10_runtime_role_cannot_directly_insert_into_stock_movements():
    """10. Runtime role (lumapos_app) CANNOT directly INSERT into stock_movements."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Sec Fake Mov Item", "SKU-FAKEMOV-01", stock=10)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            with pytest.raises(DBAPIError) as exc_info:
                await conn.execute(
                    text("""
                        INSERT INTO stock_movements (
                            product_id, product_name_snapshot, sku_snapshot,
                            movement_type, quantity_delta, previous_stock, new_stock, reason
                        ) VALUES (
                            :pid, 'Fake', 'SKU-FAKEMOV-01',
                            'COUNT_CORRECTION', 10, 10, 20, 'Fabricated audit entry'
                        )
                    """),
                    {"pid": p_id},
                )
            assert "permission denied" in str(exc_info.value).lower()
            await conn.rollback()

        await app_engine.dispose()


async def test_11_runtime_role_cannot_update_or_delete_stock_movements():
    """11. Runtime role (lumapos_app) CANNOT UPDATE or DELETE stock movements."""
    app_engine = create_async_engine(settings.database_url)
    async with app_engine.connect() as conn:
        with pytest.raises(DBAPIError) as exc_up:
            await conn.execute(text("UPDATE stock_movements SET reason = 'tampered' WHERE id = 1"))
        assert "permission denied" in str(exc_up.value).lower()
        await conn.rollback()

        with pytest.raises(DBAPIError) as exc_del:
            await conn.execute(text("DELETE FROM stock_movements WHERE id = 1"))
        assert "permission denied" in str(exc_del.value).lower()
        await conn.rollback()

    await app_engine.dispose()


async def test_12_runtime_role_can_execute_approved_function():
    """12. Runtime role (lumapos_app) CAN execute the approved function."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Exec Role Test", "SKU-EXEC-01", stock=0)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            new_stock = await conn.scalar(
                text("SELECT public.fn_mutate_product_stock(:pid, 50, 'INITIAL_STOCK', 'Permitted execution')"),
                {"pid": p_id},
            )
            await conn.commit()
            assert new_stock == 50

        await app_engine.dispose()


async def test_13_function_execution_does_not_grant_unintended_permissions():
    """13. Function execution does not grant unintended permissions."""
    app_engine = create_async_engine(settings.database_url)
    async with app_engine.connect() as conn:
        # Cannot DROP or ALTER the function as lumapos_app
        with pytest.raises(DBAPIError) as exc_drop:
            await conn.execute(text("DROP FUNCTION public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR)"))
        assert "must be owner" in str(exc_drop.value).lower() or "permission denied" in str(exc_drop.value).lower()
        await conn.rollback()

        # Cannot TRUNCATE products or stock_movements
        with pytest.raises(DBAPIError) as exc_trunc:
            await conn.execute(text("TRUNCATE TABLE stock_movements"))
        assert "permission denied" in str(exc_trunc.value).lower()
        await conn.rollback()

    await app_engine.dispose()


# ---------------------------------------------------------------------------
# Test 14: Concurrency & Lock Serialization
# ---------------------------------------------------------------------------

async def test_14_concurrent_stock_mutations_serialize_correctly():
    """14. Concurrent stock mutations do not lose updates."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prod = await _create_test_product(client, "Concurrent Stock Item", "SKU-CONC-01", stock=0)
        p_id = prod["id"]

        app_engine = create_async_engine(settings.database_url)

        # 5 concurrent adjustments of +10, +15, +20, +25, +30 sequentially via function
        # Since SELECT FOR UPDATE serializes them, each must read the latest stock.
        async def mutate_by_delta(delta: int, idx: int):
            async with app_engine.connect() as conn:
                async with conn.begin():
                    # Read current stock with lock
                    curr = await conn.scalar(text("SELECT stock FROM products WHERE id = :pid FOR UPDATE"), {"pid": p_id})
                    await conn.scalar(
                        text("SELECT public.fn_mutate_product_stock(:pid, :new_stock, 'RECEIVING_STOCK', :reason)"),
                        {"pid": p_id, "new_stock": curr + delta, "reason": f"Concurrent step {idx}"},
                    )

        deltas = [10, 20, 30, 40]
        await asyncio.gather(*(mutate_by_delta(d, i) for i, d in enumerate(deltas)))

        async with app_engine.connect() as conn:
            final_stock = await conn.scalar(text("SELECT stock FROM products WHERE id = :pid"), {"pid": p_id})
            assert final_stock == sum(deltas)

            # Check that 4 movements were recorded
            mov_count = await conn.scalar(
                text("SELECT count(*) FROM stock_movements WHERE product_id = :pid AND movement_type = 'RECEIVING_STOCK'"),
                {"pid": p_id},
            )
            assert mov_count == 4

        await app_engine.dispose()


# ---------------------------------------------------------------------------
# Tests 15-18: Initial Stock & Version Invariants
# ---------------------------------------------------------------------------

async def test_15_product_creation_with_positive_initial_stock_records_one_movement():
    """15. Product creation with positive initial stock records exactly one valid initial movement."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "SecDef Mov Cat"})
        cat_id = c_res.json()["id"]
        res = await client.post(
            "/api/v1/products",
            json={"name": "Init One Mov Item", "sku": "SKU-INITONE-01", "category_id": cat_id, "stock": 42},
        )
        assert res.status_code == 201
        data = res.json()
        assert data["stock"] == 42
        assert data["version"] == 2  # Created at 1, incremented by fn_mutate_product_stock to 2!
        p_id = data["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            res_mov = await conn.execute(
                text("SELECT quantity_delta, previous_stock, new_stock, movement_type FROM stock_movements WHERE product_id = :pid"),
                {"pid": p_id},
            )
            rows = res_mov.fetchall()
            assert len(rows) == 1
            assert rows[0][0] == 42
            assert rows[0][1] == 0
            assert rows[0][2] == 42
            assert rows[0][3] == "INITIAL_STOCK"
        await app_engine.dispose()


async def test_16_product_creation_with_zero_stock_creates_no_movement():
    """16. Product creation with zero stock does not create an unnecessary movement."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "SecDef Zero Cat"})
        cat_id = c_res.json()["id"]
        res = await client.post(
            "/api/v1/products",
            json={"name": "Zero Mov Item", "sku": "SKU-ZEROMOV-01", "category_id": cat_id, "stock": 0},
        )
        assert res.status_code == 201
        data = res.json()
        assert data["stock"] == 0
        assert data["version"] == 1  # Unmutated initial version
        p_id = data["id"]

        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            count = await conn.scalar(
                text("SELECT count(*) FROM stock_movements WHERE product_id = :pid"),
                {"pid": p_id},
            )
            assert count == 0
        await app_engine.dispose()


async def test_17_product_creation_rolls_back_if_initial_stock_recording_fails(monkeypatch):
    """17. Product creation rolls back if initial stock recording fails."""
    from app.repositories.stock_movement_repo import StockMovementRepository

    async def fail_mutate(*args, **kwargs):
        raise RuntimeError("Simulated failure in fn_mutate_product_stock")

    monkeypatch.setattr(StockMovementRepository, "mutate_stock", fail_mutate)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "SecDef Fail Cat"})
        cat_id = c_res.json()["id"]
        with pytest.raises(RuntimeError):
            await client.post(
                "/api/v1/products",
                json={"name": "Failing Init Stock Item", "sku": "SKU-FAILINIT-01", "category_id": cat_id, "stock": 10},
            )

        # Verify product was NOT persisted (atomic transaction rollback)
        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            count = await conn.scalar(
                text("SELECT count(*) FROM products WHERE sku = 'SKU-FAILINIT-01'")
            )
            assert count == 0
        await app_engine.dispose()


async def test_18_existing_product_version_concurrency_still_passes():
    """18. Existing product version concurrency tests still pass and function increments version."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create product with stock=10 (version becomes 2)
        prod = await _create_test_product(client, "Version Integrity Item", "SKU-VERINT-01", stock=10)
        p_id = prod["id"]
        assert prod["version"] == 2

        # Update product catalog attributes expecting version=2
        res_up = await client.put(
            f"/api/v1/products/{p_id}",
            json={"name": "Version Integrity Item Renamed", "version": 2},
        )
        assert res_up.status_code == 200
        assert res_up.json()["version"] == 3

        # Mutate stock via trusted function
        app_engine = create_async_engine(settings.database_url)
        async with app_engine.connect() as conn:
            await conn.execute(
                text("SELECT public.fn_mutate_product_stock(:pid, 15, 'RECEIVING_STOCK', 'Restock increment')"),
                {"pid": p_id},
            )
            await conn.commit()
            curr_ver = await conn.scalar(text("SELECT version FROM products WHERE id = :pid"), {"pid": p_id})
            assert curr_ver == 4

        await app_engine.dispose()

        # Attempt catalog update with stale version 3 -> MUST return 409 Conflict
        res_conflict = await client.put(
            f"/api/v1/products/{p_id}",
            json={"name": "Stale Conflict", "version": 3},
        )
        assert res_conflict.status_code == 409
        assert "version conflict" in res_conflict.json()["detail"].lower()

        # Update with current version 4 -> MUST succeed and become version 5
        res_ok = await client.put(
            f"/api/v1/products/{p_id}",
            json={"name": "Version 5 Success", "version": 4},
        )
        assert res_ok.status_code == 200
        assert res_ok.json()["version"] == 5
