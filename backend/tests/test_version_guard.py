"""Tests for minimum supported mobile app version enforcement (PROP-14)."""

import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app

pytestmark = pytest.mark.asyncio


async def test_version_guard_rejects_outdated_mobile_version_with_426():
    """Verify that clients sending X-App-Version lower than min_supported_mobile_version receive HTTP 426."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Outdated client version 0.1.0 (min is 0.2.0)
        res = await client.post(
            "/api/v1/auth/login",
            headers={"X-App-Version": "0.1.0"},
            json={"username": "anyuser", "password": "anypassword"},
        )
        assert res.status_code == 426
        assert res.headers.get("x-upgrade-required") == "true"
        data = res.json()
        assert data["code"] == "APP_UPGRADE_REQUIRED"
        assert data["detail"] == "upgrade_required"
        assert "min_version" in data


async def test_version_guard_permits_current_or_higher_version():
    """Verify that clients sending X-App-Version >= min_supported_mobile_version pass through."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Client version matches minimum
        res = await client.post(
            "/api/v1/auth/login",
            headers={"X-App-Version": "0.2.0"},
            json={"username": "nonexistent_probe", "password": "wrongpassword"},
        )
        # Should reach auth handler (401 invalid credentials, not 426)
        assert res.status_code == 401


async def test_version_guard_exempts_health_probes():
    """Verify that health and readiness endpoints are exempt from version guard."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/health", headers={"X-App-Version": "0.0.1"})
        assert res.status_code == 200
        assert res.json() == {"status": "healthy"}

        res_v1 = await client.get("/api/v1/health", headers={"X-App-Version": "0.0.1"})
        assert res_v1.status_code == 200
        assert res_v1.json() == {"status": "healthy"}


async def test_version_guard_permits_missing_version_header_for_legacy_clients():
    """Verify that legacy clients or CLI scripts omitting X-App-Version are permitted (PROP-14)."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Request with no X-App-Version header
        res = await client.post(
            "/api/v1/auth/login",
            json={"username": "legacy_client_probe", "password": "wrongpassword"},
        )
        # Should reach auth handler (401 invalid credentials, not 426 upgrade required)
        assert res.status_code == 401

