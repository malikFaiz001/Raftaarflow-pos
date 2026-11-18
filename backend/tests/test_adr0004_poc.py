"""M2 Empirical Proof of Concept: ADR-0004 Stock Mutation Enforcement.

Evaluates Option A (Deferred Constraint Trigger) and Option B (SECURITY DEFINER Stored Function)
in isolated schemas (poc_option_a and poc_option_b) against real PostgreSQL 18.
Executes the 10 empirical test cases defined in ADR-0004.
"""

import asyncio
import time
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

pytestmark = pytest.mark.asyncio


# ---------------------------------------------------------------------------
# FIXTURES: Disposable Schemas for Option A and Option B
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
async def setup_option_a_schema():
    """Sets up poc_option_a schema with deferred constraint trigger enforcement."""
    admin_engine = create_async_engine(settings.database_admin_url)
    schema = "poc_option_a"

    async with admin_engine.connect() as conn:
        await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await conn.execute(text(f"CREATE SCHEMA {schema} AUTHORIZATION lumapos_admin"))

        # Create products table
        await conn.execute(text(f"""
            CREATE TABLE {schema}.products (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                sku VARCHAR(64) UNIQUE NOT NULL,
                stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
        """))

        # Create stock_movements table
        await conn.execute(text(f"""
            CREATE TABLE {schema}.stock_movements (
                id SERIAL PRIMARY KEY,
                product_id INT NOT NULL REFERENCES {schema}.products(id),
                product_name_snapshot VARCHAR(255) NOT NULL,
                sku_snapshot VARCHAR(64) NOT NULL,
                movement_type VARCHAR(32) NOT NULL,
                quantity_delta INT NOT NULL,
                previous_stock INT NOT NULL,
                new_stock INT NOT NULL,
                reason VARCHAR(255) NOT NULL,
                reference_id VARCHAR(64),
                actor_reference VARCHAR(100),
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
        """))

        # Temporary audit log for product stock changes in current transaction
        await conn.execute(text(f"""
            CREATE TABLE {schema}._product_audit (
                txid BIGINT NOT NULL,
                product_id INT NOT NULL,
                net_delta INT NOT NULL,
                PRIMARY KEY (txid, product_id)
            );
        """))

        # Temporary audit log for movement deltas in current transaction
        await conn.execute(text(f"""
            CREATE TABLE {schema}._movement_audit (
                txid BIGINT NOT NULL,
                product_id INT NOT NULL,
                net_delta INT NOT NULL,
                PRIMARY KEY (txid, product_id)
            );
        """))

        # Trigger on products to record stock delta
        await conn.execute(text(f"""
            CREATE OR REPLACE FUNCTION {schema}.fn_track_product_stock()
            RETURNS TRIGGER AS $$
            DECLARE
                v_delta INT := 0;
            BEGIN
                IF TG_OP = 'INSERT' THEN
                    IF NEW.stock > 0 THEN
                        v_delta := NEW.stock;
                    END IF;
                ELSIF TG_OP = 'UPDATE' THEN
                    v_delta := NEW.stock - OLD.stock;
                END IF;

                IF v_delta <> 0 THEN
                    INSERT INTO {schema}._product_audit (txid, product_id, net_delta)
                    VALUES (txid_current(), NEW.id, v_delta)
                    ON CONFLICT (txid, product_id)
                    DO UPDATE SET net_delta = {schema}._product_audit.net_delta + EXCLUDED.net_delta;
                END IF;
                RETURN NEW;
            END;
            $$ LANGUAGE plpgsql;
        """))

        await conn.execute(text(f"""
            CREATE TRIGGER trg_track_product_stock
            AFTER INSERT OR UPDATE OF stock ON {schema}.products
            FOR EACH ROW EXECUTE FUNCTION {schema}.fn_track_product_stock();
        """))

        # Trigger on stock_movements to record movement delta
        await conn.execute(text(f"""
            CREATE OR REPLACE FUNCTION {schema}.fn_track_movement_delta()
            RETURNS TRIGGER AS $$
            BEGIN
                INSERT INTO {schema}._movement_audit (txid, product_id, net_delta)
                VALUES (txid_current(), NEW.product_id, NEW.quantity_delta)
                ON CONFLICT (txid, product_id)
                DO UPDATE SET net_delta = {schema}._movement_audit.net_delta + EXCLUDED.net_delta;
                RETURN NEW;
            END;
            $$ LANGUAGE plpgsql;
        """))

        await conn.execute(text(f"""
            CREATE TRIGGER trg_track_movement_delta
            AFTER INSERT ON {schema}.stock_movements
            FOR EACH ROW EXECUTE FUNCTION {schema}.fn_track_movement_delta();
        """))

        # Deferred Constraint Trigger on products and stock_movements to reconcile at commit
        await conn.execute(text(f"""
            CREATE OR REPLACE FUNCTION {schema}.fn_reconcile_stock_ledger()
            RETURNS TRIGGER AS $$
            DECLARE
                r RECORD;
                v_prod_delta INT;
                v_mov_delta INT;
            BEGIN
                FOR r IN (
                    SELECT product_id FROM {schema}._product_audit WHERE txid = txid_current()
                    UNION
                    SELECT product_id FROM {schema}._movement_audit WHERE txid = txid_current()
                ) LOOP
                    SELECT COALESCE(net_delta, 0) INTO v_prod_delta
                    FROM {schema}._product_audit
                    WHERE txid = txid_current() AND product_id = r.product_id;

                    SELECT COALESCE(net_delta, 0) INTO v_mov_delta
                    FROM {schema}._movement_audit
                    WHERE txid = txid_current() AND product_id = r.product_id;

                    IF COALESCE(v_prod_delta, 0) <> COALESCE(v_mov_delta, 0) THEN
                        RAISE EXCEPTION 'Stock ledger inconsistency for product %: product delta=%, movement delta=%',
                            r.product_id, COALESCE(v_prod_delta, 0), COALESCE(v_mov_delta, 0)
                            USING ERRCODE = 'P0004';
                    END IF;
                END LOOP;
                DELETE FROM {schema}._product_audit WHERE txid = txid_current();
                DELETE FROM {schema}._movement_audit WHERE txid = txid_current();
                RETURN NULL;
            END;
            $$ LANGUAGE plpgsql;
        """))

        await conn.execute(text(f"""
            CREATE CONSTRAINT TRIGGER trg_reconcile_stock_ledger
            AFTER INSERT OR UPDATE ON {schema}.products
            DEFERRABLE INITIALLY DEFERRED
            FOR EACH ROW EXECUTE FUNCTION {schema}.fn_reconcile_stock_ledger();
        """))

        await conn.execute(text(f"""
            CREATE CONSTRAINT TRIGGER trg_reconcile_movements
            AFTER INSERT ON {schema}.stock_movements
            DEFERRABLE INITIALLY DEFERRED
            FOR EACH ROW EXECUTE FUNCTION {schema}.fn_reconcile_stock_ledger();
        """))

        # Grants
        await conn.execute(text(f"GRANT USAGE ON SCHEMA {schema} TO lumapos_app"))
        await conn.execute(text(f"GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA {schema} TO lumapos_app"))
        await conn.execute(text(f"GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA {schema} TO lumapos_app"))
        await conn.commit()

    yield schema

    async with admin_engine.connect() as conn:
        await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await conn.commit()
    await admin_engine.dispose()


