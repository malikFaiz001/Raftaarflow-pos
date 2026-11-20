# RAFTAAR FLOW POS — MASTER IMPLEMENTATION REQUIREMENTS
## Complete Grocery Store POS, Inventory, Offline-First Operations, Financial Integrity, and Production Readiness

**Document Version:** 1.0.0  
**Date:** 20 November 2026  
**System Identity:** Raftaar Flow POS (legacy database/package identifiers: `lumapos`)  
**Currency:** PKR (Rs.)  
**Market:** Pakistani Grocery & General Retail (Single Counter / Single Shopkeeper / Primary Android Device)  
**Governance:** Architecture Decision Record ADR-0004 (`SECURITY DEFINER` Stock Enforcement) & ADR-0006 (Monetary Precision)  

---

## 1. Executive Summary & Approved Product Requirements

Raftaar Flow POS is designed as a dependable, production-ready, offline-first Point of Sale and Inventory Management System engineered for grocery and general retail stores in Pakistan. The application supports high-velocity counter sales, fractional weight/volume loose goods (e.g. 0.5 kg rice, 1.25 L oil), independent packaged sizing (e.g. 250 ml, 500 ml, 1 L, 1.5 L), strict multi-tenant isolation, tamper-proof inventory mutation ledgers, cash drawer reconciliation, returns/refunds, and resilient bidirectional offline synchronization.

### Key Approved System Principles:
1. **Product Identity:** User-facing brand is **Raftaar Flow**. Technical identifiers (`lumapos`, schema objects, package names) are deliberately preserved for backward stability and zero-risk migration.
2. **Flat Cashier Permissions:** No hierarchical admin/owner/manager role division. All authenticated cashiers within a shop possess equal application permissions.
3. **Strict Multi-Shop Tenant Scoping:** Every authenticated user resolves their `shop_id` server-side from their credential claims. Client-supplied tenant IDs are strictly rejected.
4. **Authoritative Persistence with Soft Deletes:** PostgreSQL 18 is the server-side source of truth. Physical deletion of products, categories, sales, returns, or movements is strictly prohibited. Archival via `is_active` preserves all historical snapshot integrity.
5. **ADR-0004 Stock Mutation Protection:** Direct application SQL `UPDATE` on `products.stock` and direct `INSERT` into `stock_movements` are revoked at database privilege level. All stock adjustments, sales deductions, return restocks, and receiving batches execute exclusively via `public.fn_mutate_product_stock`.
6. **Offline-First Mandate:** Mobile operations (checkout, inventory search, barcode scanning, adjustments, cash drawer operations) must succeed with full transactional integrity without active network connectivity, persisting to a local durable datastore and synchronizing via an idempotent outbox.

---

## 2. Existing Architecture Constraints & Baseline State

### 2.1 Backend Architecture
- **Framework:** FastAPI with Python 3.12+ (Pydantic v2 Settings & Schemas).
- **ORM & DB Engine:** SQLAlchemy 2.0 async engine (`postgresql+asyncpg`) connecting to PostgreSQL 18.
- **Migration Graph:** Alembic version history from `faa3da9da0ac` through `9d2e3f4a5b6c_add_product_unit`.
- **Pre-existing Test Baseline:** 189 tests passing in `backend/tests` against isolated disposable database `lumapos_test_db`.
- **Stock Security Function:** `public.fn_mutate_product_stock` owned by `lumapos_admin` with `SECURITY DEFINER`, search path locked to `pg_catalog`.

### 2.2 Mobile Client Architecture
- **Framework:** React Native 0.88.1 with Hermes engine and React 19.3.0.
- **Navigation:** React Navigation v7 native stack and bottom tabs.
- **Storage Baseline:** `react-native-keychain` for access tokens and user profile persistence.
- **Pre-existing Test Baseline:** 8 Jest test suites passing (66 tests).
- **Offline Storage Engine:** A real, persistent, embedded local storage layer (such as SQLite/structured durable local storage) for products, categories, cart, outbox operations, and synchronization logs.

### 2.3 Preserved Multi-Tenant Accounts & Data Protection
- `cashier_1` -> Shop 1 (`Verify Test Shop`), historical data.
- `abdulli23309_shop` -> Shop 2 (`Abdullah's Shop`), active shop.
- `verify_cashier_101` -> Shop 3 (`Test Cashier's Shop`), active shop.
- **Constraint:** Zero data mutation or cross-tenant leakage between Shops 1, 2, and 3. Testing occurs exclusively on dedicated disposable databases or dynamically generated test shops.

---

## 3. Mandatory Feature Inventory & Functional Specifications

### MODULE 1 — Registration, Authentication & Shop Setup
- **AUTH-01 (Registration):** Atomic creation of shop record and cashier user. Server-side validation of password strength, phone/email format, and uniqueness.
- **AUTH-02 (Sign In):** Username/password authentication returning signed JWT. Server-side resolution of `shop_id` injected into application state.
- **AUTH-03 (Forgot Password):** Secure, support-assisted password reset mechanism with cryptographic verification, avoiding fake client UI.
- **AUTH-04 (Logout):** Safe revocation of token session in backend `revoked_tokens` table. Crucial: Logout MUST NOT delete or purge pending offline outbox operations.
- **AUTH-05 (Shop Profile):** Persistent shop settings (`name`, `contact_phone`, `address`, `tax_info`, `logo_path`). Real file upload storage and retrieval.

### MODULE 2 — Dashboard & High-Level KPIs
- **DASH-01 (Overview):** Metrics for Today's Sales, Today's Transaction Count, Average Bill Value, Gross Profit, Low-Stock Count, Out-of-Stock Count, and Recent Transactions. Distinct from monthly aggregations.
- **DASH-02 (Profit Accuracy):** Gross profit computed strictly from immutable sale-item cost snapshots. If cost was unknown at time of sale, surface `gross_profit_is_complete = false` rather than fabricating zero cost.
- **DASH-03 (Offline Dashboard):** Explicit visual indicators distinguishing locally cached figures from server-confirmed live synchronizations.
- **DASH-04 (Tenant Isolation):** All dashboard queries scoped strictly to the authenticated `shop_id`.

