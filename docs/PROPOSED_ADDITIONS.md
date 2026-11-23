# Raftaar Flow POS — Proposed Functionality Additions (Class B)

**Document Date:** 2026-11-22  
**Status:** PROPOSALS ONLY (Awaiting Project Owner Approval)  
**Governance Notice:** Per the Raftaar Flow POS Approval Rule, all new features, screens, endpoints, tables, dependencies, settings, or behaviors not explicitly approved in the Phase 1 specification are presented here as proposals. **None of these items have been implemented.**

---

## Proposal Summary Table

| Proposal ID | Title | Domain | Risk Profile | Effort Estimate | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **PROP-01** | Hardware Thermal Receipt Printing (ESC/POS) | Mobile Hardware | Low | 3 engineer-days | **Recommended for Phase 2** |
| **PROP-02** | Automatic Cash Drawer Kick via RJ11 Pulse | Mobile Hardware | Low | 1 engineer-day | **Recommended for Phase 2** |
| **PROP-03** | High-Volume Embedded SQLite Storage | Mobile Architecture | Medium | 4 engineer-days | **Recommended if catalog > 500 SKUs** |
| **PROP-04** | Integrated Camera Barcode Scanner | Mobile UI | Low | 2 engineer-days | **Optional / Secondary** |
| **PROP-05** | PostgreSQL Trigram Indexing for Fuzzy Search | Backend Database | Low | 1 engineer-day | **Recommended for Phase 2** |
| **PROP-06** | Scheduled Background Cleanup Worker | Backend Infrastructure | Low | 1.5 engineer-days | **Recommended before Multi-Tenant Scaling** |
| **PROP-07** | Self-Service OTP Password Reset (SMS/Email) | Backend Security | Medium | 3 engineer-days | **Defer until SMS Gateway Selected** |
| **PROP-08** | Advanced Analytical Reports (Heatmap & Margins) | Backend / Mobile Reporting | Low | 3 engineer-days | **Defer to Phase 3** |
| **PROP-09** | Native Asyncio / Systemd Background Task Runner | Backend Architecture | Low | 1.5 engineer-days | **Recommended before 50 Shops** |
| **PROP-10** | Nginx Connection & Burst Rate-Limiting Tuning | Infrastructure / Security | Low | 0.5 engineer-days | **Recommended before Pilot Launch** |
| **PROP-11** | Continuous WAL Archiving & PITR with Rclone | Database Operations | Medium | 1.5 engineer-days | **Recommended before Pilot Launch** |
| **PROP-12** | Explicit Startup Migration Guard & Health Assertion | Backend Reliability | Low | 1 engineer-day | **Recommended before Pilot Launch** |
| **PROP-13** | Cash Drawer Movement Idempotency Key Enforcement | Backend Financial Integrity | Low | 1 engineer-day | **Recommended before Pilot Launch** |
| **PROP-14** | Minimum Mobile App Version Enforcement Protocol | API Contract & Mobile | Low | 1 engineer-day | **Recommended before Pilot Launch** |
| **PROP-15** | Mobile Diagnostic Ring Buffer & Log Export | Mobile Observability | Low | 1.5 engineer-days | **Recommended for Pilot Support** |
| **PROP-16** | Automated Retention Pruning for Tokens & Audit Logs | Database Operations | Low | 1 engineer-day | **Recommended after Pilot (30 days)** |

---

## Detailed Proposals

### Proposal PROP-01: Hardware Thermal Receipt Printing (ESC/POS)

- **Short Title:** Hardware Thermal Receipt Printing (ESC/POS 58mm / 80mm over Bluetooth & USB).
- **What will be inserted:**
  - **New Dependencies:** `react-native-thermal-printer` or `react-native-esc-pos-printer`.
  - **Mobile Components:** `src/services/receiptPrinter.js` (ESC/POS byte buffer builder, raster Urdu bitmap renderer, text formatting, paper cut command), `src/components/PrinterSettingsModal.jsx`.
  - **Settings/Store:** `src/store/printerStore.js` (paired Bluetooth MAC address / USB VID:PID, paper width 58mm/80mm, auto-print on checkout toggle).
  - **Backend Changes:** None.
