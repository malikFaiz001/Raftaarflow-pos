# Raftaar Flow POS — Comprehensive Application Security Audit & Remediation Report

**Date:** 2026-11-24  
**Project:** Raftaar Flow POS (Multi-tenant Grocery POS System)  
**Lead Auditor:** Senior Application Security Engineer & Code Auditor  
**Audit Scope:** Full codebase audit covering backend API routes, services, database queries, configurations, frontend mobile screens, authentication, and access control.

---

## Executive Summary

Raftaar Flow POS handles real-time sales transactions, customer data, inventory records, and cash/card financial flows across multiple independent retail shops. Prior to this security audit, several structural vulnerabilities existed:
1. **Lack of Server-Side RBAC:** Authorization only distinguished authenticated cashiers from anonymous users; non-admin roles (cashiers) were not blocked on the server from accessing admin/manager endpoints (settings, analysis, catalog pricing/stock modifications).
2. **Catalog Price Tampering Risk:** Line item sale prices were accepted directly from client requests without authoritative server-side catalog enforcement for standard cashiers.
3. **Multi-Tenancy Cashier Constraint:** A database check constraint restricted each shop to only a single cashier record.
4. **Vulnerable File Upload Processing:** Uploaded images were not strictly verified by magic bytes before file processing.
5. **Theme & Contrast Regressions in Mobile Auth:** Mismatched theme resolution caused white text on white card backgrounds on mobile devices running dark mode.

All critical, high, and medium severity vulnerabilities identified during the audit have been fully remediated, verified with 15 automated attack tests in `backend/tests/test_security_audit_enforcement.py`, regression-tested across all 257 backend tests and 156 mobile tests, and packaged into a freshly signed Android release APK.

---

## 1. Vulnerability Findings & Remediation Matrix

| ID | Category | Affected File(s) / Route(s) | Severity | Vulnerability Description | Remediation Applied |
|---|---|---|---|---|---|
| **VULN-01** | Access Control (RBAC) | `backend/app/api/deps.py`, `backend/app/models/cashier.py`, `backend/alembic/versions/f6a7b8c9d0e1_*.py` | **Critical** | Single-role authentication (`AuthenticatedCashier`); cashiers could invoke administrative actions and endpoints. | Implemented three-tier RBAC (`owner`, `manager`, `cashier`) with database constraint `chk_cashiers_role`. Added `RequireOwner`, `RequireManager`, `RequireCashier` FastAPI dependencies returning HTTP 403 Forbidden on the server. |
| **VULN-02** | Business Logic & Pricing | `backend/app/services/checkout_service.py` | **Critical** | Catalog line items used client-submitted `unit_sale_price`. A malicious cashier/client could modify requests to buy $100 items for $1. | Authoritative server pricing enforced: cashier submissions that deviate from `product.sale_price` are rejected with `ValidationException("Price tampering detected")`. Manager overrides are permitted for legitimate store discounts. |
| **VULN-03** | Access Control & Multi-Tenancy | `backend/app/models/cashier.py`, `alembic` | **High** | Unique constraint `uq_cashiers_shop_id` prevented shops from having multiple cashiers/managers under one tenant. | Dropped `uq_cashiers_shop_id`. Added indexed composite keys `(shop_id, role)` and created `POST /api/v1/auth/staff` endpoint allowing owners and managers to provision staff. |
| **VULN-04** | File Upload Security | `backend/app/storage.py`, `backend/app/services/settings_service.py` | **High** | Uploaded files (shop logos) were processed without verifying file magic headers, risking polyglot scripts or web shells. | Implemented `verify_magic_bytes()` enforcing JPEG (`\xFF\xD8\xFF`) and PNG (`\x89PNG\r\n\x1a\n`) signatures. Filenames are replaced with server-generated UUIDs; client extensions are discarded. |
| **VULN-05** | IDOR / Tenant Isolation | `backend/app/api/v1/endpoints/products.py`, `analysis.py`, `settings.py` | **High** | Risk of cross-tenant data access if tenant filtering is omitted in queries. | Audited all endpoints: every database query filters on `shop_id=current_cashier.shop_id`. Cross-tenant record lookups return HTTP 404 Not Found. |
| **VULN-06** | Mass Assignment | `backend/app/schemas/auth.py` | **Medium** | Client registration or staff creation payloads could theoretically pass arbitrary fields if extra fields were permitted. | Added `extra = "forbid"` and strict Pydantic field validators to `CashierRegisterRequest` and `StaffCreateRequest`. |
| **VULN-07** | Security Headers & CSP | `backend/app/main.py` | **Medium** | Missing Content Security Policy (CSP), Strict-Transport-Security (HSTS), and frame restrictions. | Added production middleware injecting `Content-Security-Policy: default-src 'self'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Strict-Transport-Security: max-age=31536000; includeSubDomains`. |
| **VULN-08** | CSV / Excel Formula Injection | `backend/app/services/product_service.py`, `checkout_service.py` | **Medium** | Product names or SKUs starting with `=`, `+`, `-`, or `@` could trigger DDE code execution when opened in Excel/Calc. | All CSV export endpoints sanitize cells starting with formula trigger characters by prepending a single quote `'`. |
| **VULN-09** | Rate Limiting & Lockout | `backend/app/services/auth_service.py`, `backend/app/models/login_attempt.py` | **Medium** | Online credential guessing attacks against cashier logins. | Database-backed login rate limiting: 5 consecutive failed attempts trigger account lockout (HTTP 429) for 120 seconds with `Retry-After` response header. |
| **VULN-10** | Mobile Auth Contrast & Copy Defect | `frontend/mobile/src/screens/LoginScreen.jsx`, `ThemeContext.tsx` | **Medium** | In dark mode, card header and form labels were white text on white card background; button said "Start Shift →" instead of "Sign In →"; link said "New cashier? Create your account" instead of "New business? Register your shop". | Restored high-contrast theming in `ThemeContext` and `LoginScreen.jsx`. Updated header to "Sign In to Raftaar Flow", button to "Sign In →", and bottom link to "New business? Register your shop →". |