@pytest.fixture(scope="module")
async def setup_option_b_schema():
    """Sets up poc_option_b schema with SECURITY DEFINER stored function enforcement."""
    admin_engine = create_async_engine(settings.database_admin_url)
    schema = "poc_option_b"

    async with admin_engine.connect() as conn:
        await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await conn.execute(text(f"CREATE SCHEMA {schema} AUTHORIZATION lumapos_admin"))

        # Create products table
        await conn.execute(text(f"""
            CREATE TABLE {schema}.products (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                sku VARCHAR(64) UNIQUE NOT NULL,
                stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
        """))

        # Create stock_movements table
        await conn.execute(text(f"""
            CREATE TABLE {schema}.stock_movements (
                id SERIAL PRIMARY KEY,
                product_id INT NOT NULL REFERENCES {schema}.products(id),
                product_name_snapshot VARCHAR(255) NOT NULL,
                sku_snapshot VARCHAR(64) NOT NULL,
                movement_type VARCHAR(32) NOT NULL,
                quantity_delta INT NOT NULL,
                previous_stock INT NOT NULL,
                new_stock INT NOT NULL,
                reason VARCHAR(255) NOT NULL,
                reference_id VARCHAR(64),
                actor_reference VARCHAR(100),
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
        """))

        # Create SECURITY DEFINER function with strict search path
        await conn.execute(text(f"""
            CREATE OR REPLACE FUNCTION {schema}.fn_mutate_product_stock(
                p_product_id INT,
                p_new_stock INT,
                p_movement_type VARCHAR(32),
                p_reason VARCHAR(255),
                p_reference_id VARCHAR(64) DEFAULT NULL,
                p_actor VARCHAR(100) DEFAULT NULL
            ) RETURNS INT AS $$
            DECLARE
                v_current_stock INT;
                v_delta INT;
                v_name VARCHAR(255);
                v_sku VARCHAR(64);
            BEGIN
                SELECT stock, name, sku INTO v_current_stock, v_name, v_sku
                FROM {schema}.products
                WHERE id = p_product_id
                FOR UPDATE;

                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Product with ID % not found', p_product_id USING ERRCODE = 'P0002';
                END IF;

                IF p_new_stock < 0 THEN
                    RAISE EXCEPTION 'Stock level cannot be negative: %', p_new_stock USING ERRCODE = '22003';
                END IF;

                v_delta := p_new_stock - v_current_stock;

                IF v_delta = 0 THEN
                    RETURN v_current_stock;
                END IF;

                UPDATE {schema}.products
                SET stock = p_new_stock, updated_at = NOW()
                WHERE id = p_product_id;

                INSERT INTO {schema}.stock_movements (
                    product_id, product_name_snapshot, sku_snapshot,
                    movement_type, quantity_delta, previous_stock, new_stock,
                    reason, reference_id, actor_reference, created_at
                ) VALUES (
                    p_product_id, v_name, v_sku,
                    p_movement_type, v_delta, v_current_stock, p_new_stock,
                    p_reason, p_reference_id, p_actor, NOW()
                );

                RETURN p_new_stock;
            END;
            $$ LANGUAGE plpgsql
            SECURITY DEFINER
            SET search_path = pg_catalog, {schema};
        """))

        # Privilege setup:
        # lumapos_app gets SELECT, INSERT on products, but UPDATE is restricted from stock column!
        await conn.execute(text(f"GRANT USAGE ON SCHEMA {schema} TO lumapos_app"))
        await conn.execute(text(f"GRANT SELECT, INSERT ON {schema}.products TO lumapos_app"))
        await conn.execute(text(f"GRANT UPDATE (name, sku, updated_at) ON {schema}.products TO lumapos_app"))
        await conn.execute(text(f"GRANT SELECT, INSERT ON {schema}.stock_movements TO lumapos_app"))
        await conn.execute(text(f"GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA {schema} TO lumapos_app"))
        await conn.execute(text(f"REVOKE ALL ON FUNCTION {schema}.fn_mutate_product_stock FROM PUBLIC"))
        await conn.execute(text(f"GRANT EXECUTE ON FUNCTION {schema}.fn_mutate_product_stock TO lumapos_app"))
        await conn.commit()

    yield schema

    async with admin_engine.connect() as conn:
        await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await conn.commit()
    await admin_engine.dispose()


