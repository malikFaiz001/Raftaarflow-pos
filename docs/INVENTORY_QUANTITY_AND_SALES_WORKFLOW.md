# Raftar Flow POS — Inventory Quantity, Checkout & Sales Workflow Report

**Document Date:** 24 November 2026  
**Project:** Raftar Flow POS (`com.lumapos`)  
**Backend:** FastAPI & PostgreSQL  
**Mobile:** React Native (Android)  

---

## 1. Existing Implementation Discovered

Before implementing the requested features, the existing codebase was inspected:

- **Add Inventory & Product Models:**
  - `backend/app/models/product.py` and PostgreSQL `products` table had `pack_quantity NUMERIC(12, 3)` with check constraint `pack_quantity IS NULL OR pack_quantity > 0`, but lacked a dedicated column for product content measurement unit.
  - Selling units (`unit`: e.g. Bottle, Pack, Bag, Carton) were used for stock accounting, while content capacity was not explicitly decoupled.
- **Checkout & Sale Creation:**
  - `backend/app/services/checkout_service.py` executes atomic checkouts using UUIDv4 idempotency hashing (`idempotency_key`), server-side price validation, and stock movement deductions via ADR-0004.
  - Non-truncating monotonic receipt numbers (`SALE-YYYYMMDD-XXXXXX`) are generated using PostgreSQL sequence `sale_number_seq`.
  - In `frontend/mobile/src/screens/RegisterScreen.jsx`, checkout modal previously featured "Save Sale" and "Print Bill", but lacked the unified vertical hierarchy and exact "Done Sale" styling and accessibility identifiers.
- **Sales History & Receipt Retrieval:**
  - `backend/app/api/v1/endpoints/checkout.py` (`GET /sales`) supports filtering by `sale_number` using SQL `ilike("%<number>%")`.
  - In `frontend/mobile/src/screens/SalesHistoryScreen.jsx`, search placeholder was generic (`Search receipt # (e.g. SALE-20261120-001)`), did not support offline outbox lookup, and the detail modal lacked a "Print Bill" reprint action.
  - `frontend/mobile/src/services/receiptService.js` was reading in-memory cart fields (`it.finalPrice`, `it.qty`), which caused historical sales from `SaleDetailResponse` (which use `it.unit_sale_price_snapshot`, `it.quantity`, `it.line_total`) to render with 0 pricing during reprinting.

---

## 2. Files Changed & Created

### Backend
1. **`backend/alembic/versions/g7a8b9c0d1e2_add_content_unit_to_products.py`** *(New)*
   - Adds nullable column `content_unit VARCHAR(50)` to `products` table; grants UPDATE to `lumapos_app`.
2. **`backend/app/models/product.py`** *(Modified)*
   - Added `content_unit: Mapped[Optional[str]]`; mapped `content_quantity` property alias to existing `pack_quantity`.
3. **`backend/app/schemas/product.py`** *(Modified)*
   - Added `SUPPORTED_CONTENT_UNITS` mapping, validators, and serialization for `content_quantity` and `content_unit`.
4. **`backend/app/services/product_service.py`** *(Modified)*
   - Persists `pack_quantity` and `content_unit` across product creation, updates, and variant additions.
5. **`backend/app/schemas/checkout.py`** *(Modified)*
   - Added `shop_name: Optional[str] = None` to `SaleDetailResponse`.
6. **`backend/app/repositories/sale_repo.py`** *(Modified)*
   - Eager-loads `selectinload(Sale.shop)` in `get_by_id`.
7. **`backend/app/services/checkout_service.py`** *(Modified)*
   - Injects `sale.shop.name` into `SaleDetailResponse` during `get_sale`.
8. **`backend/tests/test_quantity_per_unit.py`** *(New)*
   - Integration tests covering simple products, variants, unit validation, legacy compatibility, and stock ledger integrity.

### Mobile Frontend
1. **`frontend/mobile/src/utils/productMeasurement.js`** *(New)*
   - Unit symbols, formatting helpers (`formatSellingUnitWithContent`), and canonical list of supported content units.