### MODULE 3 — Product & Inventory Management
- **INV-01 (Add Product):** Name, SKU/barcode, category, unit, cost price, sale price, opening stock, minimum stock. Exact decimal money validation.
- **INV-02 (Edit Product):** Updates metadata without modifying stock directly or altering historical sale snapshots.
- **INV-03 (Archive/Restore Products):** Replaces physical delete. Archiving sets `is_active = false`. Archived products are hidden from POS cart search, active inventory, and low-stock alerts, but preserved in historical ledgers. Restoring verifies SKU uniqueness among active items.
- **INV-04 (Category Archive/Restore):** Non-destructive category management. Archived categories hide from selection while preserving historical sales and product linkages.
- **INV-05 (SKU/Barcode Uniqueness):** Per-shop uniqueness among active products. Clear conflict error messages.
- **INV-06 (Barcode Behavior):** Exact-match scanning on SKU/barcode. Safe internal store code support.
- **INV-07 (Units & Liquid Support):** Support for `Piece`, `Pack`, `Bottle`, `Can`, `Box`, `Carton`, `kg`, `g`, `L`, `ml`.
- **INV-08 (Independent Packaged Sizes):** Each packaged size (Cola 250ml, 500ml, 1L, 1.5L) is a discrete product record with independent SKU, cost, selling price, and stock ledger.
- **INV-09 (Fractional Quantities):** End-to-end `NUMERIC(12, 3)` support for measured goods (e.g. 0.500 kg, 1.250 L) across database, schemas, POS cart, and receipts. Safe banker's rounding for money.
- **INV-10 (Stock Movement Ledger):** Complete audit trail showing movement type, delta, previous stock, new stock, timestamp, actor, and reference ID.
- **INV-11 (Search & Filters):** Filter by name, SKU, category, active/archived status, low-stock, and out-of-stock.
- **INV-12 (Inventory Counts):** Discrepancy corrections recorded via `COUNT_CORRECTION` stock movements.

### MODULE 4 — Stock Receiving & Purchasing Basics
- **REC-01 (Receiving Stock):** Capture received quantity, unit purchase cost, date/time, optional supplier name, and reference notes.
- **REC-02 (Atomic Operation):** Single database transaction increments stock via `RECEIVING_STOCK` movement and updates product cost basis.
- **REC-03 (Cost Policy):** Weighted-average cost update for future sales:
  $$\text{cost}_{\text{new}} = \frac{(\text{stock}_{\text{current}} \times \text{cost}_{\text{current}}) + (\text{qty}_{\text{received}} \times \text{cost}_{\text{purchase}})}{\text{stock}_{\text{current}} + \text{qty}_{\text{received}}}$$
  Historical sale snapshots remain completely unchanged.
- **REC-04 (Receiving History):** Searchable history of inventory additions with unit costs and supplier references.
- **REC-05 (Suppliers):** Lightweight supplier reference text per receiving batch.

### MODULE 5 — Stock Adjustments, Damage & Loss
- **ADJ-01 (Reason-Coded Adjustments):** Pre-defined codes: `COUNT_CORRECTION`, `DAMAGED_GOODS`, `EXPIRED_GOODS`, `THEFT_OR_LOSS`, `OTHER`.
- **ADJ-02 (Auditability):** Full before/after stock snapshot with operator notes and timestamps.
- **ADJ-03 (Protected Mutation):** Calls `fn_mutate_product_stock` with validated delta and movement type.
- **ADJ-04 (Offline Adjustments):** Queued in local outbox with idempotency key and synced atomically upon reconnection.

### MODULE 6 — Checkout & POS Billing
- **POS-01 (Itemized Checkout):** Itemized sale with product snapshot (name, SKU, unit, unit cost, unit sale price, line total).
- **POS-02 (Cart State):** Persistent cart surviving app crashes or reboots. Fractional quantity entry and barcode lookup.
- **POS-03 (Pricing & Validation):** Server-side verification of line totals. Cash-only payment, zero order-level tax assumptions.
- **POS-04 (Price Override):** Line-level price adjustments permitted for cashier, recording original price and overridden price.
- **POS-05 (Stock Validation):** Pessimistic row-level locking (`FOR UPDATE`) preventing negative stock or overselling.
- **POS-06 (Atomic Sale Transaction):** Single transaction verifies tenant, validates stock, writes `sales` header, writes `sale_items`, deducts stock via ADR-0004 with `SALE_DEDUCTION`, and stores idempotency payload.
- **POS-07 (Offline Checkout):** Completes sale locally, generates local receipt, and queues operation in durable outbox.
- **POS-08 (Cash Received & Change):** Captures tendered cash, calculates change due, and records cash movements.
- **POS-09 (Idempotency Engine):** UUIDv4 idempotency key. Identical key + identical payload returns original sale; identical key + altered payload returns HTTP 409 Conflict.

### MODULE 7 — Sales History, Returns & Refunds
- **SALES-01 (Sales History):** Searchable by receipt number, date range, payment status, and cashier.
- **SALES-02 (Immutable History):** Completed sales and their line items are strictly read-only and immutable.
- **SALES-03 (Returns & Refunds):** Append-only return records referencing original sale and items. Refund unit price derived strictly from original sale snapshot.
- **SALES-04 (Return Stock Restock):** Restocked items increment inventory via `RETURN_RESTOCK` movement type in ADR-0004 function. Damaged returns write no stock increase.
- **SALES-05 (Session Linkage):** Return cash deductions link to active cash drawer session.
- **SALES-06 (Return Idempotency):** Duplicate return prevention via unique idempotency keys.

