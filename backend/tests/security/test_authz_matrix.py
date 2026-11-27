"""Comprehensive Authorization Matrix Test Suite.

Tests endpoints across 5 principal contexts:
1. Anonymous (Unauthenticated) -> HTTP 401 Unauthorized (or 200/201 if public)
2. Cashier (Shop 1)           -> HTTP 403 if requires Manager/Owner, HTTP 200/201 if Cashier-allowed
3. Manager (Shop 1)           -> HTTP 403 if requires Owner, HTTP 200/201 if Manager-allowed
4. Owner (Shop 1)             -> HTTP 200/201 for all Shop 1 endpoints
5. Cross-Shop Owner (Shop 2)  -> HTTP 404 for Shop 1 entities (IDOR protection) or returns isolated Shop 2 data
"""

from datetime import datetime, timezone
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import create_access_token, hash_password
from app.main import app


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture
async def auth_matrix_setup():
    """Seed database with Shop 1 (Owner, Manager, Cashier) and Shop 2 (Owner) with sample data."""
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        # Create Shop 1 and Shop 2
        await conn.execute(
            text(
                "INSERT INTO shops (id, name, timezone, is_active) OVERRIDING SYSTEM VALUE "
                "VALUES (11, 'Alpha Store', 'Asia/Karachi', TRUE), (22, 'Beta Store', 'Asia/Karachi', TRUE) "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )
        pwd = hash_password("SecurePass123!")

        # Create cashiers for Shop 1: Owner (111), Manager (112), Cashier (113)
        # Create cashier for Shop 2: Owner (221)
        await conn.execute(
            text(
                "INSERT INTO cashiers (id, shop_id, username, name, password_hash, role, is_active) OVERRIDING SYSTEM VALUE "
                "VALUES "
                "(111, 11, 'owner_alpha', 'Alice Owner', :pwd, 'owner', TRUE), "
                "(112, 11, 'manager_alpha', 'Bob Manager', :pwd, 'manager', TRUE), "
                "(113, 11, 'cashier_alpha', 'Charlie Cashier', :pwd, 'cashier', TRUE), "
                "(221, 22, 'owner_beta', 'David Owner', :pwd, 'owner', TRUE) "
                "ON CONFLICT (id) DO NOTHING;"
            ),
            {"pwd": pwd},
        )

        # Create sample category in Shop 1 (ID 1101) and Shop 2 (ID 2201)
        await conn.execute(
            text(
                "INSERT INTO categories (id, shop_id, name) OVERRIDING SYSTEM VALUE "
                "VALUES (1101, 11, 'Alpha Cat'), (2201, 22, 'Beta Cat') "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )

        # Create sample product in Shop 1 (ID 11001) and Shop 2 (ID 22001)
        await conn.execute(
            text(
                "INSERT INTO products (id, shop_id, name, sku, cost_price, sale_price, stock, min_stock, unit, is_active, category_id) "
                "OVERRIDING SYSTEM VALUE VALUES "
                "(11001, 11, 'Alpha Widget', 'SKU-A-01', 10.00, 20.00, 100.0, 5.0, 'Piece', TRUE, 1101), "
                "(22001, 22, 'Beta Widget', 'SKU-B-01', 15.00, 30.00, 50.0, 2.0, 'Piece', TRUE, 2201) "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )

        # Create sample sale in Shop 1 (ID 110001)
        await conn.execute(
            text(
                "INSERT INTO sales (id, shop_id, cashier_id, sale_number, total_amount, items_count, total_cost, gross_profit, has_unknown_costs, payment_method, status, idempotency_key, payload_hash, cash_received, change_due) "
                "OVERRIDING SYSTEM VALUE VALUES "
                "(110001, 11, 111, 'SALE-ALPHA-110001', 20.00, 1, 10.00, 10.00, FALSE, 'cash', 'completed', 'key-alpha-110001', 'hash-alpha-110001', 20.00, 0.00) "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )
        await conn.execute(
            text(
                "INSERT INTO sale_items (id, shop_id, sale_id, product_id, item_name, quantity, unit_sale_price_snapshot, unit_cost_price_snapshot, cost_unknown, line_total, line_cost, line_gross_profit, is_custom) "
                "OVERRIDING SYSTEM VALUE VALUES "
                "(110001, 11, 110001, 11001, 'Alpha Widget', 1.0, 20.00, 10.00, FALSE, 20.00, 10.00, 10.00, FALSE) "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )

        # Create sample receiving in Shop 1 (ID 110001)
        await conn.execute(
            text(
                "INSERT INTO receiving_records (id, shop_id, product_id, quantity, unit_cost, total_cost, supplier_name) "
                "OVERRIDING SYSTEM VALUE VALUES "
                "(110001, 11, 11001, 10.0, 10.00, 100.00, 'Alpha Supplier') "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )

    await admin_engine.dispose()

    # Generate tokens
    token_owner_a, _ = create_access_token({"sub": "111", "username": "owner_alpha", "shop_id": 11, "role": "owner"})
    token_manager_a, _ = create_access_token({"sub": "112", "username": "manager_alpha", "shop_id": 11, "role": "manager"})
    token_cashier_a, _ = create_access_token({"sub": "113", "username": "cashier_alpha", "shop_id": 11, "role": "cashier"})
    token_owner_b, _ = create_access_token({"sub": "221", "username": "owner_beta", "shop_id": 22, "role": "owner"})

    return {
        "anon": None,
        "cashier": token_cashier_a,
        "manager": token_manager_a,
        "owner": token_owner_a,
        "cross_shop_owner": token_owner_b,
    }


def auth_header(token):
    return {"Authorization": f"Bearer {token}"} if token else {}


# ==============================================================================
# 1. PUBLIC ENDPOINTS
# ==============================================================================

@pytest.mark.asyncio
async def test_authz_public_endpoints(client, auth_matrix_setup):
    for path in ["/health", "/ready", "/api/v1/health", "/api/v1/ready"]:
        res = await client.get(path)
        assert res.status_code == 200, f"Expected 200 on {path}, got {res.status_code}"


# ==============================================================================
# 2. OWNER-ONLY ENDPOINTS
# ==============================================================================

@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 403),
    ("manager", 403),
    ("owner", 200),
    ("cross_shop_owner", 200),
])
@pytest.mark.asyncio
async def test_authz_admin_root(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/admin", headers=auth_header(token))
    assert res.status_code == expected_status
    if expected_status == 200:
        data = res.json()
        assert data["status"] == "admin_granted"
        if role_key == "owner":
            assert data["shop_id"] == 11
        elif role_key == "cross_shop_owner":
            assert data["shop_id"] == 22


@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 403),
    ("manager", 403),
    ("owner", 200),
    ("cross_shop_owner", 200),
])
@pytest.mark.asyncio
async def test_authz_admin_check(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/auth/admin/check", headers=auth_header(token))
    assert res.status_code == expected_status


# ==============================================================================
# 3. MANAGER/OWNER REQUIRED ENDPOINTS
# ==============================================================================

@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 403),
    ("manager", 200),
    ("owner", 200),
])
@pytest.mark.asyncio
async def test_authz_staff_list(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/auth/staff", headers=auth_header(token))
    assert res.status_code == expected_status


@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 403),
    ("manager", 200),
    ("owner", 200),
])
@pytest.mark.asyncio
async def test_authz_analysis(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/analysis", headers=auth_header(token))
    assert res.status_code == expected_status


@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 403),
    ("manager", 200),
    ("owner", 200),
])
@pytest.mark.asyncio
async def test_authz_receiving_list(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/receiving", headers=auth_header(token))
    assert res.status_code == expected_status


@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 403),
    ("manager", 200),
    ("owner", 200),
    ("cross_shop_owner", 200),
])
@pytest.mark.asyncio
async def test_authz_settings_get(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/settings", headers=auth_header(token))
    assert res.status_code == expected_status


@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 200),
    ("manager", 200),
    ("owner", 200),
])
@pytest.mark.asyncio
async def test_authz_cash_sessions_history(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/cash-sessions", headers=auth_header(token))
    assert res.status_code == expected_status


# ==============================================================================
# 4. CASHIER-ALLOWED ENDPOINTS
# ==============================================================================

@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 200),
    ("manager", 200),
    ("owner", 200),
])
@pytest.mark.asyncio
async def test_authz_get_me(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/auth/me", headers=auth_header(token))
    assert res.status_code == expected_status


@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 200),
    ("manager", 200),
    ("owner", 200),
])
@pytest.mark.asyncio
async def test_authz_products_list(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/products", headers=auth_header(token))
    assert res.status_code == expected_status


@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 200),
    ("manager", 200),
    ("owner", 200),
])
@pytest.mark.asyncio
async def test_authz_categories_list(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/categories", headers=auth_header(token))
    assert res.status_code == expected_status


@pytest.mark.parametrize("role_key,expected_status", [
    ("anon", 401),
    ("cashier", 200),
    ("manager", 200),
    ("owner", 200),
])
@pytest.mark.asyncio
async def test_authz_cash_session_current(client, auth_matrix_setup, role_key, expected_status):
    token = auth_matrix_setup[role_key]
    res = await client.get("/api/v1/cash-sessions/current", headers=auth_header(token))
    assert res.status_code == expected_status


# ==============================================================================
# 6. RBAC GATE 0 VERIFICATION
# ==============================================================================

@pytest.mark.asyncio
async def test_authz_product_deletion_restricted_to_manager(client, auth_matrix_setup):
    """Cashier Charlie must receive 403 Forbidden on DELETE /api/v1/products/{id}."""
    # Insert an unused product in Shop 1
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(
            text(
                "INSERT INTO products (id, shop_id, name, sku, cost_price, sale_price, stock, min_stock, unit, is_active) "
                "OVERRIDING SYSTEM VALUE VALUES (11099, 11, 'To Delete', 'SKU-DEL-1', 5.0, 10.0, 1.0, 0.0, 'Piece', TRUE) "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )
    await admin_engine.dispose()

    # Cashier attempts deletion -> must be 403
    res_cashier = await client.delete(
        "/api/v1/products/11099",
        headers=auth_header(auth_matrix_setup["cashier"]),
    )
    assert res_cashier.status_code == 403, f"Expected 403 for cashier deleting product, got {res_cashier.status_code}"

    # Manager attempts deletion -> must be 204
    res_manager = await client.delete(
        "/api/v1/products/11099",
        headers=auth_header(auth_matrix_setup["manager"]),
    )
    assert res_manager.status_code == 204, f"Expected 204 for manager deleting product, got {res_manager.status_code}"


@pytest.mark.asyncio
async def test_authz_product_variants_restricted_to_manager(client, auth_matrix_setup):
    """Cashier Charlie must receive 403 Forbidden on POST /api/v1/products/{id}/variants."""
    payload = {
        "variant_name": "Large Box",
        "sale_price": "50.00",
        "cost_price": "30.00",
    }
    # Cashier attempts adding variant -> must be 403
    res_cashier = await client.post(
        "/api/v1/products/11001/variants",
        json=payload,
        headers=auth_header(auth_matrix_setup["cashier"]),
    )
    assert res_cashier.status_code == 403, f"Expected 403 for cashier adding variant, got {res_cashier.status_code}"

    # Manager attempts adding variant -> must be 201
    res_manager = await client.post(
        "/api/v1/products/11001/variants",
        json=payload,
        headers=auth_header(auth_matrix_setup["manager"]),
    )
    assert res_manager.status_code == 201, f"Expected 201 for manager adding variant, got {res_manager.status_code}"


@pytest.mark.asyncio
async def test_authz_category_deletion_restricted_to_manager(client, auth_matrix_setup):
    """Cashier Charlie must receive 403 Forbidden on DELETE /api/v1/categories/{id}."""
    # Insert an unused category in Shop 1
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(
            text(
                "INSERT INTO categories (id, shop_id, name) "
                "OVERRIDING SYSTEM VALUE VALUES (1199, 11, 'Category To Delete') "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )
    await admin_engine.dispose()

    # Cashier attempts deletion -> must be 403
    res_cashier = await client.delete(
        "/api/v1/categories/1199",
        headers=auth_header(auth_matrix_setup["cashier"]),
    )
    assert res_cashier.status_code == 403, f"Expected 403 for cashier deleting category, got {res_cashier.status_code}"

    # Manager attempts deletion -> must be 204
    res_manager = await client.delete(
        "/api/v1/categories/1199",
        headers=auth_header(auth_matrix_setup["manager"]),
    )
    assert res_manager.status_code == 204, f"Expected 204 for manager deleting category, got {res_manager.status_code}"


@pytest.mark.asyncio
async def test_authz_staff_deactivation_and_immediate_cutoff(client, auth_matrix_setup):
    """Deactivating a staff account must immediately cut off access on existing tokens."""
    token_owner = auth_matrix_setup["owner"]
    token_cashier = auth_matrix_setup["cashier"]

    # Cashier initially has access
    res_before = await client.get("/api/v1/auth/me", headers=auth_header(token_cashier))
    assert res_before.status_code == 200

    # Owner deactivates cashier Charlie (id 113)
    res_deact = await client.patch(
        "/api/v1/auth/staff/113",
        json={"is_active": False},
        headers=auth_header(token_owner),
    )
    assert res_deact.status_code == 200
    assert res_deact.json()["is_active"] is False

    # Charlie's existing token MUST now be rejected immediately
    res_after = await client.get("/api/v1/auth/me", headers=auth_header(token_cashier))
    assert res_after.status_code == 401


@pytest.mark.asyncio
async def test_authz_staff_deactivation_guardrails(client, auth_matrix_setup):
    """Guard rails: no self-deactivation, no deactivating last owner, managers cannot touch owners/managers."""
    token_owner = auth_matrix_setup["owner"]      # ID 111, role owner
    token_manager = auth_matrix_setup["manager"]  # ID 112, role manager
    token_cashier = auth_matrix_setup["cashier"]  # ID 113, role cashier

    # 1. Self-deactivation guard rail: Owner cannot deactivate themselves
    res_self = await client.patch(
        "/api/v1/auth/staff/111",
        json={"is_active": False},
        headers=auth_header(token_owner),
    )
    assert res_self.status_code in (400, 422), f"Expected validation failure for self-deactivation, got {res_self.status_code}"
    assert "cannot deactivate your own account" in res_self.json().get("detail", "").lower()

    # 2. Manager-touch guard rail: Manager cannot deactivate or modify an Owner
    res_mgr_on_owner = await client.patch(
        "/api/v1/auth/staff/111",
        json={"is_active": False},
        headers=auth_header(token_manager),
    )
    assert res_mgr_on_owner.status_code == 403
    assert "Managers cannot modify other managers or owners" in res_mgr_on_owner.json().get("detail", "")

    # 3. Manager-touch guard rail: Manager cannot modify another manager (or self)
    res_mgr_on_mgr = await client.patch(
        "/api/v1/auth/staff/112",
        json={"is_active": False},
        headers=auth_header(token_manager),
    )
    assert res_mgr_on_mgr.status_code in (400, 403, 422)

    # 4. Last-owner guard rail:
    # Insert a second owner (114) via database to test multi-owner vs single-owner edge cases
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(
            text(
                "INSERT INTO cashiers (id, shop_id, username, name, password_hash, role, is_active) OVERRIDING SYSTEM VALUE "
                "VALUES (114, 11, 'owner_secondary', 'Secondary Owner', :pwd, 'owner', TRUE) "
                "ON CONFLICT (id) DO UPDATE SET is_active = TRUE;"
            ),
            {"pwd": hash_password("SecurePass123!")},
        )
    await admin_engine.dispose()

    # Owner 1 (111) deactivates Owner 2 (114) -> 200 OK (allowed because Owner 1 remains active)
    res_deact_owner2 = await client.patch(
        "/api/v1/auth/staff/114",
        json={"is_active": False},
        headers=auth_header(token_owner),
    )
    assert res_deact_owner2.status_code == 200
    assert res_deact_owner2.json()["is_active"] is False

    # Now Owner 2 (114) is inactive. There is only ONE active owner left (Owner 111).
    # Create token for Owner 2 (with is_active=True temporarily set in DB for simulation of last-owner deactivation attempt)
    # Re-activate Owner 2 in DB so there are 2 owners
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(text("UPDATE cashiers SET is_active = TRUE WHERE id = 114;"))
    await admin_engine.dispose()

    # Create token for Owner 2 with iat in the future so it's after the revocation timestamp
    future_iat = int(datetime.now(timezone.utc).timestamp()) + 5
    token_owner2, _ = create_access_token(
        {"sub": "114", "username": "owner_secondary", "role": "owner", "shop_id": 11, "iat": future_iat}
    )

    # Owner 2 deactivates Owner 1 -> 200 OK (allowed because Owner 2 is active)
    res_deact_owner1 = await client.patch(
        "/api/v1/auth/staff/111",
        json={"is_active": False},
        headers=auth_header(token_owner2),
    )
    assert res_deact_owner1.status_code == 200

    # Now Owner 2 is the ONLY active owner left in Shop 11!
    # Any attempt by Owner 2 to deactivate the only active owner must be blocked
    res_last_owner = await client.patch(
        "/api/v1/auth/staff/114",
        json={"is_active": False},
        headers=auth_header(token_owner2),
    )
    assert res_last_owner.status_code in (400, 422)

    # Clean up: reactivate Owner 111 for subsequent tests
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        await conn.execute(text("UPDATE cashiers SET is_active = TRUE WHERE id = 111;"))
    await admin_engine.dispose()



@pytest.mark.asyncio
async def test_authz_password_change_and_token_rotation(client, auth_matrix_setup):
    """Changing password must verify current password, revoke old tokens, and issue fresh token."""
    token_cashier = auth_matrix_setup["cashier"]

    # Attempt with incorrect current password -> 401
    res_wrong = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "WrongPassword123!", "new_password": "NewSecretPass456!"},
        headers=auth_header(token_cashier),
    )
    assert res_wrong.status_code == 401

    # Attempt with correct current password -> 200
    res_ok = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "SecurePass123!", "new_password": "NewSecretPass456!"},
        headers=auth_header(token_cashier),
    )
    assert res_ok.status_code == 200
    new_token = res_ok.json()["access_token"]
    assert new_token != token_cashier

    # Old token must now be revoked (HTTP 401)
    res_old = await client.get("/api/v1/auth/me", headers=auth_header(token_cashier))
    assert res_old.status_code == 401

    # New token must succeed (HTTP 200)
    res_new = await client.get("/api/v1/auth/me", headers=auth_header(new_token))
    assert res_new.status_code == 200