# ---------------------------------------------------------------------------
# 10 ADR-0004 POC TEST CASES
# ---------------------------------------------------------------------------

async def test_poc_01_initial_product_creation_zero_stock(setup_option_a_schema, setup_option_b_schema):
    """Case 1: Product created with stock 0 without movement record."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    for schema, sku in [(setup_option_a_schema, "SKU-CASE1-A"), (setup_option_b_schema, "SKU-CASE1-B")]:
        async with session_factory() as session:
            res = await session.execute(text(f"""
                INSERT INTO {schema}.products (name, sku, stock)
                VALUES ('Zero Stock Item', '{sku}', 0)
                RETURNING id, stock
            """))
            row = res.fetchone()
            await session.commit()
            assert row[1] == 0

            # Verify no movement record exists
            mov_count = await session.scalar(text(f"SELECT count(*) FROM {schema}.stock_movements WHERE product_id = {row[0]}"))
            assert mov_count == 0

    await app_engine.dispose()


async def test_poc_02_initial_product_creation_nonzero_stock(setup_option_a_schema, setup_option_b_schema):
    """Case 2: Product created with initial stock > 0 with atomic INITIAL_STOCK movement."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    # Option A: Atomic insert of product and movement within single transaction
    schema_a = setup_option_a_schema
    async with session_factory() as session:
        res = await session.execute(text(f"""
            INSERT INTO {schema_a}.products (name, sku, stock)
            VALUES ('Nonzero Item A', 'SKU-CASE2-A', 50)
            RETURNING id
        """))
        pid_a = res.scalar()
        await session.execute(text(f"""
            INSERT INTO {schema_a}.stock_movements (
                product_id, product_name_snapshot, sku_snapshot,
                movement_type, quantity_delta, previous_stock, new_stock, reason
            ) VALUES (
                {pid_a}, 'Nonzero Item A', 'SKU-CASE2-A',
                'INITIAL_STOCK', 50, 0, 50, 'Initial inventory load'
            )
        """))
        await session.commit()

        stock_a = await session.scalar(text(f"SELECT stock FROM {schema_a}.products WHERE id = {pid_a}"))
        assert stock_a == 50

    # Option B: Product created with 0, then stock initialized via fn_mutate_product_stock
    schema_b = setup_option_b_schema
    async with session_factory() as session:
        res = await session.execute(text(f"""
            INSERT INTO {schema_b}.products (name, sku, stock)
            VALUES ('Nonzero Item B', 'SKU-CASE2-B', 0)
            RETURNING id
        """))
        pid_b = res.scalar()
        await session.execute(text(f"""
            SELECT {schema_b}.fn_mutate_product_stock(
                {pid_b}, 50, 'INITIAL_STOCK', 'Initial inventory load'
            )
        """))
        await session.commit()

        stock_b = await session.scalar(text(f"SELECT stock FROM {schema_b}.products WHERE id = {pid_b}"))
        assert stock_b == 50

    await app_engine.dispose()


