import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from app.core.config import settings

async def main():
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        print("=== DATABASE OBJECTS IN LUMAPOS ===")
        # Tables and owners
        t_res = await conn.execute(text("""
            SELECT table_name, table_type
            FROM information_schema.tables
            WHERE table_schema='public'
            ORDER BY table_name;
        """))
        for t in t_res.fetchall():
            cnt = await conn.scalar(text(f"SELECT COUNT(*) FROM public.{t[0]}"))
            print(f"Table: {t[0]} ({t[1]}), row count: {cnt}")

        # Columns for products and stock_movements
        for table in ["products", "stock_movements"]:
            print(f"\n--- Columns in {table} ---")
            col_res = await conn.execute(text(f"""
                SELECT column_name, data_type, is_nullable, column_default
                FROM information_schema.columns
                WHERE table_name='{table}'
                ORDER BY ordinal_position;
            """))
            for c in col_res.fetchall():
                print(f"  {c[0]}: {c[1]}, nullable={c[2]}, default={c[3]}")

        # Table grants for lumapos_app
        print("\n--- Grants for lumapos_app ---")
        g_res = await conn.execute(text("""
            SELECT table_name, privilege_type
            FROM information_schema.table_privileges
            WHERE grantee='lumapos_app' AND table_schema='public'
            ORDER BY table_name, privilege_type;
        """))
        for g in g_res.fetchall():
            print(f"  {g[0]}: {g[1]}")

        # Column grants for lumapos_app
        print("\n--- Column Grants for lumapos_app ---")
        cg_res = await conn.execute(text("""
            SELECT table_name, column_name, privilege_type
            FROM information_schema.column_privileges
            WHERE grantee='lumapos_app' AND table_schema='public'
            ORDER BY table_name, column_name, privilege_type;
        """))
        for cg in cg_res.fetchall():
            print(f"  {cg[0]}.{cg[1]}: {cg[2]}")

        # Triggers
        print("\n--- Triggers ---")
        trg_res = await conn.execute(text("""
            SELECT event_object_table, trigger_name, action_timing, event_manipulation
            FROM information_schema.triggers
            WHERE trigger_schema='public'
            ORDER BY event_object_table, trigger_name;
        """))
        for tr in trg_res.fetchall():
            print(f"  {tr[0]}: {tr[1]} ({tr[2]} {tr[3]})")

        # Constraints
        print("\n--- Constraints on products and stock_movements ---")
        con_res = await conn.execute(text("""
            SELECT conrelid::regclass, conname, pg_get_constraintdef(c.oid)
            FROM pg_constraint c
            JOIN pg_namespace n ON n.oid = c.connamespace
            WHERE n.nspname = 'public' AND conrelid::regclass::text IN ('products', 'stock_movements')
            ORDER BY conrelid::regclass::text, conname;
        """))
        for cn in con_res.fetchall():
            print(f"  {cn[0]} -> {cn[1]}: {cn[2]}")

    await engine.dispose()

if __name__ == "__main__":
    asyncio.run(main())
