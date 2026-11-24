"""Open self-registration tests for cashiers."""

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import verify_password
from app.main import app


@pytest.fixture(autouse=True)
async def cleanup_test_cashiers():
    """Clean up test cashier records before and after each test."""
    test_usernames = [
        "test_reg_cashier",
        "test_shopkeeper_1",
        "test_shopkeeper_2",
        "duplicate_user",
        "login_reg_user",
        "minimal_user",
        "unsafe_logo_user",
    ]
    engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with engine.connect() as conn:
        await conn.execute(
            text("DELETE FROM audit_logs WHERE cashier_id IN (SELECT id FROM cashiers WHERE username = ANY(:usernames))"),
            {"usernames": test_usernames},
        )
        await conn.execute(
            text("DELETE FROM cashiers WHERE username = ANY(:usernames)"),
            {"usernames": test_usernames},
        )
    yield
    async with engine.connect() as conn:
        await conn.execute(
            text("DELETE FROM audit_logs WHERE cashier_id IN (SELECT id FROM cashiers WHERE username = ANY(:usernames))"),
            {"usernames": test_usernames},
        )
        await conn.execute(
            text("DELETE FROM cashiers WHERE username = ANY(:usernames)"),
            {"usernames": test_usernames},
        )
    await engine.dispose()


@pytest.mark.asyncio
async def test_successful_registration_with_all_fields():
    """Verify open registration succeeds with name, username, password, shop_name, logo_url."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "name": "Muhammad Bilal",
            "username": "test_shopkeeper_1",
            "password": "SecurePassword123!",
            "confirm_password": "SecurePassword123!",
            "shop_name": "Bilal General Store",
            "logo_url": "https://example.com/logo.png",
        }
        res = await client.post("/api/v1/auth/register", json=payload)
        assert res.status_code == 201, res.text
        data = res.json()
        assert data["username"] == "test_shopkeeper_1"
        assert data["name"] == "Muhammad Bilal"
        assert data["is_active"] is True
        assert "password" not in data
        assert "password_hash" not in data

        # Log in to get token and verify shop_settings updated
        login_res = await client.post(
            "/api/v1/auth/login",
            json={"username": "test_shopkeeper_1", "password": "SecurePassword123!"},
        )
        token = login_res.json()["access_token"]
        settings_res = await client.get(
            "/api/v1/settings",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert settings_res.status_code == 200
        settings_data = settings_res.json()
        assert settings_data["shop_name"] == "Bilal General Store"
        # Verify no placeholder or mock data is injected on registration (Task 6)
        assert settings_data["phone_number"] == ""
        assert settings_data["shop_address"] == ""
        assert settings_data["tax_info"] == ""
        assert "LumaPOS Mega Store" not in str(settings_data)


@pytest.mark.asyncio
async def test_successful_registration_minimal_fields():
    """Verify registration succeeds when optional shop_name and logo_url are omitted."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "name": "Tariq Mahmood",
            "username": "minimal_user",
            "password": "ValidPassword999!",
        }
        res = await client.post("/api/v1/auth/register", json=payload)
        assert res.status_code == 201, res.text
        data = res.json()
        assert data["username"] == "minimal_user"
        assert data["name"] == "Tariq Mahmood"


@pytest.mark.asyncio
async def test_duplicate_username_rejected():
    """Verify duplicate username returns 409 Conflict."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "name": "First User",
            "username": "duplicate_user",
            "password": "Password123!",
        }
        res1 = await client.post("/api/v1/auth/register", json=payload)
        assert res1.status_code == 201

        # Second registration with same username (different case)
        payload2 = {
            "name": "Second User",
            "username": "  DUPLICATE_USER  ",
            "password": "DifferentPassword123!",
        }
        res2 = await client.post("/api/v1/auth/register", json=payload2)
        assert res2.status_code == 409
        assert "already taken" in res2.json()["detail"].lower()


@pytest.mark.asyncio
async def test_password_mismatch_rejected():
    """Verify mismatched password confirmation returns 422 Unprocessable Entity."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "name": "Test User",
            "username": "test_reg_cashier",
            "password": "Password123!",
            "confirm_password": "Password456!",
        }
        res = await client.post("/api/v1/auth/register", json=payload)
        assert res.status_code == 422


@pytest.mark.asyncio
async def test_short_password_rejected():
    """Verify password shorter than 8 characters returns 422."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "name": "Test User",
            "username": "test_reg_cashier",
            "password": "short",
        }
        res = await client.post("/api/v1/auth/register", json=payload)
        assert res.status_code == 422


@pytest.mark.asyncio
async def test_missing_name_rejected():
    """Verify missing or blank name returns 422."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payload = {
            "name": "   ",
            "username": "test_reg_cashier",
            "password": "ValidPassword123!",
        }
        res = await client.post("/api/v1/auth/register", json=payload)
        assert res.status_code == 422


@pytest.mark.asyncio
async def test_registration_and_immediate_login():
    """Verify registered account can immediately log in and access protected endpoints."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        reg_payload = {
            "name": "Asif Ali",
            "username": "login_reg_user",
            "password": "LoginSecret123!",
            "confirm_password": "LoginSecret123!",
        }
        reg_res = await client.post("/api/v1/auth/register", json=reg_payload)
        assert reg_res.status_code == 201

        # Log in with registered credentials
        login_res = await client.post(
            "/api/v1/auth/login",
            json={"username": "LOGIN_REG_USER", "password": "LoginSecret123!"},
        )
        assert login_res.status_code == 200
        token_data = login_res.json()
        assert "access_token" in token_data
        token = token_data["access_token"]

        # Access protected endpoint /auth/me
        me_res = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert me_res.status_code == 200
        me_data = me_res.json()
        assert me_data["username"] == "login_reg_user"
        assert me_data["name"] == "Asif Ali"


@pytest.mark.asyncio
async def test_registration_rejects_unsafe_logo_url():
    """Verify registration rejects invalid or potentially malicious URI schemes in logo_url."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. javascript: URI should be rejected with 422
        bad_payload = {
            "name": "Security Test",
            "username": "unsafe_logo_user",
            "password": "Password123!",
            "confirm_password": "Password123!",
            "logo_url": "javascript:alert(1)",
        }
        res = await client.post("/api/v1/auth/register", json=bad_payload)
        assert res.status_code == 422
        assert "logo_url" in str(res.json()["detail"]).lower()

        # 2. Valid /uploads/ relative path should be accepted
        good_payload = {
            "name": "Security Test",
            "username": "unsafe_logo_user",
            "password": "Password123!",
            "confirm_password": "Password123!",
            "logo_url": "/uploads/valid_shop_logo.png",
        }
        res_good = await client.post("/api/v1/auth/register", json=good_payload)
        assert res_good.status_code == 201