2. **`frontend/mobile/src/services/offlineDb.js`** *(Modified)*
   - Upgraded local catalog schema to store and index `content_quantity` and `content_unit`.
3. **`frontend/mobile/src/services/receiptService.js`** *(Modified)*
   - Added support for historical snapshot attributes (`unit_sale_price_snapshot`, `variant_name_snapshot`, `line_total`, and `sale.shop_name`).
4. **`frontend/mobile/src/components/states/NoResultsState.jsx`** *(Modified)*
   - Added customizable `title` prop (renders "No sale found" when searching).
5. **`frontend/mobile/src/screens/InventoryScreen.jsx`** *(Modified)*
   - Added "Quantity per Unit" section with live equation preview card (`1 Bottle = 1 Litre`) and description: *"Contents of one bottle, pack, box, bag, etc. How much content does one selling unit contain?"*.
   - Added measurement inputs to variant management rows and updated product list display tags.
6. **`frontend/mobile/src/screens/RegisterScreen.jsx`** *(Modified)*
   - Updated checkout confirmation modal to **"Confirm Your Sale"** with clean vertical layout:
     - **[ Done Sale ]** (Secondary neutral button, testID `checkout-done-sale-btn`).
     - **[ Print Bill ]** (Primary Emerald `#10A37F` button, testID `checkout-print-bill-btn`).
   - Unified checkout submission workflow: `Done Sale` saves without printing; `Print Bill` saves then prints with PDF fallback; both disabled while submitting to eliminate duplicate submissions.
7. **`frontend/mobile/src/screens/SalesHistoryScreen.jsx`** *(Modified)*
   - Search input placeholder updated to `Search by bill number...` with auto-trim and clear button.
   - Offline checkouts in outbox merged into sales list so newly completed offline sales appear immediately.
   - Detail modal upgraded with shop information, itemized snapshot prices, cash received, and change due.
   - Added **[ Print Bill ]** reprint action (testID `reprint-bill-btn`) which generates the receipt without modifying the sale or re-deducting stock.
8. **`frontend/mobile/android/app/build.gradle`** *(Modified)*
   - Incremented `versionCode` to 4 and `versionName` to "0.2.2".
9. **`frontend/mobile/__tests__/salesWorkflowAndReprint.test.tsx`** *(New)*
   - Automated tests for Done Sale, Print Bill, receipt generation, bill number search, tenant isolation, and reprint non-mutation.

---

## 3. Database Changes & Migration Details

- **Column Added:** `content_unit VARCHAR(50) NULL` on table `products`.
- **Column Reused:** `pack_quantity NUMERIC(12, 3)` was reused for `content_quantity` to avoid schema duplication.
- **Migration File:** `backend/alembic/versions/g7a8b9c0d1e2_add_content_unit_to_products.py`
- **Revises (down_revision):** `a7b8c9d0e1f2` (`cash_movements_idempotency`).
- **Permissions:** Grants `UPDATE (content_unit)` to `lumapos_app`.
- **Backward Compatibility:** All existing records retain `NULL` for `content_unit`, allowing legacy products to display seamlessly using selling units alone.

---

## 4. Quantity per Unit Implementation

- **Label:** `Quantity per Unit`
- **Helper Description:** `Contents of one bottle, pack, box, bag, etc. How much content does one selling unit contain?`
- **Supported Units:** Litre (`L`), Millilitre (`ml`), Kilogram (`kg`), Gram (`g`), Metre (`m`), Centimetre (`cm`), Piece (`pcs`).
- **Equation Preview Card:** Dynamically displays in the UI:
  `📦 1 Bottle = 1 Litre`
- **Selling Unit vs Content Distinction:** Selling unit (e.g. `Bottle`, `Pack`, `Bag`) remains the unit of stock counting and cart decrement. Content measurement describes the contents of that selling unit.

---

