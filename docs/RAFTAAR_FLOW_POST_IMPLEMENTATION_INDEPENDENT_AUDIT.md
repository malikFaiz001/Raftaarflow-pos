# RAFTAAR FLOW POS — POST-IMPLEMENTATION INDEPENDENT AUDIT REPORT

**Date:** 20 November 2026  
**Audit Mode:** Strictly Read-Only, Evidence-Based Audit  
**Audit Target:** Database Integrity, Multi-Tenant Isolation, Missing Requirements, and Regression Verification  
**Branch:** `main` | **HEAD:** `39478b68da213665aeb2b51a0b87e0a47bede914`  
**Database:** PostgreSQL 16 (Port 5433 / `lumapos`)  

---

## 1. Protected Shop Identities & Live Database Audit

### Live Database Inspection (`SELECT` Only)
A direct SQL inspection of the persistent `lumapos` database was conducted:

| Shop ID | Shop Name in DB | Created At (UTC) | Updated At (UTC) | Associated Cashier | Products (Archived) | Sales | Stock Movements |
|---|---|---|---|---|---|---|---|
| **1** | `Verify Test Shop` | 2026-11-18 12:19:49 | 2026-11-18 12:19:49 | `cashier_1` (ID: 1) | 2 (0) | 1 | 4 |
| **2** | `Ayesha Meri jaan general Store` | 2026-11-18 12:19:49 | 2026-11-20 14:43:29 | `abdulli23309_shop` (ID: 2, Name: Abdullah) | 3 (1) | 1 | 34 |
| **3** | `Test Cashier's Shop` | 2026-11-18 12:19:49 | 2026-11-18 12:19:49 | `verify_cashier_101` (ID: 3, Name: Test Cashier) | 0 (0) | 0 | 0 |

### Discrepancy Resolution & Findings
1. **Shop 2 Identity:**
   - In earlier milestone reports, Shop 2 was titled `Abdullah's Shop`.
   - The live database records show Shop 2's `updated_at` timestamp changed on `2026-11-20 14:43:29 UTC`.
   - The developer manually renamed Shop 2 to `Ayesha Meri jaan general Store` (phone: `0300000067`) during device testing through the shop profile settings screen (`PUT /api/v1/settings`).
   - The underlying tenant ID (2), cashier account (`abdulli23309_shop`), historical sales (`SALE-20261120-000002`), and stock ledger records remain intact.
2. **Shops 1 & 3:**
   - Both Shop 1 and Shop 3 remain intact with zero mutations, zero data corruption, and zero seeded synthetic records.

---

## 2. Independent Investigation of the "Pannadol" Discrepancy

### Evidence Discovered in Live Database
Querying `SELECT * FROM products ORDER BY id;` against `lumapos` returned:
- **Product ID 31:** `name = 'Panadol 1000mg'`, `sku = 'SKU-20261118-Z2NGY'`, `shop_id = 2`, `stock = 3.000`, `is_active = TRUE`, `created_at = 2026-11-18 12:37:02`.
- **Product ID 33:** `name = 'Cola next'`, `sku = 'SKU-20261118-BV10S'`, `shop_id = 2`, `stock = 0.000`, `is_active = TRUE`, `created_at = 2026-11-18 13:53:38`.
- **Product ID 34:** `name = 'Big Apple-250ml'`, `sku = 'SKU-20261120-4YL26'`, `shop_id = 2`, `stock = 34.000`, `is_active = FALSE` (archived at 14:39:33), `created_at = 2026-11-20 14:30:24`.

### Findings
1. **Data Location:** Panadol 1000mg is **not** mock data and **not** a tenant query leak on the backend. It is an authentic product record created under **Shop 2** on November 18, 2026.
2. **Mechanism of Cross-Tenant Leakage:**
   - In `frontend/mobile/src/services/offlineDb.js`, local caching was previously implemented with static un-scoped service identifiers:
     * `com.raftaarflow.pos.offline.catalog`
     * `com.raftaarflow.pos.offline.cart`
     * `com.raftaarflow.pos.offline.outbox`
     * `com.raftaarflow.pos.offline.meta`
   - When user `abdulli23309_shop` (Shop 2) logged in on the mobile device, Shop 2's catalog (containing Panadol 1000mg) was cached in device Keychain/storage under this static key.
   - When user `verify_cashier_101` (Shop 3) subsequently logged into the same device, Shop 3 had 0 products on the backend. The app immediately loaded the static cached catalog from storage before network synchronization completed, displaying Shop 2's Panadol in Shop 3's register.
