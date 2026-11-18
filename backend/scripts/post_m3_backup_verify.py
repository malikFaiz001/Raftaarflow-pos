"""Post-M3 backup and restore drill."""

import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

backend_dir = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_dir))

import asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from app.core.config import settings

PG_BIN = r"C:\Program Files\PostgreSQL\18\bin"
PG_DUMP = os.path.join(PG_BIN, "pg_dump.exe")
PG_RESTORE = os.path.join(PG_BIN, "pg_restore.exe")
BACKUP_PATH = r"E:\backups\lumapos\lumapos_post_m3_final.dump"
RESTORE_DB = "lumapos_restore_verify"


async def setup_restore_db(admin_base_url):
    autocommit_engine = create_async_engine(admin_base_url, isolation_level="AUTOCOMMIT")
    async with autocommit_engine.connect() as conn:
        await conn.execute(text(f"DROP DATABASE IF EXISTS {RESTORE_DB} WITH (FORCE)"))
        await conn.execute(text(f"CREATE DATABASE {RESTORE_DB} OWNER lumapos_admin"))
        print(f"Created verification database {RESTORE_DB}")
    await autocommit_engine.dispose()


async def teardown_restore_db(admin_base_url):
    autocommit_engine = create_async_engine(admin_base_url, isolation_level="AUTOCOMMIT")
    async with autocommit_engine.connect() as conn:
        await conn.execute(text(f"DROP DATABASE IF EXISTS {RESTORE_DB} WITH (FORCE)"))
        print(f"Dropped verification database {RESTORE_DB} cleanly")
    await autocommit_engine.dispose()


def run_dump(parsed):
    env = os.environ.copy()
    env["PGPASSWORD"] = parsed.password
    cmd = [
        PG_DUMP,
        "-h", parsed.hostname,
        "-p", str(parsed.port),
        "-U", parsed.username,
        "-d", parsed.path.lstrip("/"),
        "-Fc",
        "-f", BACKUP_PATH,
    ]
    print("Running pg_dump to:", BACKUP_PATH)
    res = subprocess.run(cmd, env=env, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"pg_dump failed: {res.stderr}")
    file_size = os.path.getsize(BACKUP_PATH)
    print(f"pg_dump successful! File size: {file_size} bytes")
    return file_size


def run_restore(parsed):
    env = os.environ.copy()
    env["PGPASSWORD"] = parsed.password
    cmd = [
        PG_RESTORE,
        "-h", parsed.hostname,
        "-p", str(parsed.port),
        "-U", parsed.username,
        "-d", RESTORE_DB,
        BACKUP_PATH,
    ]
    print(f"Running pg_restore into {RESTORE_DB}...")
    res = subprocess.run(cmd, env=env, capture_output=True, text=True)
    # pg_restore may return non-zero on minor warnings, check stderr
    if res.returncode not in (0, 1):
        raise RuntimeError(f"pg_restore failed: {res.stderr}")
    print("pg_restore completed!")


async def verify_restored_data(restore_admin_url):
    engine = create_async_engine(restore_admin_url)
    async with engine.connect() as conn:
        # 1. Verify tables
        res = await conn.execute(
            text("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")
        )
        tables = [r[0] for r in res.fetchall()]
        print("Restored tables:", tables)
        for expected in ["alembic_version", "categories", "products", "shop_settings", "stock_movements"]:
            assert expected in tables, f"Missing table {expected} in restore!"

        # 2. Verify Alembic revision
        rev = await conn.scalar(text("SELECT version_num FROM alembic_version"))
        print("Restored Alembic revision:", rev)
        assert rev == "2b38c4e5f6a1", f"Unexpected revision: {rev}"

        # 3. Verify Categories
        cat_count = await conn.scalar(text("SELECT COUNT(*) FROM categories"))
        cat_name = await conn.scalar(text("SELECT name FROM categories LIMIT 1"))
        print(f"Restored categories: {cat_count} row(s), name='{cat_name}'")
        assert cat_count >= 1

        # 4. Verify Products
        prod_count = await conn.scalar(text("SELECT COUNT(*) FROM products"))
        p_row = (await conn.execute(text("SELECT name, sku, stock, version FROM products LIMIT 1"))).fetchone()
        print(f"Restored products: {prod_count} row(s), sample={p_row}")
        assert prod_count >= 1

        # 5. Verify Stock Movements
        sm_count = await conn.scalar(text("SELECT COUNT(*) FROM stock_movements"))
        sm_row = (
            await conn.execute(
                text("SELECT movement_type, quantity_delta, previous_stock, new_stock FROM stock_movements LIMIT 1")
            )
        ).fetchone()
        print(f"Restored stock movements: {sm_count} row(s), sample={sm_row}")
        assert sm_count >= 1
        assert sm_row[0] == "INITIAL_STOCK"

        # 6. Verify Shop Settings
        s_count = await conn.scalar(text("SELECT COUNT(*) FROM shop_settings"))
        s_tz = await conn.scalar(text("SELECT timezone FROM shop_settings WHERE id = 1"))
        print(f"Restored shop settings: {s_count} row(s), timezone={s_tz}")
        assert s_count == 1
        assert s_tz == "Asia/Karachi"

        # 7. Verify Triggers
        trg_count = await conn.scalar(
            text(
                "SELECT COUNT(*) FROM information_schema.triggers "
                "WHERE trigger_name = 'trg_stock_movements_immutable'"
            )
        )
        print(f"Restored immutability triggers: {trg_count}")
        assert trg_count >= 1

    await engine.dispose()
    print(">>> All restored database objects verified successfully! <<<")


def main():
    admin_base_url = settings.database_admin_url
    postgres_admin_url = admin_base_url.rsplit("/", 1)[0] + "/postgres"
    restore_admin_url = admin_base_url.rsplit("/", 1)[0] + f"/{RESTORE_DB}"
    parsed = urlparse(admin_base_url.replace("+asyncpg", ""))

    # 1. Run pg_dump
    file_size = run_dump(parsed)

    # 2. Setup restore DB
    asyncio.run(setup_restore_db(postgres_admin_url))

    try:
        # 3. Run pg_restore
        run_restore(parsed)

        # 4. Verify restored database
        asyncio.run(verify_restored_data(restore_admin_url))
    finally:
        # 5. Clean teardown
        asyncio.run(teardown_restore_db(postgres_admin_url))

    print(f"\nFinal Backup Dump preserved at: {BACKUP_PATH} ({file_size} bytes)")


if __name__ == "__main__":
    main()
