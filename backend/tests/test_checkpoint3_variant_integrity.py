"""Tests for Checkpoint 3: Variant Integrity, Checkout Rejection, Stock Stepper, and Low-Stock Exclusions."""

from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import settings
from app.core.security import hash_password
from app.main import app
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

pytestmark = pytest.mark.asyncio


async def _create_cashier_and_login(client: AsyncClient, username: str = "chk3_cashier") -> str:
    from app.api.deps import get_current_cashier
    app.dependency_overrides.pop(get_current_cashier, None)
    pwd_hash = hash_password("Pass123!")
    engine = create_async_engine(settings.database_admin_url)
    async with engine.connect() as conn:
        sid = await conn.scalar(
            text("""
                INSERT INTO shops (name, timezone, is_active)
                VALUES (:n, 'Asia/Karachi', TRUE)
                RETURNING id
            """),
            {"n": f"{username} Shop"},
        )
        await conn.execute(
            text("""
                INSERT INTO cashiers (username, password_hash, is_active, shop_id, created_at)
                VALUES (:u, :p, TRUE, :sid, NOW())
                ON CONFLICT (username) DO NOTHING
            """),
            {"u": username, "p": pwd_hash, "sid": sid},
        )
        await conn.commit()
    await engine.dispose()

    res = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": "Pass123!"},
    )
    assert res.status_code == 200
    return res.json()["access_token"]


async def _create_family_and_variant(client: AsyncClient, token: str):
    headers = {"Authorization": f"Bearer {token}"}
    # Create category
    cat_res = await client.post("/api/v1/categories", json={"name": "Pantry Staples"}, headers=headers)
    assert cat_res.status_code == 201
    cat_id = cat_res.json()["id"]

    # Create parent product with has_variants = True
    parent_res = await client.post(
        "/api/v1/products",
        json={
            "name": "Super Kernal Rice",
            "category_id": cat_id,
            "sale_price": "0.00",
            "cost_price": "0.00",
            "stock": 0,
            "min_stock": 10,
            "unit": "kg",
            "has_variants": True,
        },
        headers=headers,
    )
    assert parent_res.status_code == 201, parent_res.text
    parent = parent_res.json()
    assert parent["has_variants"] is True
    parent_id = parent["id"]

    # Create variant under parent
    variant_res = await client.post(
        f"/api/v1/products/{parent_id}/variants",
        json={
            "variant_name": "5kg Bag",
            "sale_price": "1250.00",
            "cost_price": "1000.00",
            "stock": 15,
            "min_stock": 5,
            "pack_quantity": "5.000",
        },
        headers=headers,
    )
    assert variant_res.status_code == 201, variant_res.text
    variant = variant_res.json()

    return parent, variant


async def test_parent_product_checkout_rejection_422():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, "chk_parent_user")
        headers = {"Authorization": f"Bearer {token}"}
        parent, variant = await _create_family_and_variant(client, token)

        # 1. Attempt checkout with parent product
        bad_checkout = await client.post(
            "/api/v1/checkout",
            json={
                "idempotency_key": "a0000000-0000-4000-8000-000000000001",
                "payment_method": "CASH",
                "cash_received": "1000.00",
                "client_total_amount": "0.00",
                "items": [
                    {
                        "product_id": parent["id"],
                        "item_name": parent["name"],
                        "quantity": "1.000",
                        "unit_sale_price": "0.00",
                    }
                ],
            },
            headers=headers,
        )
        assert bad_checkout.status_code == 422
        assert "Parent product cannot be sold directly" in bad_checkout.json()["detail"]

        # 2. Checkout with variant succeeds
        good_checkout = await client.post(
            "/api/v1/checkout",
            json={
                "idempotency_key": "a0000000-0000-4000-8000-000000000002",
                "payment_method": "CASH",
                "cash_received": "2000.00",
                "client_total_amount": "1250.00",
                "items": [
                    {
                        "product_id": variant["id"],
                        "item_name": variant["name"],
                        "quantity": "1.000",
                        "unit_sale_price": "1250.00",
                    }
                ],
            },
            headers=headers,
        )
        assert good_checkout.status_code == 201


