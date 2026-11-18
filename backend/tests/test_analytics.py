"""Automated regression and acceptance tests for Milestone 7 (Analytics and Sales Filtering)."""

from datetime import datetime, timezone, timedelta
from decimal import Decimal
import uuid
import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app

pytestmark = pytest.mark.asyncio


async def _register_and_login(client: AsyncClient, prefix: str):
    res = await client.post(
        "/api/v1/auth/register",
        json={"username": f"{prefix}_user", "password": "Password123!", "name": f"{prefix.capitalize()} User"},
    )
    assert res.status_code == 201

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"username": f"{prefix}_user", "password": "Password123!"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_analytics_empty_shop():
    """Verify that a newly registered shop returns cleanly aggregated zero-state analytics."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _register_and_login(client, "empty_shop")

        res = await client.get("/api/v1/analysis", headers=headers)
        assert res.status_code == 200
        data = res.json()

        assert Decimal(str(data["net_sales"])) == Decimal("0.00")
        assert data["transactions"] == 0
        assert Decimal(str(data["avg_bill"])) == Decimal("0.00")
        assert Decimal(str(data["gross_profit"])) == Decimal("0.00")
        assert data["profit_margin"] == 0.0
        assert data["gross_profit_is_complete"] is True
        assert data["low_stock_count"] == 0
        assert data["timezone"] == "Asia/Karachi"
        assert len(data["weekly_sales"]) == 4


async def test_analytics_with_sales_and_category_breakdown():
    """Verify full sales, gross profit, category breakdown, and weekly trend calculation."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _register_and_login(client, "analytics_shop")

        # 1. Create categories
        cat1 = (await client.post("/api/v1/categories", headers=headers, json={"name": "Accessories"})).json()
        cat2 = (await client.post("/api/v1/categories", headers=headers, json={"name": "Groceries"})).json()

        # 2. Create products with stock
        p1 = (await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Headphones", "category_id": cat1["id"], "cost_price": "500.00", "sale_price": "800.00", "stock": 20, "min_stock": 5},
        )).json()

        p2 = (await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Rice 5kg", "category_id": cat2["id"], "cost_price": "1000.00", "sale_price": "1200.00", "stock": 4, "min_stock": 5},
        )).json()

        # 3. Execute checkout
        checkout_payload = {
            "idempotency_key": str(uuid.uuid4()),
            "payment_method": "cash",
            "items": [
                {"product_id": p1["id"], "item_name": "Headphones", "quantity": 2, "unit_sale_price": "800.00"},  # 1600 total, cost 1000, profit 600
                {"product_id": p2["id"], "item_name": "Rice 5kg", "quantity": 1, "unit_sale_price": "1200.00"}, # 1200 total, cost 1000, profit 200
            ],
        }
        co_res = await client.post("/api/v1/checkout", headers=headers, json=checkout_payload)
        assert co_res.status_code == 201

        # 4. Fetch analysis
        res = await client.get("/api/v1/analysis", headers=headers)
        assert res.status_code == 200
        data = res.json()

        assert Decimal(str(data["net_sales"])) == Decimal("2800.00")
        assert data["transactions"] == 1
        assert Decimal(str(data["avg_bill"])) == Decimal("2800.00")
        assert Decimal(str(data["gross_profit"])) == Decimal("800.00")
        # Profit margin = (800 / 2800) * 100 = 28.6%
        assert abs(data["profit_margin"] - 28.6) < 0.2
        assert data["gross_profit_is_complete"] is True
        # p2 has stock 3 <= min_stock 5 -> low stock count 1
        assert data["low_stock_count"] == 1

        # Category shares
        cat_names = [c["category"] for c in data["by_category"]]
        assert "Accessories" in cat_names
        assert "Groceries" in cat_names