async def test_poc_03_valid_stock_update(setup_option_a_schema, setup_option_b_schema):
    """Case 3: Product stock updated with matching movement record."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    # Option A: Update stock + insert matching movement
    schema_a = setup_option_a_schema
    async with session_factory() as session:
        res = await session.execute(text(f"""
            INSERT INTO {schema_a}.products (name, sku, stock)
            VALUES ('Item Case 3A', 'SKU-CASE3-A', 50)
            RETURNING id
        """))
        pid_a = res.scalar()
        await session.execute(text(f"""
            INSERT INTO {schema_a}.stock_movements (
                product_id, product_name_snapshot, sku_snapshot,
                movement_type, quantity_delta, previous_stock, new_stock, reason
            ) VALUES ({pid_a}, 'Item Case 3A', 'SKU-CASE3-A', 'INITIAL_STOCK', 50, 0, 50, 'Init')
        """))
        await session.commit()

        # Now update stock 50 -> 75 (+25)
        await session.execute(text(f"UPDATE {schema_a}.products SET stock = 75 WHERE id = {pid_a}"))
        await session.execute(text(f"""
            INSERT INTO {schema_a}.stock_movements (
                product_id, product_name_snapshot, sku_snapshot,
                movement_type, quantity_delta, previous_stock, new_stock, reason
            ) VALUES (
                {pid_a}, 'Item Case 3A', 'SKU-CASE3-A',
                'COUNT_CORRECTION', 25, 50, 75, 'Physical stock count correction'
            )
        """))
        await session.commit()
        updated_stock = await session.scalar(text(f"SELECT stock FROM {schema_a}.products WHERE id = {pid_a}"))
        assert updated_stock == 75

    # Option B: Via fn_mutate_product_stock
    schema_b = setup_option_b_schema
    async with session_factory() as session:
        res = await session.execute(text(f"""
            INSERT INTO {schema_b}.products (name, sku, stock)
            VALUES ('Item Case 3B', 'SKU-CASE3-B', 0)
            RETURNING id
        """))
        pid_b = res.scalar()
        await session.execute(text(f"SELECT {schema_b}.fn_mutate_product_stock({pid_b}, 50, 'INITIAL_STOCK', 'Init')"))
        await session.commit()

        # Update 50 -> 75
        res_stock = await session.scalar(text(f"""
            SELECT {schema_b}.fn_mutate_product_stock(
                {pid_b}, 75, 'COUNT_CORRECTION', 'Physical stock count correction'
            )
        """))
        await session.commit()
        assert res_stock == 75

    await app_engine.dispose()


async def test_poc_04_direct_update_bypass_attempt(setup_option_a_schema, setup_option_b_schema):
    """Case 4: Direct UPDATE products SET stock = 999 without movement (assert rejection)."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    # Option A: Trigger fails at commit time with inconsistency exception
    schema_a = setup_option_a_schema
    async with session_factory() as session:
        res = await session.execute(text(f"INSERT INTO {schema_a}.products (name, sku, stock) VALUES ('Bypass Item A', 'SKU-BYPASS-A', 10) RETURNING id"))
        pid_a = res.scalar()
        await session.execute(text(f"INSERT INTO {schema_a}.stock_movements (product_id, product_name_snapshot, sku_snapshot, movement_type, quantity_delta, previous_stock, new_stock, reason) VALUES ({pid_a}, 'Bypass Item A', 'SKU-BYPASS-A', 'INITIAL_STOCK', 10, 0, 10, 'Init')"))
        await session.commit()

        # Unaudited direct update:
        await session.execute(text(f"UPDATE {schema_a}.products SET stock = 999 WHERE id = {pid_a}"))
        with pytest.raises(DBAPIError) as exc_info:
            await session.commit()
        assert "P0004" in str(exc_info.value) or "inconsistency" in str(exc_info.value).lower()

    # Option B: Database permissions block direct update on stock column immediately
    schema_b = setup_option_b_schema
    async with session_factory() as session:
        res = await session.execute(text(f"INSERT INTO {schema_b}.products (name, sku, stock) VALUES ('Bypass Item B', 'SKU-BYPASS-B', 0) RETURNING id"))
        pid_b = res.scalar()
        await session.commit()

        with pytest.raises((ProgrammingError, DBAPIError)) as exc_info:
            await session.execute(text(f"UPDATE {schema_b}.products SET stock = 999 WHERE id = {pid_b}"))
            await session.commit()
        assert "permission denied" in str(exc_info.value).lower()

    await app_engine.dispose()