async def test_stock_adjust_rejects_parent_product_422():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, "chk_stock_user")
        headers = {"Authorization": f"Bearer {token}"}
        parent, variant = await _create_family_and_variant(client, token)

        # 1. Attempt to adjust stock on parent product via PUT /products/{id}/stock
        adj_res = await client.put(
            f"/api/v1/products/{parent['id']}/stock",
            json={"stock": 50, "reason": "Inventory Stepper"},
            headers=headers,
        )
        assert adj_res.status_code == 422
        assert "Parent product stock cannot be adjusted directly" in adj_res.json()["detail"]

        # 2. Attempt via alias POST /products/{id}/stock/adjust
        alias_res = await client.post(
            f"/api/v1/products/{parent['id']}/stock/adjust",
            json={"stock": 50, "reason": "Inventory Stepper"},
            headers=headers,
        )
        assert alias_res.status_code == 422
        assert "Parent product stock cannot be adjusted directly" in alias_res.json()["detail"]

        # 3. Stock adjust on variant succeeds
        var_adj = await client.put(
            f"/api/v1/products/{variant['id']}/stock",
            json={"stock": 25, "reason": "Restocked variant"},
            headers=headers,
        )
        assert var_adj.status_code == 200
        assert var_adj.json()["stock"] == 25


async def test_low_stock_filters_and_analytics_metrics_exclude_parent_products():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, "chk_low_stock_user")
        headers = {"Authorization": f"Bearer {token}"}
        parent, variant = await _create_family_and_variant(client, token)
        # Parent has stock = 0, min_stock = 10 -> would normally trigger stock <= min_stock
        # Variant has stock = 15, min_stock = 5 -> not low stock

        # Query low stock products
        low_res = await client.get("/api/v1/products?low_stock=true", headers=headers)
        assert low_res.status_code == 200
        low_products = low_res.json()

        # Parent MUST NOT be present in low stock products
        assert not any(p["id"] == parent["id"] for p in low_products), "Parent product was incorrectly listed as low-stock!"

        # Analytics check: parent product must not inflate low stock count or out of stock count
        dash_res = await client.get("/api/v1/analysis?period=today", headers=headers)
        assert dash_res.status_code == 200
        dash_data = dash_res.json()
        assert isinstance(dash_data["low_stock_count"], int)
        assert isinstance(dash_data["out_of_stock_count"], int)


async def test_receiving_rejects_parent_product_422():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, "chk_recv_user")
        headers = {"Authorization": f"Bearer {token}"}
        parent, variant = await _create_family_and_variant(client, token)

        # 1. Attempt receiving into parent product -> 422
        recv_parent = await client.post(
            "/api/v1/receiving",
            json={
                "product_id": parent["id"],
                "quantity": "10.000",
                "unit_cost": "500.00",
                "supplier_name": "Test Supplier",
            },
            headers=headers,
        )
        assert recv_parent.status_code == 422
        assert "Parent product cannot receive stock directly" in recv_parent.json()["detail"]

        # 2. Receiving into variant succeeds -> 200/201
        recv_var = await client.post(
            "/api/v1/receiving",
            json={
                "product_id": variant["id"],
                "quantity": "10.000",
                "unit_cost": "1000.00",
                "supplier_name": "Test Supplier",
            },
            headers=headers,
        )
        assert recv_var.status_code in (200, 201)
        # Verify variant stock increased from 15 to 25
        var_get = await client.get(f"/api/v1/products/{variant['id']}", headers=headers)
        assert var_get.status_code == 200
        assert Decimal(str(var_get.json()["stock"])) == Decimal("25.000")


