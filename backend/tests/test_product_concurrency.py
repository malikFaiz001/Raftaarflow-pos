"""Integration tests for product optimistic concurrency and versioning (M3)."""

import asyncio
import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def _get_or_create_category(client: AsyncClient) -> int:
    res = await client.get("/api/v1/categories")
    cats = res.json() if res.status_code == 200 else []
    if cats:
        return cats[0]["id"]
    new_c = await client.post("/api/v1/categories", json={"name": "Concurrency Test Cat"})
    return new_c.json()["id"]


async def test_product_initial_version_is_one():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await _get_or_create_category(client)
        res = await client.post(
            "/api/v1/products",
            json={"name": "Versioned Product 1", "category_id": cat_id, "sale_price": "19.99"},
        )
        assert res.status_code == 201
        data = res.json()
        assert data["version"] == 1


async def test_product_update_increments_version_success():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await _get_or_create_category(client)
        # Create product (version 1)
        res = await client.post(
            "/api/v1/products",
            json={"name": "Versioned Product 2", "category_id": cat_id, "sale_price": "20.00"},
        )
        product_id = res.json()["id"]
        assert res.json()["version"] == 1

        # Update 1: Supply expected_version = 1
        res_up1 = await client.put(
            f"/api/v1/products/{product_id}",
            json={"name": "Versioned Product 2 - V2", "version": 1},
        )
        assert res_up1.status_code == 200
        assert res_up1.json()["version"] == 2

        # Update 2: Supply expected_version = 2
        res_up2 = await client.put(
            f"/api/v1/products/{product_id}",
            json={"name": "Versioned Product 2 - V3", "version": 2},
        )
        assert res_up2.status_code == 200
        assert res_up2.json()["version"] == 3


async def test_product_update_stale_version_returns_409_conflict():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await _get_or_create_category(client)
        res = await client.post(
            "/api/v1/products",
            json={"name": "Versioned Product 3", "category_id": cat_id, "sale_price": "30.00"},
        )
        product_id = res.json()["id"]

        # Attempt update with stale version 99
        res_fail = await client.put(
            f"/api/v1/products/{product_id}",
            json={"name": "Conflict Attempt", "version": 99},
        )
        assert res_fail.status_code == 409
        assert "version conflict" in res_fail.json()["detail"].lower()

        # Attempt update via query parameter expected_version = 0
        res_fail_qp = await client.put(
            f"/api/v1/products/{product_id}?expected_version=0",
            json={"name": "Conflict Attempt QP"},
        )
        assert res_fail_qp.status_code == 409


async def test_concurrent_updates_prevent_silent_overwrite():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cat_id = await _get_or_create_category(client)
        res = await client.post(
            "/api/v1/products",
            json={"name": "Concurrent Target", "category_id": cat_id, "sale_price": "100.00"},
        )
        product_id = res.json()["id"]
        initial_version = res.json()["version"]

        # Simulate two concurrent requests both holding initial_version
        async def update_worker(new_name: str):
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                return await c.put(
                    f"/api/v1/products/{product_id}",
                    json={"name": new_name, "version": initial_version},
                )

        results = await asyncio.gather(
            update_worker("Winner One"),
            update_worker("Winner Two"),
            return_exceptions=True,
        )

        statuses = [r.status_code for r in results if not isinstance(r, Exception)]
        # Exactly one must succeed (200) and the other must be rejected (409)
        assert 200 in statuses
        assert 409 in statuses
