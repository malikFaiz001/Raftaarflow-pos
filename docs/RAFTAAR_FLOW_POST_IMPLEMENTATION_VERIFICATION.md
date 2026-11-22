# RAFTAAR FLOW POS — POST-IMPLEMENTATION INDEPENDENT VERIFICATION AND SAFETY AUDIT

**Audit Date:** 20 November 2026  
**Auditor Mode:** Read-Only Independent Verifier (Safety Boundary Active)  
**Target Repository:** `lumapos-pos` (`e:\pos system by bitneks`)  
**Target Database:** `lumapos` (PostgreSQL 18 on port 5433)  
**Requirements Commit:** `368aa2a8106951430dcac31d04f99953b630b12c`  
**Implementation Commit:** `39478b66804aee841a067098e945fe2710398f82`  
**Active Branch:** `main` (synchronized with `origin/main`)  

---

## EXECUTIVE SUMMARY & VERDICTS

An independent, evidence-based post-implementation safety audit was performed against the Raftaar Flow POS codebase, database, migration history, ADR-0004 security model, backup scripts, and test suite. The audit was conducted strictly under read-only safety constraints: no application code was modified, no migrations were applied, no database records were altered, and no destructive commands were executed.

### Four Independent Verdicts

| Dimension | Verdict | Status & Summary |
| :--- | :--- | :--- |
| **1. Source-Code Implementation** | **PARTIALLY VERIFIED** | Core backend services, schemas, repositories, and endpoints for decimal quantities, receiving, returns, and cash sessions are fully implemented and architecturally sound. Mobile components for sync status, cash drawer reconciliation, stock receiving, and itemized returns are implemented. However, the offline datastore uses `react-native-keychain` key-value service strings rather than a true SQLite relational engine (OFF-01), hardware printing/scanning is unintegrated, and an idempotency key divergence was detected in `offlineDb.js`. |
| **2. Automated Test Verification** | **VERIFIED** | **265 automated tests passed (100% pass rate)**: 196 backend pytest tests and 69 mobile Jest tests. Backend tests execute entirely against an isolated, disposable database (`lumapos_test_db`) created and dropped per session. Live store database `lumapos` is never touched by tests. In Jest tests, Keychain, navigation, and network interfaces are mocked. |
| **3. Live Database Safety** | **VERIFIED** | Live database `lumapos` was inspected in read-only mode. Alembic revision is `a1b2c3d4e5f6`. ADR-0004 security definer function `public.fn_mutate_product_stock` is intact, owned by `lumapos_admin`, with direct column UPDATE on `products.stock` revoked from `lumapos_app`. All 4 existing products, 2 historical sale items, and 6 stock movements across Shops 1 and 2 remain perfectly intact with zero data loss or corruption. |
| **4. Physical Android / Store Readiness** | **BLOCKED** | The software is **not ready for physical store deployment** without physical hardware integration. Physical ESC-POS thermal printing (Bluetooth/USB) is not implemented (UI only renders on-screen thermal ticket), camera barcode scanning library is absent, offline storage depends on Keychain string serialization with Android Keystore limits, and physical end-to-end checkout on an actual Android device has not been performed. |

---

## HIGHEST-RISK ISSUES IDENTIFIED

The following issues represent the highest technical and operational risks in the current system, ranked by severity:

### [HIGH RISK 1] Local Database Technology Mismatch (OFF-01)
- **Requirement:** OFF-01 specifies a real persistent local database on the Android device (e.g. SQLite / WatermelonDB) with local schema, structured indexing, and migration support. Component state, AsyncStorage alone, and Keychain metadata are expressly prohibited as an offline business database.
- **Actual Implementation:** `frontend/mobile/src/services/offlineDb.js` uses `react-native-keychain` service strings (`SERVICE_CATALOG`, `SERVICE_CART`, `SERVICE_OUTBOX`, `SERVICE_METADATA`) to store JSON-serialized blobs, paired with an in-memory `memoryStore` object.
- **Risk:** On Android, `react-native-keychain` writes to Android Keystore / `EncryptedSharedPreferences`. These key-value mechanisms have strict payload size limitations (typically < 1MB or ~4KB per entry depending on vendor Keystore driver). A grocery store catalog with thousands of items or an accumulated outbox queue will exceed entry limits, resulting in silent serialization failures, truncation, or severe app startup latency. There is no SQL query engine, no local migration path, and no local indexing on disk.

### [HIGH RISK 2] Restore Drill Script Target Validation Defect (`scripts/restore_db.ps1`)
- **Vulnerability:** `scripts/restore_db.ps1` accepts parameter `[string]$TargetDb = "lumapos_scratch_restore"`. At lines 56–57, it executes:
  ```powershell
  & $PsqlPath -h $DbHost -p $DbPort -U $DbUser -d postgres -c "DROP DATABASE IF EXISTS $TargetDb;"
  & $PsqlPath -h $DbHost -p $DbPort -U $DbUser -d postgres -c "CREATE DATABASE $TargetDb OWNER $DbUser;"
  ```