- **User Impact:** Cashiers can print immediate paper receipts for grocery customers upon cash checkout, matching traditional Pakistani retail expectations where customers demand printed proof of purchase.
- **Evidence of Need:** Current system renders receipts exclusively on an on-screen modal. In physical grocery retail, customers do not accept viewing a digital receipt on a cashier's tablet without physical receipt paper or SMS.
- **Risks & Mitigations:**
  - *Risk:* Thermal printer disconnection / Bluetooth sleep drops connection mid-print.
  - *Mitigation:* Background reconnection queue with "Retry Print" button on receipt modal; printing is asynchronous and non-blocking to cart checkout.
- **Implementation Effort:** 3 engineer-days (including testing on physical 58mm & 80mm Bluetooth printers).
- **Dependencies / Settings:** Bluetooth / USB permissions in `AndroidManifest.xml`.
- **One-Line Recommendation:** Strongly recommended for Phase 2 pilot readiness; physical grocery marts require paper receipts.

---

### Proposal PROP-02: Automatic Cash Drawer Kick via RJ11 Pulse

- **Short Title:** Automatic Cash Drawer Kick via ESC/POS RJ11 Pulse Signal.
- **What will be inserted:**
  - **Mobile Code:** Addition to `receiptPrinter.js` emitting standard ESC/POS drawer kick byte sequence (`ESC p m t1 t2` / `\x1b\x70\x00\x19\xfa`) immediately prior to printing receipt.
  - **Settings:** Toggle in `PrinterSettingsModal` ("Open Cash Drawer on Cash Sale", default True).
  - **Backend Changes:** None.
- **User Impact:** Cash drawer automatically springs open upon completing cash payment, reducing checkout transaction time by 3-5 seconds per customer.
- **Evidence of Need:** Currently, the cashier must keep the drawer unlocked or use a physical manual key for every transaction, slowing down rush-hour grocery lines.
- **Risks & Mitigations:**
  - *Risk:* Drawer kicks open on card/custom tender where no cash exchange occurs.
  - *Mitigation:* Byte sequence emitted only when payment tender equals `"CASH"`.
- **Implementation Effort:** 1 engineer-day.
- **Dependencies / Settings:** Requires PROP-01 printer driver and printer with RJ11 cash drawer interface port.
- **One-Line Recommendation:** Implement concurrently with PROP-01 thermal printing at zero extra architectural overhead.

---

### Proposal PROP-03: High-Volume Embedded SQLite Local Catalog Storage

- **Short Title:** High-Volume Embedded SQLite Storage (`op-sqlite` / WatermelonDB) for Large Catalogs (>500 SKUs).
- **What will be inserted:**
  - **New Dependencies:** `@op-engineering/op-sqlite` (or `react-native-quick-sqlite`).
  - **Files:** `src/services/sqliteDb.js` (replacing in-memory dictionary and keychain service key storage for product catalog and sync outbox).
  - **Database Tables:** `local_products`, `local_categories`, `offline_outbox`.
- **User Impact:** Instantaneous (<10ms) barcode search and smooth scroll on devices with catalogs containing 5,000 to 20,000 SKUs, even with limited tablet RAM.
- **Evidence of Need:** Current offline implementation stores JSON strings in `react-native-keychain` and loads them into memory (`memoryStore.products = JSON.parse(...)`). While fast for small stores (<300 SKUs), storing >1,000 SKUs in memory will cause Android Low Memory Killer (OOM) crashes on budget tablets.
- **Risks & Mitigations:**
  - *Risk:* Native binary compilation complexity across React Native architecture variants.
  - *Mitigation:* Use battle-tested SQLite C library with synchronous JSI bindings.
- **Implementation Effort:** 4 engineer-days.
- **Dependencies / Settings:** Native Android NDK toolchain for SQLite build.
- **One-Line Recommendation:** Defer while pilot catalog remains under 500 SKUs; mandatory prior to onboarding hypermarts or departmental stores.

---

### Proposal PROP-04: Integrated Camera Barcode Scanner

- **Short Title:** Camera Barcode Scanner via VisionCamera & ML Kit.
- **What will be inserted:**
  - **New Dependencies:** `react-native-vision-camera`, `vision-camera-code-scanner`.
  - **Files:** `src/components/CameraScannerModal.jsx`, integration in `RegisterScreen.jsx` and `ReceiveStockScreen.jsx`.
  - **Permissions:** `android.permission.CAMERA` in `AndroidManifest.xml`.
