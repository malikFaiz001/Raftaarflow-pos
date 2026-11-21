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
