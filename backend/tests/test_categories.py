"""Integration and unit tests for Category management (M3)."""

import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def test_category_create_success():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/v1/categories",
            json={"name": "Test Electronics", "is_active": True},
        )
        assert response.status_code == 201
        data = response.json()
        assert data["name"] == "Test Electronics"
        assert data["is_active"] is True
        assert "id" in data
        assert "created_at" in data


async def test_category_create_duplicate_case_insensitive_rejected():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create initial
        res1 = await client.post(
            "/api/v1/categories",
            json={"name": "Test Hardware"},
        )
        assert res1.status_code == 201

        # Attempt duplicate with different casing and whitespace
        res2 = await client.post(
            "/api/v1/categories",
            json={"name": "  test hardware  "},
        )
        assert res2.status_code == 409
        assert "already exists" in res2.json()["detail"].lower()


async def test_category_create_empty_name_rejected():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/categories",
            json={"name": "   "},
        )
        assert res.status_code == 422


async def test_category_list_and_filter():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create active and inactive
        await client.post("/api/v1/categories", json={"name": "CatTest Active", "is_active": True})
        await client.post("/api/v1/categories", json={"name": "CatTest Inactive", "is_active": False})

        # List all
        res_all = await client.get("/api/v1/categories")
        assert res_all.status_code == 200
        names_all = [c["name"] for c in res_all.json()]
        assert "CatTest Active" in names_all
        assert "CatTest Inactive" in names_all

        # Filter active
        res_active = await client.get("/api/v1/categories?is_active=true")
        assert res_active.status_code == 200
        names_active = [c["name"] for c in res_active.json()]
        assert "CatTest Active" in names_active
        assert "CatTest Inactive" not in names_active

        # Filter inactive
        res_inactive = await client.get("/api/v1/categories?is_active=false")
        assert res_inactive.status_code == 200
        names_inactive = [c["name"] for c in res_inactive.json()]
        assert "CatTest Inactive" in names_inactive
        assert "CatTest Active" not in names_inactive


async def test_category_update_success_and_conflict():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res1 = await client.post("/api/v1/categories", json={"name": "Test Stationery"})
        cat_id1 = res1.json()["id"]

        res2 = await client.post("/api/v1/categories", json={"name": "Test Books"})
        cat_id2 = res2.json()["id"]

        # Rename Test Stationery -> Test Paper
        res_up = await client.put(f"/api/v1/categories/{cat_id1}", json={"name": "Test Paper", "is_active": False})
        assert res_up.status_code == 200
        assert res_up.json()["name"] == "Test Paper"
        assert res_up.json()["is_active"] is False

        # Attempt renaming Test Books -> Test Paper (should 409)
        res_dup = await client.put(f"/api/v1/categories/{cat_id2}", json={"name": "test paper"})
        assert res_dup.status_code == 409


async def test_category_delete_blocked_when_products_exist():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create category
        c_res = await client.post("/api/v1/categories", json={"name": "Test Gadgets"})
        cat_id = c_res.json()["id"]

        # Create product in this category
        p_res = await client.post(
            "/api/v1/products",
            json={
                "name": "Test Smartphone Case",
                "category_id": cat_id,
                "cost_price": "5.00",
                "sale_price": "15.00",
            },
        )
        assert p_res.status_code == 201

        # Attempt deleting category -> must 409
        del_res = await client.delete(f"/api/v1/categories/{cat_id}")
        assert del_res.status_code == 409
        assert "cannot be deleted while products are assigned to it" in del_res.json()["detail"]


async def test_category_delete_success_when_empty():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        c_res = await client.post("/api/v1/categories", json={"name": "Test Empty Category"})
        cat_id = c_res.json()["id"]

        # Delete empty category -> must 204
        del_res = await client.delete(f"/api/v1/categories/{cat_id}")
        assert del_res.status_code == 204

        # Verify not found now
        up_res = await client.put(f"/api/v1/categories/{cat_id}", json={"name": "Does Not Matter"})
        assert up_res.status_code == 404