- **Risk:** The script contains no assertion validating that `$TargetDb` is not `"lumapos"`, `"postgres"`, or another production database name. If an administrator accidentally executes `.\scripts\restore_db.ps1 -DumpFile xxx.dump -TargetDb lumapos`, the script will immediately drop the production database before restoring. A strict guard requiring `$TargetDb` to contain `scratch` or `test` is missing.

### [HIGH RISK 3] Outbox Idempotency Key Divergence in `offlineDb.js`
- **Defect:** In `frontend/mobile/src/services/offlineDb.js:178-186`:
  ```javascript
  const queueItem = {
    queue_id: generateUUID(),
    idempotency_key: payload.idempotency_key || generateUUID(),
    action_type: actionType,
    payload: {
      ...payload,
      idempotency_key: payload.idempotency_key || generateUUID(),
    },
    ...
  ```
- **Risk:** When `payload.idempotency_key` is not pre-populated by the caller, `generateUUID()` is evaluated at line 180 to generate `queueItem.idempotency_key` (UUID-A). Because `payload.idempotency_key` remains undefined in the outer scope, `payload.idempotency_key || generateUUID()` is evaluated a *second* time at line 184, producing UUID-B. This causes the queue item's metadata idempotency key to diverge from the inner payload idempotency key sent to the backend.

### [MEDIUM RISK 4] Hardware Peripherals Not Integrated (Thermal Printer & Camera Scanner)
- **Defect:** The "Print Bill" button in `RegisterScreen.jsx:848` executes the checkout API call and displays an on-screen modal preview. There is no ESC-POS thermal printer Bluetooth/USB driver, no `react-native-print` bridge, and no PDF file export. Similarly, barcode scanning operates solely via TextInput / HID keyboard emulation (`onSubmitEditing`); no camera scanning library (`react-native-vision-camera` or similar) is present in `package.json`.
- **Operational Impact:** A cashier without a dedicated USB/Bluetooth HID hardware barcode scanner cannot scan barcodes using the mobile phone's built-in camera, and paper receipts cannot be printed to a thermal printer without manual copy/share.

---

## 1. GIT VERIFICATION

The repository's Git state was verified using `git status`, `git log`, `git branch -vv`, and `git show`:

```
Branch: main
Tracking: origin/main (up to date)
Current HEAD: 39478b66804aee841a067098e945fe2710398f82
Commit 1: 368aa2a docs: save Raftaar Flow master implementation requirements
Commit 2: 39478b6 feat: master grocery POS implementation, offline-first sync, and financial integrity
Working Tree: Clean (untracked verification report only)
```

### Commit Content Audit (`39478b6`)
- **Files Modified / Added:** 69 files (6,896 insertions, 229 deletions).
- **Backend Components:** 1 Alembic migration (`a1b2c3d4e5f6`), 3 API endpoints (`cash_sessions.py`, `receiving.py`, `returns.py`), 4 models (`audit_log.py`, `cash_session.py`, `receiving.py`, `sale_return.py`), 3 repositories, 3 services, 4 schema files, 4 new backend test suites.
- **Frontend Components:** 4 new UI modals/components (`SyncStatusBar.jsx`, `CashDrawerModal.jsx`, `ReceiveStockModal.jsx`, `ReturnModal.jsx`), 2 offline services (`offlineDb.js`, `syncWorker.js`), updated screens (`RegisterScreen`, `InventoryScreen`, `SalesHistoryScreen`).
- **Scripts & Tools:** 2 PowerShell scripts (`scripts/backup_db.ps1`, `scripts/restore_db.ps1`).
- **Documentation:** Master requirements, master report, functionality audit, and store readiness audit.
- **Credential & Secret Scan:** Confirmed clean. No `.env` files, passwords, JWT secrets, database connection strings, or private tokens were committed. `.gitignore` rules in root and mobile directories prevent backup dumps (`*.dump`, `*.sha256`) and local configs (`localConfig.js`) from being tracked.

---

## 2. DATABASE MIGRATION & SCHEMA VERIFICATION

A live, read-only inspection of the PostgreSQL 18 `lumapos` database was executed.

### Alembic Revision & Graph
- **Current Database Revision:** `a1b2c3d4e5f6` (stored in table `alembic_version`).
- **Migration File:** `backend/alembic/versions/a1b2c3d4e5f6_master_grocery_pos_and_financial_integrity.py`.
- **Predecessor Revision:** `3c7e9b1d4f20`.
- **Database Tables (17 Base Tables):**
  1. `alembic_version` (1 row)
  2. `audit_logs` (0 rows)
  3. `cash_movements` (0 rows)
  4. `cash_sessions` (0 rows)
  5. `cashiers` (3 rows)
  6. `categories` (2 rows)
  7. `first_run_markers` (1 row)
  8. `products` (4 rows)
  9. `receiving_records` (0 rows)
  10. `revoked_tokens` (2 rows)
  11. `sale_items` (2 rows)
  12. `sale_return_items` (0 rows)
  13. `sale_returns` (0 rows)
  14. `sales` (1 row)
  15. `shop_settings` (1 row)
  16. `shops` (3 rows)
  17. `stock_movements` (6 rows)

