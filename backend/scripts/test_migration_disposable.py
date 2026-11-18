"""Test Alembic migration on disposable database lumapos_migration_test."""

import os
import subprocess
import sys
from pathlib import Path

backend_dir = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_dir))

import asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from app.core.config import settings

DISPOSABLE_DB = "lumapos_migration_test"


async def setup_disposable_db(admin_base_url):
    autocommit_engine = create_async_engine(admin_base_url, isolation_level="AUTOCOMMIT")
    async with autocommit_engine.connect() as conn:
        await conn.execute(text(f"DROP DATABASE IF EXISTS {DISPOSABLE_DB} WITH (FORCE)"))
        await conn.execute(text(f"CREATE DATABASE {DISPOSABLE_DB} OWNER lumapos_admin"))
        await conn.execute(text(f"GRANT CONNECT ON DATABASE {DISPOSABLE_DB} TO lumapos_app"))
        print(f"Created {DISPOSABLE_DB}")
    await autocommit_engine.dispose()


async def teardown_disposable_db(admin_base_url):
    autocommit_engine = create_async_engine(admin_base_url, isolation_level="AUTOCOMMIT")
    async with autocommit_engine.connect() as conn:
        await conn.execute(text(f"DROP DATABASE IF EXISTS {DISPOSABLE_DB} WITH (FORCE)"))
        print(f"Dropped {DISPOSABLE_DB} cleanly.")
    await autocommit_engine.dispose()


def run_alembic(cmd: str, env: dict):
    python_exe = sys.executable
    alembic_cli = [python_exe, "-m", "alembic", "-c", str(backend_dir / "alembic.ini")] + cmd.split()
    res = subprocess.run(alembic_cli, cwd=str(backend_dir), env=env, capture_output=True, text=True)
    if res.returncode != 0:
        print(f"Alembic error ({cmd}):\nSTDOUT: {res.stdout}\nSTDERR: {res.stderr}")
        raise RuntimeError(f"Alembic command failed: {cmd}")
    print(f"Alembic {cmd} output:\n{res.stdout}")


async def verify_schema(target_admin_url):
    test_engine = create_async_engine(target_admin_url)
    async with test_engine.connect() as conn:
        res = await conn.execute(
            text("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")
        )
        tables = [r[0] for r in res.fetchall()]
        print("Tables in disposable DB:", tables)
        assert "stock_movements" in tables, "stock_movements table missing!"
        assert "products" in tables, "products table missing!"
        assert "categories" in tables, "categories table missing!"
        assert "shop_settings" in tables, "shop_settings table missing!"

        # Check triggers
        trg_res = await conn.execute(
            text("SELECT trigger_name FROM information_schema.triggers WHERE event_object_table='stock_movements'")
        )
        triggers = [r[0] for r in trg_res.fetchall()]
        print("Triggers on stock_movements:", triggers)
        assert "trg_stock_movements_immutable" in triggers, "Immutability trigger missing!"

        # Check function exists
        fn_res = await conn.execute(
            text("SELECT routine_name FROM information_schema.routines WHERE routine_schema='public' AND routine_name='fn_mutate_product_stock'")
        )
        functions = [r[0] for r in fn_res.fetchall()]
        print("Functions in disposable DB:", functions)
        assert "fn_mutate_product_stock" in functions, "fn_mutate_product_stock function missing!"

    await test_engine.dispose()


async def verify_downgrade(target_admin_url):
    test_engine = create_async_engine(target_admin_url)
    async with test_engine.connect() as conn:
        # Check function is dropped
        fn_res = await conn.execute(
            text("SELECT routine_name FROM information_schema.routines WHERE routine_schema='public' AND routine_name='fn_mutate_product_stock'")
        )
        functions = [r[0] for r in fn_res.fetchall()]
        print("Functions after downgrade -1:", functions)
        assert "fn_mutate_product_stock" not in functions, "fn_mutate_product_stock must be dropped on downgrade!"

        # Check table privileges on products: table-level UPDATE should be restored
        priv_res = await conn.execute(
            text("SELECT privilege_type FROM information_schema.table_privileges WHERE grantee='lumapos_app' AND table_name='products'")
        )
        privs = [r[0] for r in priv_res.fetchall()]
        print("lumapos_app table privileges on products after downgrade:", privs)
        assert "UPDATE" in privs, "Table-level UPDATE should be restored on products after downgrade!"

    await test_engine.dispose()


def main():
    admin_base_url = settings.database_admin_url
    postgres_admin_url = admin_base_url.rsplit("/", 1)[0] + "/postgres"
    target_admin_url = admin_base_url.rsplit("/", 1)[0] + f"/{DISPOSABLE_DB}"
    target_app_url = settings.database_url.rsplit("/", 1)[0] + f"/{DISPOSABLE_DB}"

    env = os.environ.copy()
    env["DATABASE_ADMIN_URL"] = target_admin_url
    env["DATABASE_URL"] = target_app_url
    env["DEBUG"] = "false"

    asyncio.run(setup_disposable_db(postgres_admin_url))

    try:
        print("\n--- 1. Testing alembic upgrade head on disposable DB ---")
        run_alembic("upgrade head", env)

        print("\n--- 2. Verifying schema in disposable DB ---")
        asyncio.run(verify_schema(target_admin_url))

        print("\n--- 3. Testing alembic check on disposable DB ---")
        run_alembic("check", env)

        print("\n--- 4. Testing downgrade -1 on disposable DB ---")
        run_alembic("downgrade -1", env)
        asyncio.run(verify_downgrade(target_admin_url))

        print("\n--- 5. Testing alembic upgrade head again on disposable DB ---")
        run_alembic("upgrade head", env)
        asyncio.run(verify_schema(target_admin_url))

        print("\n>>> All migration operations verified successfully on disposable database! <<<")
    finally:
        asyncio.run(teardown_disposable_db(postgres_admin_url))


if __name__ == "__main__":
    main()