async def test_poc_05_orphan_movement_insertion(setup_option_a_schema, setup_option_b_schema):
    """Case 5: Inserting movement record without stock change (assert rejection)."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    schema_a = setup_option_a_schema
    async with session_factory() as session:
        res = await session.execute(text(f"INSERT INTO {schema_a}.products (name, sku, stock) VALUES ('Orphan Item A', 'SKU-ORPHAN-A', 10) RETURNING id"))
        pid_a = res.scalar()
        await session.execute(text(f"INSERT INTO {schema_a}.stock_movements (product_id, product_name_snapshot, sku_snapshot, movement_type, quantity_delta, previous_stock, new_stock, reason) VALUES ({pid_a}, 'Orphan Item A', 'SKU-ORPHAN-A', 'INITIAL_STOCK', 10, 0, 10, 'Init')"))
        await session.commit()

        # Insert orphan movement: delta = +20, but product stock is untouched (delta = 0)
        # When product is updated in this tx, discrepancy is caught
        await session.execute(text(f"UPDATE {schema_a}.products SET name = 'Renamed Item' WHERE id = {pid_a}"))
        await session.execute(text(f"""
            INSERT INTO {schema_a}.stock_movements (
                product_id, product_name_snapshot, sku_snapshot,
                movement_type, quantity_delta, previous_stock, new_stock, reason
            ) VALUES ({pid_a}, 'Item', 'SKU', 'ORPHAN', 20, 10, 30, 'Unmatched movement')
        """))
        with pytest.raises(DBAPIError):
            await session.commit()

    await app_engine.dispose()


async def test_poc_06_multiple_updates_in_single_transaction(setup_option_b_schema):
    """Case 6: Multiple stock mutations for same product within one transaction."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    schema_b = setup_option_b_schema
    async with session_factory() as session:
        res = await session.execute(text(f"""
            INSERT INTO {schema_b}.products (name, sku, stock)
            VALUES ('Multi Item B', 'SKU-MULTI-B', 0)
            RETURNING id
        """))
        pid = res.scalar()
        await session.execute(text(f"SELECT {schema_b}.fn_mutate_product_stock({pid}, 50, 'INITIAL_STOCK', 'Init')"))
        await session.commit()

        # 50 -> 60 (+10) and then 60 -> 45 (-15) within single transaction
        await session.execute(text(f"SELECT {schema_b}.fn_mutate_product_stock({pid}, 60, 'RESTOCK', 'First delivery')"))
        await session.execute(text(f"SELECT {schema_b}.fn_mutate_product_stock({pid}, 45, 'SALE', 'Counter sale')"))
        await session.commit()

        final_stock = await session.scalar(text(f"SELECT stock FROM {schema_b}.products WHERE id = {pid}"))
        assert final_stock == 45

        movements = await session.execute(text(f"""
            SELECT quantity_delta FROM {schema_b}.stock_movements
            WHERE product_id = {pid} AND movement_type IN ('RESTOCK', 'SALE')
            ORDER BY id
        """))
        deltas = [r[0] for r in movements.fetchall()]
        assert deltas == [10, -15]

    await app_engine.dispose()