- **User Impact:** Cashiers can use the tablet's built-in rear camera to scan barcodes when a dedicated handheld USB/Bluetooth laser scanner is unavailable or broken.
- **Evidence of Need:** Standalone laser scanners occasionally run out of battery or get disconnected; camera fallback prevents complete terminal standstill.
- **Risks & Mitigations:**
  - *Risk:* Camera scanning in low lighting is slower than a laser scanner (500ms vs 50ms).
  - *Mitigation:* Camera scanner is an explicit fallback modal with torch toggle, not the primary checkout path.
- **Implementation Effort:** 2 engineer-days.
- **Dependencies / Settings:** Android Camera2 API support.
- **One-Line Recommendation:** Useful convenience fallback, but lower priority than hardware thermal printing.

---

### Proposal PROP-05: PostgreSQL Trigram Indexing for Fuzzy Urdu/English Search

- **Short Title:** PostgreSQL `pg_trgm` Extension & GIN Indexes for Fast Fuzzy Catalog Search.
- **What will be inserted:**
  - **Database Migration:** `CREATE EXTENSION IF NOT EXISTS pg_trgm;`
  - **Indexes:** `CREATE INDEX idx_products_name_trgm ON public.products USING gin (name gin_trgm_ops);`
  - **Query Update:** In `product_repo.py`, support `%` fuzzy matching operator for typo-tolerant search.
- **User Impact:** Cashiers typing partial or slightly misspelled names (e.g. "Basmti" or "Shan Masla") still locate the correct product instantly.
- **Evidence of Need:** Current search uses `ILIKE '%query%'` which triggers sequential table scans and fails on single-character typos or transliteration discrepancies common in Urdu/English grocery naming.
- **Risks & Mitigations:**
  - *Risk:* Index build time and write amplification during batch inventory imports.
  - *Mitigation:* GIN trigram indexes on text columns under 255 chars have negligible write overhead for grocery transaction volumes.
- **Implementation Effort:** 1 engineer-day.
- **Dependencies / Settings:** PostgreSQL `pg_trgm` contrib package (standard in all modern Ubuntu PostgreSQL distributions).
- **One-Line Recommendation:** Highly recommended for Phase 2 to improve search ergonomics for Pakistani store staff.

---

### Proposal PROP-06: Scheduled Background Purge Worker

- **Short Title:** Scheduled Background Cleanup Worker for Expired Tokens, Stale Idempotency Keys, and Export Dumps.
- **What will be inserted:**
  - **Files:** `backend/app/tasks/cleanup_worker.py`, systemd timer or cron job `scripts/run_cleanup_cron.sh`.
  - **SQL Commands:**
    - `DELETE FROM public.revoked_tokens WHERE expires_at < NOW();`
    - `DELETE FROM public.login_attempts WHERE created_at < NOW() - INTERVAL '7 days';`
    - Purge `.csv` export files older than 24 hours from `uploads/exports/`.
- **User Impact:** Prevents database bloat and disk consumption over months of continuous store operation.
- **Evidence of Need:** Revoked JWT token JTI entries and failed login attempt rows accumulate indefinitely without a scheduled pruning routine.
- **Risks & Mitigations:**
  - *Risk:* Prematurely deleting a token that has not yet expired.
  - *Mitigation:* Hard constraint in query: `WHERE expires_at < NOW()`, ensuring only mathematically invalid tokens are purged.
- **Implementation Effort:** 1.5 engineer-days.
- **Dependencies / Settings:** System crontab or Linux systemd timer.
- **One-Line Recommendation:** Recommended before deploying multi-tenant production hosting.

---

### Proposal PROP-07: Self-Service Cashier Password Reset (SMS/Email OTP)

- **Short Title:** Self-Service Cashier Password Reset via SMS OTP (replacing CLI-only reset).
- **What will be inserted:**
  - **Database Migration:** Table `password_reset_otps (id, cashier_id, otp_hash, expires_at, attempts, created_at)`.
  - **Endpoints:** `POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password-otp`.
  - **Mobile Screens:** `ForgotPasswordScreen.jsx`.
