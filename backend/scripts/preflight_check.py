"""Pre-flight verification script for LumaPOS M2/M3.
Does not print passwords or complete database URLs.
"""
import asyncio
import sys
from pathlib import Path
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

# Ensure backend dir is in sys.path
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.core.config import settings

async def verify():
    print(f"Python version: {sys.version.split()[0]}")
    print(f"Sanitized App URL: {settings.sanitized_database_url}")
    print(f"Sanitized Admin URL: {settings.sanitized_database_admin_url}")
    
    # 1. Test App Engine
    app_engine = create_async_engine(settings.database_url)
    try:
        async with app_engine.connect() as conn:
            res = await conn.execute(text("SELECT version(), current_user, current_database()"))
            row = res.fetchone()
            print(f"[APP] Connected successfully: User={row[1]}, DB={row[2]}")
            print(f"[APP] PostgreSQL Version: {row[0]}")
            
            # Check USAGE on schema public
            usage_res = await conn.execute(text("SELECT has_schema_privilege('lumapos_app', 'public', 'USAGE')"))
            create_res = await conn.execute(text("SELECT has_schema_privilege('lumapos_app', 'public', 'CREATE')"))
            print(f"[APP] Schema public USAGE: {usage_res.scalar()}, CREATE: {create_res.scalar()}")
    finally:
        await app_engine.dispose()

    # 2. Test Admin Engine
    admin_engine = create_async_engine(settings.database_admin_url)
    try:
        async with admin_engine.connect() as conn:
            res = await conn.execute(text("SELECT version(), current_user, current_database()"))
            row = res.fetchone()
            print(f"[ADMIN] Connected successfully: User={row[1]}, DB={row[2]}")
            
            # Check CREATE on schema public
            create_res = await conn.execute(text("SELECT has_schema_privilege('lumapos_admin', 'public', 'CREATE')"))
            print(f"[ADMIN] Schema public CREATE: {create_res.scalar()}")
            
            # Check existing tables in public schema
            tables_res = await conn.execute(text("""
                SELECT table_name FROM information_schema.tables 
                WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
            """))
            tables = [r[0] for r in tables_res.fetchall()]
            print(f"[ADMIN] Existing tables in public schema: {tables}")
    finally:
        await admin_engine.dispose()

if __name__ == "__main__":
    asyncio.run(verify())