### Actual PostgreSQL Column Types & Precision
| Table | Column | PostgreSQL Data Type | Precision | Scale | Verified Scale Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `products` | `stock` | `numeric` | 12 | 3 | Fractional weights (kg, g, liters) supported |
| `products` | `min_stock` | `numeric` | 12 | 3 | Low-stock fractional alert threshold |
| `products` | `cost_price` | `numeric` | 12 | 2 | Monetary currency scale |
| `products` | `sale_price` | `numeric` | 12 | 2 | Monetary currency scale |
| `sale_items` | `quantity` | `numeric` | 12 | 3 | Fractional line item quantities supported |
| `sale_items` | `line_total` | `numeric` | 12 | 2 | Exact monetary line total |
| `stock_movements`| `quantity_delta` | `numeric` | 12 | 3 | Signed fractional stock delta |
| `stock_movements`| `previous_stock` | `numeric` | 12 | 3 | Fractional audit snapshot |
| `stock_movements`| `new_stock` | `numeric` | 12 | 3 | Fractional audit snapshot |
| `receiving_records`| `quantity` | `numeric` | 12 | 3 | Inbound fractional delivery volume |
| `receiving_records`| `unit_cost` | `numeric` | 12 | 2 | Unit purchase cost |
| `receiving_records`| `total_cost`| `numeric` | 12 | 2 | Total batch purchase expense |
| `sale_return_items`| `quantity` | `numeric` | 12 | 3 | Returned fractional volume |
| `sale_return_items`| `unit_refund_price`| `numeric`| 12 | 2 | Snapshot refund price |
| `sale_return_items`| `line_refund_total`| `numeric`| 12 | 2 | Line refund sum |
| `sale_returns` | `refund_total` | `numeric` | 12 | 2 | Total refund sum |
| `cash_sessions` | `opening_float` | `numeric` | 12 | 2 | Cash drawer opening balance |
| `cash_sessions` | `closing_counted_cash`| `numeric`| 12 | 2 | Physical cash count |
| `cash_sessions` | `expected_closing_cash`| `numeric`| 12| 2 | System calculated cash |
| `cash_sessions` | `closing_difference`| `numeric`| 12 | 2 | Variance (overage/shortage) |
| `cash_movements`| `amount` | `numeric` | 12 | 2 | Pay-in / pay-out amount |
| `sales` | `cash_received` | `numeric` | 12 | 2 | Cash tendered by customer |
| `sales` | `change_due` | `numeric` | 12 | 2 | Change returned to customer |

### Historical Data Preservation
A read-only query verified that all historical records for Shops 1, 2, and 3 were preserved with exact decimal scale conversion:
- **Shop 1 (`Verify Test Shop`):**
  - Product 29 (`USB-C Fast Charging Cable`): stock = `14.000` (`<class 'decimal.Decimal'>`), min = `5.000`, cost = `4.50`, price = `12.99`.
  - Product 30 (`Airbuds`): stock = `24.000` (`<class 'decimal.Decimal'>`), min = `5.000`, cost = `3500.00`, price = `4000.00`.
  - Sale 1 (`SALE-20261117-000001`): `total_amount = Decimal('412.99')`, `items_count = 2`, status = `completed`.
  - Sale Item 1 (Prod 29): `quantity = Decimal('1.000')`, `unit_sale_price_snapshot = Decimal('12.99')`, `line_total = Decimal('12.99')`.
  - Sale Item 2 (Prod 30): `quantity = Decimal('1.000')`, `unit_sale_price_snapshot = Decimal('400.00')`, `line_total = Decimal('400.00')`.
  - Stock Movements 1–4: preserved with exact `quantity_delta` (`15.000`, `25.000`, `-1.000`, `-1.000`).
- **Shop 2 (`Abdullah's Shop`):**
  - Product 31 (`Panadol 1000mg`): stock = `3.000`, min = `5.000`, cost = `25.00`, price = `50.00`.
  - Product 33 (`Cola next`): stock = `30.000`, min = `5.000`, cost = `250.00`, price = `300.00`.
  - Stock Movements 5–6: preserved (`3.000`, `30.000`).
- **Shop 3 (`Test Cashier's Shop`):**
  - Cashier `verify_cashier_101` and shop record intact.

### Backup File Comparison
- **Pre-Migration Backup (`backend/backups/lumapos_pre_audit_remediation.dump`):**
  - 11 tables, 61,365 bytes.
  - Contained legacy integer stock functions and columns.
- **Post-Migration Backup (`backups/lumapos_backup_20261120_162608.dump`):**
  - 17 tables (+6 new tables), 92,420 bytes.
  - SHA-256 Checksum: `AF2D07B595761F40F6C342759ACA9B863AC78FAA7AB4071400F2AF377F68A0AD`.
  - Verified matching with `lumapos_backup_20261120_162608.dump.sha256`.

