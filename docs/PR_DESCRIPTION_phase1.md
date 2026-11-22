# Release: Phase 1 & VPS Readiness — Raftaar Flow POS

## Summary of Changes

This release delivers the complete Phase 1 remediation, full-stack enhancements, Linux VPS deployment readiness, and security hardening for Raftaar Flow POS.

### 1. Catalog & Hierarchy (Checkpoints 1–3)
- **Hierarchical Categories:** Implemented two-level category tree (`Main Category -> Subcategory`) with PostgreSQL depth trigger blocking 3+ levels in both directions.
- **Product Brand & Pack Quantity:** Added `brand` column with role grants, and independent numeric `pack_quantity` with check constraints for retail product families.
- **Variant-Aware Register & Inventory:** Family product grouping helper, variant picker modal, and stock tracking respecting variant units.

### 2. Operational Security & Rate Limiting (Part A)
- **Database-Backed Login Lockout (A2):** Added `login_attempts` table tracked by `(username, client_ip)`. Returns HTTP 429 with `Retry-After` header and `retry_after_seconds` payload upon 5 consecutive failed attempts.
- **Reverse Proxy Spoofing Prevention:** Added `get_client_ip()` that only trusts `X-Forwarded-For` when request arrives from configured `trusted_proxies` (`127.0.0.1`, `::1`). Direct connections cannot spoof client IPs.
- **Server Password Reset CLI (A7):** Created `python -m app.cli reset-password <username>` utilizing `getpass`, Argon2id hashing, automatic lockout clearing, and immutable audit logging.
- **Android Release Hardening (A3):** Blocked cleartext HTTP (`cleartextTrafficPermitted="false"`), disabled cloud backups (`allowBackup="false"`), enabled ProGuard/R8 shrinking and minification, and configured Babel to strip all `console.*` statements in production.

### 3. UI-States Kit & Offline Reliability (A5)
- **UI-States Kit:** Skeletons, empty states, friendly error messages with retry actions across Register, Inventory, Sales History, Categories, and Analysis screens.
- **Session Expired Sheet:** Re-authenticates expired cashier sessions inline without losing cart contents or form drafts.
- **Offline Reliability:** Outbox synchronization worker enhanced to report partial sync status (`failedCount`, `failedItems`) with user-triggered "Retry Failed" action. Disabled stock receiving and returns while offline.

### 4. Linux VPS Deployment Automation (Part B)
- **Systemd Unit (`deploy/lumapos-api.service`):** Hardened process sandbox (`NoNewPrivileges=true`, `ProtectSystem=full`, `PrivateTmp=true`, `PrivateDevices=true`).
- **Nginx Reverse Proxy (`deploy/nginx-lumapos.conf`):** Strict TLS 1.2/1.3, HSTS, security headers, rate limiting, and request timeouts.
- **Database Role Separation:** `lumapos_admin` (DDL owner) vs `lumapos_app` (runtime DML).
- **Automated Backups:** Daily 03:00 AM backup service/timer (`deploy/backup_db.sh`) with SHA-256 checksums and 14-day retention. Strict non-destructive restore drill script (`deploy/restore_db.sh`).
- **Log Rotation:** 14-day retention with compression (`deploy/logrotate-lumapos`).

---

## Test Verification

| Suite | Status | Count |
| :--- | :--- | :--- |
| **Backend Integration & Unit Tests** | **PASSED** | 238 passing (0 failing) |
| **Mobile Client Tests (Jest)** | **PASSED** | 134 passing (0 failing) |
| **ADR-0004 Security Check** | **PASSED** | 0 UPDATE grants on `products.stock` to `lumapos_app`; `fn_mutate_product_stock` is SECURITY DEFINER |
| **VPS Migration Rehearsals** | **PASSED** | Fresh install & upgrade path tested cleanly on disposable scratch databases (`e5f6a7b8c9d0` pending on live `lumapos`) |

---

## Non-Negotiable Invariants Preserved
- **ADR-0004 Intact:** All inventory updates go through `public.fn_mutate_product_stock`.
- **Tenant Isolation:** Cashier shop ID is server-derived from JWT claims; cross-shop accesses return 404.
- **No Hard Deletes:** Soft archive and restoration only.
- **Live Database Untouched:** Production database `lumapos` was never modified during local runs or drills.