@pytest.mark.asyncio
async def test_authz_cost_and_profit_protection_from_cashiers(client, auth_matrix_setup):
    """Cashiers must not access catalog or sales CSV exports, nor view profit in sale details."""
    token_cashier = auth_matrix_setup["cashier"]
    token_manager = auth_matrix_setup["manager"]

    # 1. Product catalog CSV export must be 403 for cashier
    res_prod_csv = await client.get("/api/v1/products/export/csv", headers=auth_header(token_cashier))
    assert res_prod_csv.status_code == 403

    # 2. Sales CSV export must be 403 for cashier
    res_sale_csv = await client.get("/api/v1/sales/export/csv", headers=auth_header(token_cashier))
    assert res_sale_csv.status_code == 403

    # 3. Cashier viewing sale details gets masked profit and cost
    res_cashier_sale = await client.get("/api/v1/sales/110001", headers=auth_header(token_cashier))
    assert res_cashier_sale.status_code == 200
    data_cashier = res_cashier_sale.json()
    assert data_cashier.get("gross_profit") is None
    assert data_cashier.get("total_cost") is None

    # 4. Manager viewing sale details gets full cost and profit
    res_manager_sale = await client.get("/api/v1/sales/110001", headers=auth_header(token_manager))
    assert res_manager_sale.status_code == 200
    data_manager = res_manager_sale.json()
    assert data_manager.get("gross_profit") is not None
    assert data_manager.get("total_cost") is not None