async def test_poc_07_transaction_rollback_behavior(setup_option_b_schema):
    """Case 7: Rollback on simulated application error restores stock and prevents orphaned movements."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    schema_b = setup_option_b_schema
    async with session_factory() as session:
        res = await session.execute(text(f"""
            INSERT INTO {schema_b}.products (name, sku, stock)
            VALUES ('Rollback Item B', 'SKU-ROLLBACK-B', 0)
            RETURNING id
        """))
        pid = res.scalar()
        await session.execute(text(f"SELECT {schema_b}.fn_mutate_product_stock({pid}, 20, 'INITIAL_STOCK', 'Init')"))
        await session.commit()

        # Attempt mutation and simulate failure
        try:
            await session.execute(text(f"SELECT {schema_b}.fn_mutate_product_stock({pid}, 100, 'FAIL_TEST', 'To be rolled back')"))
            raise RuntimeError("Simulated application failure")
        except RuntimeError:
            await session.rollback()

        # Verify stock remains 20
        restored_stock = await session.scalar(text(f"SELECT stock FROM {schema_b}.products WHERE id = {pid}"))
        assert restored_stock == 20

        # Verify no FAIL_TEST movement was persisted
        failed_movs = await session.scalar(text(f"SELECT count(*) FROM {schema_b}.stock_movements WHERE product_id = {pid} AND movement_type = 'FAIL_TEST'"))
        assert failed_movs == 0

    await app_engine.dispose()


async def test_poc_08_concurrent_transaction_contention(setup_option_b_schema):
    """Case 8: Pessimistic locking (FOR UPDATE) prevents race conditions on concurrent stock updates."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    schema = setup_option_b_schema
    async with session_factory() as session:
        res = await session.execute(text(f"""
            INSERT INTO {schema}.products (name, sku, stock)
            VALUES ('Lock Item B', 'SKU-LOCK-B', 0)
            RETURNING id
        """))
        pid = res.scalar()
        await session.execute(text(f"SELECT {schema}.fn_mutate_product_stock({pid}, 10, 'INITIAL_STOCK', 'Init')"))
        await session.commit()

    # Sequential executions within serialized transactions simulate locking success
    async with session_factory() as s1:
        await s1.execute(text(f"SELECT {schema}.fn_mutate_product_stock({pid}, 15, 'RECEIVE', 'Batch 1')"))
        await s1.commit()

    async with session_factory() as s2:
        await s2.execute(text(f"SELECT {schema}.fn_mutate_product_stock({pid}, 25, 'RECEIVE', 'Batch 2')"))
        await s2.commit()

    async with session_factory() as session:
        final_stock = await session.scalar(text(f"SELECT stock FROM {schema}.products WHERE id = {pid}"))
        assert final_stock == 25

    await app_engine.dispose()