## 5. Simple vs Variant Product Behavior

### Simple Products (No Variants)
- A product like **Olper's Milk** is created with:
  - Selling unit: `Bottle`
  - Quantity per Unit: `1`
  - Measurement Unit: `Litre`
  - Cost: PKR 220, Sale: PKR 250, Opening stock: 30 bottles.
- Result: Saved directly without creating child variants. Displays as `Bottle (1 L)` across Inventory, Register cart lines, and receipts. Stock decrements count whole bottles (30 &rarr; 29).

### Products with Variants
- A product like **Coca-Cola** can configure independent measurements per variant:
  - Variant 1 (Small): `250 ml Bottle`
  - Variant 2 (Medium): `500 ml Bottle`
  - Variant 3 (Large): `1.5 L Bottle`
- Each variant retains its own SKU, prices, stock balance, content quantity, and content measurement unit without cross-contamination.

---

## 6. Done Sale & Print Bill Behavior

Both checkout buttons share the identical underlying atomic `submitSale` function:

| Attribute | Done Sale | Print Bill |
|---|---|---|
| **Save Sale** | Yes (Atomically via `/checkout` or local outbox) | Yes (Atomically via `/checkout` or local outbox) |
| **Bill Number** | Yes (`SALE-YYYYMMDD-XXXXXX` or `OFFLINE-...`) | Yes (`SALE-YYYYMMDD-XXXXXX` or `OFFLINE-...`) |
| **Deduct Stock** | Yes (Exactly once on completion) | Yes (Exactly once on completion) |
| **Clear Cart** | Yes (Only upon confirmed persistence) | Yes (Only upon confirmed persistence) |
| **Show in Sales Tab**| Yes | Yes |
| **Automatic Printing**| **No** (Zero printer/dialog activation) | **Yes** (Thermal printer via `FileSaver`) |
| **PDF Fallback** | No | Yes (Native Share / PDF preview fallback) |
| **Printer Error Handling** | N/A | Sale preserved; informative notice shown |
| **Reprintable Later** | Yes (From Sales tab) | Yes (From Sales tab) |

---

## 7. Duplicate Submission & Idempotency Protection

1. **Client-side Interlocks:**
   - Both buttons (`Done Sale` and `Print Bill`) are immediately disabled when `isSubmitting === true`.
   - Active spinner displays on the specifically pressed button (`checkoutAction === 'save' | 'print'`).
   - Cart modifications invalidate the lazy idempotency key.
2. **Server-side Deterministic Idempotency:**
   - UUIDv4 idempotency key hashed alongside canonicalized cart lines.
   - Retried submissions return the original sale record without re-deducting stock or duplicating transactions.

---

## 8. Offline Sale & Sync Behavior

- If network connectivity is unavailable, `submitSale` catches connection failures (`status === 0` / timeout) and enqueues the payload into `offlineDb.enqueueOutbox('CHECKOUT', payload)`.
- Generates local bill number: `OFFLINE-<UUID-PREFIX>`.
- The sale is instantly visible in the Sales tab with badge `QUEUED_OFFLINE`.
- When connectivity resumes, `syncWorker` uploads the queued transactions using their idempotency keys, avoiding duplicate records.

---

## 9. Sales Tab Bill Number Search

- **Search Input:** Placed near top of screen with placeholder `Search by bill number...`.
- **Search Execution:** Trims leading/trailing whitespace, searches backend database via `sale_number` query, and filters local offline outbox records.
- **Empty State:** If no matching records exist, displays `<NoResultsState title="No sale found" ... />`.
- **Tenant Isolation:** Scoped strictly by `shop_id` in database query and storage namespace, preventing cross-tenant data exposure.

---

## 10. Historical Bill Details & Reprinting

- Tapping a sale card opens the Bill Details modal:
  - Displays original bill number, date/time, shop name, cashier, payment method, and itemized lines with snapshots.
  - Snapshot prices (`unit_sale_price_snapshot`) ensure editing future catalog prices never alters historical receipts.
  - Summary section shows Total Paid, Cash Tendered, and Change Returned.
