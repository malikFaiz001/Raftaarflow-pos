# Raftaar Flow POS — Security Architecture & Hardening Specification

**Document Version:** 1.0  
**Status:** Active / Production Baseline  
**Classification:** Technical Security Architecture  
**Application:** Raftaar Flow POS (Android Client & FastAPI/PostgreSQL Backend)  

---

## 1. Executive Summary & Core Security Principles

Raftaar Flow POS is designed as a mission-critical retail point-of-sale platform operating in hybrid online/offline grocery environments. The architecture adheres to five foundational security principles:

1. **Zero-Trust Client Identity:** The server never trusts client-supplied shop identifiers, cashier roles, or pricing overrides. All tenant context is derived strictly from cryptographic session credentials.
2. **Strict Financial and Stock Non-Repudiation (ADR-0004):** Direct SQL modification of inventory balances is physically blocked at the database privilege layer. Every inventory movement is enforced via a verified `SECURITY DEFINER` stored procedure.
3. **Defense-in-Depth Tenant Isolation:** Multi-tenancy is enforced hierarchically at the routing, service, repository, and database constraint layers using composite foreign keys `(shop_id, id)`.
4. **Resilient Local Security:** Physical mobile terminals store cryptographic tokens within hardware-backed Keystores (TEE/Secure Enclave) and enforce rate-limited re-authentication.
5. **Auditable Outbox Replay:** Offline transactions use deterministic UUIDv4 idempotency keys that guarantee exactly-once processing regardless of intermittent network connectivity.

---

## 2. Multi-Tenant Isolation Architecture

### 2.1 Server-Derived Tenant Context
- Under no circumstance does any API endpoint accept a `shop_id` query parameter or body field from the client.
- The `AuthenticatedCashier` dependency in `backend/app/api/deps.py` inspects the HTTP `Authorization: Bearer <JWT>` header, validates the signature and revocation status, and extracts `cashier.shop_id`.
- The extracted `shop_id` is passed downward as an immutable argument to domain services:
  ```python
  @router.get("/products")
  async def list_products(current_cashier: AuthenticatedCashier, ...):
      return await service.list_products(shop_id=current_cashier.shop_id, ...)
  ```

### 2.2 Composite Foreign Keys & Database Integrity
- All tenant tables (`products`, `categories`, `sales`, `sale_items`, `stock_movements`, `cash_sessions`, `shop_settings`) use composite unique/foreign keys referencing `(shop_id, id)` or `(shop_id, parent_id)`.
- Cross-shop queries return HTTP `404 Not Found` rather than `403 Forbidden` to prevent resource enumeration and timing side-channel attacks.

---

## 3. Stock Mutation Integrity (ADR-0004)

### 3.1 Principle of Least Privilege
- The backend application database role (`lumapos_app`) is explicitly denied `UPDATE` privileges on the `stock` column of the `products` table.
- Direct table updates:
  ```sql
  UPDATE products SET stock = stock + 10 WHERE id = 1; -- FAILS (Permission Denied)
  ```
- All stock balance changes must execute through the trusted procedure:
  ```sql
  public.fn_mutate_product_stock(
      p_shop_id UUID,
      p_product_id UUID,
      p_delta NUMERIC,
      p_reason VARCHAR,
      p_actor_reference VARCHAR,
      p_idempotency_key UUID
  )
  ```

### 3.2 Security Definer Isolation
- Both overloads of `fn_mutate_product_stock` are owned exclusively by `lumapos_admin` with `SECURITY DEFINER` semantics.
- Revocation of `EXECUTE` privileges from `PUBLIC` ensures that only authorized application roles can initiate stock adjustments.

---

## 4. Authentication & Rate-Limiting Defense

### 4.1 Credential Protection
- Passwords are encrypted using Argon2id with recommended OWASP memory cost parameters ($m=65536, t=3, p=4$).
- Access tokens are HMAC-SHA256 signed JWTs containing a unique `jti` claim, an expiration timestamp (`exp`), and tenant context (`sub`, `shop_id`).
- Token revocation is enforced in Redis/in-memory blocklists upon cashier logout (`POST /api/v1/auth/logout`).

### 4.2 Server-Side Login Rate Limiting & Account Lockout
- To protect against dictionary and credential-stuffing attacks, the backend tracks consecutive failed authentication attempts per username:
  - **Threshold:** 5 consecutive failed attempts.
  - **Action:** Account temporarily locked for 60 seconds.
  - **HTTP Response:** HTTP `429 Too Many Requests` accompanied by a `Retry-After: 60` header and structured JSON body:
    ```json
    {
      "detail": {
        "message": "Too many failed login attempts. Account locked for 60 seconds.",
        "retry_after_seconds": 60
      }
    }
    ```
  - **Reset Mechanism:** A successful login clears the failed counter immediately.

---

## 5. Network Security & HTTP Hardening

