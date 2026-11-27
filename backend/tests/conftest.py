"""Shared pytest fixtures and configuration."""

import asyncio
import os
from pathlib import Path

# Fix test configuration: sanitize ambient DEBUG if inherited as a non-boolean (e.g. DEBUG=WARN from external tooling)
_ambient_debug = os.environ.get("DEBUG")
if _ambient_debug and _ambient_debug.strip().lower() not in (
    "true", "1", "yes", "on", "false", "0", "no", "off"
):
    if "LOG_LEVEL" not in os.environ:
        os.environ["LOG_LEVEL"] = _ambient_debug
    os.environ["DEBUG"] = "true"

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from alembic.config import Config
from alembic import command

from app.core.config import settings
from app.core.database import close_database_engine
from app.api.deps import get_current_cashier
from app.models.cashier import Cashier
from app.main import app

TEST_DB_NAME = "lumapos_test_db"
backend_dir = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="session", autouse=True)
def setup_disposable_test_database():
    """Session fixture creating a disposable database for all tests and dropping it at the end."""
    # Always connect to the server administrative DB 'postgres' for DDL database operations
    postgres_admin_url = settings.database_admin_url.rsplit("/", 1)[0] + "/postgres"

    admin_original_url = settings.database_admin_url
    app_original_url = settings.database_url

    test_admin_url = admin_original_url.rsplit("/", 1)[0] + f"/{TEST_DB_NAME}"
    test_app_url = app_original_url.rsplit("/", 1)[0] + f"/{TEST_DB_NAME}"

    # Connect to PostgreSQL to create disposable DB
    async def create_db():
        engine = create_async_engine(postgres_admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            await conn.execute(text(f"DROP DATABASE IF EXISTS {TEST_DB_NAME} WITH (FORCE)"))
            await conn.execute(text(f"CREATE DATABASE {TEST_DB_NAME} OWNER lumapos_admin"))
            await conn.execute(text(f"GRANT CONNECT ON DATABASE {TEST_DB_NAME} TO lumapos_app"))
        await engine.dispose()

    asyncio.run(create_db())

    # Point application settings to the disposable test DB BEFORE running migrations
    settings.database_url = test_app_url
    settings.database_admin_url = test_admin_url
    settings.trusted_proxies = ["127.0.0.1", "::1", "testclient"]

    # Set environment variables for Alembic
    os.environ["DATABASE_ADMIN_URL"] = test_admin_url
    os.environ["DATABASE_URL"] = test_app_url

    # Run migrations on disposable DB
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    command.upgrade(alembic_cfg, "head")

    # Grant schema and sequence permissions to lumapos_app in the disposable test DB
    async def grant_permissions():
        test_engine = create_async_engine(test_admin_url, isolation_level="AUTOCOMMIT")
        async with test_engine.connect() as conn:
            await conn.execute(text("GRANT USAGE ON SCHEMA public TO lumapos_app"))
            await conn.execute(text("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lumapos_app"))
            await conn.execute(
                text("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO lumapos_app")
            )
        await test_engine.dispose()

    asyncio.run(grant_permissions())

    yield

    # Teardown: close engine and drop disposable DB
    async def drop_db():
        await close_database_engine()
        engine = create_async_engine(postgres_admin_url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            try:
                await conn.execute(text(f"DROP DATABASE IF EXISTS {TEST_DB_NAME} WITH (FORCE)"))
            except Exception:
                pass
        await engine.dispose()

    asyncio.run(drop_db())

    # Restore settings
    settings.database_url = app_original_url
    settings.database_admin_url = admin_original_url


@pytest.fixture(autouse=True)
def cleanup_per_test():
    """Ensure engine pool connections are cleanly disposed between tests, tables cleaned, and auth rate limits reset."""
    from app.services.auth_service import AuthService
    AuthService.reset_rate_limits()

    async def clean():
        admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
        async with admin_engine.connect() as conn:
            await conn.execute(
                text("TRUNCATE TABLE audit_logs, sale_return_items, sale_returns, cash_movements, cash_sessions, receiving_records, sale_items, sales, revoked_tokens, cashiers, stock_movements, products, categories, shops RESTART IDENTITY CASCADE;")
            )
            await conn.execute(
                text("INSERT INTO shops (id, name, timezone, is_active) OVERRIDING SYSTEM VALUE VALUES (1, 'Test Shop', 'Asia/Karachi', TRUE) ON CONFLICT (id) DO NOTHING;")
            )
            await conn.execute(
                text("SELECT setval(pg_get_serial_sequence('shops', 'id'), COALESCE((SELECT MAX(id) FROM shops), 1), true);")
            )
        await admin_engine.dispose()

    asyncio.run(clean())

    yield

    async def teardown():
        await close_database_engine()

    asyncio.run(teardown())


@pytest.fixture(autouse=True)
def override_auth_for_legacy_tests(request):
    """Provide a default authenticated cashier for legacy M1-M4 tests.

    Excludes test_auth.py, test_checkout.py, test_registration.py, test_idempotency.py, and test_deadlock_retry.py to allow full real-world authentication and cashier attribution verification.
    """
    excluded = ("test_auth", "test_checkout", "test_registration", "test_idempotency", "test_deadlock_retry", "test_multitenant", "test_analytics", "test_security", "test_authz", "security")
    if any(k in request.node.nodeid for k in excluded):
        app.dependency_overrides.pop(get_current_cashier, None)
        yield
        app.dependency_overrides.pop(get_current_cashier, None)
    else:
        from app.models.shop import Shop
        dummy_shop = Shop(id=1, name="Test Shop", timezone="Asia/Karachi", is_active=True)
        dummy_cashier = Cashier(id=1, username="legacy_test_cashier", shop_id=1, role="owner", is_active=True)
        dummy_cashier.shop = dummy_shop
        app.dependency_overrides[get_current_cashier] = lambda: dummy_cashier
        yield
        app.dependency_overrides.pop(get_current_cashier, None)