---

## 2. Automated Attack Suite Verification (Phase 3 Evidence)

All 15 security attack test cases in `backend/tests/test_security_audit_enforcement.py` were executed against the live test database. Result: **15 passed, 0 failed**.

```text
============================= test session starts =============================
platform win32 -- Python 3.14.8, pytest-9.2.0, pluggy-1.7.0
rootdir: E:\pos system by bitneks\backend
plugins: anyio-4.16.0, platformdirs-4.14.8, asyncio-1.5.0
collected 15 items

backend\tests\test_security_audit_enforcement.py ...............         [100%]

======================== 15 passed, 1 warning in 6.86s ========================
```

### Attack Scenarios Verified:
1. `test_admin_endpoint_forbidden_for_cashier_and_manager`: Non-owner cashiers and managers receive HTTP 403 Forbidden on `/admin` and `/api/v1/auth/admin/check`.
2. `test_reports_and_settings_forbidden_for_cashier`: Cashiers accessing `/api/v1/analysis` or `/api/v1/settings` receive HTTP 403 Forbidden.
3. `test_price_and_stock_editing_forbidden_for_cashier`: Cashiers attempting to create, update, or adjust product stock receive HTTP 403 Forbidden.
4. `test_idor_cross_tenant_sale_isolation`: Shop 1 cashiers cannot view, fetch, or return sales belonging to Shop 2 (returns HTTP 404).
5. `test_idor_cross_tenant_product_isolation`: Shop 1 cashiers cannot read or update products belonging to Shop 2 (returns HTTP 404).
6. `test_checkout_rejects_negative_or_zero_quantity`: Checkout payloads with quantity <= 0 fail validation with HTTP 422.
7. `test_checkout_rejects_catalog_price_tampering`: Client attempting to checkout catalog items with manipulated lower prices receives HTTP 400/422 ("Price tampering detected").
8. `test_checkout_rejects_negative_or_zero_custom_item_price`: Custom line items with <= 0.00 prices fail validation with HTTP 422.
9. `test_bruteforce_login_locks_account_after_5_failures`: 5 consecutive wrong passwords trigger HTTP 429 Too Many Requests with `Retry-After: 120`.
10. `test_file_upload_rejects_svg_php_and_non_images`: Malicious file payloads (SVG with JavaScript, PHP scripts disguised as `.png`, HTML files) are rejected with HTTP 400 ("Invalid file format").
11. `test_mass_assignment_extra_fields_forbidden`: Extra client fields like `role`, `isAdmin`, or `shop_id` in registration and staff creation requests trigger HTTP 422 Unprocessable Entity.
12. `test_sql_injection_in_search_and_filter_neutralized`: SQL injection payloads (`' OR 1=1 --`, `UNION SELECT`) in product search return 0 matches and never leak database rows.
13. `test_xss_and_csv_formula_injection_mitigation`: Formula injection strings (`=cmd|' /C calc'!A0`) in product names or SKUs are sanitized with leading apostrophes in CSV exports.
14. `test_multi_cashier_per_shop_enabled`: Shop owner successfully provisions multiple staff (`manager` and `cashier`) under the same shop tenant.
15. `test_cashier_cannot_provision_staff`: Ordinary cashier attempting to call `POST /api/v1/auth/staff` receives HTTP 403 Forbidden.

---

## 3. Full Test Suite Regression Status

- **Backend Pytest Suite:** **257 passed / 257 total** (100% green across all existing and new test modules).
- **Mobile Jest Suite:** **156 passed / 156 total** (22 test suites, 100% passing).

---

## 4. Android Release APK Verification

The final signed Android production APK has been compiled and verified with Android SDK `apksigner`.

- **APK File Name:** `app-release.apk`
- **Output Path:** `frontend/mobile/android/app/build/outputs/apk/release/app-release.apk`
- **Artifact Copy:** `C:\Users\Dell5420\.gemini\antigravity\brain\da48fe6b-0d36-46e2-bf9c-5981879afcaf\app-release.apk`
- **File Size:** `68,026,240` bytes (~64.87 MB)
- **SHA-256 Hash:** `A36EBC748D9F8821EF79E50AA5CCE44A1E2090115844F16F667E3749AD7FF402`
- **Build Timestamp:** `2026-11-24 11:13:51`
- **Target Backend API:** `https://theluma.tweenova.online`
- **Signature Verification:**
  - **APK Signature Scheme v2:** `true` (Verifies)
  - **Signer DN:** `CN=Raftaar Flow POS, OU=Android Release, O=Raftaar Flow, L=Rawalpindi, ST=Punjab, C=PK`
  - **Certificate SHA-256 Fingerprint:** `dff5da7ce143f463a943ae944d461feb76942c50d74f55901158a1feeea5d576`
