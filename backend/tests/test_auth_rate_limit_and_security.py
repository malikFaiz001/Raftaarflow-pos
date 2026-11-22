"""Tests for login rate limiting lockout by (username, client_ip), registration rate limiting, security headers, and stack-trace sanitization."""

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
            headers={"X-Forwarded-For": "10.0.0.1"},
            json={
                "name": "Sec Test Cashier",
                "username": "sectestcashier",
                "password": "Password123!",
                "shop_name": "Sec Test Shop",
            },
        )
        assert reg_res.status_code == 201

        # First 4 failed attempts from IP 10.0.0.1 should return HTTP 401
        for attempt in range(1, 5):
            res = await client.post(
                "/api/v1/auth/login",
                headers={"X-Forwarded-For": "10.0.0.1"},
                json={"username": "sectestcashier", "password": "WrongPassword!"},
            )
            assert res.status_code == 401, f"Attempt {attempt} expected 401, got {res.status_code}"
            assert res.json()["detail"] == "Invalid username or password"

        # 5th failed attempt from 10.0.0.1 should trigger lockout with HTTP 429
        res_5th = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "10.0.0.1"},
            json={"username": "sectestcashier", "password": "WrongPassword!"},
        )
        assert res_5th.status_code == 429
        assert "Retry-After" in res_5th.headers
        data = res_5th.json()
        assert "locked for 60 seconds" in data["detail"]["message"].lower() or "too many failed" in data["detail"]["message"].lower()
        assert data["detail"]["retry_after_seconds"] > 0

        # 6th attempt from 10.0.0.1 must be rejected with 429 while locked out
        res_6th = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "10.0.0.1"},
            json={"username": "sectestcashier", "password": "Password123!"},
        )
        assert res_6th.status_code == 429
        assert "Retry-After" in res_6th.headers


async def test_ip_and_user_lockout_independence():
    """Verify that an attacker on IP A cannot lock out the legitimate user on IP B."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Register a cashier
        reg_res = await client.post(
            "/api/v1/auth/register",
            headers={"X-Forwarded-For": "192.168.1.10"},
            json={
                "name": "Shopkeeper",
                "username": "shopkeeper",
                "password": "CorrectPassword123!",
                "shop_name": "Store",
            },
        )
        assert reg_res.status_code == 201

        # Attacker on IP 203.0.113.5 spam 5 failed attempts against 'shopkeeper'
        for _ in range(5):
            res = await client.post(
                "/api/v1/auth/login",
                headers={"X-Forwarded-For": "203.0.113.5"},
                json={"username": "shopkeeper", "password": "AttackerBadPassword!"},
            )

        # Attacker on 203.0.113.5 is now locked out
        attacker_res = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "203.0.113.5"},
            json={"username": "shopkeeper", "password": "CorrectPassword123!"},
        )
        assert attacker_res.status_code == 429

        # Crucial check: Legitimate shopkeeper on store IP 192.168.1.10 can log in successfully!
        legit_res = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "192.168.1.10"},
            json={"username": "shopkeeper", "password": "CorrectPassword123!"},
        )
        assert legit_res.status_code == 200, "Shopkeeper was unfairly locked out by attacker IP"
        assert "access_token" in legit_res.json()


async def test_no_username_enumeration_on_nonexistent_user():
    """Verify nonexistent usernames return identical generic 401 error message."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/login",
            json={"username": "completely_fake_cashier_user", "password": "AnyPassword123!"},
        )
        assert res.status_code == 401
        assert res.json()["detail"] == "Invalid username or password"


async def test_registration_rate_limiting_per_ip():
    """Verify that excessive registrations from the same IP are rate limited with 429."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Register up to MAX_REGISTRATIONS_PER_IP (10)
        for i in range(10):
            res = await client.post(
                "/api/v1/auth/register",
                headers={"X-Forwarded-For": "198.51.100.22"},
                json={
                    "name": f"User {i}",
                    "username": f"user_reg_{i}",
                    "password": "Password123!",
                    "shop_name": f"Shop {i}",
                },
            )
            assert res.status_code == 201

        # 11th registration from same IP must be rate limited with 429
        res_11th = await client.post(
            "/api/v1/auth/register",
            headers={"X-Forwarded-For": "198.51.100.22"},
            json={
                "name": "User 11",
                "username": "user_reg_11",
                "password": "Password123!",
                "shop_name": "Shop 11",
            },
        )
        assert res_11th.status_code == 429
        assert "Retry-After" in res_11th.headers
        assert "too many registration requests" in res_11th.json()["detail"]["message"].lower()


async def test_forced_500_returns_no_stack_trace(monkeypatch):
    """Verify that an internal unhandled server error returns clean JSON without leaking stack trace."""
    monkeypatch.setattr(app, "debug", False)
    curr = getattr(app, "middleware_stack", None)
    while curr:
        if hasattr(curr, "debug"):
            curr.debug = False
        curr = getattr(curr, "app", None)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Force a 500 error by simulating an unexpected unhandled exception on an endpoint
        from app.services.auth_service import AuthService

        async def _exploding_login(*args, **kwargs):
            raise RuntimeError("Database connection suddenly dropped with internal secret postgresql://admin:secret@db")

        monkeypatch.setattr(AuthService, "login", _exploding_login)

        res = await client.post(
            "/api/v1/auth/login",
            json={"username": "any", "password": "any"},
        )
        assert res.status_code == 500
        body = res.text
        # Must not leak Python tracebacks or file paths
        assert "Traceback (most recent call last)" not in body
        assert "postgresql://admin:secret@db" not in body
        assert "File \"" not in body