### MODULE 8 — Cash Drawer & Daily Closing
- **CASH-01 (Open Cash Session):** Records opening float amount, cashier ID, timestamp, and active status.
- **CASH-02 (Cash Movements):** Dedicated ledger for `PAY_IN`, `PAY_OUT`, `SALE_CASH`, and `REFUND_CASH`.
- **CASH-03 (Session Linkage):** Transactions and movements explicitly link to `session_id`.
- **CASH-04 (Close Session):** Reconciles counted cash vs expected cash:
  $$\text{Expected} = \text{Float} + \text{Sales Cash} - \text{Refunds} + \text{Pay-Ins} - \text{Pay-Outs}$$
  Stores discrepancy difference without altering historical lines.
- **CASH-05 (Closed Session Protection):** Disallows appending sales or movements to already-closed drawer sessions.
- **CASH-06 (Offline Cash Sessions):** Opens, moves, and closes sessions locally; synchronizes sequentially.

### MODULE 9 — Receipts & Printing Readiness
- **RECPT-01 (Receipt Screen):** Formatted receipt with shop header, tax info, receipt number, items, fractional quantities, units, totals, cash tendered, and change.
- **RECPT-02 (Receipt Sharing):** Generates shareable image/PDF via native Android share sheet.
- **RECPT-03 (Printing Architecture):** Standard ESC/POS formatting layer ready for Bluetooth/USB thermal printers (58mm/80mm).

### MODULE 10 — Analytics & Reports
- **REP-01 (Date Ranges):** Today, Yesterday, This Week, This Month, and Custom Ranges.
- **REP-02 (Sales Metrics):** Gross sales, net sales (sales minus returns), total transactions, average basket.
- **REP-03 (Profit Integrity):** Cost of goods sold (COGS) and gross margin computed from sale snapshots.
- **REP-04 (Inventory Valuation):** Total asset value at cost for active stock items.
- **REP-05 (Top Selling Items):** Ranked by revenue and volume sold.
- **REP-06 (Cash Drawer Report):** Session breakdown of opening float, cash intake, pay-outs, and closing variances.
- **REP-07 (Tenant Isolation):** Zero leakage of sales or financial summaries across shops.

### MODULE 11 — Barcode Scanning & Hardware
- **BAR-01 (Hardware HID Scanner):** Unbuffered keyboard-wedge barcode reader support without requiring camera permissions.
- **BAR-02 (Camera Scanning):** Integrated visual barcode scan fallback with clean permission handling.
- **BAR-03 (Lookup Engine):** Exact active barcode/SKU matching.
- **BAR-04 (Offline Scanning):** Barcode resolution powered by local synchronized product database.

### MODULE 12 — Settings & Localization
- **SET-01 (Settings Persistence):** Real backend persistence of shop metadata, address, contact, and receipt footer.
- **SET-02 (UI Consistency):** High-contrast, responsive retail UI supporting sunlight readability and dark/light themes.
- **SET-03 (Accessibility):** Touch targets $\ge 48\text{dp}$, visible keyboard handling, and immediate loading feedback.
- **SET-04 (Urdu & Unicode Support):** Full UTF-8 support for Urdu product names, receipt printing, and search queries.

### MODULE 13 — Audit Trail & Security
- **AUD-01 (Audit Trail):** Immutable audit logs for price overrides, stock corrections, drawer openings, and returns.
- **AUD-02 (History Preservation):** No destructive updates or cascade deletes on financial records.
- **AUD-03 (Database Integrity):** Composite tenant foreign keys, check constraints, and restricted database role permissions.

### MODULE 14 — Backup & Recovery
- **BAK-01 (Automated Backup):** Automated logical and physical PostgreSQL dump scripts.
- **BAK-02 (Restore Drill):** Verified restore capability into clean scratch databases.
- **BAK-03 (Verification Checksums):** Pre- and post-restore record count and cryptographic hash validation.
- **BAK-04 (Mobile State Survivability):** Local pending operations withstand app force-stop and device reboots.

---

## 4. Offline-First Architecture & Durable Synchronization

### 4.1 Local Persistence Engine (OFF-01)
The mobile client implements an embedded local relational datastore:
- `local_products`: Synchronized catalog with SKU, price, cost, unit, active status, and local stock cache.
- `local_categories`: Category taxonomy.
- `local_cart`: Persistent checkout draft surviving process termination.
- `local_sales` & `local_sale_items`: Locally completed sales.
- `local_cash_sessions`: Active cash drawer state.
- `local_outbox`: Queue of pending mutations awaiting server confirmation.

### 4.2 Durable Outbox Queue (OFF-02)
Every mutation executed offline is recorded in `local_outbox`:
- `operation_id`: UUIDv4.
- `idempotency_key`: UUIDv4 (preserved across retries).
- `operation_type`: `CHECKOUT`, `STOCK_ADJUSTMENT`, `RECEIVING`, `RETURN`, `CASH_MOVEMENT`, `CASH_SESSION`.
- `payload`: JSON stringified original request.
- `payload_hash`: SHA-256 hash of payload.
- `created_at`: ISO8601 timestamp.
- `status`: `PENDING`, `SYNCING`, `CONFIRMED`, `FAILED_RETRYABLE`, `FAILED_TERMINAL`.
- `retry_count`: Incremented on each transmission attempt.
- `error_message`: Server response details on failure.

### 4.3 Bidirectional Synchronization Engine (OFF-03 & OFF-04)
1. **Connectivity Listener:** React Native NetInfo detects network state transitions.
2. **Sequential Outbox Flush:** Process operations in strict chronological dependency order.
3. **Idempotent Delivery:** Backend uses existing idempotency locks. If an operation was committed during an earlier timeout, backend returns the original confirmed record without duplicating effects.
4. **Conflict Resolution Policy:**
   - *Price changes:* Sale honors the price accepted at the moment of checkout on the device.
   - *Negative stock conflict:* If online stock was depleted concurrently, sale is accepted, inventory dips into negative stock exception flag, and an alert is surfaced on the dashboard.
   - *Archived product conflict:* Sale completes; inventory adjustment logged; product remains archived.

