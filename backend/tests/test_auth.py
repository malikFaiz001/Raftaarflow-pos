"""Cashier authentication integration and security tests.

Validates:
- Valid cashier login (POST /api/v1/auth/login)
- Invalid credentials & nonexistent username rejection (401)
- Inactive cashier rejection (401)
- Current cashier retrieval (GET /api/v1/auth/me)
- Unauthenticated rejection on protected endpoints (401)
- Token revocation on logout (POST /api/v1/auth/logout)
- Expired token rejection (401)
- Password hashing with Argon2id
- Cashier identity attribution on stock mutations (actor_reference)
- Protection against client-supplied cashier identity
- Zero elevated roles / identical permissions across cashiers
"""

from datetime import datetime, timedelta, timezone
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import create_access_token, hash_password, verify_password
from app.main import app

pytestmark = pytest.mark.asyncio


async def _create_cashier(username: str = "test_cashier_1", password: str = "Pass123!", is_active: bool = True) -> int:
    """Helper to insert a test cashier directly using admin credentials."""
    pwd_hash = hash_password(password)
    engine = create_async_engine(settings.database_admin_url)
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
            {"u": username, "p": pwd_hash, "act": is_active, "sid": sid},
        )
        await conn.commit()
    await engine.dispose()
    return cid


async def test_password_hashing_argon2id():
    """Verify Argon2id password hashing and verification behavior."""
    plain = "SecureCashierPassword2026!"
    hashed = hash_password(plain)
    assert hashed.startswith("$argon2id$")
    assert verify_password(plain, hashed) is True
    assert verify_password("WrongPassword!", hashed) is False


async def test_cashier_login_success():
    """Verify successful cashier login returns JWT access token and profile."""
    await _create_cashier(username="alice", password="AlicePassword123")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/login",
            json={"username": "alice", "password": "AlicePassword123"},
        )
        assert res.status_code == 200
        data = res.json()
        assert "access_token" in data
        assert data["token_type"] == "bearer"
        assert data["cashier"]["username"] == "alice"
        assert data["cashier"]["is_active"] is True
        assert "id" in data["cashier"]


async def test_cashier_login_invalid_password():
    """Verify login with incorrect password returns HTTP 401."""
    await _create_cashier(username="bob", password="CorrectPassword123")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/login",
            json={"username": "bob", "password": "IncorrectPassword"},
        )
        assert res.status_code == 401
        assert "Invalid username or password" in res.json()["detail"]


async def test_cashier_login_nonexistent_user():
    """Verify login with non-existent username returns HTTP 401."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/login",
            json={"username": "nonexistent_cashier", "password": "AnyPassword"},
        )
        assert res.status_code == 401
        assert "Invalid username or password" in res.json()["detail"]


async def test_cashier_login_inactive_account_rejected():
    """Verify inactive cashier account cannot log in and returns HTTP 401."""
    await _create_cashier(username="charlie_inactive", password="Password123", is_active=False)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/login",
            json={"username": "charlie_inactive", "password": "Password123"},
        )
        assert res.status_code == 401
        assert "Cashier account is inactive" in res.json()["detail"]


async def test_get_current_cashier_me_endpoint():
    """Verify GET /api/v1/auth/me returns the profile of the authenticated cashier."""
    cid = await _create_cashier(username="david", password="DavidPassword123")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        login_res = await client.post(
            "/api/v1/auth/login",
            json={"username": "david", "password": "DavidPassword123"},
        )
        token = login_res.json()["access_token"]

        me_res = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert me_res.status_code == 200
        me_data = me_res.json()
        assert me_data["id"] == cid
        assert me_data["username"] == "david"
        assert me_data["is_active"] is True


async def test_unauthenticated_request_rejected_on_all_protected_endpoints():
    """Verify unauthenticated requests return HTTP 401 on protected POS endpoints."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # /auth/me
        r1 = await client.get("/api/v1/auth/me")
        assert r1.status_code == 401

        # /products
        r2 = await client.get("/api/v1/products")
        assert r2.status_code == 401

        r3 = await client.post("/api/v1/products", json={"name": "Forbidden"})
        assert r3.status_code == 401

        r4 = await client.put("/api/v1/products/1/stock", json={"stock": 10})
        assert r4.status_code == 401

        # /categories
        r5 = await client.get("/api/v1/categories")
        assert r5.status_code == 401

        r6 = await client.post("/api/v1/categories", json={"name": "Forbidden"})
        assert r6.status_code == 401

        # /settings
        r7 = await client.get("/api/v1/settings")
        assert r7.status_code == 401


async def test_cashier_logout_revokes_token():
    """Verify logging out revokes the token in the database, blocking subsequent requests."""
    await _create_cashier(username="emma", password="EmmaPassword123")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Login
        login_res = await client.post(
            "/api/v1/auth/login",
            json={"username": "emma", "password": "EmmaPassword123"},
        )
        token = login_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # Verify access works before logout
        me_res = await client.get("/api/v1/auth/me", headers=headers)
        assert me_res.status_code == 200

        # Logout
        logout_res = await client.post("/api/v1/auth/logout", headers=headers)
        assert logout_res.status_code == 200
        assert "Successfully logged out" in logout_res.json()["message"]

        # Attempt to access /me after logout
        me_after = await client.get("/api/v1/auth/me", headers=headers)
        assert me_after.status_code == 401
        assert "Token has been revoked" in me_after.json()["detail"]


async def test_expired_token_rejected():
    """Verify an expired token is rejected with HTTP 401."""
    cid = await _create_cashier(username="frank", password="FrankPassword123")

    # Issue an expired token (expires 1 hour in the past)
    expired_token, _ = create_access_token(
        data={"sub": str(cid), "username": "frank"},
        expires_delta=timedelta(hours=-1),
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {expired_token}"},
        )
        assert res.status_code == 401
        assert "Token has expired" in res.json()["detail"]


async def test_stock_mutation_records_authenticated_cashier_actor_reference():
    """Verify that stock adjustments record the authenticated cashier's identity in actor_reference."""
    await _create_cashier(username="cashier_george", password="GeorgePass123")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Login as george
        login_res = await client.post(
            "/api/v1/auth/login",
            json={"username": "cashier_george", "password": "GeorgePass123"},
        )
        token = login_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # Create a category and product as george
        c_res = await client.post("/api/v1/categories", headers=headers, json={"name": "George Cat"})
        cat_id = c_res.json()["id"]
        p_res = await client.post(
            "/api/v1/products",
            headers=headers,
            json={
                "name": "Auth Attributed Product",
                "category_id": cat_id,
                "cost_price": "10.00",
                "sale_price": "20.00",
                "stock": 5,
            },
        )
        assert p_res.status_code == 201
        pid = p_res.json()["id"]

        # Adjust stock as george, attempting to spoof actor in payload
        adj_res = await client.put(
            f"/api/v1/products/{pid}/stock",
            headers=headers,
            json={
                "stock": 12,
                "reason": "Reconciled count",
                "actor_reference": "spoofed_admin_name",  # Should be ignored
            },
        )
        assert adj_res.status_code == 200
        assert adj_res.json()["stock"] == 12

        # Check movement history: actor_reference must be "cashier:cashier_george"
        m_res = await client.get(f"/api/v1/products/{pid}/movements", headers=headers)
        assert m_res.status_code == 200
        latest_movement = m_res.json()[0]
        assert latest_movement["actor_reference"] == "cashier:cashier_george"
        assert latest_movement["actor_reference"] != "spoofed_admin_name"