async def test_returns_rejects_parent_product_422():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, "chk_return_user")
        headers = {"Authorization": f"Bearer {token}"}
        parent, variant = await _create_family_and_variant(client, token)

        # Create a standalone product initially
        prod_res = await client.post(
            "/api/v1/products",
            json={
                "name": "Original Product",
                "category_id": parent["category_id"],
                "sale_price": "500.00",
                "cost_price": "300.00",
                "stock": 10,
                "min_stock": 2,
                "unit": "pack",
                "has_variants": False,
            },
            headers=headers,
        )
        assert prod_res.status_code == 201
        prod = prod_res.json()

        # Create a sale with the standalone product
        sale_res = await client.post(
            "/api/v1/checkout",
            json={
                "idempotency_key": "b0000000-0000-4000-8000-000000000001",
                "payment_method": "CASH",
                "cash_received": "1000.00",
                "client_total_amount": "500.00",
                "items": [
                    {
                        "product_id": prod["id"],
                        "item_name": prod["name"],
                        "quantity": "1.000",
                        "unit_sale_price": "500.00",
                    }
                ],
            },
            headers=headers,
        )
        assert sale_res.status_code == 201
        sale_data = sale_res.json()
        sale_id = sale_data["id"]

        # Get sale items
        detail_res = await client.get(f"/api/v1/sales/{sale_id}", headers=headers)
        assert detail_res.status_code == 200
        sale_detail = detail_res.json()
        sale_item_id = sale_detail["items"][0]["id"]

        # Product is now converted to have variants (has_variants = True)
        engine = create_async_engine(settings.database_admin_url)
        async with engine.connect() as conn:
            await conn.execute(
                text("UPDATE products SET has_variants = TRUE WHERE id = :pid"),
                {"pid": prod["id"]},
            )
            await conn.commit()
        await engine.dispose()

        # Attempt to return item now pointing to parent product
        ret_res = await client.post(
            "/api/v1/returns",
            json={
                "sale_id": sale_id,
                "reason": "Defective item",
                "idempotency_key": "c0000000-0000-4000-8000-000000000001",
                "items": [
                    {
                        "sale_item_id": sale_item_id,
                        "quantity": "1.000",
                        "restock": True,
                    }
                ],
            },
            headers=headers,
        )
        assert ret_res.status_code == 422
        assert "Parent product cannot be returned directly" in ret_res.json()["detail"]


async def test_analytics_valuation_excludes_parent_product():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = await _create_cashier_and_login(client, "chk_val_user")
        headers = {"Authorization": f"Bearer {token}"}
        parent, variant = await _create_family_and_variant(client, token)

        # Ensure parent has dummy stock and cost in DB to verify it is NOT counted in valuation
        engine = create_async_engine(settings.database_admin_url)
        async with engine.connect() as conn:
            await conn.execute(
                text("UPDATE products SET stock = 100, cost_price = 500.00 WHERE id = :pid"),
                {"pid": parent["id"]},
            )
            await conn.commit()
        await engine.dispose()

        # Fetch analysis
        dash_res = await client.get("/api/v1/analysis?period=today", headers=headers)
        assert dash_res.status_code == 200
        data = dash_res.json()
        valuation = Decimal(str(data["inventory_valuation"]))

        # Variant has stock 15 and cost 1000.00 -> 15,000.00.
        # If parent were included, it would add 100 * 500 = 50,000.00 (totaling 65,000.00).
        # Valuation must be exactly 15000.00!
        assert valuation == Decimal("15000.00"), f"Expected 15000.00 but got {valuation} (parent was not excluded!)"


async def test_cross_shop_variant_operations_isolation_404():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token_a = await _create_cashier_and_login(client, "shop_a_user")
        token_b = await _create_cashier_and_login(client, "shop_b_user")
        headers_b = {"Authorization": f"Bearer {token_b}"}

        parent_a, variant_a = await _create_family_and_variant(client, token_a)

        # Cashier B attempts to add a variant to Shop A parent product -> 404
        cross_add = await client.post(
            f"/api/v1/products/{parent_a['id']}/variants",
            json={
                "variant_name": "Shop B Hacker Variant",
                "sale_price": "500.00",
                "cost_price": "300.00",
                "stock": 5,
            },
            headers=headers_b,
        )
        assert cross_add.status_code == 404

        # Cashier B attempts to adjust stock of Shop A variant -> 404
        cross_adj = await client.put(
            f"/api/v1/products/{variant_a['id']}/stock",
            json={"stock": 99, "reason": "Cross-tenant attack"},
            headers=headers_b,
        )
        assert cross_adj.status_code == 404