### 4.4 Offline Status UX (OFF-05 & OFF-06)
- Banner displays: `Online & Synchronized`, `Offline (Working Locally)`, `Syncing (N operations remaining)`, or `Sync Error (Requires Attention)`.
- Sales list tags transactions with status badges: `Local Only (Pending Sync)` vs `Server Confirmed`.
- Logout confirmation warns: *"You have unsynchronized transactions. Logging out will not delete them, but they cannot sync until re-authenticated."*

---

## 5. Critical Database & ADR-0004 Protection Strategy

The core stock integrity mechanism approved in ADR-0004 must be strictly preserved.
To accommodate **fractional quantities (INV-09)** and **return restocks (SALES-04)**:
1. Extend `public.fn_mutate_product_stock` to support `NUMERIC(12, 3)` for `p_new_stock`.
2. Add movement types: `RECEIVING_STOCK`, `RETURN_RESTOCK`, `DAMAGE_OR_LOSS`, `COUNT_CORRECTION`, `INITIAL_STOCK`, `SALE_DEDUCTION`.
3. Preserve `SECURITY DEFINER`, search path locked to `pg_catalog`, ownership by `lumapos_admin`, and execution permissions for `lumapos_app`.
4. Ensure table columns `products.stock`, `products.min_stock`, `stock_movements.quantity_delta`, `stock_movements.previous_quantity`, `stock_movements.new_quantity`, and `sale_items.quantity` are typed as `NUMERIC(12, 3)`.
5. Maintain strict revocations: `lumapos_app` CANNOT directly execute `UPDATE (stock)` on `products` or `INSERT` on `stock_movements`.

---

## 6. Implementation Traceability Matrix