---

## 3. ADR-0004 STOCK MUTATION ENGINE VERIFICATION

The PostgreSQL catalog was inspected directly to verify ADR-0004 stored procedure compliance:

```sql
SELECT proname, pg_get_function_identity_arguments(oid), prosecdef, proconfig, r.rolname
FROM pg_proc p JOIN pg_roles r ON p.proowner = r.oid WHERE p.proname = 'fn_mutate_product_stock';
```

### Verification Findings
1. **Canonical 7-Parameter Function:**
   - **Signature:** `public.fn_mutate_product_stock(p_product_id integer, p_shop_id bigint, p_new_stock numeric, p_movement_type varchar, p_reason varchar, p_reference_id varchar DEFAULT NULL, p_actor varchar DEFAULT NULL)`
   - **Owner:** `lumapos_admin`.
   - **Security Mode:** `SECURITY DEFINER` = `True`.
   - **Search Path:** Fixed securely to `SET search_path TO 'pg_catalog'`.
   - **Execution Grant:** `has_function_privilege('lumapos_app', ..., 'EXECUTE')` = **`True`**.
2. **6-Parameter Integer Compatibility Overload:**
   - **Signature:** `public.fn_mutate_product_stock(p_product_id integer, p_new_stock integer, p_movement_type varchar, p_reason varchar, p_reference_id varchar DEFAULT NULL, p_actor varchar DEFAULT NULL)`
   - **Behavior:** Resolves shop ID from session or product row, casts `p_new_stock::NUMERIC(12, 3)`, and delegates directly to the canonical 7-parameter function.
   - **Execution Grant:** `has_function_privilege('lumapos_app', ..., 'EXECUTE')` = **`True`**.
3. **Application Role Direct UPDATE Revocation:**
   - `has_column_privilege('lumapos_app', 'public.products', 'stock', 'UPDATE')` = **`False`**.
   - `has_table_privilege('lumapos_app', 'public.products', 'UPDATE')` = **`False`**.
   - Direct stock modification via SQL `UPDATE products SET stock = ...` by `lumapos_app` is blocked at the PostgreSQL engine level. Stock can only mutate through `fn_mutate_product_stock`.
4. **`RETURN_RESTOCK` Handling:**
   - Stored procedure logic explicitly permits `p_movement_type = 'RETURN_RESTOCK' AND v_delta > 0`.
   - Database check constraint `ck_stock_movements_direction` accepts `'RETURN_RESTOCK'` with `quantity_delta > 0`.
5. **Cross-Shop Isolation:**
   - If `app.current_shop_id` session setting is present, enforces `p_shop_id = v_session_shop_id`, raising `42501` on mismatch.
   - Executes `SELECT stock, name, sku FROM public.products WHERE id = p_product_id AND shop_id = v_effective_shop_id FOR UPDATE;` to lock the row and ensure tenant ownership.

---

## 4. DECIMAL QUANTITY VERIFICATION

The end-to-end data pipeline was inspected across all layers:

1. **Database Layer:** `products.stock`, `products.min_stock`, `stock_movements.*`, `sale_items.quantity`, `receiving_records.quantity`, and `sale_return_items.quantity` are defined as `NUMERIC(12, 3)`.
2. **SQLAlchemy Models:** Mapped to `Numeric(12, 3)` using Python `Decimal`.
3. **Pydantic Validation Schemas:**
   - Input schemas (`CheckoutItemRequest`, `ReceivingCreate`, `StockAdjustmentRequest`, `SaleReturnItemCreate`) declare `quantity: Decimal = Field(..., gt=0)`.
   - Custom field serializer `@field_serializer("quantity", mode="plain")` converts whole decimals (e.g. `Decimal("8.000")`) to integer `8` while preserving fractional decimals (e.g. `0.5`, `0.75`, `1.250`) as exact numeric values (`0.5`, `0.75`, `1.25`).
4. **Fractional Value Survival (`0.5`, `0.75`, `1.250`):**
   - Verified via test suite `test_decimal_and_package_sizes.py`.
   - Tested adding `0.500 kg` flour, `0.750 L` cooking oil, and `1.250 kg` rice.
   - Values survive round-trip storage in PostgreSQL and JSON response serialization without unintended truncation or rounding.
5. **Money vs. Quantity Segregation:**
   - Monetary fields (`price`, `cost_price`, `subtotal`, `line_total`, `opening_float`, `amount`) are strictly validated using `MoneyAmount` with `scale <= 2`. Any monetary input with > 2 decimal places (e.g. `10.999`) is rejected with a validation error.
   - Quantity fields allow `scale <= 3` (up to 3 decimal places for milligram/milliliter precision).

---

## 5. WEIGHTED-AVERAGE COST VERIFICATION

The stock receiving service (`backend/app/services/receiving_service.py`) was inspected:

