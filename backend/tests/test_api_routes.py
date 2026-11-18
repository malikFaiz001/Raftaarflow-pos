"""Verification of runtime FastAPI routes and OpenAPI documentation."""

import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app


def test_runtime_route_registration():
    """Verify that all M3 endpoint paths are mounted in the FastAPI application via OpenAPI schema."""
    paths = set(app.openapi().get("paths", {}).keys())

    required_paths = {
        "/health",
        "/ready",
        "/api/v1/health",
        "/api/v1/ready",
        "/api/v1/categories",
        "/api/v1/categories/{category_id}",
        "/api/v1/products",
        "/api/v1/products/{product_id}",
        "/api/v1/settings",
    }
    for path in required_paths:
        assert path in paths, f"Expected route {path} is not in registered OpenAPI paths!"


def test_openapi_schema_completeness():
    """Verify OpenAPI 3.1.0 specification schema contains all M3 endpoints."""
    schema = app.openapi()
    assert schema["info"]["title"] == "LumaPOS"
    paths = schema.get("paths", {})

    required_endpoints = [
        "/api/v1/categories",
        "/api/v1/categories/{category_id}",
        "/api/v1/products",
        "/api/v1/products/{product_id}",
        "/api/v1/settings",
    ]
    for ep in required_endpoints:
        assert ep in paths, f"OpenAPI missing endpoint {ep}"


@pytest.mark.asyncio
async def test_live_http_request_roundtrip():
    """Verify actual HTTP roundtrip calls through FastAPI app ASGI transport."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Health check
        h_res = await client.get("/api/v1/health")
        assert h_res.status_code == 200
        assert h_res.json() == {"status": "healthy"}

        # 2. Categories
        c_res = await client.get("/api/v1/categories")
        assert c_res.status_code == 200
        assert isinstance(c_res.json(), list)

        # 3. Products
        p_res = await client.get("/api/v1/products")
        assert p_res.status_code == 200
        assert isinstance(p_res.json(), list)

        # 4. Settings
        s_res = await client.get("/api/v1/settings")
        assert s_res.status_code == 200
        assert s_res.json()["id"] == 1
