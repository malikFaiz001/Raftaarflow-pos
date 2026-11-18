import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import asyncio
from sqlalchemy import text
from app.core.database import get_async_engine
from app.main import app

async def main():
    engine = get_async_engine()
    async with engine.connect() as conn:
        res = await conn.execute(text("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name"))
        tables = [r[0] for r in res.fetchall()]
        print("Existing public tables:", tables)
        for t in tables:
            c_res = await conn.execute(text(f"SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name='{t}' ORDER BY ordinal_position"))
            print(f"Columns in {t}:")
            for col in c_res.fetchall():
                print(f"  {col[0]}: {col[1]} (nullable={col[2]})")
            cnt = await conn.scalar(text(f"SELECT COUNT(*) FROM {t}"))
            print(f"  Row count in {t}: {cnt}")

    from httpx import ASGITransport, AsyncClient
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r_health = await client.get("/api/v1/health")
        print(f"\nGET /api/v1/health: {r_health.status_code} {r_health.text}")
        r_products = await client.get("/api/v1/products")
        print(f"GET /api/v1/products: {r_products.status_code} {r_products.text}")
        r_categories = await client.get("/api/v1/categories")
        print(f"GET /api/v1/categories: {r_categories.status_code} {r_categories.text}")
        r_settings = await client.get("/api/v1/settings")
        print(f"GET /api/v1/settings: {r_settings.status_code} {r_settings.text}")

if __name__ == "__main__":
    asyncio.run(main())
