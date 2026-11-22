"""Tests for login rate limiting lockout by (username, client_ip), registration rate limiting, security headers, and stack-trace sanitization."""

import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app
from app.services.auth_service import AuthService

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
async def reset_rate_limiter():
    """Ensure rate limiter dictionary and login_attempts table are clean before and after each test."""
    from sqlalchemy import text
    from app.core.database import get_session_factory
    AuthService.reset_rate_limits()
    factory = get_session_factory()
    async with factory() as session:
        await session.execute(text("DELETE FROM login_attempts;"))
        await session.commit()
    yield
    AuthService.reset_rate_limits()
    async with factory() as session:
        await session.execute(text("DELETE FROM login_attempts;"))
        await session.commit()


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
        # Register up to MAX_REGISTRATIONS_PER_IP (5)
        for i in range(5):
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

        # 6th registration from same IP must be rate limited with 429
        res_6th = await client.post(
            "/api/v1/auth/register",
            headers={"X-Forwarded-For": "198.51.100.22"},
            json={
                "name": "User 6",
                "username": "user_reg_6",
                "password": "Password123!",
                "shop_name": "Shop 6",
            },
        )
        assert res_6th.status_code == 429
        assert "Retry-After" in res_6th.headers
        assert "too many registration requests" in res_6th.json()["detail"]["message"].lower()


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


async def test_login_attempts_persisted_in_database():
    """Verify that failed login attempts create and update rows in login_attempts table."""
    from sqlalchemy import select
    from app.core.database import get_session_factory
    from app.models.login_attempt import LoginAttempt

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Register a cashier
        await client.post(
            "/api/v1/auth/register",
            headers={"X-Forwarded-For": "10.10.10.10"},
            json={
                "name": "DB Lockout Cashier",
                "username": "dblockoutuser",
                "password": "Password123!",
                "shop_name": "DB Lockout Shop",
            },
        )

        # Trigger failed login
        res = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "10.10.10.10"},
            json={"username": "dblockoutuser", "password": "WrongPassword!"},
        )
        assert res.status_code == 401

        # Check DB row
        async with get_session_factory()() as session:
            stmt = select(LoginAttempt).where(LoginAttempt.username == "dblockoutuser")
            row = (await session.execute(stmt)).scalar_one_or_none()
            assert row is not None
            assert row.failed_count >= 1
            assert row.client_ip == "10.10.10.10"


async def test_proxy_ip_spoofing_prevention():
    """Verify get_client_ip ignores X-Forwarded-For when caller is not a trusted proxy."""
    from starlette.requests import Request
    from app.core.security import get_client_ip

    # Case 1: Untrusted client directly connecting (e.g. 203.0.113.5) trying to spoof IP via XFF header
    scope_untrusted = {
        "type": "http",
        "client": ("203.0.113.5", 12345),
        "headers": [(b"x-forwarded-for", b"10.0.0.1")],
    }
    req_untrusted = Request(scope_untrusted)
    client_ip = get_client_ip(req_untrusted)
    assert client_ip == "203.0.113.5", f"Expected untrusted direct IP 203.0.113.5, got {client_ip}"

    # Case 2: Trusted reverse proxy (127.0.0.1) forwarding client IP
    scope_trusted = {
        "type": "http",
        "client": ("127.0.0.1", 54321),
        "headers": [(b"x-forwarded-for", b"198.51.100.99")],
    }
    req_trusted = Request(scope_trusted)
    client_ip_trusted = get_client_ip(req_trusted)
    assert client_ip_trusted == "198.51.100.99", f"Expected forwarded IP 198.51.100.99, got {client_ip_trusted}"


