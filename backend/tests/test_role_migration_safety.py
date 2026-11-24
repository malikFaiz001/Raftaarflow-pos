"""Test suite for role migration safety (f6a7b8c9d0e1), backward compatibility, and downgrade."""

import asyncio
from pathlib import Path
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from alembic.config import Config
from alembic import command
from httpx import AsyncClient, ASGITransport

from app.core.config import settings
from app.core.security import hash_password
from app.main import app

pytestmark = pytest.mark.asyncio

MIGRATION_TEST_DB_NAME = "lumapos_role_migration_test_db"
backend_dir = Path(__file__).resolve().parent.parent


async def test_role_migration_existing_accounts_become_owner_and_downgrade_cleanly():
    """Verify that existing cashiers created before f6a7b8c9d0e1 automatically become 'owner',
    retaining full access to checkout, returns, reports, receiving, and price management.
    Also verifies downgrade and re-upgrade are safe and reversible.
    """
    postgres_admin_url = settings.database_admin_url.rsplit("/", 1)[0] + "/postgres"
    test_admin_url = settings.database_admin_url.rsplit("/", 1)[0] + f"/{MIGRATION_TEST_DB_NAME}"
    test_app_url = settings.database_url.rsplit("/", 1)[0] + f"/{MIGRATION_TEST_DB_NAME}"

    # 1. Create fresh test database
    engine = create_async_engine(postgres_admin_url, isolation_level="AUTOCOMMIT")
    async with engine.connect() as conn:
        await conn.execute(text(f"DROP DATABASE IF EXISTS {MIGRATION_TEST_DB_NAME} WITH (FORCE)"))
        await conn.execute(text(f"CREATE DATABASE {MIGRATION_TEST_DB_NAME} OWNER lumapos_admin"))
        await conn.execute(text(f"GRANT CONNECT ON DATABASE {MIGRATION_TEST_DB_NAME} TO lumapos_app"))
    await engine.dispose()

    orig_admin_url = settings.database_admin_url
    orig_app_url = settings.database_url

    try:
        settings.database_admin_url = test_admin_url
        settings.database_url = test_app_url

        alembic_cfg = Config(str(backend_dir / "alembic.ini"))
        alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        alembic_cfg.set_main_option("sqlalchemy.url", test_admin_url.replace("+asyncpg", ""))

        # 2. Upgrade to revision e5f6a7b8c9d0 (just before role migration)
        await asyncio.to_thread(command.upgrade, alembic_cfg, "e5f6a7b8c9d0")

        # 3. Insert pre-migration shop and single cashier (no 'role' column existed)
        admin_engine = create_async_engine(test_admin_url, isolation_level="AUTOCOMMIT")
        pwd_hash = hash_password("OwnerSecurePass123!")
        async with admin_engine.connect() as conn:
            await conn.execute(text("GRANT ALL ON SCHEMA public TO lumapos_admin"))
            await conn.execute(text("GRANT USAGE ON SCHEMA public TO lumapos_app"))
            await conn.execute(text("GRANT ALL ON ALL TABLES IN SCHEMA public TO lumapos_admin"))
            await conn.execute(text("GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO lumapos_admin"))

            await conn.execute(text("""
                INSERT INTO shops (name, timezone, is_active)
                VALUES ('Legacy Store 1', 'Asia/Karachi', TRUE)
            """))
            await conn.execute(text(f"""
                INSERT INTO cashiers (shop_id, username, name, password_hash, is_active)
                VALUES (1, 'legacy_shop_owner', 'Original Owner', '{pwd_hash}', TRUE)
            """))

        # 4. Run upgrade to head (f6a7b8c9d0e1)
        await asyncio.to_thread(command.upgrade, alembic_cfg, "head")

        # 5. Verify existing cashier has role == 'owner'
        async with admin_engine.connect() as conn:
            result = await conn.execute(text("SELECT id, username, role FROM cashiers WHERE username = 'legacy_shop_owner'"))
            row = result.fetchone()
            assert row is not None
            assert row[1] == "legacy_shop_owner"
            assert row[2] == "owner", f"Expected existing account to have role 'owner', got {row[2]}"

            # Verify check constraint enforces valid roles
            with pytest.raises(Exception):
                await conn.execute(text("""
                    INSERT INTO cashiers (shop_id, username, name, password_hash, role, is_active)
                    VALUES (1, 'invalid_role_cashier', 'Invalid', 'hash', 'superadmin', TRUE)
                """))

        # 6. Test downgrade back to e5f6a7b8c9d0
        await asyncio.to_thread(command.downgrade, alembic_cfg, "e5f6a7b8c9d0")

        # Verify role column is gone
        async with admin_engine.connect() as conn:
            result = await conn.execute(text("""
                SELECT column_name FROM information_schema.columns 
                WHERE table_name = 'cashiers' AND column_name = 'role'
            """))
            assert result.fetchone() is None, "role column should be absent after downgrade"

        # 7. Re-upgrade back to head cleanly
        await asyncio.to_thread(command.upgrade, alembic_cfg, "head")

        # Verify role is restored and remains owner
        async with admin_engine.connect() as conn:
            result = await conn.execute(text("SELECT id, username, role FROM cashiers WHERE username = 'legacy_shop_owner'"))
            row = result.fetchone()
            assert row is not None
            assert row[2] == "owner"

        await admin_engine.dispose()

    finally:
        settings.database_admin_url = orig_admin_url
        settings.database_url = orig_app_url
        # Clean up database
        cleanup_engine = create_async_engine(postgres_admin_url, isolation_level="AUTOCOMMIT")
        async with cleanup_engine.connect() as conn:
            await conn.execute(text(f"DROP DATABASE IF EXISTS {MIGRATION_TEST_DB_NAME} WITH (FORCE)"))
        await cleanup_engine.dispose()


async def test_legacy_apk_and_self_registration_owner_permissions():
    """Verify that:
    1. Self-registration via /api/v1/auth/register always grants 'owner' role.
    2. An older APK without role headers receives a valid token and has full owner permissions.
    """
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Self register a new shop
        reg_res = await client.post(
            "/api/v1/auth/register",
            headers={"X-Forwarded-For": "192.168.10.15"},
            json={
                "name": "New Owner User",
                "username": "newowneruser",
                "password": "Password1234!",
                "shop_name": "New Owner Shop",
            },
        )
        assert reg_res.status_code == 201
        data = reg_res.json()
        assert data["role"] == "owner"

        # Older APK logs in (no role headers)
        login_res = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "192.168.10.15"},
            json={"username": "newowneruser", "password": "Password1234!"},
        )
        assert login_res.status_code == 200
        token_data = login_res.json()
        token = token_data["access_token"]
        assert token_data["cashier"]["role"] == "owner"

        # Owner can access manager/owner-only staff endpoint
        staff_res = await client.get(
            "/api/v1/auth/staff",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert staff_res.status_code == 200