| Requirement ID | Module / Requirement | Implementation Files (Backend / Mobile / DB) | API / Database Impact | Verification Test File | Initial Status |
|---|---|---|---|---|---|
| **OFF-01** | Local Persistent Database | `mobile/src/services/localStorage.js`, `offlineDb.js` | Embedded local tables schema | `mobile/__tests__/offlineStorage.test.ts` | PENDING IMPLEMENTATION |
| **OFF-02** | Durable Outbox Queue | `mobile/src/services/syncQueue.js` | Local outbox schema & persistence | `mobile/__tests__/syncQueue.test.ts` | PENDING IMPLEMENTATION |
| **OFF-03** | Synchronization Worker | `mobile/src/services/syncWorker.js`, `api/v1/sync.py` | Sync endpoints & retry reconciliation | `backend/tests/test_sync.py` | PENDING IMPLEMENTATION |
| **OFF-04** | Conflict Policy | `services/sync_service.py`, `syncWorker.js` | Reconciliation rules | `backend/tests/test_sync_conflicts.py` | PENDING IMPLEMENTATION |
| **OFF-05** | Offline UX Status | `mobile/src/components/SyncStatusBar.jsx` | UI connectivity banner | `mobile/__tests__/SyncStatusBar.test.tsx` | PENDING IMPLEMENTATION |
| **OFF-06** | Auth & Local Data | `mobile/src/context/AuthContext.jsx` | Safe logout with pending data | `mobile/__tests__/authFlow.test.tsx` | PENDING IMPLEMENTATION |
| **AUTH-01** | Account Registration | `endpoints/auth.py`, `RegistrationScreen.jsx` | `POST /auth/register`, inserts `shops`, `cashiers` | `backend/tests/test_registration.py` | VERIFIED IN BASELINE (189 PASS) |
| **AUTH-02** | Sign In & Shop Resolution | `endpoints/auth.py`, `LoginScreen.jsx` | `POST /auth/token`, returns JWT with `shop_id` | `backend/tests/test_auth.py` | VERIFIED IN BASELINE (189 PASS) |
| **AUTH-03** | Password Recovery | `endpoints/auth.py`, `services/auth_service.py` | `POST /auth/recover-password` | `backend/tests/test_password_recovery.py` | PENDING IMPLEMENTATION |
| **AUTH-04** | Safe Logout | `endpoints/auth.py`, `ProfileScreen.jsx` | `POST /auth/logout`, inserts `revoked_tokens` | `backend/tests/test_auth.py` | VERIFIED IN BASELINE (189 PASS) |
| **AUTH-05** | Shop Profile & Logo | `endpoints/settings.py`, `ProfileScreen.jsx` | `GET/PUT /settings`, `POST /settings/logo` | `backend/tests/test_settings.py` | VERIFIED IN BASELINE (189 PASS) |
| **DASH-01** | Dashboard Overview | `endpoints/analysis.py`, `AnalysisScreen.jsx` | `GET /analysis?period=today` | `backend/tests/test_analytics.py` | PENDING ENHANCEMENT |
| **DASH-02** | Profit Accuracy | `services/analytics_service.py` | Snapshot-based gross profit calculation | `backend/tests/test_analytics.py` | VERIFIED IN BASELINE (189 PASS) |
| **DASH-03** | Offline Dashboard | `AnalysisScreen.jsx`, `offlineDb.js` | Local aggregation fallback | `mobile/__tests__/AnalysisScreen.test.tsx` | PENDING IMPLEMENTATION |
| **DASH-04** | Tenant Scoping | `repositories/base_repo.py`, `deps.py` | `shop_id` predicate on all queries | `backend/tests/test_multitenant_isolation.py` | VERIFIED IN BASELINE (189 PASS) |
| **INV-01** | Add Product | `endpoints/products.py`, `AddProductModal.jsx` | `POST /products`, decimal validation | `backend/tests/test_products.py` | VERIFIED IN BASELINE (189 PASS) |
| **INV-02** | Edit Product | `endpoints/products.py`, `EditProductModal.jsx` | `PUT /products/{id}`, optimistic lock | `backend/tests/test_products.py` | VERIFIED IN BASELINE (189 PASS) |
| **INV-03** | Product Archive/Restore | `endpoints/products.py`, `InventoryScreen.jsx` | `PATCH /products/{id}`, active-only queries | `backend/tests/test_product_archive.py` | PENDING FULL INTEGRATION |
| **INV-04** | Category Archive/Restore | `endpoints/categories.py`, `CategoriesScreen.jsx`| `PATCH /categories/{id}`, soft delete | `backend/tests/test_categories.py` | PENDING FULL INTEGRATION |
| **INV-05** | SKU Uniqueness | `models/product.py`, `product_service.py` | Partial unique index on active SKUs | `backend/tests/test_products.py` | VERIFIED IN BASELINE (189 PASS) |
| **INV-06** | Barcode Behavior | `services/product_service.py`, `RegisterScreen.jsx`| Exact barcode matching | `backend/tests/test_barcode.py` | PENDING FULL INTEGRATION |
| **INV-07** | Product Units | `models/product.py`, `schemas/product.py` | `unit` column in products | `backend/tests/test_stock.py` | VERIFIED IN BASELINE (189 PASS) |
| **INV-08** | Packaged Sizes | `models/product.py`, `RegisterScreen.jsx` | Separate product records per size | `backend/tests/test_package_sizes.py` | PENDING IMPLEMENTATION |
| **INV-09** | Fractional Quantities | DB types `NUMERIC(12,3)`, `schemas/product.py` | Decimal stock & quantity in DB/API/Mobile | `backend/tests/test_decimal_quantities.py` | PENDING IMPLEMENTATION |
| **INV-10** | Stock Movement History | `endpoints/products.py`, `StockHistoryModal.jsx`| `GET /products/{id}/movements` | `backend/tests/test_stock_movements.py` | VERIFIED IN BASELINE (189 PASS) |
| **INV-11** | Inventory Filters | `repositories/product_repo.py`, `InventoryScreen`| Active, archived, low-stock query filters | `backend/tests/test_products.py` | PENDING FULL INTEGRATION |
| **INV-12** | Stock Count Correction | `services/stock_mutation_service.py` | `PUT /products/{id}/stock`, `COUNT_CORRECTION` | `backend/tests/test_stock.py` | VERIFIED IN BASELINE (189 PASS) |
| **REC-01** | Receiving Workflow | `endpoints/receiving.py`, `ReceiveStockModal.jsx`| `POST /receiving`, batches received stock | `backend/tests/test_receiving.py` | PENDING IMPLEMENTATION |
| **REC-02** | Atomic Receiving & Ledger | `services/receiving_service.py` | Stock increment + ledger entry in 1 txn | `backend/tests/test_receiving.py` | PENDING IMPLEMENTATION |
| **REC-03** | Cost Basis Update | `services/receiving_service.py` | Weighted-average cost update | `backend/tests/test_receiving.py` | PENDING IMPLEMENTATION |
| **REC-04** | Receiving History | `endpoints/receiving.py`, `ReceivingHistory.jsx` | `GET /receiving` | `backend/tests/test_receiving.py` | PENDING IMPLEMENTATION |
| **REC-05** | Supplier Reference | `models/receiving.py` | Nullable supplier string & invoice ref | `backend/tests/test_receiving.py` | PENDING IMPLEMENTATION |
| **ADJ-01** | Reason-Coded Adjustments | `endpoints/adjustments.py`, `AdjustmentModal.jsx`| `POST /adjustments` with reason enum | `backend/tests/test_adjustments.py` | PENDING IMPLEMENTATION |
| **ADJ-02** | Adjustment Auditability | `models/stock_movement.py` | Reason, operator, timestamp stored | `backend/tests/test_adjustments.py` | PENDING IMPLEMENTATION |
| **ADJ-03** | Protected Stock Mutation | `StockMovementRepository.mutate_stock` | Enforced via `fn_mutate_product_stock` | `backend/tests/test_adr0004_security_definer.py` | VERIFIED IN BASELINE (189 PASS) |
| **ADJ-04** | Offline Adjustments | `syncQueue.js`, `api/v1/adjustments.py` | Queued in local outbox | `mobile/__tests__/offlineAdjustment.test.ts` | PENDING IMPLEMENTATION |
| **POS-01** | Itemized Checkout | `schemas/checkout.py`, `checkout_service.py` | Immutable snapshot of line items | `backend/tests/test_checkout.py` | VERIFIED IN BASELINE (189 PASS) |
| **POS-02** | Persistent Cart | `mobile/src/services/cartStorage.js` | Local cart recovery on restart | `mobile/__tests__/cartStorage.test.ts` | PENDING IMPLEMENTATION |
| **POS-03** | Server Price Validation | `services/checkout_service.py` | Recomputed server-side totals | `backend/tests/test_checkout.py` | VERIFIED IN BASELINE (189 PASS) |
| **POS-04** | Line Price Override | `schemas/checkout.py`, `RegisterScreen.jsx` | Line `unit_sale_price` override | `backend/tests/test_checkout.py` | VERIFIED IN BASELINE (189 PASS) |
| **POS-05** | Pessimistic Stock Lock | `repositories/product_repo.py` | `SELECT ... FOR UPDATE` row locks | `backend/tests/test_checkout.py` | VERIFIED IN BASELINE (189 PASS) |
| **POS-06** | Atomic Sale Commit | `services/checkout_service.py` | Sale, items, stock deduction in 1 txn | `backend/tests/test_checkout.py` | VERIFIED IN BASELINE (189 PASS) |
| **POS-07** | Offline Checkout Flow | `mobile/src/services/offlineCheckout.js` | Generates local sale & queues to outbox | `mobile/__tests__/offlineCheckout.test.ts` | PENDING IMPLEMENTATION |
| **POS-08** | Cash Tendered & Change | `schemas/checkout.py`, `RegisterScreen.jsx` | `cash_received`, `change_due` calculated | `backend/tests/test_checkout.py` | PENDING FULL INTEGRATION |
| **POS-09** | Idempotency Protection | `services/idempotency_service.py` | Advisory locks + payload hash verification | `backend/tests/test_idempotency.py` | VERIFIED IN BASELINE (189 PASS) |
| **SALES-01**| Sales History & Search | `endpoints/checkout.py`, `SalesHistoryScreen` | `GET /sales` with receipt filter | `backend/tests/test_checkout.py` | VERIFIED IN BASELINE (189 PASS) |
| **SALES-02**| Immutable Completed Sales | `models/sale.py`, `models/sale_item.py` | Updates disallowed on completed sales | `backend/tests/test_checkout.py` | VERIFIED IN BASELINE (189 PASS) |
| **SALES-03**| Returns & Refunds | `endpoints/returns.py`, `ReturnModal.jsx` | `POST /returns`, append-only return record | `backend/tests/test_returns.py` | PENDING IMPLEMENTATION |
| **SALES-04**| Return Restock Movement | `models/stock_movement.py`, ADR-0004 | `RETURN_RESTOCK` movement type in function | `backend/tests/test_returns.py` | PENDING IMPLEMENTATION |
| **SALES-05**| Cash Refund Linkage | `models/sale_return.py`, `models/cash_session` | Attributed to active cash drawer session | `backend/tests/test_returns.py` | PENDING IMPLEMENTATION |
| **SALES-06**| Return Idempotency | `endpoints/returns.py`, `return_service.py` | Idempotency key per return request | `backend/tests/test_returns.py` | PENDING IMPLEMENTATION |
| **CASH-01** | Open Cash Session | `endpoints/cash_sessions.py`, `CashDrawerModal` | `POST /cash-sessions/open` | `backend/tests/test_cash_sessions.py` | PENDING IMPLEMENTATION |
| **CASH-02** | Cash Movements | `endpoints/cash_sessions.py` | `POST /cash-sessions/movements` | `backend/tests/test_cash_sessions.py` | PENDING IMPLEMENTATION |
| **CASH-03** | Explicit Session Linkage | `models/sale.py`, `models/sale_return.py` | FK `cash_session_id` on transactions | `backend/tests/test_cash_sessions.py` | PENDING IMPLEMENTATION |
| **CASH-04** | Close Session & Variance | `endpoints/cash_sessions.py`, `CloseSessionModal`| `POST /cash-sessions/close`, diff stored | `backend/tests/test_cash_sessions.py` | PENDING IMPLEMENTATION |
| **CASH-05** | Closed Session Guard | `services/cash_session_service.py` | Rejects mutations on closed sessions | `backend/tests/test_cash_sessions.py` | PENDING IMPLEMENTATION |
| **CASH-06** | Offline Cash Operations | `syncQueue.js`, `offlineCashSession.js` | Local cash tracking and outbox sync | `mobile/__tests__/offlineCash.test.ts` | PENDING IMPLEMENTATION |
| **RECPT-01**| Receipt Display | `screens/ReceiptScreen.jsx`, `RegisterScreen` | Itemized receipt with tender & change | `mobile/__tests__/ReceiptScreen.test.tsx` | PENDING FULL INTEGRATION |
| **RECPT-02**| Digital Receipt Sharing | `services/receiptShare.js` | Formatted text/image share | `mobile/__tests__/receiptShare.test.ts` | PENDING IMPLEMENTATION |
| **RECPT-03**| Thermal Printing Readiness | `services/escposPrinter.js` | 58mm/80mm ESC/POS command builder | `mobile/__tests__/escposPrinter.test.ts` | PENDING IMPLEMENTATION |
| **REP-01**  | Date Range Filters | `endpoints/analysis.py`, `AnalysisScreen.jsx` | Start/end date parameters | `backend/tests/test_analytics.py` | VERIFIED IN BASELINE (189 PASS) |
| **REP-02**  | Sales Metrics | `services/analytics_service.py` | Gross, net, transaction count, avg bill | `backend/tests/test_analytics.py` | VERIFIED IN BASELINE (189 PASS) |
| **REP-03**  | Profit Calculation | `services/analytics_service.py` | Snapshot cost margin aggregation | `backend/tests/test_analytics.py` | VERIFIED IN BASELINE (189 PASS) |
| **REP-04**  | Inventory Valuation | `services/analytics_service.py` | Active stock valuation at cost | `backend/tests/test_analytics.py` | PENDING IMPLEMENTATION |
| **REP-05**  | Top Selling Products | `services/analytics_service.py` | Top items by volume and revenue | `backend/tests/test_analytics.py` | PENDING IMPLEMENTATION |
| **REP-06**  | Cash Summary Report | `services/cash_session_service.py` | Session cash breakdown | `backend/tests/test_cash_sessions.py` | PENDING IMPLEMENTATION |
| **REP-07**  | Tenant Scoped Analytics | `services/analytics_service.py` | Queries strictly tenant-bounded | `backend/tests/test_multitenant_isolation.py` | VERIFIED IN BASELINE (189 PASS) |
| **BAR-01**  | Hardware HID Scanner | `RegisterScreen.jsx`, `barcodeListener.js` | Keyboard-wedge input listener | `mobile/__tests__/barcodeListener.test.ts` | PENDING IMPLEMENTATION |
| **BAR-02**  | Camera Scanner Fallback | `screens/CameraScanScreen.jsx` | Integrated camera barcode scan | `mobile/__tests__/cameraScanner.test.ts` | PENDING IMPLEMENTATION |
| **BAR-03**  | Barcode Lookup Engine | `services/productLookup.js` | Exact match with priority over text | `mobile/__tests__/productLookup.test.ts` | PENDING FULL INTEGRATION |
| **BAR-04**  | Offline Barcode Scanning | `offlineDb.js`, `RegisterScreen.jsx` | Scans against local catalog | `mobile/__tests__/offlineScan.test.ts` | PENDING IMPLEMENTATION |
| **SET-01**  | Settings Persistence | `endpoints/settings.py`, `ProfileScreen.jsx` | `GET/PUT /settings` | `backend/tests/test_settings.py` | VERIFIED IN BASELINE (189 PASS) |
| **SET-02**  | UI Theme Consistency | `mobile/src/theme/`, `components/` | Consistent styling across dark/light | `mobile/__tests__/theme.test.ts` | VERIFIED IN BASELINE (66 PASS) |
| **SET-03**  | Usability & Touch Targets | Mobile screens & modals | Accessible forms and touch targets | `mobile/__tests__/categoryAndUIModals.test.tsx`| VERIFIED IN BASELINE (66 PASS) |
| **SET-04**  | Urdu / Unicode Support | Database, schemas, Mobile UI | UTF-8 support for Urdu product text | `backend/tests/test_unicode_support.py` | PENDING IMPLEMENTATION |
| **AUD-01**  | Action Audit Trail | `models/audit_log.py`, `services/audit.py` | Audit entries for overrides, returns, draws | `backend/tests/test_audit.py` | PENDING IMPLEMENTATION |
| **AUD-02**  | History Preservation | Database foreign keys & soft delete | Physical delete strictly prohibited | `backend/tests/test_adr0004_security_definer.py` | VERIFIED IN BASELINE (189 PASS) |
| **AUD-03**  | Database Role Grants | Alembic migrations & PostgreSQL catalog | Runtime role permissions restricted | `backend/tests/test_adr0004_security_definer.py` | VERIFIED IN BASELINE (189 PASS) |
| **BAK-01**  | Backup Automation | `scripts/backup_database.sh` / `.ps1` | Logical & physical PostgreSQL dumps | `scripts/test_backup.py` | PENDING IMPLEMENTATION |
| **BAK-02**  | Restore Drill | `scripts/restore_database.sh` / `.ps1` | Rehearsed restore to scratch DB | `scripts/test_restore_drill.py` | PENDING IMPLEMENTATION |
| **BAK-03**  | Checksum Verification | `scripts/verify_backup.py` | Row count & hash verification | `scripts/test_verify_backup.py` | PENDING IMPLEMENTATION |
| **BAK-04**  | Mobile Crash Survivability| `localStorage.js`, `cartStorage.js` | Local storage persists through restart | `mobile/__tests__/cartStorage.test.ts` | PENDING IMPLEMENTATION |

