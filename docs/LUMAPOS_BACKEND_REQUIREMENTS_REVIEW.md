# SUPERSEDED & HISTORICAL ARCHIVE — DO NOT IMPLEMENT

> [!WARNING]
> **HISTORICAL ARCHIVE & SUPERSEDED RECOMMENDATIONS:**
> This document is an early independent review dated 2026-11-15.
> Its recommendation for a "Dual-Schema Checkout with Legacy Fallback" has been **PERMANENTLY REJECTED & SUPERSEDED** by formal Owner Decision **DEC-01 (Mandatory Itemized Checkout)**.
> For authoritative requirements and implementation architecture, refer exclusively to:
> - Canonical Requirements: `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` (v2.2.3 / v2.2.4)
> - Implementation Plan: `docs/LUMAPOS_BACKEND_IMPLEMENTATION_PLAN.md` (Revision 2.0)
> - Technical Addendum: `docs/LUMAPOS_REQUIREMENTS_V2.2.4_ADDENDUM.md`
> - Owner Decision Register: `docs/LUMAPOS_OWNER_DECISION_REGISTER.md`

# LumaPOS — Independent Backend Requirements Review (Historical)

**Document Status:** SUPERSEDED & HISTORICAL ARCHIVE  
**Document:** `docs/LUMAPOS_BACKEND_REQUIREMENTS_REVIEW.md`  
**Review Target:** `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` (and workspace architectural specifications)  
**Workspace:** `E:\pos system by bitneks`  
**Mobile Client Source:** `frontend/mobile/src/` (relocated from `lumapos/src/`)  
**Mode:** INDEPENDENT READ-ONLY REVIEW & VERIFICATION  
**Date:** 2026-11-15  
**Reviewer:** Antigravity Agent (Independent Technical Auditor)

---

## 1. Overall Assessment

An independent, rigorous, read-only audit of the LumaPOS workspace and React Native source code was executed to verify the readiness, safety, and correctness of proposed backend requirements.

### Summary Verdict
**NOT READY FOR UNCONDITIONAL BACKEND AUTHORIZATION.**

While the choice of core backend technologies (**Python 3.12+**, **FastAPI 0.115+**, **SQLAlchemy 2.0+ async**, **PostgreSQL 18**, and **Alembic**) is sound and well-aligned with the reference *Dental Clinic* project (`E:\dental clinic project\backend`), there are **critical architectural mismatches** between the actual frontend implementation and standard POS backend expectations.

Most crucially:
1. **Physical Specification Missing**: Target review document `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` was **physically absent** from the workspace at the start of this review, following repository restructuring by Codex (`frontend/mobile/`, `backend/`, and reorganized `docs/`). This review evaluates the backend contract requirements implied by the client code and prior planning documents.
2. **The Checkout Payload Disconnect (CRITICAL)**: The frontend's `RegisterScreen.jsx` (line 139) and `api.js` (lines 56–59) transmit **only** aggregate totals (`{ total_amount, items_count }`) during checkout. Cart line items (product IDs, custom items, negotiated unit prices) are completely discarded at the network boundary. Any backend requirement assuming that the server can decrement inventory or record historical line-item COGS on checkout will fail against the current frontend without client-side modifications.
3. **Unconnected Subsystems (HIGH)**: Categories created in `CategoriesScreen.jsx` are never displayed in the sales register (which uses hardcoded pills `['All', 'Mobile', 'Pharmacy', 'General']` in `RegisterScreen.jsx#L13`). Furthermore, `AnalysisScreen.jsx` is 100% hardcoded mock data with its API call commented out.
4. **UI-Only Features (MEDIUM)**: Company logo upload in `ProfileScreen.jsx` is a non-functional visual placeholder lacking any `FormData` or file-picker implementation.

---

## 2. Confirmed Correct Requirements

The following requirements and API endpoints are directly corroborated by active code in `frontend/mobile/src/`:

| Endpoint / Feature | Frontend Source Evidence | Confirmed Behavior |
|---|---|---|
| `GET /products` | `src/services/api.js#L41-L44`<br>`src/screens/RegisterScreen.jsx#L68-L77`<br>`src/screens/InventoryScreen.jsx#L32-L41` | Fetches catalog products. Frontend actively consumes: `id`, `name`, `sku`, `category`, `cost_price`, `sale_price`, `stock`, and `min_stock`. |
| `POST /products` | `src/services/api.js#L45-L48`<br>`src/screens/InventoryScreen.jsx#L89-L97` | Creates inventory product. Submits JSON: `name`, `sku`, `category`, `cost_price`, `sale_price`, `stock`, `min_stock`. |
| `PUT /products/{id}/stock` | `src/services/api.js#L49-L52`<br>`src/screens/InventoryScreen.jsx#L67-L79` | Inventory stepper directly updates absolute stock level with payload `{"stock": newStock}`. Optimistic rollback on error is verified in frontend. |
| `GET /categories` | `src/services/api.js#L63-L66`<br>`src/screens/CategoriesScreen.jsx#L19-L32` | Retrieves list of category objects: `[{"id": 1, "name": "Mobile"}, ...]`. |
| `POST /categories` | `src/services/api.js#L67-L70`<br>`src/screens/CategoriesScreen.jsx#L46-L62` | Creates a new category with payload `{"name": str}`. |
| `PUT /categories/{id}` | `src/services/api.js#L71-L74`<br>`src/screens/CategoriesScreen.jsx#L46-L62` | Updates existing category name with payload `{"name": str}`. |
| `DELETE /categories/{id}` | `src/services/api.js#L75-L77`<br>`src/screens/CategoriesScreen.jsx#L64-L84` | Deletes category by ID with alert confirmation. |
| `GET /settings` | `src/services/api.js#L9`<br>`src/screens/ProfileScreen.jsx#L28-L42` | Fetches receipt settings: `shop_name`, `phone_number`, `shop_address`, `tax_info`. |
| `PUT /settings` | `src/services/api.js#L9`<br>`src/screens/ProfileScreen.jsx#L44-L54` | Updates receipt settings with payload `{"shop_name", "phone_number", "shop_address", "tax_info"}`. |
| **FastAPI Error Format** | `src/services/api.js#L17-L26` | Response interceptor specifically expects FastAPI validation schema: `error.response.data.detail` as either a string or an array of `{ loc, msg }`. |

---

## 3. Incorrect or Unsupported Requirements

The following requirements, if specified for immediate backend implementation, are **contradicted or unsupported** by actual frontend evidence:

### [FINDING-01] Requirement: Backend Automatically Deducts Stock Upon Checkout
- **Classification**: **CRITICAL**
- **Evidence**: `frontend/mobile/src/screens/RegisterScreen.jsx#L136-L145` and `src/services/api.js#L55-L60`.
- **Finding**: The frontend executes:
  ```javascript
  await checkoutService.processCheckout(totalPrice, totalItems);
  ```
  which sends:
  ```json
  { "total_amount": totalPrice, "items_count": totalItems }
  ```
- **Discrepancy**: The payload contains **no product IDs and no line quantities**. The backend has no computational basis to know which products were purchased. Specifying that the backend deducts stock on `/checkout` will fail immediately with the current frontend.

### [FINDING-02] Requirement: Backend Serves Dynamic Categories to the Register
- **Classification**: **HIGH**
- **Evidence**: `frontend/mobile/src/screens/RegisterScreen.jsx#L13`.
- **Finding**: `RegisterScreen.jsx` defines a static in-memory constant:
  ```javascript
  const CATEGORIES = ['All', 'Mobile', 'Pharmacy', 'General'];
  ```
- **Discrepancy**: Categories managed via `CategoriesScreen.jsx` (`/categories`) are ignored by the sales register. Any requirement asserting that creating a category in the backend makes it available on the register is false until `RegisterScreen.jsx` is updated.

### [FINDING-03] Requirement: Backend Serves Real-time Analysis Dashboard
- **Classification**: **HIGH**
- **Evidence**: `frontend/mobile/src/screens/AnalysisScreen.jsx#L11-L45`.
- **Finding**: All dashboard metrics (net sales, gross profit, weekly bars, category breakdown) are hardcoded in `WEEKLY_DATA` and `MOCK_ANALYSIS`. The API call `// const res = await api.get('/analysis');` is explicitly commented out at line 42.
- **Discrepancy**: The frontend does not currently query `/analysis`. Implementing `/analysis` on the backend will produce zero visible effect in the app until the frontend code is modified and uncommented.

