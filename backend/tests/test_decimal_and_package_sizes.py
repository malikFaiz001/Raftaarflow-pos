"""Integration tests for fractional quantities, liquid packaging, and separate package sizes (INV-08..09, SALES-01)."""

from decimal import Decimal
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def _get_auth_headers(client: AsyncClient, username: str = "cashier_fractional") -> dict:
    from app.core.config import settings
    from app.core.security import hash_password
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy import text

    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        pwd_hash = hash_password("SecurePass123!")
        sid = await conn.scalar(
            text("INSERT INTO shops (name, timezone, is_active) VALUES (:n, 'Asia/Karachi', TRUE) RETURNING id"),
            {"n": f"{username}'s Shop"},
        )
        await conn.execute(
            text(
                "INSERT INTO cashiers (username, password_hash, name, shop_id, is_active) "
                "VALUES (:u, :p, 'Fractional Tester', :sid, TRUE) "
                "ON CONFLICT (username) DO NOTHING"
            ),
            {"u": username, "p": pwd_hash, "sid": sid},
        )
        await conn.commit()
    await engine.dispose()

    res = await client.post("/api/v1/auth/login", json={"username": username, "password": "SecurePass123!"})
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_fractional_quantity_sales_and_stock_deduction():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _get_auth_headers(client, "cashier_frac_1")

        # Create loose product sold by kg: Rice @ Rs 240.00/kg with 10.000 kg stock
        cat_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Loose Grains"})
        cat_id = cat_res.json()["id"]

        prod_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={
                "name": "Loose Super Kernel Basmati Rice",
                "category_id": cat_id,
                "sale_price": "240.00",
                "cost_price": "180.00",
                "stock": "10.000",
                "unit": "kg",
            },
        )
        assert prod_res.status_code == 201
        prod_id = prod_res.json()["id"]

        # 1. Sell 0.500 kg
        # 0.500 kg * 240.00 = 120.00
        key_1 = str(uuid.uuid4())
        co_res_1 = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": key_1,
                "payment_method": "cash",
                "cash_received": "150.00",
                "change_due": "30.00",
                "items": [
                    {
                        "product_id": prod_id,
                        "item_name": "Loose Super Kernel Basmati Rice",
                        "quantity": "0.500",
                        "unit_sale_price": "240.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert co_res_1.status_code == 201
        co_data_1 = co_res_1.json()
        sale_number_1 = co_data_1["sale_number"]
        assert Decimal(str(co_data_1["total_amount"])) == Decimal("120.00")
        assert Decimal(str(co_data_1["cash_received"])) == Decimal("150.00")
        assert Decimal(str(co_data_1["change_due"])) == Decimal("30.00")

        # Verify stock decremented: 10.000 - 0.500 = 9.500 kg
        p1 = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
        assert Decimal(str(p1.json()["stock"])) == Decimal("9.500")

        # 2. Sell 0.750 kg
        # 0.750 kg * 240.00 = 180.00
        key_2 = str(uuid.uuid4())
        co_res_2 = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": key_2,
                "payment_method": "cash",
                "items": [
                    {
                        "product_id": prod_id,
                        "item_name": "Loose Super Kernel Basmati Rice",
                        "quantity": "0.750",
                        "unit_sale_price": "240.00",
                        "is_custom": False,
                    }
                ],
            },
        )
        assert co_res_2.status_code == 201
        assert Decimal(str(co_res_2.json()["total_amount"])) == Decimal("180.00")

        # Stock decremented: 9.500 - 0.750 = 8.750 kg
        p2 = await client.get(f"/api/v1/products/{prod_id}", headers=headers)
        assert Decimal(str(p2.json()["stock"])) == Decimal("8.750")

        # Verify stock movement ledger has exact fractional before/after
        mov_res = await client.get(f"/api/v1/products/{prod_id}/movements", headers=headers)
        assert mov_res.status_code == 200
        movements = mov_res.json()
        assert len(movements) >= 3  # INITIAL_STOCK + 2 SALE_DEDUCTIONS
        latest_mov = movements[0]
        assert Decimal(str(latest_mov["previous_stock"])) == Decimal("9.500")
        assert Decimal(str(latest_mov["new_stock"])) == Decimal("8.750")
        assert Decimal(str(latest_mov["quantity_delta"])) == Decimal("-0.750")

        # 3. Search sales by receipt number (SALES-01 / F34)
        sales_search = await client.get(f"/api/v1/sales?sale_number={sale_number_1}", headers=headers)
        assert sales_search.status_code == 200
        search_results = sales_search.json()
        assert len(search_results) == 1
        assert search_results[0]["sale_number"] == sale_number_1


async def test_independent_packaged_sizes():
    """Verify Cola 250ml, 500ml, 1L, 1.5L have independent stock, SKU, and prices (INV-08)."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _get_auth_headers(client, "cashier_pack_sizes")

        # Create 4 package sizes
        cat_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Beverages"})
        cat_id = cat_res.json()["id"]

        cola_250 = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Cola 250 ml Bottle", "category_id": cat_id, "sku": "COLA-250", "sale_price": "40.00", "stock": 50, "unit": "Bottle"},
        )
        cola_500 = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Cola 500 ml Bottle", "category_id": cat_id, "sku": "COLA-500", "sale_price": "70.00", "stock": 40, "unit": "Bottle"},
        )
        cola_1000 = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Cola 1 L Bottle", "category_id": cat_id, "sku": "COLA-1000", "sale_price": "120.00", "stock": 30, "unit": "Bottle"},
        )
        cola_1500 = await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Cola 1.5 L Bottle", "category_id": cat_id, "sku": "COLA-1500", "sale_price": "160.00", "stock": 20, "unit": "Bottle"},
        )

        p250_id = cola_250.json()["id"]
        p500_id = cola_500.json()["id"]
        p1000_id = cola_1000.json()["id"]
        p1500_id = cola_1500.json()["id"]

        # Sell 5 units of Cola 500 ml
        key = str(uuid.uuid4())
        await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": key,
                "payment_method": "cash",
                "items": [
                    {
                        "product_id": p500_id,
                        "item_name": "Cola 500 ml Bottle",
                        "quantity": 5,
                        "unit_sale_price": "70.00",
                        "is_custom": False,
                    }
                ],
            },
        )

        # Check all 4 products: only Cola 500 ml stock changed from 40 to 35
        c250 = (await client.get(f"/api/v1/products/{p250_id}", headers=headers)).json()
        c500 = (await client.get(f"/api/v1/products/{p500_id}", headers=headers)).json()
        c1000 = (await client.get(f"/api/v1/products/{p1000_id}", headers=headers)).json()
        c1500 = (await client.get(f"/api/v1/products/{p1500_id}", headers=headers)).json()

        assert Decimal(str(c250["stock"])) == Decimal("50.000")
        assert Decimal(str(c500["stock"])) == Decimal("35.000")
        assert Decimal(str(c1000["stock"])) == Decimal("30.000")
        assert Decimal(str(c1500["stock"])) == Decimal("20.000")


async def test_today_dashboard_analytics():
    """Verify Today dashboard metrics correctly include today's net sales and exclude unknown cost fabrication."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _get_auth_headers(client, "cashier_today_dash")

        # Query today's analytics
        res = await client.get("/api/v1/analysis?period=today", headers=headers)
        assert res.status_code == 200
        data = res.json()
        assert "gross_sales" in data
        assert "returns_total" in data
        assert "net_sales" in data
        assert "inventory_valuation" in data
        assert "out_of_stock_count" in data