@pytest.mark.asyncio
async def test_constant_time_login_verification(client, monkeypatch):
    """Verify that password hashing is executed even for non-existent users to prevent username enumeration."""
    import app.services.auth_service as auth_svc_mod
    verify_calls = []
    original_verify = auth_svc_mod.verify_password

    def tracked_verify(plain, hashed):
        verify_calls.append((plain, hashed))
        return original_verify(plain, hashed)

    monkeypatch.setattr(auth_svc_mod, "verify_password", tracked_verify)

    # Attempt login with non-existent user
    res = await client.post(
        "/api/v1/auth/login",
        json={"username": "completely_nonexistent_user", "password": "SecretPassword123!"},
    )
    assert res.status_code == 401
    assert len(verify_calls) == 1, "Expected verify_password to be called for dummy constant-time protection"
    assert verify_calls[0][0] == "SecretPassword123!"


@pytest.mark.asyncio
async def test_login_progressive_lockout(client, auth_matrix_setup):
    """Failed login attempts must trigger progressive temporary lockout (15s base delay) instead of hard/permanent 15min lock."""
    # Attempt 4 failed logins
    for i in range(4):
        res = await client.post(
            "/api/v1/auth/login",
            json={"username": "cashier_alpha", "password": f"WrongPass{i}!"},
        )
        assert res.status_code == 401

    # 5th failed attempt triggers first progressive lockout (15s)
    res_5th = await client.post(
        "/api/v1/auth/login",
        json={"username": "cashier_alpha", "password": "WrongPass5!"},
    )
    assert res_5th.status_code == 429
    detail = res_5th.json().get("detail", {})
    msg = detail.get("message", "") if isinstance(detail, dict) else str(detail)
    retry_sec = detail.get("retry_after_seconds") if isinstance(detail, dict) else None
    assert "15 seconds" in msg or "locked" in msg.lower()
    assert retry_sec == 15

    # Simulate 20 subsequent failures: verify the progressive delay is strictly capped at 900 seconds (15 minutes)
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        # Fast-forward failed_count to 20 and clear locked_until so the next attempt calculates lockout
        await conn.execute(
            text("UPDATE login_attempts SET failed_count = 20, locked_until = NULL WHERE username = 'cashier_alpha';")
        )
    await admin_engine.dispose()

    res_capped = await client.post(
        "/api/v1/auth/login",
        json={"username": "cashier_alpha", "password": "WrongPassCapped!"},
    )
    assert res_capped.status_code == 429
    detail_capped = res_capped.json().get("detail", {})
    retry_sec_capped = detail_capped.get("retry_after_seconds") if isinstance(detail_capped, dict) else None
    assert retry_sec_capped == 900, f"Expected lockout to be strictly capped at 900 seconds, got {retry_sec_capped}"