---

## 7. Acceptance Test Protocols (Stage 3 Verification Plan)

### TST-01: Authentication & Shop Resolution
- Test registration with duplicate username/email (rejected with HTTP 409).
- Test sign-in with valid credentials; verify JWT claims contain valid `shop_id` matching cashier's assigned shop.
- Test sign-in with invalid password; verify generic unauthorized error without internal leak.
- Test token expiry and session renewal.
- Test safe logout: verify access token added to `revoked_tokens`; verify local outbox is NOT purged.

### TST-02: Inventory & Archival Workflow
- Add product with valid PKR price and opening stock; verify initial stock movement recorded.
- Archive product: verify `is_active` set to `false`. Verify product is omitted from `GET /products` (default active filter) and POS search.
- Verify checkout fails if cart contains an archived product.
- Restore product: verify successful reactivation when no SKU collision exists.
- Restore collision test: create new product with same SKU as archived product; verify restoration of archived product is blocked with HTTP 409.
- Verify historical sale records and stock movements for archived products remain completely intact.
- Test category archival: verify category is soft-deleted, hidden from new product creation, while existing products and sales maintain category reference.

### TST-03: Fractional Quantities & Liquid Packaging
- Create liquid product with unit `L` (Litre) and loose product with unit `kg`.
- Record sale of `0.500 kg` at Rs. 240.00/kg; verify line total is exact Rs. 120.00.
- Record sale of `0.333 kg` at Rs. 100.00/kg; verify half-up rounding computes Rs. 33.30.
- Verify `products.stock` and `stock_movements.quantity_delta` store `NUMERIC(12, 3)` with zero floating-point corruption.
- Verify integer-unit products (`Piece`, `Bottle`) reject fractional quantities with HTTP 422.