async def test_production_preflight_validator():
    """Verify Settings.validate_production_invariants enforces security invariants."""
    from app.core.config import Settings

    # 1. Reject debug=True
    bad_settings_debug = Settings(
        app_env="production",
        debug=True,
        jwt_secret_key="a" * 64,
        allowed_origins=["https://pos.mybakery.com"],
        database_url="postgresql+asyncpg://lumapos_app:pass@127.0.0.1:5433/lumapos",
    )
    with pytest.raises(ValueError, match="DEBUG must be False in production"):
        bad_settings_debug.validate_production_invariants()

    # 2. Reject default placeholder secret key
    bad_settings_secret = Settings(
        app_env="production",
        debug=False,
        jwt_secret_key="CHANGE_IN_PRODUCTION_use_a_real_64_char_random_hex_key_here",
        allowed_origins=["https://pos.mybakery.com"],
        database_url="postgresql+asyncpg://lumapos_app:pass@127.0.0.1:5433/lumapos",
    )
    with pytest.raises(ValueError, match="JWT_SECRET_KEY contains placeholder"):
        bad_settings_secret.validate_production_invariants()

    # 3. Reject wildcard CORS
    bad_settings_cors = Settings(
        app_env="production",
        debug=False,
        jwt_secret_key="b" * 64,
        allowed_origins=["*"],
        database_url="postgresql+asyncpg://lumapos_app:pass@127.0.0.1:5433/lumapos",
    )
    with pytest.raises(ValueError, match="cannot contain '\\*' wildcard"):
        bad_settings_cors.validate_production_invariants()

    # 4. Reject short JWT secret key (< 32 chars)
    bad_settings_short_key = Settings(
        app_env="production",
        debug=False,
        jwt_secret_key="short_secret_key_12345",
        allowed_origins=["https://pos.mybakery.com"],
        database_url="postgresql+asyncpg://lumapos_app:pass@127.0.0.1:5433/lumapos",
    )
    with pytest.raises(ValueError, match="must be at least 32 characters long"):
        bad_settings_short_key.validate_production_invariants()

    # 5. Reject DATABASE_URL without password
    bad_settings_no_pw = Settings(
        app_env="production",
        debug=False,
        jwt_secret_key="c" * 64,
        allowed_origins=["https://pos.mybakery.com"],
        database_url="postgresql+asyncpg://lumapos_app@127.0.0.1:5433/lumapos",
    )
    with pytest.raises(ValueError, match="must contain a non-empty password"):
        bad_settings_no_pw.validate_production_invariants()

    # 6. Valid production settings pass
    good_settings = Settings(
        app_env="production",
        debug=False,
        jwt_secret_key="c" * 64,
        allowed_origins=["https://pos.mybakery.com"],
        jwt_algorithm="HS256",
        database_url="postgresql+asyncpg://lumapos_app:pass@127.0.0.1:5433/lumapos",
    )
    good_settings.validate_production_invariants()


async def test_cli_password_reset_logic():
    """Verify execute_password_reset resets password, clears lockout, and writes audit log."""
    import asyncio
    from sqlalchemy import select
    from app.cli import execute_password_reset
    from app.core.database import get_session_factory
    from app.models.cashier import Cashier
    from app.models.login_attempt import LoginAttempt
    from app.models.audit_log import AuditLog
    from app.core.security import verify_password

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Register a cashier
        await client.post(
            "/api/v1/auth/register",
            headers={"X-Forwarded-For": "10.20.30.40"},
            json={
                "name": "CLI Target Cashier",
                "username": "clitargetuser",
                "password": "OldPassword123!",
                "shop_name": "CLI Shop",
            },
        )

        # 1. Obtain a valid token with original password before lockout/reset
        login_res_old = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "10.20.30.40"},
            json={"username": "clitargetuser", "password": "OldPassword123!"},
        )
        assert login_res_old.status_code == 200
        old_token = login_res_old.json()["access_token"]

        # Verify old token works initially
        me_res = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {old_token}"},
        )
        assert me_res.status_code == 200

        # Wait so JWT integer timestamp (iat) is strictly earlier than password reset
        await asyncio.sleep(1.05)

        # 2. Trigger failed login attempts to simulate a lockout
        for _ in range(5):
            await client.post(
                "/api/v1/auth/login",
                headers={"X-Forwarded-For": "10.20.30.40"},
                json={"username": "clitargetuser", "password": "WrongPassword!"},
            )

        # Confirm lockout row exists
        factory = get_session_factory()
        async with factory() as session:
            stmt = select(LoginAttempt).where(LoginAttempt.username == "clitargetuser")
            row = (await session.execute(stmt)).scalar_one_or_none()
            assert row is not None

        # 3. Execute CLI password reset
        await execute_password_reset("clitargetuser", "NewAdminSetPassword456!")

        # Verify password updated in DB
        async with factory() as session:
            cashier = (
                await session.execute(select(Cashier).where(Cashier.username == "clitargetuser"))
            ).scalar_one()
            assert verify_password("NewAdminSetPassword456!", cashier.password_hash)

            # Verify lockout rows were deleted
            lockout_rows = (
                await session.execute(select(LoginAttempt).where(LoginAttempt.username == "clitargetuser"))
            ).scalars().all()
            assert len(lockout_rows) == 0

            # Verify audit log was created
            audit_entry = (
                await session.execute(
                    select(AuditLog).where(
                        AuditLog.action == "PASSWORD_RESET",
                        AuditLog.entity_id == str(cashier.id),
                    )
                )
            ).scalar_one_or_none()
            assert audit_entry is not None
            assert audit_entry.action == "PASSWORD_RESET"

        # 4. Verify the old token is now REJECTED as revoked
        me_res_after = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {old_token}"},
        )
        assert me_res_after.status_code == 401
        assert "revoked" in me_res_after.json()["detail"].lower()

        # Wait so new login timestamp (iat) is strictly later than password reset
        await asyncio.sleep(1.05)

        # 5. Verify login works with new password and issues a working token
        login_res_new = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "10.20.30.40"},
            json={"username": "clitargetuser", "password": "NewAdminSetPassword456!"},
        )
        assert login_res_new.status_code == 200
        new_token = login_res_new.json()["access_token"]

        me_res_new = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {new_token}"},
        )
        assert me_res_new.status_code == 200