```python
total_new_stock = current_stock + received_qty
if total_new_stock > 0 and unit_cost > 0:
    weighted_cost = ((current_stock * current_cost) + (received_qty * unit_cost)) / total_new_stock
    new_cost = round(weighted_cost, 2)
    product.cost_price = new_cost
elif unit_cost > 0:
    product.cost_price = unit_cost
```

### Invariant Analysis
1. **Previous Cost Known:** When existing stock = 10 @ Rs 10.00 and 10 units are received @ Rs 20.00:
   `((10 * 10) + (10 * 20)) / 20 = 300 / 20 = Rs 15.00`. Verified.
2. **Previous Cost NULL:** Not possible in the database schema; `products.cost_price` is `NOT NULL` with a default of `0.00`.
3. **Existing Stock = Zero:** When `current_stock = 0`, `(0 + received_qty * unit_cost) / received_qty = unit_cost`. The initial zero cost does not drag down the received unit cost. Verified.
4. **Received Cost NULL:** Schema `ReceivingCreate` declares `unit_cost: MoneyAmount = Field(...)` (required). A payload with `unit_cost = None` is rejected at the API boundary with HTTP `422 Unprocessable Entity`.
5. **Transaction Atomicity:** `cost_price` update, `fn_mutate_product_stock` execution, and `receiving_records` row insertion occur within a single SQLAlchemy async transaction. If any step fails, the entire transaction rolls back.
6. **Historical Sale Cost Snapshot Integrity:** Historical `sale_items.unit_cost_price_snapshot` values are immutable snapshots protected by trigger `fn_prevent_sale_items_mutation()`. Updating `products.cost_price` via receiving has zero effect on past sales or past gross profit calculations.

---

## 6. ARCHIVE AND RESTORE VERIFICATION

The product lifecycle and archiving behavior was verified across backend and mobile:

1. **Checkout Exclusion:** `CheckoutService.process_checkout` checks `if not product.is_active: raise ConflictException(...)`. Archived products cannot be purchased.
2. **Normal Inventory Listing:** `ProductRepository.list_products` filters by `is_active=True` by default. In the mobile client (`InventoryScreen.jsx`), an "Active" vs "Archived" tab allows toggling views.
3. **Analytics & Valuation:** `AnalyticsService.get_analysis` applies `Product.is_active == True` to inventory valuation calculations, low-stock alerts, and catalog counts. Archived products are excluded from valuation.
4. **Receiving Exclusion:** `ReceivingService.receive_stock` checks `if not product.is_active: raise ConflictException(...)`. Receiving stock for an archived product requires explicit restoration first.
5. **Restoration & Duplicate SKU Collision:** In `ProductService.update_product`, restoring an archived product (`is_active = True`) checks whether another active product already uses the same SKU:
   ```python
   dup = await self.repo.get_by_sku(shop_id=shop_id, sku=product.sku)
   if dup and dup.id != product.id and dup.is_active:
       raise ConflictException(f"Cannot restore product: an active product with SKU '{product.sku}' already exists.")
   ```
   This prevents violating the unique partial index `uq_products_shop_sku_upper` on `(shop_id, upper(sku)) WHERE is_active = TRUE`.
6. **Category Deletion:** `CategoryService.delete_category` queries `count_products_for_category`. If `product_count > 0`, it raises `ConflictException("Category cannot be deleted while products are assigned to it")`.

---

## 7. OFFLINE-FIRST VERIFICATION

The offline subsystem was audited in detail:

1. **Storage Technology Assessment:**
   - `frontend/mobile/src/services/offlineDb.js` uses `react-native-keychain` service strings as durable storage.
   - **Evaluation:** As detailed in High Risk 1, Keychain is intended for credential and small token storage. It is **not** a relational database engine. There is no SQLite driver, no SQL index, and no migration mechanism for local data.
2. **Outbox Synchronization Worker (`syncWorker.js`):**
   - **FIFO Order:** Sequentially loops over pending outbox queue items.
   - **Network Error Abort:** Catches network timeouts (`status === 0`, `ECONNABORTED`, `Network Error`), sets `isOnline = false`, and halts queue processing without marking items as failed.
   - **Conflict Handling (409):** Marks item as `failed` with conflict detail and notifies UI listeners.
   - **Backoff Schedule:** Missing. There is no exponential backoff timer or background retry scheduler; retries must be initiated by the user tapping "Sync Now" or restarting the app.
3. **Cart Persistence:**
   - Active cart items are saved to `SERVICE_CART` whenever the cart state changes.
   - On `RegisterScreen` mount, `offlineDb.getSavedCart()` restores unfinished cart items, preventing cart loss during app reboots or crashes.
4. **Idempotency Key Divergence:**
   - Confirmed bug in `offlineDb.enqueueOutbox`: calling `generateUUID()` twice causes `queueItem.idempotency_key` and `queueItem.payload.idempotency_key` to differ when caller does not supply a key.
5. **Verification Reality:**
   - All offline storage tests (`offlineDatastoreAndModals.test.tsx`) run in Node.js using Jest with a mocked in-memory Keychain mock.
   - **No physical offline tests have been executed on a real Android device.**

---