3. **Verification of the Fix:**
   - `offlineDb.js` has been updated to dynamically generate storage keys:
     `com.raftaarflow.pos.offline.<type>.shop_${shopId}`
   - `AuthContext.jsx` invokes `offlineDb.setActiveShop(shopId)` upon login, token restoration, and first-run registration.
   - `AuthContext.jsx` invokes `offlineDb.clearSession()` upon logout, wiping in-memory state so no cached catalog is visible to the next user.

---

## 3. Offline Cache Isolation & Outbox Safety

| Requirement | Implementation Verification | Verdict |
|---|---|---|
| **Shop-Scoped Datastores** | Keys include `.shop_${shopId}` dynamically. Memory store initialized per shop. | **VERIFIED** |
| **Cart Cross-Shop Prevention** | `saveCart`, `getSavedCart`, and `clearCart` use `getCartService(shopId)`. | **VERIFIED** |
| **Outbox Shop Attribution** | Outbox service key is scoped per-shop in storage. Backend verifies `current_cashier.shop_id`. | **VERIFIED** |
| **Logout Resilience** | `clearSession()` only clears in-memory state; durable outbox in storage is NOT destroyed on logout. | **VERIFIED** |
| **Account Switching Safety** | Logging in as a different shop restores that specific shop's outbox and catalog. | **VERIFIED** |
| **Restart Recovery** | `initialize(shopId)` loads persisted outbox from secure storage into memory. | **VERIFIED** |
| **Idempotency Consistency** | Fixed bug where `generateUUID()` was called twice; `queueItem.idempotency_key` and `queueItem.payload.idempotency_key` are now identical. | **VERIFIED** |

---

## 4. Database Migrations & Actual Schema Audit

### Migration Audit
- **Current Alembic Revision:** `b2c3d4e5f6a7`
- **Previous Revision:** `a1b2c3d4e5f6`
- **Migration Script:** `backend/alembic/versions/b2c3d4e5f6a7_product_variants_descriptions_and_retention.py`
- **Status in Live DB:** Fully applied (`SELECT version_num FROM alembic_version` yields `b2c3d4e5f6a7`).

### Schema Additions Verified in PostgreSQL `lumapos`
1. **`products` table:**
   - `parent_id` (integer, nullable)
   - `variant_name` (varchar(100), nullable)
   - `description` (varchar(255), nullable)
   - `has_variants` (boolean, not null, default `false`)
   - Constraint `fk_products_parent_id`: Foreign key `parent_id -> products.id` (`ON DELETE RESTRICT`)
   - Constraint `fk_products_parent_shop`: Composite foreign key `(shop_id, parent_id) -> products(shop_id, id)`
   - Indexes: `idx_products_parent_id`, `idx_products_shop_parent`
2. **`sale_items` table:**
   - `bill_description` (varchar(255), nullable)
   - `product_description_snapshot` (varchar(255), nullable)
   - `variant_name_snapshot` (varchar(100), nullable)
3. **`shops` and `shop_settings` tables:**
   - `retention_days` (integer, not null, default 90)
   - `retention_auto_purge` (boolean, not null, default `false`)
   - `retention_warning_acknowledged_at` (timestamp with time zone, nullable)
4. **ORM Model Alignment:**
   - `Product` in `app/models/product.py` matches schema, with `lazy="selectin"` and `foreign_keys=[parent_id]`.
   - `SaleItem` in `app/models/sale.py` matches schema snapshots.
   - `Shop` in `app/models/shop.py` matches schema retention fields.
   - `ShopSettings` in `app/models/settings.py` matches schema retention fields.

---

## 5. Product Variants & Descriptions Audit