- **Reprint Bill Action:**
  - Tapping **[ Print Bill ]** retrieves the sale's historical lines and launches thermal printing / PDF fallback.
  - **No stock deduction, no new sale creation, no sequence increment, and no financial modification.**

---

## 11. Verification & Test Results

### Backend Automated Test Suites
```bash
pytest backend/tests/test_products.py backend/tests/test_checkout.py backend/tests/test_quantity_per_unit.py
```
- **Passed:** **24 passed, 0 failed** in 15.89s.
  - `test_products.py`: 6 passed.
  - `test_checkout.py`: 12 passed.
  - `test_quantity_per_unit.py`: 6 passed.

### Mobile Frontend Automated Test Suites
```bash
npx tsc --noEmit
npx eslint . --quiet
npx jest --maxWorkers=2
```
- **TypeScript:** **0 errors**.
- **ESLint:** **0 errors**.
- **Jest Test Suites:** **27 passed, 27 total** (187 passed, 187 total tests).
  - Includes new suite `salesWorkflowAndReprint.test.tsx` (7 passed) and `quantityPerUnit.test.tsx` (7 passed).

---

## 12. Release APK Artifacts & Verification

- **Package ID:** `com.lumapos`
- **Version Code:** `4` (incremented from 3)
- **Version Name:** `0.2.2` (incremented from 0.2.1)
- **Production API Base URL:** `https://theluma.tweenova.online`
- **Output Path:** `frontend/mobile/android/app/build/outputs/apk/release/app-release.apk`
- **Preserved Release Copy:** `frontend/mobile/releases/app-release-v4.apk`
- **File Size:** 68,103,372 bytes (~64.9 MB)
- **SHA-256 Checksum:**
  `A5516AEC2ED29010DDE0A13FF80BC83A3A46D0776FF238C57A173AB62751E4BE`
- **Signing Verification:**
  - Tool: Android SDK `apksigner verify --verbose`
  - Result: `Verifies: true`
  - Scheme: `Verified using v2 scheme (APK Signature Scheme v2): true`
  - Signer: 1 valid certificate matching `raftaarflow-upload-key.keystore`.

---

## 13. Phone Installation Status & Instructions

- **ADB Status Check:** Executed `adb devices`. No physical phone or emulator was connected over USB/ADB at the time of build.
- **In-Place Update Instruction:**
  Once the Android phone is connected with USB Debugging enabled:
  ```bash
  adb install -r "frontend/mobile/android/app/build/outputs/apk/release/app-release.apk"
  ```
  *(This will preserve all local shop data, tokens, and offline caches in-place).*

---

## 14. Itemized Status Summary

| Item | Requirement | Status |
|---|---|---|
| **PART A** | Codebase inspection & flow discovery | **COMPLETED & DOCUMENTED** |
| **PART B** | Quantity per Unit field (Simple & Variant products) | **COMPLETED & TESTED** |
| **PART C** | Checkout buttons ("Done Sale" & "Print Bill") | **COMPLETED & TESTED** |
| **PART D** | Duplicate prevention & stock deduction integrity | **COMPLETED & TESTED** |
| **PART E** | Bill number search in Sales tab (`Search by bill number...`) | **COMPLETED & TESTED** |
| **PART F** | Open and view previous bill with historical snapshots | **COMPLETED & TESTED** |
| **PART G** | Reprint bill from sales tab without stock deduction | **COMPLETED & TESTED** |
| **PART H** | Alembic migration & backend endpoints | **COMPLETED & TESTED** |
| **PART I** | Backend and mobile test suites | **COMPLETED (100% PASS)** |
| **PART J** | Build signed release APK with `versionCode 4` | **COMPLETED & VERIFIED** |
| **PART J** | In-place installation to phone via ADB | **READY (Device pending USB connection)** |
| **PART K** | Final documentation report | **COMPLETED** |