- **User Impact:** Cashiers who forget passwords during shift start can reset their credentials via their registered Pakistani mobile number without waiting for a server administrator to run the backend CLI tool.
- **Evidence of Need:** Currently, forgotten passwords require server terminal access: `python -m app.cli reset-password <username>`. Store owners cannot perform this without technical assistance.
- **Risks & Mitigations:**
  - *Risk:* Account takeover via SIM swap or brute force OTP attacks.
  - *Mitigation:* Max 3 attempts per OTP, 5-minute expiry, Argon2 hashing of OTP in database.
- **Implementation Effort:** 3 engineer-days.
- **Dependencies / Settings:** Pakistani SMS Gateway integration (e.g., Zong, Telenor, or Twilio).
- **One-Line Recommendation:** Defer until SMS gateway vendor contract is finalized; CLI password reset is adequate for pilot.

---

### Proposal PROP-08: Advanced Analytical Reports (Heatmap & Margins)

- **Short Title:** Advanced Analytics: Hourly Sales Heatmaps, Supplier Margin Analysis, Low-Stock Reorder Forecasting.
- **What will be inserted:**
  - **Endpoints:** `GET /api/v1/analytics/hourly-heatmap`, `GET /api/v1/analytics/supplier-profitability`, `GET /api/v1/analytics/reorder-forecast`.
  - **Mobile Views:** Enhanced charts in `AnalysisScreen.jsx`.
- **User Impact:** Store owners understand peak shopping hours to optimize staffing and identify which suppliers contribute highest gross profit margins.
- **Evidence of Need:** Current `AnalysisScreen.jsx` shows gross sales, returns, and top products, but does not correlate sales by hour of day or project replenishment dates.
- **Risks & Mitigations:**
  - *Risk:* Heavy analytical queries locking production sales tables.
  - *Mitigation:* Run aggregations with `read committed` isolation and consider materialized views refreshed off-peak.
- **Implementation Effort:** 3 engineer-days.
- **Dependencies / Settings:** None.
- **One-Line Recommendation:** Defer to Phase 3 once operational pilot transaction data has accumulated.

---

### Proposal PROP-09: Native Asyncio / Systemd Background Task Runner

- **Short Title:** Native Background Task Runner (Asyncio Loop / Systemd Timers vs. Celery/Redis).
- **What will be inserted:**
  - **Backend Files:** `app/core/tasks.py` (lightweight in-process async worker or systemd timer runner invoking CLI commands).
  - **Systemd Units:** `/etc/systemd/system/lumapos-cleanup.timer` and `.service`.
  - **Dependencies:** None (uses built-in Python standard library and systemd).
- **User Impact / Operator Impact:** System automatically cleans expired login tokens, old login attempts, and executes automated daily backups without requiring manual administrator intervention or a 300MB Celery/Redis cluster.
- **Evidence of Need:** Tokens in `revoked_tokens` and records in `login_attempts` currently accumulate indefinitely. Celery/RabbitMQ is severe over-engineering for 50 shops.
- **Risks & Mitigations:**
  - *Risk:* Background task crashes or starves request loop if run inside Uvicorn.
  - *Mitigation:* Decouple background maintenance into independent systemd timers that execute CLI commands (`python -m app.cli cleanup-expired`).
- **Implementation Effort:** 1.5 engineer-days.
- **Dependencies / Settings:** Systemd service definition.
- **One-Line Recommendation:** Strongly recommended before scaling to 50 shops.

---

### Proposal PROP-10: Nginx Connection & Burst Rate-Limiting Tuning for Multi-Tenant POS

- **Short Title:** Nginx Multi-Zone Rate Limiting and Burst Buffers for Flaky Cellular POS.
- **What will be inserted:**
  - **Nginx Config:** `/etc/nginx/sites-available/theluma.tweenova.online`.
  - **Directives:** Dual-zone limits: `limit_req_zone $binary_remote_addr zone=api_general:10m rate=30r/s;`, `limit_req_zone $binary_remote_addr zone=auth_strict:10m rate=5r/s;`, `limit_req zone=api_general burst=50 nodelay;`.
  - **Timeout Tuning:** `proxy_read_timeout 15s;`, `proxy_connect_timeout 5s;`.