### [FINDING-04] Requirement: Multipart/Form-Data Receipt Logo Upload
- **Classification**: **MEDIUM**
- **Evidence**: `frontend/mobile/src/screens/ProfileScreen.jsx#L156-L163`.
- **Finding**: The logo upload UI is an unhooked `TouchableOpacity` with no `onPress` callback, no native file/image picker library installed in `package.json`, and no `FormData` construction.
- **Discrepancy**: Any requirement specifying file-upload handling for company logos cannot be integrated with the current frontend without introducing new native dependencies (e.g. `react-native-image-picker`).

---

## 4. Missing Requirements

The following critical requirements are completely absent from current planning and must be addressed:

1. **[MISSING-01] Dual-Mode Checkout Contract (CRITICAL)**:
   The backend specification must explicitly define a **compatibility contract** for `/checkout`:
   - *Phase 1 (Legacy Compatibility)*: Accept `{ "total_amount": float, "items_count": int }` and store an unitemized sale record without stock deduction to keep current frontend working.
   - *Phase 2 (Itemized Target)*: Accept `{ "total_amount": float, "items_count": int, "idempotency_key": str, "items": [...] }` with full line items, custom items, and stock updates.
2. **[MISSING-02] Handling of Custom Items in Line Items (HIGH)**:
   `CustomItemModal.jsx#L13-L16` and `RegisterScreen.jsx#L123-L134` generate custom non-catalog items with synthetic IDs: `custom_${Date.now()}`. The backend schema must permit `sale_items.product_id` to be `NULL` and track `is_custom = TRUE` with `unit_cost_price = 0.00`.
3. **[MISSING-03] Agreed Price Overrides (HIGH)**:
   `EditPricesModal.jsx#L16-L21` allows the cashier to negotiate any custom `finalPrice` per item. The backend must record this agreed unit price in `sale_items.unit_sale_price` rather than re-calculating totals from `products.sale_price`.
4. **[MISSING-04] Product Soft-Deletion & Archival (HIGH)**:
   Neither `RegisterScreen` nor `InventoryScreen` implements product deletion. If product deletion is added to the backend, it must use soft deletes (`is_active = FALSE`) to prevent cascading foreign-key violations against historical `sale_items`.
5. **[MISSING-05] Idempotency Protection (HIGH)**:
   Mobile networks over Wi-Fi are prone to connection timeouts. Cashiers re-tapping the checkout button will duplicate sales and double-deduct inventory unless the backend enforces an `Idempotency-Key` or sale transaction hash.

---

## 5. Database Design Concerns

### 5.1. Foreign Key & Cascade Delete Vulnerability
- **Severity**: **CRITICAL**
- **Issue**: If `sale_items.product_id` references `products.id` with `ON DELETE CASCADE`, deleting a product from the inventory table will permanently delete all historical sale items associated with that product, corrupting past revenue and profit reports.
- **Correction**:
  - `sale_items.product_id` must be defined with `ON DELETE SET NULL`.
  - `sale_items` must store a denormalized snapshot of `item_name`, `unit_cost_price`, `unit_sale_price`, and `total_price`.
  - The `products` table must use soft deletes (`is_active BOOLEAN NOT NULL DEFAULT TRUE`).

### 5.2. Custom Item Key Incompatibility
- **Severity**: **HIGH**
- **Issue**: Frontend generates `custom_${Date.now()}` (string). If `sale_items.product_id` is typed as `INTEGER` or `BIGINT`, inserting this value will cause a database type cast exception (`invalid input syntax for type integer`).
- **Correction**:
  - Custom items must set `product_id = NULL` and set `is_custom = TRUE`.

### 5.3. Numeric Precision vs Floating-Point
- **Severity**: **HIGH**
- **Issue**: JavaScript numbers are IEEE 754 double-precision floats. If the database uses `FLOAT` or `DOUBLE PRECISION` for currency, rounding errors will accumulate across tax and total calculations.
- **Correction**:
  - All monetary columns (`sale_price`, `cost_price`, `total_amount`, `gross_profit`, `unit_cost_price`, `unit_sale_price`, `total_price`) must strictly use `NUMERIC(12, 2)`.