### 5.1 Security Headers Middleware
Every HTTP response returned by the FastAPI application includes strict security headers:
- `X-Content-Type-Options: nosniff` — Prevents MIME-type sniffing.
- `X-Frame-Options: DENY` — Prevents clickjacking within iframes.
- `Referrer-Policy: strict-origin-when-cross-origin` — Protects referral URLs.
- `X-XSS-Protection: 1; mode=block` — Activates browser cross-site scripting filters.

### 5.2 Transport Layer Security (TLS) & SSL Pinning Roadmap
- In local development and physical USB-reverse workflows, cleartext HTTP is permitted strictly for loopback addresses (`127.0.0.1`, `localhost`, `10.0.2.2`).
- **Production TLS Roadmap:**
  - Production deployments require TLS 1.3 with HSTS enabled (`Strict-Transport-Security: max-age=31536000; includeSubDomains`).
  - Mobile client integration will implement SSL certificate pinning using `react-native-ssl-pinning` or native Android `NetworkSecurityConfig` `<pin-set>` to protect against rogue proxy interception.

---

## 6. Android Mobile Client Hardening

### 6.1 Application Manifest Configuration (`AndroidManifest.xml`)
- `android:allowBackup="false"`: Disables ADB backup extraction, ensuring local SQLite databases and shared preferences cannot be extracted from unlocked devices.
- `android:networkSecurityConfig="@xml/network_security_config"`: Confines cleartext network traffic strictly to designated developer loopback hosts.

### 6.2 Code Obfuscation & R8/ProGuard Rules (`proguard-rules.pro`)
- Full R8 tree-shaking and identifier renaming are enabled for release APK builds.
- Dedicated keep rules preserve necessary JNI bridges for React Native core, `react-native-keychain`, Android Keystore crypto providers, and OkHttp internal protocols while obfuscating proprietary business logic.

### 6.3 Sensitive Logging Elimination
- In production release builds (`!__DEV__`), `console.log`, `console.info`, and `console.debug` are completely silenced in `App.tsx` before application bootstrapping, preventing accidental leakage of JWT tokens, cashier names, or cart contents in device logcat.

### 6.4 KeyStore & Secure Storage
- Cashier access tokens and authentication credentials are stored exclusively using `react-native-keychain`, backed by Android Keystore (RSA 2048 / AES 256 GCM) with hardware encryption where available.

### 6.5 Root & Jailbreak Detection Architecture
- **Phase 1 (Current):** Device integrity checks operate in non-blocking diagnostic mode, logging root indicators (presence of `su` binary, Magisk/SuperSU paths, test-keys build).
- **Phase 2 (Hardened Enterprise Mode):** Terminals detected with root access or untrusted custom ROMs will restrict offline checkout limits and enforce re-authentication before sensitive operations (stock audits, price overrides).

### 6.6 Play Integrity & App Attestation Design
- Google Play Integrity API integration is scheduled for Google Play production releases to verify:
  1. Genuine app binary (checksum validation against Play Store release).
  2. Genuine Android device (hardware-backed attestation).
  3. Trusted install origin.

---

## 7. Offline Data Security & Idempotency Safeguards

### 7.1 Local Database Isolation
- The mobile local database stores catalog caches and pending transactions in sandboxed internal app storage (`/data/data/com.lumapos/databases/`).
- Database files are not exposed to external storage or shared directories.

### 7.2 Outbox Replay Idempotency
- Every offline sale generated on the terminal is assigned an immutable UUIDv4 idempotency key upon creation.
- Re-transmitting or retrying offline outbox transactions across network reconnects guarantees that duplicate HTTP POSTs do not create multiple financial sales or trigger duplicate inventory deductions.

---

## 8. Verification & Audit Trail Summary

| Security Control | Implementation Location | Verification Method | Status |
| :--- | :--- | :--- | :--- |
| **ADR-0004 Stock Protection** | PostgreSQL Stored Procedure & Roles | `test_adr0004_poc.py`, `test_adr0004_security_definer.py` | Verified (27/27 Passing) |
| **Tenant Isolation** | API Dependencies & Repositories | `test_multitenant_isolation.py`, `test_multitenant_security_hardening.py` | Verified (15/15 Passing) |
| **Login Rate Limiting (429)** | `AuthService.login` & Exception Handler | `test_auth_rate_limit_and_security.py` | Verified (3/3 Passing) |
| **Security Headers** | `security_headers_middleware` | `test_security_headers_present_on_all_responses` | Verified |
| **Android Backup Disabled** | `AndroidManifest.xml` | Code review & APK manifest inspection | Verified (`allowBackup="false"`) |
| **Obfuscation / ProGuard** | `proguard-rules.pro` | R8 release configuration verification | Verified |
| **Console Production Silence** | `frontend/mobile/App.tsx` | Production build runtime check | Verified |
| **Zero Hardcoded Secrets** | Codebase-wide audit | Git grep regex scan across backend & frontend | Verified (0 secrets staged) |