### TST-04: Independent Package Sizes
- Create four independent products for Cola (`250 ml Bottle`, `500 ml Bottle`, `1 L Bottle`, `1.5 L Bottle`) with unique SKUs and prices.
- Sell `500 ml Bottle`; verify stock of `500 ml` decreases by 1, while `250 ml`, `1 L`, and `1.5 L` remain completely unchanged.

### TST-05: Receiving & Adjustments
- Receive 50 units at Rs. 85.00 unit cost; verify single transaction increments stock via `RECEIVING_STOCK` and updates weighted-average cost.
- Test rollback on failure during receiving: verify no partial stock mutation occurs.
- Execute reason-coded adjustments: `DAMAGED_GOODS`, `EXPIRED_GOODS`, and `COUNT_CORRECTION`; verify movement ledger entries reflect exact reasons and deltas.

### TST-06: Checkout & Idempotency
- Perform checkout with multiple items, price overrides, and cash tender.
- Verify line total and grand total computed server-side.
- Verify insufficient stock is rejected with detailed error and zero database mutation.
- Test idempotency: send checkout request with idempotency key $K$; repeat identical request with key $K$; verify HTTP 200/201 returns original sale with zero duplicate stock deduction.
- Send different payload with same key $K$; verify HTTP 409 Conflict rejection.

### TST-07: Returns & Refunds
- Process partial return of 1 item from a 3-item sale.
- Verify refund amount calculated strictly from original sale-item price snapshot.
- Restock item: verify stock increases via `RETURN_RESTOCK` movement.
- Return damaged item: verify refund is issued but stock is NOT restocked.
- Verify original sale record remains completely immutable.
- Verify return is attributed to active cash drawer session.

### TST-08: Cash Drawer Sessions
- Open cash drawer session with opening float of Rs. 5,000.
- Complete cash sales, cash return, pay-in (Rs. 1,000), and pay-out (Rs. 500).
- Close drawer with counted cash; verify expected cash calculated accurately:
  $$\text{Expected} = 5000 + \text{Sales} - \text{Refunds} + 1000 - 500$$
- Verify discrepancy variance stored.
- Attempt new sale against closed session; verify rejection.