### 5.4. Stock Adjustment Audit Trail
- **Severity**: **MEDIUM**
- **Issue**: `InventoryScreen.jsx#L74` calls `PUT /products/{id}/stock` to override the stock count directly. Without an audit log, inventory shrinkage or unrecorded manual adjustments cannot be traced.
- **Correction**:
  - Introduce a `stock_movements` table recording `movement_type` (`'sale'`, `'adjustment'`, `'restock'`), `quantity_delta`, `previous_stock`, and `new_stock`.

---

## 6. Checkout and Concurrency Concerns

### 6.1. Race Conditions & Overselling Under Concurrency
- **Severity**: **CRITICAL**
- **Scenario**: Two cashiers simultaneously ring up the last unit of an item (Stock = 1).
- **Flawed Flow**: Both read `stock = 1`, both allow checkout, both decrement stock, resulting in `stock = -1` or silent overselling.
- **Mandatory Requirement**:
  The checkout service must lock affected product rows using pessimistic locking inside an atomic transaction:
  ```sql
  SELECT id, stock, cost_price, sale_price 
  FROM products 
  WHERE id IN (:product_ids) 
  ORDER BY id 
  FOR UPDATE;
  ```
  *(Ordering IDs prevents database deadlocks under high concurrency).* If any `product.stock < requested_qty`, the transaction must rollback and return `HTTP 409 Conflict`.

### 6.2. Duplicate Checkout Submissions
- **Severity**: **HIGH**
- **Scenario**: The mobile user taps "Proceed to Checkout" twice during a Wi-Fi lag spike.
- **Mandatory Requirement**:
  - Support `Idempotency-Key` in request headers or require a client-generated UUID in the payload.
  - If a request with the same idempotency key is received within 5 minutes, return the cached result of the original completed transaction without re-decrementing stock.

### 6.3. Server-Authoritative Total Validation
- **Severity**: **HIGH**
- **Scenario**: Client sends `total_amount: 1500.00`, but sum of items is `1800.00` due to a bug or manipulation.
- **Mandatory Requirement**:
  - Server must compute expected total: `expected_total = sum(item.quantity * item.unit_sale_price)`.
  - Reject checkout with `HTTP 422 Unprocessable Entity` if `abs(expected_total - total_amount) > 0.01`.

---

## 7. Security and Deployment Concerns

### 7.1. Cleartext HTTP on Physical Android Devices
- **Severity**: **HIGH**
- **Evidence**: `frontend/mobile/src/services/api.js#L4`: `const BASE_URL = 'http://192.168.0.101:8000';`.
- **Issue**: Modern Android (Android 9 / API 28+) blocks unencrypted HTTP traffic by default. If the app is run on a physical Android device without `android:usesCleartextTraffic="true"` configured in `android/app/src/main/AndroidManifest.xml`, network requests will fail with `Network Error` / `CLEARTEXT_NOT_PERMITTED`.

### 7.2. Host IP Binding for Local LAN Access
- **Severity**: **HIGH**
- **Issue**: If the FastAPI server is launched with default `uvicorn app.main:app` (binding to `127.0.0.1`), physical mobile devices on the Wi-Fi router cannot reach the server.
- **Requirement**: Backend startup scripts and documentation must mandate binding to all interfaces: `--host 0.0.0.0 --port 8000`.

### 7.3. Authentication Boundary
- **Severity**: **MEDIUM**
- **Evidence**: Zero authentication headers, tokens, or login screens exist in `frontend/mobile/src/`.
- **Issue**: Introducing mandatory JWT or session authentication immediately will lock out the mobile application.
- **Requirement**: Phase 1 must operate in trusted LAN mode without blocking unauthenticated POS requests, with authentication deferred to a planned Phase 2.

### 7.4. Hardcoded Personal Contact Information in UI
- **Severity**: **LOW**
- **Evidence**: `frontend/mobile/src/screens/RegisterScreen.jsx#L48`: `"📢Project by Bitneka.Contact for the setup. Now on 03438613477."`.
- **Recommendation**: Product owner should confirm whether this telephone number is personal or public, and sanitize before public deployment.