| Requirement | Code & Schema Inspection Evidence | Verdict |
|---|---|---|
| **Parent/Child Variants** | Self-referential `Product.variants` and `Product.parent` relationships configured with `selectin` eager loading. | **VERIFIED** |
| **Independent Economics** | Each variant stores its own SKU, cost price, sale price, decimal stock, min stock, and unit. | **VERIFIED** |
| **Description Validation ($\le 30$ words)** | Pydantic field validators `validate_description_words` enforce 30 words max on `ProductCreate`, `ProductUpdate`, and `VariantCreate`. | **VERIFIED** |
| **Bill Description ($\le 30$ words)** | `CartItemRequest.validate_bill_description` enforces 30 words max on checkout line items. | **VERIFIED** |
| **Immutable Snapshots** | `bill_description`, `product_description_snapshot`, and `variant_name_snapshot` recorded on `sale_items`. | **VERIFIED** |
| **Historical Compatibility** | Historical sales without snapshots load cleanly with `None` values. | **VERIFIED** |
| **Decimal Quantities** | Decimal support up to 3 decimal places (e.g., 0.500 kg) supported in cart, checkout, and inventory stepper. | **VERIFIED** |

---

## 6. Stock & Checkout Audit

| Requirement | Evidence from Inspection | Verdict |
|---|---|---|
| **Zero-Stock Visibility** | In `InventoryScreen.jsx`, zero-stock products stay visible in the active tab with a red `OUT OF STOCK` chip. | **VERIFIED** |
| **Inventory Archive Filter** | Tabbed switcher between "Active Catalog" (`is_active = TRUE`) and "Archived Products" (`is_active = FALSE`). | **VERIFIED** |
| **Register Sorting** | `RegisterScreen.jsx` `visibleProducts` sorts items with stock > 0 at the top and out-of-stock items at the bottom. | **VERIFIED** |
| **ADR-0004 Stock Mutation** | All stock alterations use `public.fn_mutate_product_stock` security definer. Direct `UPDATE products SET stock` is blocked. | **VERIFIED** |
| **Payment Input & Change** | Quick buttons (`+100`, `+500`, `+1000`) removed; `TextInput` with `selectTextOnFocus` replaces value; change dynamically calculated. | **VERIFIED** |
| **Receipt Preview** | Printed bill preview in `RegisterScreen.jsx` displays Cash Received, Change Due, and line-item bill descriptions. | **VERIFIED** |
| **Checkout Idempotency** | UUIDv4 idempotency keys verified; duplicate submissions with identical payload return cached 201 response. | **VERIFIED** |

---

## 7. Data Retention Implementation Audit

| Feature | Audit Finding | Verdict |
|---|---|---|
| **Retention Period** | Stored on `shops.retention_days` (default 90). Editable via `PUT /api/v1/settings`. | **VERIFIED** |
| **Eligible Records Cutoff** | `cutoff = now - timedelta(days=retention_days)`. Sales older than cutoff counted as eligible for deletion. | **VERIFIED** |
| **5-Day Warning Cutoff** | `warning_cutoff = now - timedelta(days=max(1, retention_days - 5))`. Accurately flags sales that are $\ge 85\text{ days old}$. | **VERIFIED** |
| **Warning Persistence** | `shops.retention_warning_acknowledged_at` persists acknowledgment. Silences banner for 24 hours. | **VERIFIED** |
| **In-App Reminder Banner** | Profile screen displays warning banner with "Acknowledge" and "Export Sales CSV" buttons. | **VERIFIED** |
| **CSV Export Endpoints** | `GET /api/v1/products/export/csv`, `GET /api/v1/sales/export/csv`, `GET /api/v1/returns/export/csv` implemented. | **VERIFIED** |
| **Formula Injection Defense** | `_sanitize_csv()` prefixes values starting with `=`, `+`, `-`, `@`, `\t`, `\r` with `'`. | **VERIFIED** |
| **Automatic Purge Execution** | Default is `FALSE`. **No automated purge routine or background cron exists.** Preserves data safety. | **VERIFIED** |

---

## 8. Pagination Verification Across Entities