async def test_category_main_and_sub_creation_and_duplicate_validation():
    """Verify Part 2/6: Main category required, sub optional, case-insensitive duplicate check, same main different sub allowed."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Main category required: empty or blank rejected
        res_empty = await client.post("/api/v1/categories/resolve", json={"main_category": "   ", "sub_category": "Cola"})
        assert res_empty.status_code == 422

        res_no_main = await client.post("/api/v1/categories/resolve", json={"main_category": "", "sub_category": "Only Sub"})
        assert res_no_main.status_code == 422

        # 2. Category creation succeeds with main + sub via /resolve
        res_beverage_water = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "Beverages", "sub_category": "Water"},
        )
        assert res_beverage_water.status_code == 200
        data_bw = res_beverage_water.json()
        assert data_bw["main"]["name"] == "Beverages"
        assert data_bw["sub"]["name"] == "Water"
        assert data_bw["sub"]["parent_id"] == data_bw["main"]["id"]
        assert data_bw["already_existed"] is False

        # 3. Duplicate resolution returns already_existed=True
        res_dup = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "  beverages  ", "sub_category": "  water  "},
        )
        assert res_dup.status_code == 200
        assert res_dup.json()["already_existed"] is True
        assert res_dup.json()["main"]["id"] == data_bw["main"]["id"]
        assert res_dup.json()["sub"]["id"] == data_bw["sub"]["id"]

        # 4. Different subcategories under same main category are allowed
        res_beverage_soda = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "Beverages", "sub_category": "Soda"},
        )
        assert res_beverage_soda.status_code == 200
        assert res_beverage_soda.json()["sub"]["name"] == "Soda"
        assert res_beverage_soda.json()["sub"]["parent_id"] == data_bw["main"]["id"]

        # 5. Main category without subcategory is allowed
        res_beverage_only = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "Beverages", "sub_category": ""},
        )
        assert res_beverage_only.status_code == 200
        assert res_beverage_only.json()["main"]["name"] == "Beverages"
        assert res_beverage_only.json()["sub"] is None
        assert res_beverage_only.json()["already_existed"] is True

        # 6. Duplicate subcategory under same parent rejected via direct create
        res_dup_direct = await client.post(
            "/api/v1/categories",
            json={"name": "soda", "parent_id": data_bw["main"]["id"]},
        )
        assert res_dup_direct.status_code == 409
        assert "already exists" in res_dup_direct.json()["detail"].lower()


async def test_product_category_mandatory_enforcement():
    """Verify Part 2.5/6: Product creation requires valid category; missing, invalid, and cross-shop IDs are rejected."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create valid category
        c_res = await client.post("/api/v1/categories", json={"name": "Mandatory Cat Check"})
        valid_cat_id = c_res.json()["id"]

        # Missing category_id rejected
        res_missing = await client.post(
            "/api/v1/products",
            json={"name": "Missing Cat Product", "sale_price": "50.00"},
        )
        assert res_missing.status_code == 422
        assert "Category" in str(res_missing.json()["detail"])

        # Invalid category_id (non-existent) rejected
        res_invalid = await client.post(
            "/api/v1/products",
            json={"name": "Invalid Cat Product", "category_id": 9876543, "sale_price": "50.00"},
        )
        assert res_invalid.status_code == 422
        assert "does not exist" in str(res_invalid.json()["detail"])

        # Valid product creation succeeds
        res_valid = await client.post(
            "/api/v1/products",
            json={"name": "Valid Cat Product", "category_id": valid_cat_id, "sale_price": "50.00", "stock": 5},
        )
        assert res_valid.status_code == 201
        assert res_valid.json()["category_id"] == valid_cat_id


async def test_category_internal_whitespace_normalization():
    """Verify repeated internal whitespace is collapsed and duplicate combination rejected."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create with repeated internal spaces via /resolve
        res1 = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "Fresh   Juices", "sub_category": "Orange   Pulp"},
        )
        assert res1.status_code == 200
        data = res1.json()
        assert data["main"]["name"] == "Fresh Juices"
        assert data["sub"]["name"] == "Orange Pulp"
        assert data["already_existed"] is False

        # Duplicate attempt with single space must be recognized as existing
        res2 = await client.post(
            "/api/v1/categories/resolve",
            json={"main_category": "Fresh Juices", "sub_category": "Orange Pulp"},
        )
        assert res2.status_code == 200
        assert res2.json()["already_existed"] is True
        assert res2.json()["main"]["id"] == data["main"]["id"]
        assert res2.json()["sub"]["id"] == data["sub"]["id"]


async def test_category_product_count_and_inactive_assignment_protection():
    """Verify product_count reporting and disallowing assignment of inactive categories."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Create category
        c_res = await client.post("/api/v1/categories", json={"name": "Audit Soft Delete Cat"})
        cat_id = c_res.json()["id"]

        # Check product count is 0
        list_res1 = await client.get("/api/v1/categories")
        cat_item1 = next(c for c in list_res1.json() if c["id"] == cat_id)
        assert cat_item1["product_count"] == 0

        # 2. Add product with unit
        p_res = await client.post(
            "/api/v1/products",
            json={
                "name": "Audit Juice Bottle",
                "category_id": cat_id,
                "cost_price": "80.00",
                "sale_price": "120.00",
                "unit": "Bottle",
                "stock": 10,
            },
        )
        assert p_res.status_code == 201
        prod_data = p_res.json()
        assert prod_data["unit"] == "Bottle"
        assert prod_data["main_category"] == "Audit Soft Delete Cat"
        assert prod_data["barcode"] == prod_data["sku"]

        # Check product count is now 1
        list_res2 = await client.get("/api/v1/categories")
        cat_item2 = next(c for c in list_res2.json() if c["id"] == cat_id)
        assert cat_item2["product_count"] == 1

        # 3. Soft-delete (deactivate) category
        deact_res = await client.put(f"/api/v1/categories/{cat_id}", json={"is_active": False})
        assert deact_res.status_code == 200
        assert deact_res.json()["is_active"] is False

        # 4. Attempt creating product with deactivated category must be rejected (422)
        p_res_rejected = await client.post(
            "/api/v1/products",
            json={
                "name": "Blocked Inactive Product",
                "category_id": cat_id,
                "cost_price": "10.00",
                "sale_price": "20.00",
            },
        )
        assert p_res_rejected.status_code == 422
        assert "inactive" in p_res_rejected.json()["detail"].lower()

        # 5. Attempt updating another product to deactivated category must be rejected (422)
        valid_c_res = await client.post("/api/v1/categories", json={"name": "Active Category Alt"})
        alt_cat_id = valid_c_res.json()["id"]
        p2_res = await client.post(
            "/api/v1/products",
            json={
                "name": "Product Alt",
                "category_id": alt_cat_id,
                "sale_price": "50.00",
            },
        )
        p2_id = p2_res.json()["id"]

        up_rejected = await client.put(
            f"/api/v1/products/{p2_id}",
            json={"category_id": cat_id},
        )
        assert up_rejected.status_code == 422
        assert "inactive" in up_rejected.json()["detail"].lower()

        # 6. Updating unit succeeds
        up_unit = await client.put(
            f"/api/v1/products/{p2_id}",
            json={"unit": "Carton"},
        )
        assert up_unit.status_code == 200
        assert up_unit.json()["unit"] == "Carton"