---

## 8. Recommended Corrections

To bridge the gap between frontend reality and backend safety, the requirements specification must be amended as follows:

```mermaid
flowchart TD
    subgraph Frontend Adjustments Needed
        A1[Update RegisterScreen.jsx] -->|Send cart line items| A2[POST /checkout with items array]
        B1[Update RegisterScreen.jsx] -->|Fetch categories dynamically| B2[GET /categories]
        C1[Uncomment AnalysisScreen.jsx] -->|Fetch real metrics| C2[GET /analysis]
    end

    subgraph Backend Contract Support
        A2 --> D1[FastAPI /checkout Router]
        D1 -->|Legacy Fallback| D2[Record Aggregate Sale Only]
        D1 -->|Itemized Payload| D3[Pessimistic Row Lock & Deduct Stock]
        D3 --> D4[Write Sale Items & Stock Movements]
    end
```

> [!WARNING]
> **SUPERSEDED (DEC-01):** The "Dual-Schema Checkout" recommendation below is superseded. The Product Owner officially approved **DEC-01: Mandatory Itemized Checkout**, permanently eliminating unitemized legacy checkouts.

1. **Implement Dual-Schema Checkout (SUPERSEDED by DEC-01)**:
   Define Pydantic schema supporting both legacy and itemized checkouts:
   ```python
   class CheckoutItemSchema(BaseModel):
       product_id: Optional[int] = None
       item_name: str
       quantity: int = Field(gt=0)
       unit_sale_price: Decimal = Field(ge=0)
       unit_cost_price: Decimal = Field(default=Decimal("0.00"), ge=0)
       is_custom: bool = False

   class CheckoutRequest(BaseModel):
       total_amount: Decimal = Field(ge=0)
       items_count: int = Field(gt=0)
       idempotency_key: Optional[str] = None
       items: Optional[List[CheckoutItemSchema]] = None  # None in Phase 1; Required in Phase 2
   ```
2. **Make Categories Dynamic in Register**:
   When authorized to edit frontend, replace `const CATEGORIES = [...]` with `categoryService.getCategories()`.
3. **Decouple Analysis Dashboard from Core POS**:
   Treat `/analysis` as a Phase E deliverable so delays in metric aggregation do not block cashier catalog and register operations.

---

## 9. Unresolved Product-Owner Decisions

Before backend implementation begins, the product owner must formally resolve:

1. **Checkout Modernization Approval**:
   Will the team authorize updating `frontend/mobile/src/screens/RegisterScreen.jsx` (line 139) to send full cart items, or must the backend permanently support unitemized sales without inventory deduction?
2. **Authentication Strategy**:
   Is LumaPOS intended strictly for a closed single-register local network, or will cashiers have PIN codes / user logins in the initial deployment?
3. **Peripheral Hardware Specifications**:
   What exact printer models (ESC/POS thermal Bluetooth/USB) and barcode scanners are targeted? (Current frontend contains zero hardware drivers).
4. **Offline Capability Scope**:
   Should offline sales queuing (e.g. SQLite caching on device) be added, or is the application strictly online-only?

---

## 10. Final Readiness Verdict

```text
================================================================================
VERDICT: CONDITIONAL PASS — REQUIRES CONTRACT AMENDMENT BEFORE IMPLEMENTATION
================================================================================
```

### Authorization Conditions:
1. **DO NOT** implement a backend that strictly requires cart line items for `/checkout` until either:
   - The backend includes a legacy compatibility fallback for `{ total_amount, items_count }`, OR
   - The frontend's `RegisterScreen.jsx#L139` is updated and tested to pass the cart array.
2. **DO NOT** assume product deletion hard-deletes database records; enforce `ON DELETE SET NULL` on `sale_items` and soft deletes on `products`.
3. **MANDATE** pessimistic row locking (`SELECT ... FOR UPDATE`) in the checkout transaction service to prevent silent overselling under concurrent load.
4. **BIND** the FastAPI server to `0.0.0.0` and verify Android cleartext HTTP permissions for physical device testing.

*Report independently prepared and filed to `docs/LUMAPOS_BACKEND_REQUIREMENTS_REVIEW.md` in strict adherence to read-only review rules.*