@pytest.mark.asyncio
async def test_db_backed_registration_rate_limiting(client, auth_matrix_setup):
    """Registration endpoint must enforce DB-backed rate limiting per IP."""
    test_ip = "192.168.1.100"
    headers = {"X-Forwarded-For": test_ip}

    # 5 registrations from this IP
    for i in range(5):
        res = await client.post(
            "/api/v1/auth/register",
            json={
                "name": f"User Test {i}",
                "username": f"user_db_rate_{i}",
                "password": "ValidPassword123!",
                "shop_name": f"Shop DB Rate {i}",
            },
            headers=headers,
        )
        assert res.status_code == 201

    # 6th registration from the same IP must be rate limited (429)
    res_6th = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "User Test 6",
            "username": "user_db_rate_6",
            "password": "ValidPassword123!",
            "shop_name": "Shop DB Rate 6",
        },
        headers=headers,
    )
    assert res_6th.status_code == 429
    detail_6th = res_6th.json().get("detail", {})
    msg_6th = detail_6th.get("message", "") if isinstance(detail_6th, dict) else str(detail_6th)
    assert "Too many registration requests" in msg_6th


@pytest.mark.asyncio
async def test_scoped_idempotency_locking_and_composite_constraints(client, auth_matrix_setup):
    """Verify that idempotency lock hashes and unique constraints are tenant-scoped."""
    from app.services.idempotency_service import compute_key_hash
    shared_key = "idempotency-shared-uuid-test"

    # 1. Verify advisory lock hashes differ across shops for the same idempotency key
    hash_shop1 = compute_key_hash(shared_key, shop_id=11)
    hash_shop2 = compute_key_hash(shared_key, shop_id=22)
    assert hash_shop1 != hash_shop2, "Advisory lock hashes must be isolated per shop"

    # 2. Verify both shops can insert records with the exact same idempotency_key into sales table
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        # Shop 1 insert with shared_key
        await conn.execute(
            text(
                "INSERT INTO sales (id, shop_id, cashier_id, sale_number, total_amount, items_count, total_cost, gross_profit, has_unknown_costs, payment_method, status, idempotency_key, payload_hash, cash_received, change_due) "
                "OVERRIDING SYSTEM VALUE VALUES "
                "(119999, 11, 111, 'SALE-ALPHA-SHARED', 10.00, 1, 5.00, 5.00, FALSE, 'cash', 'completed', :key, 'hash1', 10.00, 0.00) "
                "ON CONFLICT (id) DO NOTHING;"
            ),
            {"key": shared_key},
        )
        # Shop 2 insert with the exact SAME shared_key (must succeed due to composite (shop_id, idempotency_key) constraint)
        await conn.execute(
            text(
                "INSERT INTO sales (id, shop_id, cashier_id, sale_number, total_amount, items_count, total_cost, gross_profit, has_unknown_costs, payment_method, status, idempotency_key, payload_hash, cash_received, change_due) "
                "OVERRIDING SYSTEM VALUE VALUES "
                "(229999, 22, 221, 'SALE-BETA-SHARED', 10.00, 1, 5.00, 5.00, FALSE, 'cash', 'completed', :key, 'hash2', 10.00, 0.00) "
                "ON CONFLICT (id) DO NOTHING;"
            ),
            {"key": shared_key},
        )
        # Verify both rows exist
        count = await conn.scalar(
            text("SELECT COUNT(*) FROM sales WHERE idempotency_key = :key"),
            {"key": shared_key},
        )
        assert count == 2, "Both shops must be able to have identical idempotency keys"

    await admin_engine.dispose()