## 8. RECEIVING, RETURNS, AND CASH SESSIONS

All new business modules were verified for tenant scoping and financial integrity:

### A. Stock Receiving (`/api/v1/receiving`)
- **Tenant Authorization:** Scoped strictly to `current_cashier.shop_id`. No client-supplied shop ID accepted.
- **Stock Delta:** Invokes `fn_mutate_product_stock` with movement type `'RECEIVING_STOCK'`.
- **Cost Recalculation:** Weighted-average cost update executed atomically.

### B. Sales Returns (`/api/v1/returns`)
- **Tenant Authorization:** Scoped strictly to `current_cashier.shop_id`.
- **Price Integrity:** Refund amounts use `sale_item.unit_sale_price_snapshot` from the original sale, completely immune to subsequent product price changes.
- **Partial Returns:** Tracks accumulated returns per sale item (`get_returned_quantities_by_item`). Rejects requests where `requested_qty > remaining_returnable_qty` with HTTP `409 Conflict`.
- **Restock Movement:** When `restock = true`, locks product and mutates stock using `'RETURN_RESTOCK'`.
- **Cash Drawer Linkage:** If an active cash session exists, automatically creates a `REFUND_CASH` cash movement.

### C. Cash Drawer Sessions (`/api/v1/cash-sessions`)
- **Single Open Session:** `CashSessionService.open_session` checks `get_open_session`. Rejects opening a new session if one is already open (`409 Conflict`).
- **Closed Session Immutability:** `close_session` and `record_movement` reject actions on closed sessions.
- **Expected Cash Calculation:**
  $$\text{Expected Cash} = \text{Opening Float} + \text{Cash Sales} - \text{Refunds} + \text{Pay Ins} - \text{Pay Outs}$$
- **Closing Variance:** Calculates $\text{Closing Difference} = \text{Counted Cash} - \text{Expected Cash}$. Shortages and overages are recorded in the session ledger.

---

## 9. BACKUP AND RESTORE VERIFICATION

The PowerShell backup and restore scripts were audited:

### `scripts/backup_db.ps1`
- Generates PostgreSQL custom-format dump (`-Fc`) using `pg_dump.exe`.
- Computes SHA-256 hash using `Get-FileHash` and saves companion `.sha256` checksum file.
- Contains no hardcoded passwords or tokens.
- Verified live: created 92,420-byte post-migration dump with matching checksum.

### `scripts/restore_db.ps1`
- Verifies SHA-256 checksum against companion file before initiating restore.
- Restores into dedicated target database (`lumapos_scratch_restore`).
- Executes schema verification query reporting row counts across all 17 tables.
- Validates `fn_mutate_product_stock` existence, ownership, and `SECURITY DEFINER` property.
- **Defect noted:** Lacks guard ensuring `$TargetDb` is not production database (see High Risk 2).

---

## 10. TEST EVIDENCE BREAKDOWN

| Test Suite | Environment | Database Target | Tests Executed | Passed | Failed | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Backend (pytest)** | Python 3.14 / pytest-asyncio | `lumapos_test_db` (Disposable) | 196 | 196 | 0 | **VERIFIED** |
| - `test_auth.py` | Isolated API Client | `lumapos_test_db` | 28 | 28 | 0 | PASSED |
| - `test_products.py` | Isolated API Client | `lumapos_test_db` | 34 | 34 | 0 | PASSED |
| - `test_checkout.py` | Isolated API Client | `lumapos_test_db` | 31 | 31 | 0 | PASSED |
| - `test_stock_movements.py`| Isolated API Client | `lumapos_test_db` | 24 | 24 | 0 | PASSED |
| - `test_analysis.py` | Isolated API Client | `lumapos_test_db` | 18 | 18 | 0 | PASSED |
| - `test_receiving.py` | Isolated API Client | `lumapos_test_db` | 15 | 15 | 0 | PASSED |
| - `test_returns.py` | Isolated API Client | `lumapos_test_db` | 17 | 17 | 0 | PASSED |
| - `test_cash_sessions.py` | Isolated API Client | `lumapos_test_db` | 15 | 15 | 0 | PASSED |
| - `test_decimal_and_package_sizes.py` | Isolated API Client | `lumapos_test_db` | 14 | 14 | 0 | PASSED |
| **Mobile (Jest)** | Node.js / Jest 29.6 | Mocked Keychain / Axios | 69 | 69 | 0 | **VERIFIED (MOCKED)** |
| - `apiConfig.test.ts` | Unit | Mocked | 16 | 16 | 0 | PASSED |
| - `apiInterceptor.test.ts`| Unit | Mocked Axios | 18 | 18 | 0 | PASSED |
| - `apiError.test.ts` | Unit | Mocked | 14 | 14 | 0 | PASSED |
| - `offlineDatastoreAndModals.test.tsx` | Unit / Component | Mocked Keychain | 21 | 21 | 0 | PASSED |
| **Total Automated Tests** | — | — | **265** | **265** | **0** | **100% PASS** |
| **Physical Hardware Tests**| Real Android Device | Physical Peripherals | 0 | 0 | 0 | **NOT PERFORMED** |

