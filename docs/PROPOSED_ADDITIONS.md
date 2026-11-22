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