@pytest.mark.asyncio
async def test_authz_cross_tenant_product_isolation(client, auth_matrix_setup):
    token_shop2 = auth_matrix_setup["cross_shop_owner"]
    # Shop 2 owner attempts to read Shop 1 product (11001)
    res = await client.get("/api/v1/products/11001", headers=auth_header(token_shop2))
    assert res.status_code == 404


@pytest.mark.asyncio
async def test_authz_cross_tenant_category_isolation(client, auth_matrix_setup):
    token_shop2 = auth_matrix_setup["cross_shop_owner"]
    # Shop 2 owner attempts to read Shop 1 category (1101)
    res = await client.get("/api/v1/categories/1101", headers=auth_header(token_shop2))
    assert res.status_code == 404


@pytest.mark.asyncio
async def test_authz_cross_tenant_sale_isolation(client, auth_matrix_setup):
    token_shop2 = auth_matrix_setup["cross_shop_owner"]
    # Shop 2 owner attempts to read Shop 1 sale (110001)
    res = await client.get("/api/v1/sales/110001", headers=auth_header(token_shop2))
    assert res.status_code == 404


@pytest.mark.asyncio
async def test_logo_upload_1500x800_allowed(client, auth_matrix_setup):
    """1500x800 logo (1.2 MP) is within the 4 MP limit and must succeed."""
    import io
    from PIL import Image

    token_manager = auth_matrix_setup["manager"]
    buf = io.BytesIO()
    # Create valid 1500x800 image
    img = Image.new("RGB", (1500, 800), color="blue")
    img.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    files = {"logo": ("banner_logo.png", io.BytesIO(png_bytes), "image/png")}
    res = await client.post(
        "/api/v1/settings/logo",
        headers=auth_header(token_manager),
        files=files,
    )
    assert res.status_code == 200, f"Expected 200 for 1500x800 logo, got {res.status_code}: {res.text}"
    data = res.json()
    assert data["logo_url"] is not None
    assert data["logo_url"].endswith(".png")


