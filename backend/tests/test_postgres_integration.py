"""Genuine PostgreSQL 18 integration tests for LumaPOS M2.

Verifies real PostgreSQL connectivity, dual-role privileges, transaction lifecycle,
readiness endpoint behavior, and error handling against live database.
Uses an isolated test schema to ensure `public` is never contaminated.
"""

import asyncio
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.main import app

pytestmark = pytest.mark.asyncio


@pytest.fixture(scope="module")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
async def isolated_schema():
    """Create an isolated test schema with admin role and drop it during teardown."""
    admin_engine = create_async_engine(settings.database_admin_url)
    schema_name = "test_m2_isolation"

    async with admin_engine.connect() as conn:
        await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema_name} CASCADE"))
        await conn.execute(text(f"CREATE SCHEMA {schema_name} AUTHORIZATION lumapos_admin"))
        await conn.execute(text(f"GRANT USAGE ON SCHEMA {schema_name} TO lumapos_app"))
        await conn.execute(text(f"GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA {schema_name} TO lumapos_app"))
        await conn.execute(
            text(f"ALTER DEFAULT PRIVILEGES IN SCHEMA {schema_name} GRANT ALL ON TABLES TO lumapos_app")
        )
        await conn.commit()

    yield schema_name

    async with admin_engine.connect() as conn:
        await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema_name} CASCADE"))
        await conn.commit()

    await admin_engine.dispose()


async def test_01_runtime_application_connection():
    """Verify runtime application connection using lumapos_app role."""
    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as conn:
            user = await conn.scalar(text("SELECT current_user"))
            db = await conn.scalar(text("SELECT current_database()"))
            assert user == "lumapos_app"
            assert db in ("lumapos", "lumapos_test_db")
    finally:
        await engine.dispose()


async def test_02_administrative_connection():
    """Verify administrative connection using lumapos_admin role."""
    engine = create_async_engine(settings.database_admin_url)
    try:
        async with engine.connect() as conn:
            user = await conn.scalar(text("SELECT current_user"))
            db = await conn.scalar(text("SELECT current_database()"))
            assert user == "lumapos_admin"
            assert db in ("lumapos", "lumapos_test_db")
    finally:
        await engine.dispose()


async def test_03_select_1_execution():
    """Verify SELECT 1 query execution across both application and admin roles."""
    for url, expected_role in [
        (settings.database_url, "lumapos_app"),
        (settings.database_admin_url, "lumapos_admin"),
    ]:
        engine = create_async_engine(url)
        try:
            async with engine.connect() as conn:
                result = await conn.scalar(text("SELECT 1"))
                assert result == 1
                role = await conn.scalar(text("SELECT current_user"))
                assert role == expected_role
        finally:
            await engine.dispose()


async def test_04_connection_acquisition_and_release():
    """Verify that connections can be repeatedly acquired and returned to the pool."""
    engine = create_async_engine(settings.database_url, pool_size=2, max_overflow=0)
    try:
        # Acquire connection 1
        async with engine.connect() as conn1:
            val1 = await conn1.scalar(text("SELECT 100"))
            assert val1 == 100
        # conn1 is now returned to pool; acquire connection 2
        async with engine.connect() as conn2:
            val2 = await conn2.scalar(text("SELECT 200"))
            assert val2 == 200
    finally:
        await engine.dispose()