| Entity / Screen | Backend Pagination | Frontend Pagination | Audit Details | Verdict |
|---|---|---|---|---|
| **Inventory (Active)** | `GET /api/v1/products?page=X&page_size=Y` | `InventoryScreen.jsx` Previous/Next controls | Returns `PaginatedProductsResponse` (`items`, `total`, `page`, `page_size`, `total_pages`). UI displays `Page X of Y`. | **VERIFIED** |
| **Archived Products** | `GET /api/v1/products?active_only=false&page=X` | `InventoryScreen.jsx` Previous/Next controls | Scoped per tab, uses identical backend paginated endpoint. | **VERIFIED** |
| **Sales History** | `GET /api/v1/sales?page=X&page_size=Y` | `SalesHistoryScreen.jsx` (Infinite Scroll / Offset) | Backend supports `PaginatedSalesResponse`. Frontend uses offset-limit infinite scroll (`onEndReached`) rather than Prev/Next controls. | **PARTIALLY VERIFIED** |
| **Stock Movements** | `GET /api/v1/products/{id}/movements?limit=X&offset=Y` | `InventoryScreen.jsx` Movements modal (Offset) | Backend uses `limit`/`offset`. Frontend movements modal uses offset-limit (`offset += 20`). | **PARTIALLY VERIFIED** |
| **Returns** | `GET /api/v1/returns?limit=X&offset=Y` | Return Modal on `SalesHistoryScreen` | Backend has `limit`/`offset`. There is no dedicated Returns History list screen in the mobile app. | **PARTIALLY VERIFIED** |
| **Cash Sessions** | `GET /api/v1/cash-sessions?limit=X&offset=Y` | `CashDrawerModal.jsx` | Backend has `limit`/`offset`. Frontend modal manages the current active session; no historical sessions list screen. | **PARTIALLY VERIFIED** |
| **Cash Movements** | `GET /api/v1/cash-sessions/{id}` | `CashDrawerModal.jsx` | Current session movements displayed within the active drawer session. | **PARTIALLY VERIFIED** |

---

## 9. `Alert.alert(` Audit Verification

- **Command Executed:**
  `powershell -Command "Get-ChildItem -Path 'frontend\mobile\src' -Recurse -Include *.jsx,*.tsx,*.js,*.ts | Select-String -Pattern 'Alert\.alert\(' | Measure-Object"`
- **Result:** **0 matches** (Count: 0).
- **File-by-file confirmation:**
  - `CashDrawerModal.jsx`: 10 native alerts replaced with `Toast.show`.
  - `ReceiveStockModal.jsx`: 4 native alerts replaced with `Toast.show`.
  - `ReturnModal.jsx`: 4 native alerts replaced with `Toast.show`.
  - `LoginScreen.jsx`: 1 native alert replaced with `Toast.show`.
  - `InventoryScreen.jsx`: 1 native alert replaced with `ConfirmationModal`.
  - `App.tsx`: 0 native alerts.
- **Verdict:** **VERIFIED (Zero `Alert.alert(` calls remain).**

---

## 10. Automated Tests & Build Verification

- **Backend Pytest Suite:**
  - **Result:** `201 passed, 5 warnings in 78.13s (0:01:18)`.
  - **Zero skipped, zero xfail.**
  - **Test Isolation:** Pytest uses a dedicated disposable PostgreSQL database (`lumapos_test_db`) created and dropped per session. The live `lumapos` database was strictly un-mutated.
  - **New Test Coverage:** `test_variants_retention_csv.py` validates parent/variant creation, 30-word limit validation, checkout snapshots, retention settings/acknowledgment, and CSV formula injection mitigation.
- **Mobile Jest Suite:**
  - **Result:** `Test Suites: 9 passed, 9 total. Tests: 69 passed, 69 total.`
  - Validates theme, apiConfig, apiInterceptor, apiError, uuid, categoryAndUIModals, App, authFlow, and offlineDatastoreAndModals.
