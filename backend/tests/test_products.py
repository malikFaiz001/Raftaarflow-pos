"""Integration and unit tests for Product catalog management (M3)."""

from decimal import Decimal
import re
import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def test_product_create_with_auto_generated_sku():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "ProdTest AutoSKU Cat"})
        cat_id = c_res.json()["id"]
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Wireless Mouse",
                "category_id": cat_id,
                "cost_price": "12.50",
                "sale_price": "25.00",
                "stock": 20,
                "min_stock": 5,
            },
        )
        assert res.status_code == 201
        data = res.json()
        assert data["name"] == "Test Wireless Mouse"
        assert Decimal(str(data["cost_price"])) == Decimal("12.50")
        assert Decimal(str(data["sale_price"])) == Decimal("25.00")
        assert data["stock"] == 20
        assert data["min_stock"] == 5
        assert data["is_active"] is True
        assert data["category_id"] == cat_id
        assert data["category_name"] == "ProdTest AutoSKU Cat"
        # Verify collision-resistant SKU pattern SKU-YYYYMMDD-XXXXX
        assert re.match(r"^SKU-\d{8}-[A-Z0-9]{5}$", data["sku"])


async def test_product_create_with_explicit_sku_and_category():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create category
        c_res = await client.post("/api/v1/categories", json={"name": "ProdTest Peripherals"})
        cat_id = c_res.json()["id"]

        # Create product
        res = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Mechanical Keyboard",
                "sku": "KB-MECH-001",
                "category_id": cat_id,
                "cost_price": "45.00",
                "sale_price": "89.99",
                "stock": 10,
                "min_stock": 3,
            },
        )
        assert res.status_code == 201
        data = res.json()
        assert data["sku"] == "KB-MECH-001"
        assert data["category_id"] == cat_id
        assert data["category_name"] == "ProdTest Peripherals"


async def test_product_create_duplicate_active_sku_rejected():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "ProdTest DupSKU Cat"})
        cat_id = c_res.json()["id"]
        res1 = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Product One",
                "sku": "DUPLICATE-SKU-01",
                "category_id": cat_id,
                "sale_price": "10.00",
            },
        )
        assert res1.status_code == 201

        # Attempt duplicate active SKU
        res2 = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Product Two",
                "sku": "duplicate-sku-01",
                "category_id": cat_id,
                "sale_price": "15.00",
            },
        )
        assert res2.status_code == 409
        assert "already exists" in res2.json()["detail"].lower()


async def test_product_inactive_sku_reuse_and_restoration_conflict():
    """Verify AUD-08: Inactive products release SKU, but reactivation is blocked if SKU is reused."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Step 1: Create active product A with SKU 'SHARED-SKU-99'
        c_res = await client.post("/api/v1/categories", json={"name": "ProdTest ReuseSKU Cat"})
        cat_id = c_res.json()["id"]
        res_a = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Product Alpha",
                "sku": "SHARED-SKU-99",
                "category_id": cat_id,
                "sale_price": "50.00",
            },
        )
        assert res_a.status_code == 201
        prod_a_id = res_a.json()["id"]

        # Step 2: Soft-deactivate product A (archive)
        res_archive = await client.patch(
            f"/api/v1/products/{prod_a_id}",
            json={"is_active": False},
        )
        assert res_archive.status_code == 200
        assert res_archive.json()["is_active"] is False

        # Step 3: Create active product B with same SKU 'SHARED-SKU-99' -> Must SUCCEED
        res_b = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Product Beta",
                "sku": "SHARED-SKU-99",
                "category_id": cat_id,
                "sale_price": "60.00",
            },
        )
        assert res_b.status_code == 201
        prod_b_id = res_b.json()["id"]

        # Step 4: Attempt to reactivate product A while product B holds active SKU -> Must FAIL with 409
        res_restore_fail = await client.patch(
            f"/api/v1/products/{prod_a_id}",
            json={"is_active": True},
        )
        assert res_restore_fail.status_code == 409
        assert "Cannot restore product: SKU is already assigned to an active product" in res_restore_fail.json()["detail"]

        # Step 5: Deactivate product B
        res_archive_b = await client.patch(
            f"/api/v1/products/{prod_b_id}",
            json={"is_active": False},
        )
        assert res_archive_b.status_code == 200

        # Step 6: Now reactivate product A -> Must SUCCEED
        res_restore_ok = await client.patch(
            f"/api/v1/products/{prod_a_id}",
            json={"is_active": True},
        )
        assert res_restore_ok.status_code == 200
        assert res_restore_ok.json()["is_active"] is True


async def test_product_validation_errors():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Negative sale price
        res_neg = await client.post(
            "/api/v1/products",
            json={"name": "Test Neg Price", "sale_price": "-5.00"},
        )
        assert res_neg.status_code == 422

        # Invalid category ID
        res_cat = await client.post(
            "/api/v1/products",
            json={"name": "Test Invalid Cat", "category_id": 999999},
        )
        assert res_cat.status_code in (422, 404)


async def test_product_listing_and_filtering_and_deterministic_order():
    """Verify filtering and AUD-01: deterministic sort order (name ASC, id ASC)."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create category
        c_res = await client.post("/api/v1/categories", json={"name": "ProdTest Audio"})
        cat_id = c_res.json()["id"]
        c_res2 = await client.post("/api/v1/categories", json={"name": "ProdTest Earbuds"})
        cat_id2 = c_res2.json()["id"]

        # Create products: B, A, C (with same name prefix)
        await client.post("/api/v1/products", json={"name": "Test Zebra Speaker", "category_id": cat_id, "sale_price": "30.00"})
        await client.post("/api/v1/products", json={"name": "Test Alpha Speaker", "category_id": cat_id, "sale_price": "20.00"})
        await client.post("/api/v1/products", json={"name": "Test Beta Earbuds", "category_id": cat_id2, "sale_price": "15.00"})

        # Query with search
        res_search = await client.get("/api/v1/products?query=Speaker")
        assert res_search.status_code == 200
        names = [p["name"] for p in res_search.json()]
        assert "Test Alpha Speaker" in names
        assert "Test Zebra Speaker" in names
        assert "Test Beta Earbuds" not in names
        # Verify alphabetical order
        assert names.index("Test Alpha Speaker") < names.index("Test Zebra Speaker")

        # Query by category
        res_cat = await client.get(f"/api/v1/products?category_id={cat_id}")
        assert res_cat.status_code == 200
        assert len(res_cat.json()) == 2
        for p in res_cat.json():
            assert p["category_id"] == cat_id