### TST-09: Offline-First End-to-End Simulation
1. Synchronize product catalog to local mobile storage.
2. Disable network connectivity (airplane mode / simulated drop).
3. Search catalog and scan barcode locally.
4. Add items to cart and complete offline sale.
5. Verify sale and receipt are saved to local persistent database.
6. Force-close mobile app process.
7. Reboot app; verify local sale, cart state, and pending outbox operation remain intact.
8. Restore network connectivity.
9. Execute outbox synchronization worker.
10. Verify exactly one sale created on server with exact original timestamp, price, and idempotency key.
11. Verify stock decremented exactly once on PostgreSQL server.

### TST-10: Multi-Tenant Cross-Shop Isolation Gate
- Authenticate as Cashier A (Shop A) and Cashier B (Shop B).
- Cashier A attempts to read or mutate Shop B's product, category, sale, stock movement, receiving batch, return, cash session, or settings.
- Verify all cross-tenant access attempts return HTTP 404 (or 403) with zero data leakage.

### TST-11: Reporting & Analytics Verification
- Generate Today's sales report, verifying net sales = gross sales - returns.
- Verify gross profit excludes unknown-cost items and flags `gross_profit_is_complete = false`.
- Verify inventory valuation matches sum of active product $(stock \times average\_cost)$.

### TST-12: Backup & Restore Drill
- Execute full PostgreSQL backup to dump file.
- Restore dump file into clean scratch database (`lumapos_scratch_restore`).
- Verify table row counts, composite foreign keys, sequences, stored functions (`fn_mutate_product_stock`), and user grants match production database exactly.

### TST-13: Physical Android & Hardware Readiness
- Verify app launches cleanly on Android device/emulator without Hermes crashes.
- Verify physical keyboard-wedge (HID) barcode input processes rapid character streams ending in newline.
- Verify camera barcode scanner functions with proper runtime permission requests.
- Verify Urdu product names (e.g. "چاول باسمتی 1 کلو") display cleanly on screen, search, and receipts.

---

## 8. Phased Implementation Sequence

### Phase 1: Core Foundation & Database Schema (Priority 1)
1. Requirements document sign-off and Git commit push.
2. Alembic migration for decimal quantity types (`NUMERIC(12, 3)`), return movements (`RETURN_RESTOCK`), and receiving/returns/cash session tables.
3. Update `public.fn_mutate_product_stock` stored function to accept decimal quantities and new movement types while strictly maintaining ADR-0004 security definer controls.
4. Defense-in-depth tenant query enhancement on `StockMovementRepository.list_by_product_id`.
5. Product archive/restore full endpoint integration and default active filter enforcement across all product listings.
6. Category archive/restore non-destructive soft delete.

### Phase 2: Complete Daily POS Workflow (Priority 2)
7. Stock receiving module (backend service + mobile UI) with atomic ledger recording and weighted-average cost basis update.
8. Reason-coded stock adjustment module with audit logs.
9. Checkout enhancements: Cash tendered, change due calculation, and fractional quantity cart support.
10. Sales returns and refund subsystem with restock vs damaged handling.
11. Cash drawer sessions and daily closing reconciliation ledger.
12. Formatted receipt viewer and digital sharing.
13. Dashboard & analytics enhancement (Today's metrics, net sales, inventory valuation, top sellers).

### Phase 3: Offline-First Engine & Mobile Integration (Priority 3)
14. Local persistent mobile storage implementation for catalog, cart, sales, and outbox.
15. Durable outbox queue with idempotency keys and retry metadata.
16. Bidirectional synchronization worker with network monitoring and conflict handling.
17. Offline visual status indicator and transaction sync badges.
18. Hardware barcode scanner listener and camera scanner integration.
19. Full Unicode/Urdu text verification.

### Phase 4: Verification, Backup Drill & Final Audit (Priority 4)
20. Automated backend test suite execution across all new endpoints and models.
21. Automated mobile Jest test suite execution.
22. Multi-tenant cross-shop security penetration tests.
23. PostgreSQL backup and scratch restore drill.
24. Generation of `docs/RAFTAAR_FLOW_MASTER_IMPLEMENTATION_REPORT.md`.

---

## 9. Explicitly Deferred Features (Not in Phase 1 Scope)
- Multi-branch store management or inter-branch stock transfers.
- Multi-cashier management hierarchy or role-based permission tiers (all cashiers remain equal).
- Customer credit / *udhaar* ledger.
- Full purchase order workflows (vendors, PO generation, partial delivery reconciliation).
- External accounting system integrations (QuickBooks, Xero).
- Unapproved third-party payment gateways (credit card processors, digital wallets).
- Automated tax integration or FBR online invoice fiscalization.

---

## 10. Unresolved Decisions & Safe Defaults

| Decision Area | Alternatives Considered | Safe Non-Destructive Default Adopted |
|---|---|---|
| **Inventory Cost Basis** | (A) Last Purchase Cost<br>(B) Weighted-Average Cost<br>(C) FIFO Batches | **Weighted-Average Cost (B):** Standard grocery accounting practice that updates cost smoothly without altering past sale-item snapshots. |
| **Monetary Serialization (ADR-0006)** | (A) Fixed-point 2-decimal string (`"1900.00"`)<br>(B) Decimal number with strict backend scale validation | **Option B with Safe String Conversion:** Transported with strict 2-decimal scale validation; mobile client formats via integer cents / `.toFixed(2)` to eliminate float drift. |
| **Offline Price Collision** | (A) Reject offline sale on sync<br>(B) Honor offline accepted sale price | **Honor Offline Accepted Price (B):** The customer has already paid and left the counter; the transaction is a legal reality and must be recorded as transacted. |
| **Category Archival** | (A) Block archival if products assigned<br>(B) Allow archival, hide from picker | **Allow Archival (B):** Category is hidden from new assignments, but existing products retain category reference with "(Archived)" tag. |
| **Password Recovery** | (A) Mock SMS/Email UI<br>(B) Support-assisted secure reset token | **Support-Assisted Cryptographic Reset (B):** Backend verification token without fabricating third-party SMS delivery. |

---

## 11. Sign-Off & Verification Gate

This Master Implementation Requirements document represents the complete, binding technical specification for Raftaar Flow POS. Implementation will commence across the database, backend, mobile application, and test suites in strict adherence to this document.