- **Android APK Build:**
  - **Command:** `powershell -Command "Set-Location frontend\mobile\android; .\gradlew.bat assembleDebug"`
  - **Result:** `BUILD SUCCESSFUL in 42s (Exit Code 0)`.
  - **Output File:** `frontend/mobile/android/app/build/outputs/apk/debug/app-debug.apk`
  - **File Size:** `176,615,701 bytes` (~168.4 MB).

---

## 11. Git Working-Tree Integrity

- **Current Branch:** `main`
- **Current HEAD:** `39478b68da213665aeb2b51a0b87e0a47bede914`
- **Tracked Modifications (28 files):**
  - Backend: `checkout.py`, `products.py`, `returns.py`, `settings.py`, `models/product.py`, `models/sale.py`, `models/settings.py`, `models/shop.py`, `repositories/product_repo.py`, `repositories/sale_repo.py`, `schemas/checkout.py`, `schemas/product.py`, `schemas/settings.py`, `services/checkout_service.py`, `services/product_service.py`, `services/settings_service.py`.
  - Mobile: `CashDrawerModal.jsx`, `EditPricesModal.jsx`, `ReceiveStockModal.jsx`, `ReturnModal.jsx`, `AuthContext.jsx`, `InventoryScreen.jsx`, `LoginScreen.jsx`, `ProfileScreen.jsx`, `RegisterScreen.jsx`, `SalesHistoryScreen.jsx`, `services/api.js`, `services/offlineDb.js`.
- **Untracked Files (Preserved):**
  - `backend/alembic/versions/b2c3d4e5f6a7_product_variants_descriptions_and_retention.py`
  - `backend/tests/test_variants_retention_csv.py`
  - `frontend/mobile/src/components/AnnouncementBar.jsx`
  - `frontend/mobile/src/components/VariantSelectionModal.jsx`
  - Documentation reports in `docs/`.
- **User Configurations:**
  - `frontend/mobile/src/services/api.js` is preserved and intact.
  - Zero commits, pushes, stashes, resets, or discards were executed.

---

## 12. Final Master Verdict

| Requirement Category | Master Verdict | Audit Summary |
|---|---|---|
| **1. Protected Shop Identities** | **VERIFIED** | Shops 1, 2, 3 intact in PostgreSQL `lumapos`. Shop 2 was renamed by developer during mobile testing. |
| **2. Pannadol Discrepancy Investigation** | **VERIFIED** | Panadol was an authentic Shop 2 product; cross-tenant visibility was caused by un-scoped Keychain storage keys, now fully resolved. |
| **3. Offline Cache Isolation & Outbox** | **VERIFIED** | Datastores scoped with `.shop_${shopId}`, in-memory wiped on logout, durable outbox preserved across restarts, UUID bug fixed. |
| **4. Database Migrations & Schema** | **VERIFIED** | Revision `b2c3d4e5f6a7` applied. Columns, foreign keys, and indexes present on `products`, `sale_items`, `shops`, and `shop_settings`. |
| **5. Product Variants & Descriptions** | **VERIFIED** | Hierarchy, pack sizes, independent economics, 30-word limits, and immutable snapshots verified. |
| **6. Stock & Checkout UX Refactor** | **VERIFIED** | Zero-stock visibility, register in-stock first sorting, direct payment input, change calculation, and ADR-0004 compliance verified. |
| **7. Retention Policy & CSV Export** | **VERIFIED** | 90-day setting, 5-day warning calculation, 24-hr acknowledgment, formula injection mitigation, and no automatic purge executed. |
| **8. Pagination** | **PARTIALLY VERIFIED** | Inventory & Archived Products have full backend & frontend pagination. Sales, Movements, Returns, and Cash Sessions use offset-limit or modal flows. |
| **9. Zero `Alert.alert(` UX** | **VERIFIED** | 0 occurrences remain across mobile source code. All replaced with `Toast.show` or `ConfirmationModal`. |
| **10. Tests & Build Verification** | **VERIFIED** | 201 backend tests passed (disposable DB), 69 mobile tests passed, Android assembleDebug built 176.6 MB APK. |
| **11. Git & Safety Invariants** | **VERIFIED** | No commits, no pushes, no resets, no data destruction, user changes in `api.js` preserved. |
