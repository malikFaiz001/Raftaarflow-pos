"""Pre-ADR-0004 backup and restore verification drill."""

import hashlib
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
BACKUP_PATH = r"E:\backups\lumapos\lumapos_pre_adr0004.dump"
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
    with open(BACKUP_PATH, "rb") as f:
        file_hash = hashlib.sha256(f.read()).hexdigest().upper()
    print(f"pg_dump successful! File size: {file_size} bytes")
    print(f"SHA-256: {file_hash}")
    return file_size, file_hash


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
    if res.returncode not in (0, 1):
        raise RuntimeError(f"pg_restore failed: {res.stderr}")
    print("pg_restore completed!")


async def verify_restored_data(restore_admin_url):
    engine = create_async_engine(restore_admin_url)
    async with engine.connect() as conn:
        res = await conn.execute(
            text("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")
        )
        tables = [r[0] for r in res.fetchall()]
        print("Restored tables:", tables)
        for expected in ["alembic_version", "categories", "products", "shop_settings", "stock_movements"]:
            assert expected in tables, f"Missing table {expected} in restore!"

        rev = await conn.scalar(text("SELECT version_num FROM alembic_version"))
        print("Restored Alembic revision:", rev)
        assert rev == "2b38c4e5f6a1", f"Unexpected revision: {rev}"

        cat_count = await conn.scalar(text("SELECT COUNT(*) FROM categories"))
        prod_count = await conn.scalar(text("SELECT COUNT(*) FROM products"))
        sm_count = await conn.scalar(text("SELECT COUNT(*) FROM stock_movements"))
        s_count = await conn.scalar(text("SELECT COUNT(*) FROM shop_settings"))
        print(f"Restored counts: categories={cat_count}, products={prod_count}, stock_movements={sm_count}, shop_settings={s_count}")
        assert cat_count >= 1
        assert prod_count >= 1
        assert sm_count >= 1
        assert s_count == 1

    await engine.dispose()
    print(">>> All restored database objects verified successfully! <<<")


def main():
    admin_base_url = settings.database_admin_url
    postgres_admin_url = admin_base_url.rsplit("/", 1)[0] + "/postgres"
    restore_admin_url = admin_base_url.rsplit("/", 1)[0] + f"/{RESTORE_DB}"
    parsed = urlparse(admin_base_url.replace("+asyncpg", ""))

    file_size, file_hash = run_dump(parsed)
    asyncio.run(setup_restore_db(postgres_admin_url))

    try:
        run_restore(parsed)
        asyncio.run(verify_restored_data(restore_admin_url))
    finally:
        asyncio.run(teardown_restore_db(postgres_admin_url))

    print(f"\nPre-ADR-0004 Backup Dump preserved at: {BACKUP_PATH} ({file_size} bytes)")
    print(f"SHA-256: {file_hash}")


if __name__ == "__main__":
    main()
