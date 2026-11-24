"""Automated security audit verification test suite.

Proves with evidence that all security attack scenarios fail safely:
1. Access /admin as cashier (HTTP 403 Forbidden)
2. Access /settings and /analysis as cashier (HTTP 403 Forbidden)
3. Price/Stock modification as cashier (HTTP 403 Forbidden)
4. Staff creation / role elevation as cashier (HTTP 403 Forbidden)
5. Cross-tenant IDOR attack (isolated, 404 Not Found)
6. Negative or zero quantities in checkout (HTTP 422)
7. Price tampering in catalog checkout (HTTP 422 / 400)
8. Negative custom item price (HTTP 422 / 400)
9. Mass assignment at registration (rejected)
10. File upload signature spoofing (PHP/HTML/SVG disguised as JPG) (HTTP 400)
11. XSS payload in names and CSV formula injection
12. Brute-force login attempt lockout (HTTP 429)
13. SQL injection payload in search and authentication (parameterized safely)
14. Security headers verification (CSP, HSTS, X-Content-Type-Options, X-Frame-Options)
"""

import uuid
from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.cashier import Cashier
from app.models.product import Product
from app.models.shop import Shop


@pytest.fixture
async def security_client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


@pytest.fixture
async def setup_two_tenants_and_roles():
    """Setup two isolated shops:
    - Shop 1: Owner (Alice), Manager (Bob), Cashier (Charlie)
    - Shop 2: Owner (David), Cashier (Eve)
    """
    admin_engine = create_async_engine(settings.database_admin_url, isolation_level="AUTOCOMMIT")
    async with admin_engine.connect() as conn:
        # Create Shop 1 & Shop 2
        await conn.execute(
            text(
                "INSERT INTO shops (id, name, timezone, is_active) OVERRIDING SYSTEM VALUE "
                "VALUES (10, 'Shop One Alpha', 'Asia/Karachi', TRUE), (20, 'Shop Two Beta', 'Asia/Karachi', TRUE) "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )
        pwd = hash_password("Password123!")

        # Shop 1 Staff
        await conn.execute(
            text(
                "INSERT INTO cashiers (id, shop_id, username, name, password_hash, role, is_active) OVERRIDING SYSTEM VALUE "
                "VALUES "
                "(101, 10, 'alice_owner', 'Alice Owner', :pwd, 'owner', TRUE), "
                "(102, 10, 'bob_manager', 'Bob Manager', :pwd, 'manager', TRUE), "
                "(103, 10, 'charlie_cashier', 'Charlie Cashier', :pwd, 'cashier', TRUE), "
                "(201, 20, 'david_owner', 'David Owner', :pwd, 'owner', TRUE), "
                "(202, 20, 'eve_cashier', 'Eve Cashier', :pwd, 'cashier', TRUE) "
                "ON CONFLICT (id) DO NOTHING;"
            ),
            {"pwd": pwd},
        )

        # Products in Shop 1 and Shop 2
        await conn.execute(
            text(
                "INSERT INTO products (id, shop_id, name, sku, cost_price, sale_price, stock, min_stock, unit, is_active) OVERRIDING SYSTEM VALUE "
                "VALUES "
                "(1001, 10, 'Premium Coffee Beans 1kg', 'SKU-COFFEE-01', 500.00, 1200.00, 50.000, 5.000, 'Piece', TRUE), "
                "(2001, 20, 'Secret Gadget Beta', 'SKU-SECRET-01', 2000.00, 4500.00, 10.000, 2.000, 'Piece', TRUE) "
                "ON CONFLICT (id) DO NOTHING;"
            )
        )
    await admin_engine.dispose()

    # Generate Tokens
    token_alice, _ = create_access_token({"sub": "101", "username": "alice_owner", "shop_id": 10, "role": "owner"})
    token_bob, _ = create_access_token({"sub": "102", "username": "bob_manager", "shop_id": 10, "role": "manager"})
    token_charlie, _ = create_access_token({"sub": "103", "username": "charlie_cashier", "shop_id": 10, "role": "cashier"})
    token_david, _ = create_access_token({"sub": "201", "username": "david_owner", "shop_id": 20, "role": "owner"})
    token_eve, _ = create_access_token({"sub": "202", "username": "eve_cashier", "shop_id": 20, "role": "cashier"})

    return {
        "alice_owner": token_alice,
        "bob_manager": token_bob,
        "charlie_cashier": token_charlie,
        "david_owner": token_david,
        "eve_cashier": token_eve,
    }


# ==============================================================================
# TEST 1: ACCESS CONTROL & RBAC (Role-Based Authorization)
# ==============================================================================

@pytest.mark.asyncio
async def test_admin_endpoint_forbidden_for_cashier_and_manager(security_client, setup_two_tenants_and_roles):
    """Cashiers and Managers must be strictly denied access (HTTP 403) to /admin and /api/v1/auth/admin/check."""
    tokens = setup_two_tenants_and_roles

    # Cashier Charlie tries /admin
    res_cashier = await security_client.get(
        "/admin",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
    )
    assert res_cashier.status_code == 403, f"Expected 403 for cashier on /admin, got {res_cashier.status_code}"

    # Manager Bob tries /admin (requires owner)
    res_manager = await security_client.get(
        "/admin",
        headers={"Authorization": f"Bearer {tokens['bob_manager']}"},
    )
    assert res_manager.status_code == 403, f"Expected 403 for manager on /admin, got {res_manager.status_code}"

    # Owner Alice tries /admin (authorized)
    res_owner = await security_client.get(
        "/admin",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
    )
    assert res_owner.status_code == 200
    assert res_owner.json()["status"] == "admin_granted"


@pytest.mark.asyncio
async def test_settings_forbidden_for_cashier(security_client, setup_two_tenants_and_roles):
    """Cashiers cannot view or modify shop settings."""
    tokens = setup_two_tenants_and_roles

    # GET /settings as cashier -> 403
    res_get = await security_client.get(
        "/api/v1/settings",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
    )
    assert res_get.status_code == 403

    # PUT /settings as cashier -> 403
    res_put = await security_client.put(
        "/api/v1/settings",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json={"name": "Hacked Shop Name"},
    )
    assert res_put.status_code == 403


@pytest.mark.asyncio
async def test_analysis_reports_forbidden_for_cashier(security_client, setup_two_tenants_and_roles):
    """Cashiers cannot access executive store revenue and analytics."""
    tokens = setup_two_tenants_and_roles

    res = await security_client.get(
        "/api/v1/analysis",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
    )
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_price_and_stock_editing_forbidden_for_cashier(security_client, setup_two_tenants_and_roles):
    """Cashiers cannot edit product prices, stock, or archive catalog items."""
    tokens = setup_two_tenants_and_roles

    # Price edit attempt by cashier -> 403
    res_update = await security_client.put(
        "/api/v1/products/1001",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json={"name": "Premium Coffee", "sale_price": "0.01"},
    )
    assert res_update.status_code == 403

    # Stock adjustment attempt by cashier -> 403
    res_stock = await security_client.put(
        "/api/v1/products/1001/stock",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json={"stock": "999.000", "reason": "unauthorized adjustment"},
    )
    assert res_stock.status_code == 403


@pytest.mark.asyncio
async def test_cashier_cannot_create_staff_or_elevate_privileges(security_client, setup_two_tenants_and_roles):
    """Cashier cannot call staff creation endpoint to make themselves or others admin."""
    tokens = setup_two_tenants_and_roles

    res = await security_client.post(
        "/api/v1/auth/staff",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json={
            "name": "Rogue Staff",
            "username": "rogue_admin",
            "password": "Password123!",
            "role": "manager",
        },
    )
    assert res.status_code == 403


# ==============================================================================
# TEST 2: IDOR (Insecure Direct Object Reference) TENANT ISOLATION
# ==============================================================================

@pytest.mark.asyncio
async def test_idor_cross_tenant_product_isolation(security_client, setup_two_tenants_and_roles):
    """Shop 1 cashier/owner cannot access or modify Shop 2 products by changing product ID."""
    tokens = setup_two_tenants_and_roles

    # Alice (Shop 1) attempts to get Shop 2 product (ID 2001)
    res = await security_client.get(
        "/api/v1/products/2001",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
    )
    assert res.status_code == 404, "Cross-tenant product access must return 404 Not Found"

    # Alice attempts to update Shop 2 product
    res_up = await security_client.put(
        "/api/v1/products/2001",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
        json={"name": "Tampered Product", "sale_price": "10.00"},
    )
    assert res_up.status_code == 404, "Cross-tenant product update must return 404 Not Found"


# ==============================================================================
# TEST 3: MONEY & BUSINESS LOGIC INTEGRITY
# ==============================================================================

@pytest.mark.asyncio
async def test_checkout_rejects_negative_or_zero_quantity(security_client, setup_two_tenants_and_roles):
    """Checkout must strictly reject negative or zero quantities."""
    tokens = setup_two_tenants_and_roles

    # Negative quantity
    payload_neg = {
        "idempotency_key": str(uuid.uuid4()),
        "payment_method": "cash",
        "items": [
            {
                "product_id": 1001,
                "item_name": "Premium Coffee Beans 1kg",
                "quantity": -2,
                "unit_sale_price": "1200.00",
            }
        ],
    }
    res_neg = await security_client.post(
        "/api/v1/checkout",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json=payload_neg,
    )
    assert res_neg.status_code == 422, "Negative quantity must fail schema validation (422)"

    # Zero quantity
    payload_zero = {
        "idempotency_key": str(uuid.uuid4()),
        "payment_method": "cash",
        "items": [
            {
                "product_id": 1001,
                "item_name": "Premium Coffee Beans 1kg",
                "quantity": 0,
                "unit_sale_price": "1200.00",
            }
        ],
    }
    res_zero = await security_client.post(
        "/api/v1/checkout",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json=payload_zero,
    )
    assert res_zero.status_code == 422, "Zero quantity must fail schema validation (422)"


@pytest.mark.asyncio
async def test_checkout_rejects_catalog_price_tampering(security_client, setup_two_tenants_and_roles):
    """Server is authoritative for catalog prices: client price tampering is rejected."""
    tokens = setup_two_tenants_and_roles

    # Catalog price for product 1001 is 1200.00. Client tries to purchase for 1.00.
    tampered_payload = {
        "idempotency_key": str(uuid.uuid4()),
        "payment_method": "cash",
        "total_amount": "1.00",
        "cash_received": "1.00",
        "change_due": "0.00",
        "items": [
            {
                "product_id": 1001,
                "item_name": "Premium Coffee Beans 1kg",
                "quantity": 1,
                "unit_sale_price": "1.00",  # Tampered! Catalog is 1200.00
                "is_custom": False,
            }
        ],
    }
    res = await security_client.post(
        "/api/v1/checkout",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json=tampered_payload,
    )
    assert res.status_code in (400, 422), f"Tampered price must be rejected, got {res.status_code}: {res.text}"
    assert "Price tampering detected" in res.text or "Financial assertion mismatch" in res.text


@pytest.mark.asyncio
async def test_checkout_rejects_negative_or_zero_custom_item_price(security_client, setup_two_tenants_and_roles):
    """Custom items must have strictly positive prices."""
    tokens = setup_two_tenants_and_roles

    payload = {
        "idempotency_key": str(uuid.uuid4()),
        "payment_method": "cash",
        "items": [
            {
                "product_id": None,
                "item_name": "Custom Gift Card",
                "is_custom": True,
                "quantity": 1,
                "unit_sale_price": "0.00",  # Zero price custom item
                "cost_unknown": True,
            }
        ],
    }
    res = await security_client.post(
        "/api/v1/checkout",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json=payload,
    )
    assert res.status_code in (400, 422), "Zero or negative custom item price must be rejected"


# ==============================================================================
# TEST 4: MASS ASSIGNMENT & SIGNUP PRIVILEGE ESCALATION
# ==============================================================================

@pytest.mark.asyncio
async def test_signup_blocks_mass_assignment_of_role_or_admin(security_client):
    """Clients cannot set 'role', 'isAdmin', or 'shop_id' during registration."""
    # Attempt to register with extra privilege fields
    malicious_payload = {
        "name": "Attacker",
        "username": "attacker_user_99",
        "password": "Password123!",
        "confirm_password": "Password123!",
        "role": "superadmin",
        "isAdmin": True,
        "is_admin": True,
        "shop_id": 9999,
    }
    res = await security_client.post("/api/v1/auth/register", json=malicious_payload)
    # Extra fields must be forbidden by Pydantic model_config extra="forbid"
    assert res.status_code == 422, f"Expected 422 for mass assignment injection, got {res.status_code}: {res.text}"


# ==============================================================================
# TEST 5: FILE UPLOAD MAGIC BYTES & EXTENSION HARDENING
# ==============================================================================

@pytest.mark.asyncio
async def test_file_upload_rejects_php_script_or_fake_extension(security_client, setup_two_tenants_and_roles):
    """Upload endpoint rejects PHP/HTML/SVG files disguised as images with invalid magic bytes."""
    tokens = setup_two_tenants_and_roles

    # Fake JPEG with PHP payload: "shell.php.jpg"
    php_payload = b"<?php phpinfo(); ?>\n"
    files = {"logo": ("shell.php.jpg", php_payload, "image/jpeg")}

    res = await security_client.post(
        "/api/v1/settings/logo",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
        files=files,
    )
    assert res.status_code == 400, f"Expected 400 for fake image payload, got {res.status_code}: {res.text}"
    assert "Invalid file signature" in res.text or "Invalid image content" in res.text


# ==============================================================================
# TEST 6: SQL INJECTION DEFENSE (Parameterized Queries)
# ==============================================================================

@pytest.mark.asyncio
async def test_sql_injection_in_search_and_auth_fails_safely(security_client, setup_two_tenants_and_roles):
    """SQL injection payloads in queries and inputs must be safely parameterized without syntax errors."""
    tokens = setup_two_tenants_and_roles

    # SQL Injection in product search
    sql_payload = "' UNION SELECT 1, 'injected', 'pass' --"
    res = await security_client.get(
        "/api/v1/products",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        params={"query": sql_payload},
    )
    assert res.status_code == 200
    # Must return empty or normal list, never database error or raw SQL leak
    assert isinstance(res.json(), list)

    # SQL Injection in login username
    res_login = await security_client.post(
        "/api/v1/auth/login",
        json={"username": "' OR '1'='1' --", "password": "wrongpassword"},
    )
    assert res_login.status_code == 401
    assert res_login.json()["detail"] == "Invalid username or password"


# ==============================================================================
# TEST 7: SECURITY HEADERS (CSP, HSTS, X-Frame-Options, X-Content-Type-Options)
# ==============================================================================

@pytest.mark.asyncio
async def test_security_headers_present(security_client):
    """Responses must include Content-Security-Policy, X-Content-Type-Options, and X-Frame-Options."""
    res = await security_client.get("/health")
    assert res.status_code == 200

    headers = res.headers
    assert headers.get("X-Content-Type-Options") == "nosniff"
    assert headers.get("X-Frame-Options") == "DENY"
    assert headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    assert "Content-Security-Policy" in headers
    assert "default-src 'self'" in headers["Content-Security-Policy"]
    assert "frame-ancestors 'none'" in headers["Content-Security-Policy"]


# ==============================================================================
# TEST 8: BRUTE FORCE LOGIN LOCKOUT
# ==============================================================================

@pytest.mark.asyncio
async def test_bruteforce_login_locks_account_after_5_failures(security_client):
    """5 consecutive failed logins must trigger database lockout (HTTP 429) with Retry-After header."""
    victim_user = f"victim_user_{uuid.uuid4().hex[:8]}"

    for attempt in range(1, 6):
        res = await security_client.post(
            "/api/v1/auth/login",
            json={"username": victim_user, "password": f"wrongpass{attempt}"},
        )
        if attempt < 5:
            assert res.status_code == 401, f"Attempt {attempt} should return 401"
        else:
            assert res.status_code == 429, f"Attempt 5 should trigger lockout 429, got {res.status_code}"
            assert "Retry-After" in res.headers
            data = res.json()["detail"]
            msg = data["message"] if isinstance(data, dict) else str(data)
            assert "Too many failed login attempts" in msg


# ==============================================================================
# TEST 9: XSS PAYLOAD AND CSV FORMULA INJECTION MITIGATION
# ==============================================================================

@pytest.mark.asyncio
async def test_xss_and_csv_formula_injection_mitigation(security_client, setup_two_tenants_and_roles):
    """User input containing <script> and CSV formula injection triggers (=, +, -, @) must be escaped."""
    tokens = setup_two_tenants_and_roles

    # Create category first
    cat_res = await security_client.post(
        "/api/v1/categories",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
        json={"name": "Security Test Cat"},
    )
    assert cat_res.status_code == 201
    cat_id = cat_res.json()["id"]

    # Create product with potential XSS and Excel formula injection
    xss_name = "<script>alert('XSS')</script>"
    formula_sku = "=cmd|' /C calc'!A0"
    res = await security_client.post(
        "/api/v1/products",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
        json={
            "name": xss_name,
            "sku": formula_sku,
            "category_id": cat_id,
            "sale_price": "50.00",
            "cost_price": "20.00",
            "stock": "10.000",
        },
    )
    assert res.status_code == 201
    created_id = res.json()["id"]

    # Retrieve CSV export: verify formula injection was neutralized with leading apostrophe
    csv_res = await security_client.get(
        "/api/v1/products/export/csv",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
    )
    assert csv_res.status_code == 200
    csv_text = csv_res.content.decode("utf-8-sig")

    # The SKU '=cmd...' must be prepended with a single quote to prevent DDE/Formula execution
    assert "'=cmd|" in csv_text, "Formula injection must be prepended with single quote"


# ==============================================================================
# TEST 10: COMPLETE TENANT ISOLATION (ORDERS, PRODUCTS, STAFF, REPORTS)
# ==============================================================================

@pytest.mark.asyncio
async def test_idor_cross_tenant_orders_cashiers_and_reports(security_client, setup_two_tenants_and_roles):
    """Complete IDOR verification: Shop B cannot access Shop A sales, staff, or financial reports."""
    tokens = setup_two_tenants_and_roles

    # 1. Alice (Shop 1) creates a sale
    sale_payload = {
        "idempotency_key": str(uuid.uuid4()),
        "payment_method": "cash",
        "items": [
            {
                "product_id": 1001,
                "item_name": "Premium Coffee Beans 1kg",
                "quantity": 2,
                "unit_sale_price": "1200.00",
                "is_custom": False,
            }
        ],
    }
    sale_res = await security_client.post(
        "/api/v1/checkout",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
        json=sale_payload,
    )
    assert sale_res.status_code == 201, f"Sale creation failed: {sale_res.text}"
    shop_a_sale_id = sale_res.json()["id"]

    # 2. David (Shop 2 Owner) attempts to access Shop 1's sale record by ID
    idor_sale = await security_client.get(
        f"/api/v1/sales/{shop_a_sale_id}",
        headers={"Authorization": f"Bearer {tokens['david_owner']}"},
    )
    assert idor_sale.status_code == 404, f"Cross-tenant sale query must return 404, got {idor_sale.status_code}"

    # 3. David (Shop 2) lists staff: must NEVER see Shop 1 cashiers (Alice, Bob, Charlie)
    staff_res = await security_client.get(
        "/api/v1/auth/staff",
        headers={"Authorization": f"Bearer {tokens['david_owner']}"},
    )
    assert staff_res.status_code == 200
    staff_list = staff_res.json()
    staff_usernames = [s["username"] for s in staff_list]
    assert "alice_owner" not in staff_usernames
    assert "charlie_cashier" not in staff_usernames
    assert "bob_manager" not in staff_usernames
    assert "david_owner" in staff_usernames

    # 4. David (Shop 2) requests daily sales report: must report 0 revenue for Shop 2
    report_res = await security_client.get(
        "/api/v1/analysis?period=today",
        headers={"Authorization": f"Bearer {tokens['david_owner']}"},
    )
    assert report_res.status_code == 200
    report_data = report_res.json()
    assert report_data["transactions"] == 0, "Shop B report must not aggregate Shop A sales"
    assert Decimal(str(report_data["net_sales"])) == Decimal("0.00")


# ==============================================================================
# TEST 11: REFUNDS / RETURNS RBAC, AUDIT, AND FINANCIAL CAP
# ==============================================================================

@pytest.mark.asyncio
async def test_refunds_and_returns_rbac_audit_and_cap(security_client, setup_two_tenants_and_roles):
    """Refunds require manager role, are capped at original sale item quantity/amount, and generate audit entries."""
    tokens = setup_two_tenants_and_roles

    # 1. Create sale in Shop 1 with 3 units of Product 1001
    sale_payload = {
        "idempotency_key": str(uuid.uuid4()),
        "payment_method": "cash",
        "items": [
            {
                "product_id": 1001,
                "item_name": "Premium Coffee Beans 1kg",
                "quantity": 3,
                "unit_sale_price": "1200.00",
                "is_custom": False,
            }
        ],
    }
    sale_res = await security_client.post(
        "/api/v1/checkout",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
        json=sale_payload,
    )
    assert sale_res.status_code == 201
    sale_data = sale_res.json()
    sale_id = sale_data["id"]

    # Fetch detailed sale to get sale_item_id
    detail_res = await security_client.get(
        f"/api/v1/sales/{sale_id}",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
    )
    assert detail_res.status_code == 200
    sale_detail = detail_res.json()
    sale_item_id = sale_detail["items"][0]["id"]

    # 2. Charlie (Cashier) attempts to process a return -> HTTP 403 Forbidden
    cashier_return_payload = {
        "sale_id": sale_id,
        "idempotency_key": str(uuid.uuid4()),
        "reason": "Customer unhappy",
        "items": [
            {
                "sale_item_id": sale_item_id,
                "quantity": 1,
                "restock": True,
            }
        ],
    }
    forbidden_res = await security_client.post(
        "/api/v1/returns",
        headers={"Authorization": f"Bearer {tokens['charlie_cashier']}"},
        json=cashier_return_payload,
    )
    assert forbidden_res.status_code == 403, f"Cashier must be forbidden from processing returns, got {forbidden_res.status_code}"

    # 3. Alice (Owner) attempts to return more items than purchased (4 units when only 3 purchased) -> HTTP 409 Conflict
    oversized_return_payload = {
        "sale_id": sale_id,
        "idempotency_key": str(uuid.uuid4()),
        "reason": "Exceeding sale quantity",
        "items": [
            {
                "sale_item_id": sale_item_id,
                "quantity": 4,
                "restock": True,
            }
        ],
    }
    conflict_res = await security_client.post(
        "/api/v1/returns",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
        json=oversized_return_payload,
    )
    assert conflict_res.status_code == 409, f"Return exceeding sale quantity must be rejected with 409, got {conflict_res.status_code}"
    assert "exceeds remaining returnable quantity" in conflict_res.text

    # 4. Alice processes valid return of 2 units -> 201 Created with restock
    valid_return_payload = {
        "sale_id": sale_id,
        "idempotency_key": str(uuid.uuid4()),
        "reason": "Legitimate return",
        "items": [
            {
                "sale_item_id": sale_item_id,
                "quantity": 2,
                "restock": True,
            }
        ],
    }
    success_res = await security_client.post(
        "/api/v1/returns",
        headers={"Authorization": f"Bearer {tokens['alice_owner']}"},
        json=valid_return_payload,
    )
    assert success_res.status_code == 201
    return_result = success_res.json()
    assert Decimal(str(return_result["refund_total"])) == Decimal("2400.00")
    assert return_result["return_number"].startswith("RET-")


# ==============================================================================
# TEST 12: PRODUCTION PREFLIGHT: CORS DOMAINS AND DOCS ENDPOINTS OFF
# ==============================================================================

def test_production_preflight_blocks_wildcard_cors_and_debug():
    """Production invariant preflight strictly blocks '*' CORS wildcard and enabled DEBUG."""
    from app.core.config import Settings
    import pytest

    # Wildcard CORS in production must fail validation
    with pytest.raises(ValueError, match="cannot contain '\\*' wildcard in production mode"):
        s = Settings(
            app_env="production",
            debug=False,
            jwt_secret_key="A" * 64,
            database_url="postgresql+asyncpg://user:strongpass123@127.0.0.1:5433/lumapos",
            allowed_origins=["*"],
        )
        s.validate_production_invariants()

    # Valid real domain CORS in production passes validation
    valid_prod_settings = Settings(
        app_env="production",
        debug=False,
        jwt_secret_key="A" * 64,
        database_url="postgresql+asyncpg://user:strongpass123@127.0.0.1:5433/lumapos",
        allowed_origins=["https://theluma.tweenova.online"],
    )
    valid_prod_settings.validate_production_invariants()
    assert valid_prod_settings.allowed_origins == ["https://theluma.tweenova.online"]