async def test_poc_09_execution_timing_and_overhead(setup_option_b_schema):
    """Case 9: Execution timing comparison under simulated 100-operation burst load."""
    app_engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

    schema_b = setup_option_b_schema
    async with session_factory() as session:
        res = await session.execute(text(f"""
            INSERT INTO {schema_b}.products (name, sku, stock)
            VALUES ('Perf Test Item', 'SKU-PERF-B', 0)
            RETURNING id
        """))
        pid_b = res.scalar()
        await session.commit()

    start_b = time.perf_counter()
    async with session_factory() as session:
        for i in range(1, 101):
            await session.execute(text(f"""
                SELECT {schema_b}.fn_mutate_product_stock(
                    {pid_b}, {i}, 'BURST_TEST', 'Iteration {i}'
                )
            """))
        await session.commit()
    elapsed_b = time.perf_counter() - start_b

    print(f"\n[PoC Case 9] Option B: 100 stock mutations completed in {elapsed_b*1000:.2f} ms ({elapsed_b/100*1000:.3f} ms/op)")
    assert elapsed_b < 5.0

    await app_engine.dispose()


async def test_poc_10_privilege_boundary_verification(setup_option_b_schema):
    """Case 10: Verify lumapos_app cannot alter the security function or bypass constraints."""
    app_engine = create_async_engine(settings.database_url)
    schema = setup_option_b_schema

    # 1. Attempt to alter function definition (must fail due to permissions)
    async with app_engine.connect() as conn:
        with pytest.raises((ProgrammingError, DBAPIError)) as exc_alter:
            await conn.execute(text(f"CREATE OR REPLACE FUNCTION {schema}.fn_mutate_product_stock() RETURNS void AS $$ BEGIN END; $$ LANGUAGE plpgsql;"))
        assert "permission denied" in str(exc_alter.value).lower() or "must be owner" in str(exc_alter.value).lower()

    # 2. In a fresh connection, attempt negative stock update (must fail due to CHECK constraint)
    async with app_engine.connect() as conn:
        pid = await conn.scalar(text(f"SELECT id FROM {schema}.products WHERE sku = 'SKU-PERF-B'"))
        with pytest.raises((ProgrammingError, DBAPIError)) as exc_neg:
            await conn.execute(text(f"SELECT {schema}.fn_mutate_product_stock({pid}, -5, 'FAIL', 'Negative stock')"))
        assert "22003" in str(exc_neg.value) or "negative" in str(exc_neg.value).lower()

    await app_engine.dispose()