@pytest.mark.asyncio
async def test_logo_upload_decompression_bomb_rejected(client, auth_matrix_setup):
    """Images exceeding 4 MP limit must return a clean 400 Bad Request, not 500 Internal Server Error."""
    import io
    from PIL import Image

    token_manager = auth_matrix_setup["manager"]
    buf = io.BytesIO()
    # 2500x2000 = 5,000,000 pixels (> 4 MP = 4,194,304)
    img = Image.new("RGB", (2500, 2000), color="red")
    img.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    files = {"logo": ("oversize_bomb.png", io.BytesIO(png_bytes), "image/png")}
    res = await client.post(
        "/api/v1/settings/logo",
        headers=auth_header(token_manager),
        files=files,
    )
    assert res.status_code == 400, f"Expected clean 400 for image exceeding 4 MP limit, got {res.status_code}: {res.text}"
    detail = res.json().get("detail", "")
    assert "4 megapixels" in detail or "exceeds" in detail.lower()


@pytest.mark.asyncio
async def test_postgres_row_level_security_enforcement(auth_matrix_setup):
    """Verify that PostgreSQL Row-Level Security (RLS) strictly isolates tenants at the database engine level."""
    from sqlalchemy.exc import DBAPIError

    # Connect as runtime application user (lumapos_app)
    app_engine = create_async_engine(settings.database_url)
    async with app_engine.connect() as conn:
        # 1. Unauthenticated query (no app.current_shop_id set): must return 0 rows
        count_no_auth = await conn.scalar(text("SELECT COUNT(*) FROM products"))
        assert count_no_auth == 0, f"Expected 0 rows without app.current_shop_id under RLS, got {count_no_auth}"

        # 2. Authenticated for Shop 11: must return only Shop 11's products
        await conn.execute(text("SELECT set_config('app.current_shop_id', '11', true)"))
        shop11_count = await conn.scalar(text("SELECT COUNT(*) FROM products"))
        assert shop11_count > 0, "Expected Shop 11 products to be visible under RLS"

        # Verify Shop 22 products are completely invisible
        shop22_visible = await conn.scalar(text("SELECT COUNT(*) FROM products WHERE shop_id = 22"))
        assert shop22_visible == 0, "Shop 22 products must be invisible to Shop 11 under RLS"

        # 3. Cross-tenant INSERT violation: Shop 11 attempting to insert row with shop_id = 22 must fail with RLS check violation
        with pytest.raises(DBAPIError) as exc_info:
            await conn.execute(
                text("INSERT INTO categories (shop_id, name) VALUES (22, 'Illicit Category')")
            )
        assert "row-level security policy" in str(exc_info.value).lower()

    await app_engine.dispose()


@pytest.mark.asyncio
async def test_cash_session_close_and_payout_authorization(client, auth_matrix_setup):
    """Cashiers cannot close others' cash sessions, and payouts over threshold require manager approval."""
    token_cashier = auth_matrix_setup["cashier"]  # Cashier 113
    token_manager = auth_matrix_setup["manager"]  # Manager 112
    token_owner = auth_matrix_setup["owner"]      # Owner 111

    # 1. Create a cash session owned by Owner (111)
    res_open = await client.post(
        "/api/v1/cash-sessions/open",
        json={"opening_float": "100.00", "notes": "Owner session"},
        headers=auth_header(token_owner),
    )
    assert res_open.status_code == 201
    sess_id = res_open.json()["id"]

    # Cashier attempts PAY_OUT of 1000.00 (> 500 threshold) -> 403 Forbidden
    res_high_payout = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/movements",
        json={"movement_type": "PAY_OUT", "amount": "1000.00", "reason": "Big supplier payout"},
        headers=auth_header(token_cashier),
    )
    assert res_high_payout.status_code == 403
    assert "Manager approval required" in res_high_payout.json().get("detail", "")

    # Cashier attempts PAY_OUT of 200.00 (<= 500 threshold) -> 201 Created
    res_low_payout = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/movements",
        json={"movement_type": "PAY_OUT", "amount": "200.00", "reason": "Authorized petty cash"},
        headers=auth_header(token_cashier),
    )
    assert res_low_payout.status_code == 201

    # Manager executes PAY_OUT of 1000.00 -> 201 Created
    res_mgr_payout = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/movements",
        json={"movement_type": "PAY_OUT", "amount": "1000.00", "reason": "Approved big payout"},
        headers=auth_header(token_manager),
    )
    assert res_mgr_payout.status_code == 201

    # Cashier (113) attempts to CLOSE owner's (111) cash session -> 403 Forbidden
    res_close_unauth = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/close",
        json={"closing_counted_cash": "100.00", "notes": "Unauthorized close attempt"},
        headers=auth_header(token_cashier),
    )
    assert res_close_unauth.status_code == 403
    assert "Only the session owner or a store manager/owner can close" in res_close_unauth.json().get("detail", "")

    # Manager closes the session -> 200 OK
    res_close_auth = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/close",
        json={"closing_counted_cash": "100.00", "notes": "Manager close"},
        headers=auth_header(token_manager),
    )
    assert res_close_auth.status_code == 200
    assert res_close_auth.json()["status"] == "closed"