- **User Impact:** Protects backend against denial of service and rogue client loops while accommodating bursty cellular POS traffic (e.g. rapid barcode scanning of 20 items in 10 seconds without dropping packets).
- **Evidence of Need:** Current Nginx configuration has single global limit which can reject rapid grocery item lookups during rush hours.
- **Risks & Mitigations:**
  - *Risk:* Legitimate cashier burst traffic dropped with HTTP 503/429.
  - *Mitigation:* `burst=50 nodelay` permits momentary grocery scan bursts while throttling sustained flood attacks.
- **Implementation Effort:** 0.5 engineer-days.
- **Dependencies / Settings:** Nginx reload.
- **One-Line Recommendation:** Recommended before pilot launch.

---

### Proposal PROP-11: Continuous WAL Archiving & Point-in-Time Recovery (PITR) with Rclone

- **Short Title:** PostgreSQL Continuous WAL Archiving and Point-in-Time Recovery with Rclone to Cloud Object Storage.
- **What will be inserted:**
  - **Database Config:** `postgresql.conf`: `wal_level = replica`, `archive_mode = on`, `archive_command = 'test ! -f /var/lib/postgresql/wal_archive/%f && cp %p /var/lib/postgresql/wal_archive/%f'`.
  - **Sync Script:** `/usr/local/bin/wal-sync-s3.sh` running via systemd timer to sync WAL segments to Cloudflare R2 / AWS S3 using `rclone`.
  - **Disaster Recovery Runbook:** Step-by-step point-in-time recovery guide.
- **User Impact:** Reduces potential data loss (RPO) from 24 hours (daily dump) to less than 60 seconds in the event of catastrophic VPS hardware failure.
- **Evidence of Need:** Daily pg_dump leaves up to 24 hours of sales transactions vulnerable if the VPS disk corrupts or provider terminates instance.
- **Risks & Mitigations:**
  - *Risk:* WAL archive fills disk if sync script fails.
  - *Mitigation:* Health check script monitoring WAL directory size and alerting if un-synced segments exceed 1 GB.
- **Implementation Effort:** 1.5 engineer-days.
- **Dependencies / Settings:** Rclone binary, external object storage bucket (e.g., Cloudflare R2 / AWS S3, ~$1/month).
- **One-Line Recommendation:** Recommended before pilot launch to guarantee zero lost financial transactions.

---

### Proposal PROP-12: Explicit Startup Migration Guard & Schema Health Assertion

- **Short Title:** Backend Pre-Flight Migration Verification Guard on Application Startup.
- **What will be inserted:**
  - **Backend Files:** `app/core/startup.py` integrated into FastAPI lifespan in `app/main.py`.
  - **Logic:** Queries `alembic_version` table on startup and compares against Alembic repository `head`. If database is unmigrated, application logs fatal error and refuses to start, or `/ready` endpoint reports `status: degraded, reason: database_migration_pending`.
- **User Impact:** Prevents cashiers from experiencing cryptic 500 Internal Server Errors on login or checkout when new code is deployed before migrations are applied.
- **Evidence of Need:** Historical incident where deployment introduced code expecting a new table before migration ran, leading to 500 errors on cashier authentication.
- **Risks & Mitigations:**
  - *Risk:* Startup crashes if Alembic metadata cannot be inspected.
  - *Mitigation:* Non-blocking check with fallback warning in local development, strict assertion in production.
- **Implementation Effort:** 1 engineer-day.
- **Dependencies / Settings:** None.
- **One-Line Recommendation:** Recommended before pilot launch.

---

### Proposal PROP-13: Cash Drawer Movement Idempotency Key Enforcement

- **Short Title:** Idempotency Key Support for Cash Drawer Movements (`/cash-sessions/{id}/movements`).
- **What will be inserted:**
  - **Database Migration:** Add `idempotency_key VARCHAR(64)` with unique constraint `uq_cash_movements_idempotency` to `cash_movements`.
  - **Backend Schema & Service:** Update `CashMovementRequest` to accept `idempotency_key`, verify via `IdempotencyService` in `CashSessionService.record_movement`.
  - **Mobile Client:** Pass deterministic UUIDv4 on Pay-In / Pay-Out submission in `CashDrawerModal.jsx`.
