"""Tests for login rate limiting lockout and security headers."""

import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app
from app.services.auth_service import AuthService

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    """Ensure rate limiter dictionary is clean before and after each test."""
    AuthService.reset_rate_limits()
    yield
    AuthService.reset_rate_limits()


async def test_security_headers_present_on_all_responses():
    """Verify security headers are attached by the security headers middleware."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/health")
        assert response.status_code == 200
        assert response.headers.get("x-content-type-options") == "nosniff"
        assert response.headers.get("x-frame-options") == "DENY"
        assert response.headers.get("referrer-policy") == "strict-origin-when-cross-origin"


async def test_login_rate_limiting_locks_out_after_five_failed_attempts():
    """Verify that 5 failed login attempts trigger HTTP 429 with Retry-After header."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Register a test cashier
        reg_res = await client.post(
            "/api/v1/auth/register",
            json={
                "name": "Sec Test Cashier",
                "username": "sectestcashier",
                "password": "Password123!",
                "shop_name": "Sec Test Shop",
            },
        )
        assert reg_res.status_code == 201

        # First 4 failed attempts should return HTTP 401
        for attempt in range(1, 5):
            res = await client.post(
                "/api/v1/auth/login",
                json={"username": "sectestcashier", "password": "WrongPassword!"},
            )
            assert res.status_code == 401, f"Attempt {attempt} expected 401, got {res.status_code}"

        # 5th failed attempt should trigger lockout with HTTP 429
        res_5th = await client.post(
            "/api/v1/auth/login",
            json={"username": "sectestcashier", "password": "WrongPassword!"},
        )
        assert res_5th.status_code == 429
        assert "Retry-After" in res_5th.headers
        data = res_5th.json()
        assert "locked for 60 seconds" in data["detail"]["message"].lower() or "too many failed" in data["detail"]["message"].lower()
        assert data["detail"]["retry_after_seconds"] > 0

        # 6th attempt (even with correct password) must be rejected with 429 while locked out
        res_6th = await client.post(
            "/api/v1/auth/login",
            json={"username": "sectestcashier", "password": "Password123!"},
        )
        assert res_6th.status_code == 429
        assert "Retry-After" in res_6th.headers


async def test_login_success_clears_failed_attempts():
    """Verify that a successful login resets the failed attempts counter."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        reg_res = await client.post(
            "/api/v1/auth/register",
            json={
                "name": "Reset Test Cashier",
                "username": "resetcashier",
                "password": "Password123!",
                "shop_name": "Reset Shop",
            },
        )
        assert reg_res.status_code == 201

        # 3 failed attempts
        for _ in range(3):
            res = await client.post(
                "/api/v1/auth/login",
                json={"username": "resetcashier", "password": "BadPassword!"},
            )
            assert res.status_code == 401

        # Successful login resets the counter
        ok_res = await client.post(
            "/api/v1/auth/login",
            json={"username": "resetcashier", "password": "Password123!"},
        )
        assert ok_res.status_code == 200

        # Next failed attempt should be attempt #1 (HTTP 401, not locked out)
        res_after = await client.post(
            "/api/v1/auth/login",
            json={"username": "resetcashier", "password": "BadPassword!"},
        )
        assert res_after.status_code == 401