@pytest.mark.asyncio
async def test_cash_movement_request_validation(client, auth_matrix_setup):
    """Verify CashMovementRequest enforces amount > 0.00 and movement_type as Literal['PAY_IN', 'PAY_OUT']."""
    token_manager = auth_matrix_setup["manager"]

    # Open a new session for testing validation
    res_open = await client.post(
        "/api/v1/cash-sessions/open",
        json={"opening_float": "500.00"},
        headers=auth_header(token_manager),
    )
    sess_id = res_open.json()["id"]

    # 1. Zero amount (0.00) must fail validation (HTTP 422)
    res_zero = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/movements",
        json={"movement_type": "PAY_IN", "amount": "0.00", "reason": "Zero amount test"},
        headers=auth_header(token_manager),
    )
    assert res_zero.status_code == 422, f"Expected 422 for zero amount, got {res_zero.status_code}"

    # 2. Negative amount (-10.00) must fail validation (HTTP 422)
    res_neg = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/movements",
        json={"movement_type": "PAY_OUT", "amount": "-10.00", "reason": "Negative amount test"},
        headers=auth_header(token_manager),
    )
    assert res_neg.status_code == 422, f"Expected 422 for negative amount, got {res_neg.status_code}"

    # 3. Invalid movement_type ('INVALID_TYPE') must fail validation (HTTP 422)
    res_bad_type = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/movements",
        json={"movement_type": "INVALID_TYPE", "amount": "50.00", "reason": "Bad type test"},
        headers=auth_header(token_manager),
    )
    assert res_bad_type.status_code == 422, f"Expected 422 for invalid movement type, got {res_bad_type.status_code}"

    # 4. Valid movement_type and positive amount succeeds (HTTP 201)
    res_valid = await client.post(
        f"/api/v1/cash-sessions/{sess_id}/movements",
        json={"movement_type": "PAY_IN", "amount": "50.00", "reason": "Valid pay in"},
        headers=auth_header(token_manager),
    )
    assert res_valid.status_code == 201, f"Expected 201 for valid movement, got {res_valid.status_code}"

    # Clean up by closing session
    await client.post(
        f"/api/v1/cash-sessions/{sess_id}/close",
        json={"closing_counted_cash": "550.00"},
        headers=auth_header(token_manager),
    )


# Exhaustive Authorization Governance Catalog for all application routes
GOVERNED_ROUTE_AUTHZ_CATALOG = {
    # Public & Infrastructure Routes
    ("GET", "/health"): "public",
    ("GET", "/ready"): "public",
    ("GET", "/api/v1/health"): "public",
    ("GET", "/api/v1/ready"): "public",
    ("GET", "/uploads/{filename}"): "public",
    ("GET", "/openapi.json"): "public",
    ("GET", "/docs"): "public",
    ("GET", "/docs/oauth2-redirect"): "public",
    ("GET", "/redoc"): "public",
    ("POST", "/api/v1/auth/login"): "public",
    ("POST", "/api/v1/auth/register"): "public",
    ("POST", "/api/v1/auth/register-first"): "public",

    # Cashier-Accessible Authenticated Routes
    ("GET", "/api/v1/auth/me"): "cashier",
    ("POST", "/api/v1/auth/logout"): "cashier",
    ("POST", "/api/v1/auth/change-password"): "cashier",
    ("GET", "/api/v1/products"): "cashier",
    ("GET", "/api/v1/products/{product_id}"): "cashier",
    ("POST", "/api/v1/products"): "cashier",
    ("PUT", "/api/v1/products/{product_id}"): "cashier",
    ("PATCH", "/api/v1/products/{product_id}"): "cashier",
    ("PUT", "/api/v1/products/{product_id}/stock"): "cashier",
    ("GET", "/api/v1/categories"): "cashier",
    ("GET", "/api/v1/categories/{category_id}"): "cashier",
    ("POST", "/api/v1/categories"): "cashier",
    ("POST", "/api/v1/categories/resolve"): "cashier",
    ("PUT", "/api/v1/categories/{category_id}"): "cashier",
    ("POST", "/api/v1/checkout"): "cashier",
    ("GET", "/api/v1/sales"): "cashier",
    ("GET", "/api/v1/sales/{sale_id}"): "cashier",
    ("GET", "/api/v1/returns"): "cashier",
    ("POST", "/api/v1/returns"): "cashier",
    ("GET", "/api/v1/cash-sessions/current"): "cashier",
    ("GET", "/api/v1/cash-sessions/{session_id}"): "cashier",
    ("POST", "/api/v1/cash-sessions/open"): "cashier",
    ("POST", "/api/v1/cash-sessions/{session_id}/close"): "cashier",
    ("POST", "/api/v1/cash-sessions/{session_id}/movements"): "cashier",

    # Manager-Restricted Routes
    ("DELETE", "/api/v1/products/{product_id}"): "manager",
    ("POST", "/api/v1/products/{product_id}/stock/adjust"): "manager",
    ("POST", "/api/v1/products/{product_id}/variants"): "manager",
    ("GET", "/api/v1/products/{product_id}/movements"): "manager",
    ("GET", "/api/v1/products/export/csv"): "manager",
    ("DELETE", "/api/v1/categories/{category_id}"): "manager",
    ("GET", "/api/v1/sales/export/csv"): "manager",
    ("GET", "/api/v1/returns/export/csv"): "manager",
    ("GET", "/api/v1/receiving"): "manager",
    ("POST", "/api/v1/receiving"): "manager",
    ("GET", "/api/v1/cash-sessions"): "manager",
    ("GET", "/api/v1/analysis"): "manager",
    ("GET", "/api/v1/settings"): "manager",
    ("PUT", "/api/v1/settings"): "manager",
    ("GET", "/api/v1/settings/logo"): "manager",
    ("POST", "/api/v1/settings/logo"): "manager",
    ("GET", "/api/v1/auth/staff"): "manager",
    ("POST", "/api/v1/auth/staff"): "manager",
    ("PATCH", "/api/v1/auth/staff/{staff_id}"): "manager",

    # Owner-Strict Routes
    ("GET", "/admin"): "owner",
    ("GET", "/api/v1/auth/admin/check"): "owner",
    ("GET", "/api/v1/settings/retention"): "owner",
    ("POST", "/api/v1/settings/retention/acknowledge"): "owner",
}