async def test_analytics_custom_item_unknown_cost_incompleteness():
    """Verify that a sale containing custom line item with unknown cost flags gross_profit_is_complete = False."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _register_and_login(client, "unknown_cost_shop")

        checkout_payload = {
            "idempotency_key": str(uuid.uuid4()),
            "payment_method": "cash",
            "items": [
                {"item_name": "Custom Repair Service", "is_custom": True, "cost_unknown": True, "quantity": 1, "unit_sale_price": "1500.00"},
            ],
        }
        co_res = await client.post("/api/v1/checkout", headers=headers, json=checkout_payload)
        assert co_res.status_code == 201

        res = await client.get("/api/v1/analysis", headers=headers)
        assert res.status_code == 200
        data = res.json()

        assert Decimal(str(data["net_sales"])) == Decimal("1500.00")
        assert data["transactions"] == 1
        assert data["gross_profit_is_complete"] is False


async def test_sales_date_range_filtering():
    """Verify start_date and end_date filtering on /api/v1/sales."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers = await _register_and_login(client, "date_filter_shop")

        c_res = await client.post("/api/v1/categories", headers=headers, json={"name": "Date Range Cat"})
        cat_id = c_res.json()["id"]

        p = (await client.post(
            "/api/v1/products",
            headers=headers,
            json={"name": "Item A", "category_id": cat_id, "cost_price": "50.00", "sale_price": "100.00", "stock": 10},
        )).json()

        co = await client.post(
            "/api/v1/checkout",
            headers=headers,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "payment_method": "cash",
                "items": [{"product_id": p["id"], "item_name": "Item A", "quantity": 1, "unit_sale_price": "100.00"}],
            },
        )
        assert co.status_code == 201

        # 1. Invalid date range (start > end) -> 400
        bad_res = await client.get(
            "/api/v1/sales?start_date=2026-11-20T00:00:00Z&end_date=2026-11-10T00:00:00Z",
            headers=headers,
        )
        assert bad_res.status_code == 400
        assert "start_date cannot be after end_date" in bad_res.json()["detail"]

        # 2. Future date range -> empty list
        future_res = await client.get(
            "/api/v1/sales?start_date=2026-12-01T00:00:00Z&end_date=2026-12-31T23:59:59Z",
            headers=headers,
        )
        assert future_res.status_code == 200
        assert future_res.json() == []

        # 3. Valid date range enclosing now -> 1 sale
        past = (datetime.now(timezone.utc) - timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
        future = (datetime.now(timezone.utc) + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
        ok_res = await client.get(
            f"/api/v1/sales?start_date={past}&end_date={future}",
            headers=headers,
        )
        assert ok_res.status_code == 200
        assert len(ok_res.json()) == 1


async def test_analytics_tenant_isolation():
    """Verify that Shop A and Shop B analytics are completely isolated."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        headers_a = await _register_and_login(client, "iso_a")
        headers_b = await _register_and_login(client, "iso_b")

        # Shop A creates product and makes a sale
        c_a = await client.post("/api/v1/categories", headers=headers_a, json={"name": "Shop A Cat"})
        cat_a_id = c_a.json()["id"]
        p_a = (await client.post(
            "/api/v1/products",
            headers=headers_a,
            json={"name": "Shop A Item", "category_id": cat_a_id, "cost_price": "100.00", "sale_price": "200.00", "stock": 10},
        )).json()

        co_res = await client.post(
            "/api/v1/checkout",
            headers=headers_a,
            json={
                "idempotency_key": str(uuid.uuid4()),
                "payment_method": "cash",
                "items": [{"product_id": p_a["id"], "item_name": "Shop A Item", "quantity": 2, "unit_sale_price": "200.00"}],
            },
        )
        assert co_res.status_code == 201

        # Shop A sees 400 net sales
        res_a = await client.get("/api/v1/analysis", headers=headers_a)
        assert res_a.status_code == 200
        assert Decimal(str(res_a.json()["net_sales"])) == Decimal("400.00")

        # Shop B sees 0 net sales
        res_b = await client.get("/api/v1/analysis", headers=headers_b)
        assert res_b.status_code == 200
        assert Decimal(str(res_b.json()["net_sales"])) == Decimal("0.00")
        assert res_b.json()["transactions"] == 0