- **User Impact:** Guarantees that network drops or double-tapping "Pay Out" or "Pay In" never records duplicate cash deductions or injections in the cashier's drawer.
- **Evidence of Need:** AUD-01 and SC-08 established idempotency for checkout, receiving, and returns. Cash movements currently rely on optional `reference_id` without database unique constraint.
- **Risks & Mitigations:**
  - *Risk:* Mobile app fails to send idempotency key.
  - *Mitigation:* Optional key during migration transition period, enforced via client upgrade.
- **Implementation Effort:** 1 engineer-day.
- **Dependencies / Settings:** Alembic revision.
- **One-Line Recommendation:** Recommended before pilot launch to close remaining money-write idempotency seam.

---

### Proposal PROP-14: Minimum Mobile App Version Enforcement Protocol

- **Short Title:** Minimum Supported Mobile App Version Header and Deprecation Enforcement.
- **What will be inserted:**
  - **Backend Middleware:** `app/middleware/version_guard.py` reading `X-App-Version` header on incoming requests.
  - **Setting:** `MIN_SUPPORTED_MOBILE_VERSION = "1.0.0"` in `app/core/config.py`.
  - **Error Response:** HTTP 426 Upgrade Required with JSON payload `{ "code": "APP_UPGRADE_REQUIRED", "min_version": "1.0.0", "download_url": "..." }`.
  - **Mobile Handling:** Global axios interceptor in `src/services/api.js` showing an un-dismissible update modal.
- **User Impact:** Ensures outdated mobile APKs with legacy schemas or fixed bugs cannot corrupt data or crash when connecting to newer backend releases.
- **Evidence of Need:** In retail distribution, field tablets frequently fail to auto-update via sideloading or third-party stores.
- **Risks & Mitigations:**
  - *Risk:* Shop locked out if update server unreachable.
  - *Mitigation:* Grace period warning before hard enforcement.
- **Implementation Effort:** 1 engineer-day.
- **Dependencies / Settings:** Backend configuration variable.
- **One-Line Recommendation:** Recommended before pilot launch.

---

### Proposal PROP-15: Mobile Diagnostic Ring Buffer & Anonymized Log Export

- **Short Title:** Client-Side In-Memory Diagnostic Log Buffer with Secure Support Export.
- **What will be inserted:**
  - **Mobile Service:** `src/services/logger.js` maintaining a 100-line circular in-memory buffer of sanitized timestamps, API status codes, and network transitions.
  - **Mobile UI:** Hidden "Diagnostics" button in Settings/Profile screen allowing cashier to view or copy redacted log bundle for WhatsApp support.
- **User Impact:** When a shopkeeper experiences a network glitch or printer issue, they can tap "Export Diagnostics" and send it to Bitneka WhatsApp support for instant diagnosis without exposing customer PII or tokens.
- **Evidence of Need:** Diagnosing issues on budget Android devices across remote Pakistani cities is nearly impossible without client-side error context.
- **Risks & Mitigations:**
  - *Risk:* Accidentally logging JWT tokens or cashier passwords.
  - *Mitigation:* Strict regex redaction of Authorization headers, passwords, and PII before writing to circular buffer.
- **Implementation Effort:** 1.5 engineer-days.
- **Dependencies / Settings:** None.
- **One-Line Recommendation:** Highly recommended for pilot support operations.

---

### Proposal PROP-16: Automated Database Retention Pruning for Expired Tokens and Audit Logs

- **Short Title:** Database Retention Policy and Pruning Worker for Ephemeral Tables.
- **What will be inserted:**
  - **Backend CLI:** `python -m app.cli prune-ephemeral-data --days-tokens 7 --days-login-attempts 30 --days-audit 90`.
  - **Systemd Timer:** Automated daily cron execution at 03:00 PKT.
- **User Impact / Operator Impact:** Keeps VPS PostgreSQL disk usage constant and index scans sub-millisecond by purging expired JWT blocklists and old login attempt logs.
- **Evidence of Need:** `revoked_tokens` table grows monotonically with every cashier logout; `login_attempts` table grows with every authentication attempt.
- **Risks & Mitigations:**
  - *Risk:* Accidentally deleting active tokens or recent security incident logs.
  - *Mitigation:* Strict parameterized cut-off dates (`expires_at < NOW()`); read-only dry-run flag.
- **Implementation Effort:** 1 engineer-day.
- **Dependencies / Settings:** Systemd timer on VPS.
- **One-Line Recommendation:** Recommended after pilot (within first 30 days of multi-shop operation).