def test_authz_matrix_covers_all_app_routes():
    """Dynamically traverse app.routes and fail if ANY endpoint is uncataloged in GOVERNED_ROUTE_AUTHZ_CATALOG."""
    from app.main import app

    def extract_routes(route_list, prefix=""):
        collected = []
        for r in route_list:
            if type(r).__name__ == "_IncludedRouter":
                sub_prefix = prefix + (
                    r.include_context.prefix
                    if hasattr(r, "include_context") and hasattr(r.include_context, "prefix")
                    else ""
                )
                collected.extend(extract_routes(r.original_router.routes, sub_prefix))
            elif hasattr(r, "routes"):
                sub_prefix = prefix + getattr(r, "prefix", "")
                collected.extend(extract_routes(r.routes, sub_prefix))
            elif hasattr(r, "path") and hasattr(r, "methods"):
                full_path = prefix + r.path
                for method in r.methods:
                    if method != "HEAD":
                        collected.append((method, full_path))
        return set(collected)

    registered_routes = extract_routes(app.routes)
    unlisted_routes = registered_routes - set(GOVERNED_ROUTE_AUTHZ_CATALOG.keys())

    assert not unlisted_routes, (
        f"Security governance violation: Found {len(unlisted_routes)} unlisted route(s) in app.routes! "
        f"Every registered route must be cataloged in GOVERNED_ROUTE_AUTHZ_CATALOG with its role requirement. "
        f"Unlisted routes: {sorted(list(unlisted_routes))}"
    )
    assert len(registered_routes) == len(GOVERNED_ROUTE_AUTHZ_CATALOG), (
        f"Route count mismatch: app.routes has {len(registered_routes)} routes, "
        f"catalog has {len(GOVERNED_ROUTE_AUTHZ_CATALOG)}"
    )


@pytest.mark.asyncio
async def test_request_schemas_reject_extra_fields(client, auth_matrix_setup):
    """Verify that request schemas forbid unexpected fields to prevent mass-assignment attacks."""
    token_cashier = auth_matrix_setup["cashier"]
    token_manager = auth_matrix_setup["manager"]

    # 1. LoginRequest with unexpected field
    res_login = await client.post(
        "/api/v1/auth/login",
        json={"username": "cashier_alpha", "password": "SecurePass123!", "extra_role": "admin", "is_admin": True},
    )
    assert res_login.status_code == 422, f"Expected 422 for extra fields on login, got {res_login.status_code}"

    # 2. CategoryCreate with unexpected field
    res_cat = await client.post(
        "/api/v1/categories",
        json={"name": "Valid Cat Name", "forbidden_field": "injected"},
        headers=auth_header(token_manager),
    )
    assert res_cat.status_code == 422, f"Expected 422 for extra fields on category create, got {res_cat.status_code}"

    # 3. ProductCreate with unexpected field
    res_prod = await client.post(
        "/api/v1/products",
        json={"name": "Valid Prod", "sale_price": "10.00", "unit": "Piece", "malicious_attr": "hack"},
        headers=auth_header(token_manager),
    )
    assert res_prod.status_code == 422, f"Expected 422 for extra fields on product create, got {res_prod.status_code}"

    # 4. SettingsUpdate with unexpected field
    res_settings = await client.put(
        "/api/v1/settings",
        json={"shop_name": "Valid Name", "admin_override": True},
        headers=auth_header(token_manager),
    )
    assert res_settings.status_code == 422, f"Expected 422 for extra fields on settings update, got {res_settings.status_code}"






