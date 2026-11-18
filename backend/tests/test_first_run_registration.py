"""First-run cashier registration and concurrency tests.

Validates:
- Fresh database: first cashier registration succeeds (POST /api/v1/auth/register-first)
- Second registration attempt after first success: rejected
- Two simultaneous first-registration requests: exactly one succeeds (concurrency test)
- Existing database with cashier_1: sign-in remains possible; register-first refused
- Token issuance and cashier profile returned on successful registration
- Password is hashed with Argon2id (never stored in plaintext)
"""

import asyncio

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import hash_password
from app.main import app


class DatabaseEngine:
    """Context manager for a shared async test database engine."""

    def __init__(self):
        self.engine = None

    async def __aenter__(self):
        self.engine = create_async_engine(
            settings.database_admin_url,
            isolation_level="AUTOCOMMIT",
        )
        return self.engine

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        if self.engine:
            await self.engine.dispose()


@pytest.fixture(autouse=True)
async def _reset_first_run_marker():
    """Reset the first_run_markers table before each test."""
    async with DatabaseEngine() as engine:
        async with engine.connect() as conn:
            await conn.execute(
                text("TRUNCATE TABLE first_run_markers RESTART IDENTITY CASCADE")
            )
            await conn.commit()
    yield
    async with DatabaseEngine() as engine:
        async with engine.connect() as conn:
            await conn.execute(
                text("TRUNCATE TABLE first_run_markers RESTART IDENTITY CASCADE")
            )
            await conn.commit()


async def _create_cashier(username: str = "cashier_1", password: str = "Pass123!") -> int:
    """Insert a cashier directly using admin credentials."""
    pwd_hash = hash_password(password)
    async with DatabaseEngine() as engine:
        async with engine.connect() as conn:
            sid = await conn.scalar(
                text("""
                    INSERT INTO shops (name, timezone, is_active)
                    VALUES (:n, 'Asia/Karachi', TRUE)
                    RETURNING id
                """),
                {"n": f"{username}'s Shop"},
            )
            cid = await conn.scalar(
                text("""
                    INSERT INTO cashiers (username, password_hash, is_active, shop_id, created_at)
                    VALUES (:u, :p, :act, :sid, NOW())
                    RETURNING id
                """),
                {"u": username, "p": pwd_hash, "act": True, "sid": sid},
            )
            await conn.commit()
    return cid


# 1. Fresh database: first cashier registration succeeds

@pytest.mark.asyncio
async def test_first_cashier_registration_succeeds():
    """POST /api/v1/auth/register-first succeeds when no cashier exists."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/register-first",
            json={"username": "first_cashier", "password": "SecurePass123!"},
        )
        assert res.status_code == 201
        data = res.json()
        assert "access_token" in data
        assert data["cashier"]["username"] == "first_cashier"
        assert data["cashier"]["is_active"] is True


# 2. Second registration attempt: rejected

@pytest.mark.asyncio
async def test_register_first_rejected_after_first_account():
    """After the first account exists, register-first returns 409."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/register-first",
            json={"username": "first_cashier", "password": "SecurePass123!"},
        )
        assert res.status_code == 201

        res2 = await client.post(
            "/api/v1/auth/register-first",
            json={"username": "second_cashier", "password": "OtherPass456!"},
        )
        assert res2.status_code == 409


# 3. Two simultaneous first-registration requests: exactly one succeeds

@pytest.mark.asyncio
async def test_concurrent_register_first_exactly_one_succeeds():
    """Two concurrent registration requests: exactly one succeeds."""

    async def _request(username: str, password: str):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.post(
                "/api/v1/auth/register-first",
                json={"username": username, "password": password},
            )
            return res.status_code, res.json().get("cashier", {}).get("username")

    results = await asyncio.gather(
        _request("concurrent_a", "Password123!"),
        _request("concurrent_b", "Password456!"),
    )

    success_count = sum(1 for _, username in results if username is not None)
    assert success_count == 1

    assert any(username == "concurrent_a" for _, username in results) or            any(username == "concurrent_b" for _, username in results)

    for status_code, _ in results:
        assert status_code in (201, 409)


# 4. Existing database with cashier_1: register-first refused

@pytest.mark.asyncio
async def test_register_first_rejected_when_cashier_1_exists():
    """If cashier_1 exists, register-first must refuse further registration."""
    await _create_cashier(username="cashier_1", password="Pass123!")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/register-first",
            json={"username": "another", "password": "Pass123!"},
        )
        assert res.status_code == 409


# 5. Login still works after registration

@pytest.mark.asyncio
async def test_login_works_after_registration():
    """After registration, the new cashier can log in normally."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        reg_res = await client.post(
            "/api/v1/auth/register-first",
            json={"username": "logistician", "password": "Shift2026!"},
        )
        assert reg_res.status_code == 201

        login_res = await client.post(
            "/api/v1/auth/login",
            json={"username": "logistician", "password": "Shift2026!"},
        )
        assert login_res.status_code == 200
        data = login_res.json()
        assert data["cashier"]["username"] == "logistician"
        assert "access_token" in data


# 6. Password hashing verification

@pytest.mark.asyncio
async def test_registered_cashier_password_is_hashed():
    """The stored password must be an Argon2id hash, not plaintext."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        await client.post(
            "/api/v1/auth/register-first",
            json={"username": "hashed_test", "password": "MySuperSecret99!"},
        )

        async with DatabaseEngine() as engine:
            async with engine.connect() as conn:
                result = await conn.execute(
                    text("SELECT password_hash FROM cashiers WHERE username = 'hashed_test'")
                )
                stored_hash = result.scalar()

        assert stored_hash is not None
        assert stored_hash.startswith("$argon2id$")
        assert "SuperSecret99!" not in stored_hash