async def test_05_session_commit_and_rollback(isolated_schema):
    """Verify transaction commit and rollback in an isolated test schema."""
    admin_engine = create_async_engine(settings.database_admin_url)
    app_engine = create_async_engine(settings.database_url)
    table_name = f"{isolated_schema}.test_tx"

    try:
        # Admin creates table in isolated schema
        async with admin_engine.connect() as conn:
            await conn.execute(text(f"CREATE TABLE {table_name} (id INT PRIMARY KEY, val TEXT)"))
            await conn.execute(text(f"GRANT ALL PRIVILEGES ON TABLE {table_name} TO lumapos_app"))
            await conn.commit()

        session_factory = async_sessionmaker(bind=app_engine, class_=AsyncSession, expire_on_commit=False)

        # Test commit
        async with session_factory() as session:
            await session.execute(text(f"INSERT INTO {table_name} (id, val) VALUES (1, 'committed')"))
            await session.commit()

        # Verify commit succeeded
        async with session_factory() as session:
            result = await session.scalar(text(f"SELECT val FROM {table_name} WHERE id = 1"))
            assert result == "committed"

        # Test rollback
        async with session_factory() as session:
            await session.execute(text(f"INSERT INTO {table_name} (id, val) VALUES (2, 'rolled_back')"))
            await session.rollback()

        # Verify rollback succeeded (row 2 must not exist)
        async with session_factory() as session:
            result = await session.scalar(text(f"SELECT val FROM {table_name} WHERE id = 2"))
            assert result is None
    finally:
        await app_engine.dispose()
        await admin_engine.dispose()


async def test_06_engine_shutdown_and_disposal():
    """Verify that engine.dispose() cleanly closes all active pool connections."""
    engine = create_async_engine(settings.database_url)
    async with engine.connect() as conn:
        val = await conn.scalar(text("SELECT 1"))
        assert val == 1
    # Dispose engine
    await engine.dispose()
    # Reconnecting after disposal creates a fresh pool
    async with engine.connect() as conn2:
        val2 = await conn2.scalar(text("SELECT 2"))
        assert val2 == 2
    await engine.dispose()


async def test_07_readiness_endpoint_against_live_database():
    """Verify that the FastAPI readiness probe returns 200 against live PostgreSQL 18."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Test root /ready
        resp_root = await client.get("/ready")
        assert resp_root.status_code == 200
        assert resp_root.json() == {"status": "ready", "database": "connected"}

        # Test v1 /api/v1/ready
        resp_v1 = await client.get("/api/v1/ready")
        assert resp_v1.status_code == 200
        assert resp_v1.json() == {"status": "ready", "database": "connected"}


async def test_08_connection_failure_and_timeout_behavior():
    """Verify connection failure and timeout behavior against an unreachable port."""
    # Port 5431 is deliberately invalid/unreachable
    bad_url = "postgresql+asyncpg://lumapos_app:invalid@127.0.0.1:5431/lumapos"
    bad_engine = create_async_engine(bad_url, connect_args={"timeout": 1.0})

    try:
        with pytest.raises((OSError, DBAPIError, TimeoutError, Exception)):
            async with bad_engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
    finally:
        await bad_engine.dispose()


async def test_09_privilege_boundary_app_cannot_create_in_public():
    """Verify that lumapos_app is strictly forbidden from creating tables in schema public."""
    app_engine = create_async_engine(settings.database_url)
    try:
        async with app_engine.connect() as conn:
            # Check has_schema_privilege
            can_create = await conn.scalar(text("SELECT has_schema_privilege('lumapos_app', 'public', 'CREATE')"))
            assert can_create is False

            # Attempt to create table in public; must raise ProgrammingError / insufficient privilege
            with pytest.raises((ProgrammingError, DBAPIError)) as exc_info:
                await conn.execute(text("CREATE TABLE public.unauthorized_probe (id int)"))
            assert "permission denied" in str(exc_info.value).lower() or "insufficient_privilege" in str(exc_info.value).lower()
    finally:
        await app_engine.dispose()


async def test_10_privilege_boundary_admin_can_create_in_public():
    """Verify that lumapos_admin has CREATE privilege on public schema."""
    admin_engine = create_async_engine(settings.database_admin_url)
    try:
        async with admin_engine.connect() as conn:
            can_create = await conn.scalar(text("SELECT has_schema_privilege('lumapos_admin', 'public', 'CREATE')"))
            assert can_create is True
    finally:
        await admin_engine.dispose()