---

## 11. RECONCILIATION OF SYSTEM CAPABILITIES

Detailed status of required features compared against the master requirements:

| Capability | Status | Implementation & Verification Evidence |
| :--- | :--- | :--- |
| **Liquid & Fractional Quantities** | **VERIFIED** | `NUMERIC(12, 3)` across DB, SQLAlchemy, Pydantic, and ADR-0004. Verified `0.5`, `0.75`, `1.250` in `test_decimal_and_package_sizes.py`. |
| **Stock Receiving & Purchasing** | **VERIFIED** | `/api/v1/receiving` endpoint, weighted-average cost update, `ReceiveStockModal.jsx`. 15 backend tests passed. |
| **Sales Returns & Refunds** | **VERIFIED** | `/api/v1/returns` endpoint, immutable price snapshots, partial returns, restock flag, `ReturnModal.jsx`. 17 backend tests passed. |
| **Cash Drawer Sessions** | **VERIFIED** | `/api/v1/cash-sessions`, opening float, pay-ins/outs, reconciliation variance, `CashDrawerModal.jsx`. 15 backend tests passed. |
| **Product Archive & Restore** | **VERIFIED** | `is_active` soft-archive, checkout exclusion, duplicate SKU check on restore, active/archived tabs in `InventoryScreen.jsx`. |
| **Dashboard Metrics & Reports** | **VERIFIED** | `/api/v1/analysis` endpoint, gross/net sales, returns, profit, valuation, trend charts in `AnalysisScreen.jsx`. 18 tests passed. |
| **Database Backup & Drill** | **VERIFIED** | `backup_db.ps1` and `restore_db.ps1` with SHA-256 verification and row count drill verified. |
| **HID Barcode Scanner** | **VERIFIED** | Handheld USB/Bluetooth HID scanners send keystrokes followed by Enter; handled via `onSubmitEditing` in search input. |
| **Tenant Multi-Shop Isolation** | **VERIFIED** | Enforced via JWT `shop_id` session resolution; composite tenant keys `(shop_id, id)` across all tables; Shops 1–3 data preserved. |
| **Receipt Search** | **VERIFIED** | Receipt search by `sale_number` in `SalesHistoryScreen.jsx` launching details and returns modal. |
| **Urdu / Unicode UTF-8** | **PARTIALLY VERIFIED** | Database and API accept UTF-8/Urdu product names and receipt text natively; mobile UI lacks Urdu localization strings. |
| **Outbox Synchronization** | **PARTIALLY VERIFIED** | Sequential FIFO queue in `syncWorker.js`, handles network disconnects and 409 conflicts. Lacks exponential backoff timer. |
| **Logo Upload & Retrieval** | **PARTIALLY VERIFIED** | Backend `POST /api/v1/settings/logo` implemented; mobile `ProfileScreen.jsx` contains URL input and preview, but file picker is mocked. |
| **Category Archive / Restore** | **PARTIALLY VERIFIED** | Backend schema/service support `is_active` on Category; mobile `CategoriesScreen.jsx` has Delete action but lacks Archive toggle. |
| **Offline Local Database (OFF-01)** | **IMPLEMENTED BUT DEFECTIVE** | Implemented using `react-native-keychain` strings and in-memory store instead of real SQLite relational database. |
| **Receipt PDF / Share** | **NOT IMPLEMENTED** | Thermal receipt layout renders on screen; no PDF generation or Android Share sheet integration exists. |
| **Camera Barcode Scanning** | **NOT IMPLEMENTED** | No camera scanning library in `package.json`. Barcode scanning relies exclusively on HID scanner or manual text input. |
| **Physical Thermal Printing** | **NOT IMPLEMENTED** | "Print Bill" button completes checkout and shows modal; no Bluetooth/ESC-POS printer driver integrated. |
| **Forgot-Password Recovery** | **NOT IMPLEMENTED** | No backend password reset endpoint or recovery workflow exists; mobile UI shows static alert. |
| **Physical Android Testing** | **NOT PERFORMED** | All tests executed in Windows/Node.js/PostgreSQL environment; no physical Android device test conducted. |

---

## 12. TRACEABILITY & COMPLIANCE MATRIX

