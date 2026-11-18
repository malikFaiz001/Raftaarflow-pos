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