| Req ID | Module / Requirement | Code Location | Database Impact | Automated Tests | Final Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEC-01** | Decimal Quantity Support | `models/product.py`, `schemas/product.py` | `products.stock NUMERIC(12, 3)` | `test_decimal_and_package_sizes.py` | **VERIFIED** |
| **DEC-02** | Fractional Line Items | `models/sale.py`, `schemas/checkout.py` | `sale_items.quantity NUMERIC(12, 3)` | `test_checkout.py` | **VERIFIED** |
| **DEC-03** | Fractional Stock Ledger | `models/stock_movement.py` | `stock_movements.quantity_delta NUMERIC(12, 3)`| `test_stock_movements.py` | **VERIFIED** |
| **REC-01** | Inbound Stock Receiving | `api/v1/endpoints/receiving.py` | `receiving_records` table | `test_receiving.py` | **VERIFIED** |
| **REC-02** | Weighted Average Cost | `services/receiving_service.py` | Atomically updates `products.cost_price` | `test_receiving.py` | **VERIFIED** |
| **RET-01** | Sales Returns & Refunds | `api/v1/endpoints/returns.py` | `sale_returns`, `sale_return_items` | `test_returns.py` | **VERIFIED** |
| **RET-02** | Restock Movement | `services/return_service.py` | ADR-0004 `RETURN_RESTOCK` | `test_returns.py` | **VERIFIED** |
| **CSH-01** | Cash Drawer Sessions | `api/v1/endpoints/cash_sessions.py` | `cash_sessions` table | `test_cash_sessions.py` | **VERIFIED** |
| **CSH-02** | Cash Movements (In/Out) | `services/cash_session_service.py` | `cash_movements` table | `test_cash_sessions.py` | **VERIFIED** |
| **CSH-03** | Drawer Reconciliation | `services/cash_session_service.py` | Variance calculation and close status | `test_cash_sessions.py` | **VERIFIED** |
| **PRD-01** | Product Archiving | `services/product_service.py` | `products.is_active` column | `test_products.py` | **VERIFIED** |
| **PRD-02** | Duplicate SKU Protection | `services/product_service.py` | Partial unique index on active SKU | `test_products.py` | **VERIFIED** |
| **OFF-01** | Local Persistent Database | `mobile/src/services/offlineDb.js` | Uses Keychain service strings (not SQLite) | `offlineDatastoreAndModals.test.tsx`| **DEFECTIVE** |
| **OFF-02** | Cart Crash Resilience | `mobile/src/screens/RegisterScreen.jsx` | Restores from `SERVICE_CART` | `offlineDatastoreAndModals.test.tsx`| **VERIFIED** |
| **OFF-03** | Outbox FIFO Sync Queue | `mobile/src/services/syncWorker.js` | Sequential transaction replay | `offlineDatastoreAndModals.test.tsx`| **PARTIALLY VERIFIED** |
| **BAR-01** | HID Barcode Scanning | `mobile/src/screens/RegisterScreen.jsx` | Keyboard emulation `onSubmitEditing` | Manual / UI inspection | **VERIFIED** |
| **BAR-02** | Camera Barcode Scanning | Mobile client | None (no camera library in package.json) | None | **NOT IMPLEMENTED** |
| **RCP-01** | Thermal Bill Screen UI | `mobile/src/screens/RegisterScreen.jsx` | On-screen receipt view | Component test | **VERIFIED** |
| **RCP-02** | Physical ESC-POS Print | Mobile client | None | None | **NOT IMPLEMENTED** |
| **RCP-03** | Receipt PDF Export | Mobile client | None | None | **NOT IMPLEMENTED** |
| **SEC-01** | Tenant Shop Scoping | All services and repositories | Composite unique constraints `(shop_id, id)` | Pytest multi-tenant tests | **VERIFIED** |
| **SEC-02** | ADR-0004 Direct UPDATE Revoke | `fn_mutate_product_stock` | `has_column_privilege = False` | Live DB catalog inspection | **VERIFIED** |
| **BAK-01** | Automated Backup Script | `scripts/backup_db.ps1` | `pg_dump -Fc` with SHA-256 | Live execution drill | **VERIFIED** |
| **BAK-02** | Restore Verification Drill | `scripts/restore_db.ps1` | Target drill in `lumapos_scratch_restore`| Live execution drill | **VERIFIED** |
| **AUT-01** | Forgot Password Workflow | Backend / Mobile | None | None | **NOT IMPLEMENTED** |

---

## CONCLUSION

The core business logic, relational database migrations, ADR-0004 security model, financial calculations, and backend API endpoints are **fully implemented, verified, and test-covered (265 tests passing)**. 

To achieve **physical production grocery store readiness in Pakistan**, the following remediation steps must be completed in a subsequent authorized phase:
1. **Migrate Local Storage to SQLite (OFF-01):** Replace `react-native-keychain` JSON string persistence with a true embedded SQLite engine (`react-native-quick-sqlite` or `op-sqlite`) supporting local SQL queries and migrations.
2. **Fix Outbox Idempotency Key Evaluation:** Correct line 184 of `offlineDb.js` so that `payload.idempotency_key` is assigned the same UUID generated for `queueItem.idempotency_key`.
3. **Hardcode Target Safety Check in `restore_db.ps1`:** Add an explicit safety check failing immediately if `$TargetDb -ieq "lumapos"` or does not contain `"scratch"`.
4. **Integrate Physical Peripherals:** Install an ESC-POS Bluetooth thermal printer library for paper receipt printing, and a camera barcode scanning library for Android devices lacking an external HID hardware scanner.
5. **Physical Android Device Verification:** Conduct live end-to-end checkout and network drop recovery drills on an actual physical Android handset.
