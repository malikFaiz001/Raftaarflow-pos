# LumaPOS — Backend Requirements Specification & Contract Reference (v2.2.4 Candidate)

**Document Version:** 2.2.4 (Candidate Specification)  
**Date:** 2026-11-16  
**Target Workspace:** `E:\pos system by bitneks`  
**Active Mobile Client:** `frontend/mobile/`  
**Approved Framework:** FastAPI (Python 3.12+)  
**Approved Database:** PostgreSQL 18  
**Specification Status:** PROPOSED — NOT ADOPTED (PENDING EXPLICIT PRODUCT OWNER APPROVAL)

> [!IMPORTANT]
> **GOVERNANCE & SPECIFICATION STATUS:**
> This document is a **proposed candidate specification (v2.2.4 Candidate)** incorporating all reconciled M0 audit corrections (C-1, C-2, H-1, H-2, H-4, H-6, M-1, M-5).
> Until explicitly approved and adopted by the Product Owner, the official frozen canonical specification remains **v2.2.3** (`docs/LUMAPOS_BACKEND_REQUIREMENTS.md`, SHA-256: `03BA9BBA7A4F27047F5C402A5214DD2581A65525878EC6A0EBA2AED8904279C3`).

---

## Revision History

| Version | Date | Author / Agent | Changes and Corrections |
|---|---|---|---|
| **1.0.0** | 2026-11-15 | Antigravity | Initial audit draft. Proposed dual-schema checkout with legacy fallback. |
| **2.0.0** | 2026-11-15 | Antigravity | Technical review corrections: Removed unitemized checkout fallback; mandated itemized checkout; separated LAN vs production security; added preliminary decision register. |
| **2.1.0** | 2026-11-15 | Antigravity | Recorded DEC-01 (Itemized Checkout) as OWNER APPROVED; corrected checkout idempotency concurrency race condition with canonical payload hash; established explicit custom-item cost semantics; standardized financial snapshot column names; completed product/category lifecycle rules; added stock adjustment taxonomy and timezone reporting. |
| **2.2.0** | 2026-11-15 | Antigravity | Recorded final owner approval of FastAPI (Python 3.12+) and PostgreSQL 18; removed ASP.NET Core 9 comparison; enforced `ON DELETE RESTRICT` on referenced products; added mathematical constraints for custom item costs; established sales immutability rules. |
| **2.2.1** | 2026-11-15 | Antigravity | Audit revision incorporating initial findings AUD-01 through AUD-13. |
| **2.2.2** | 2026-11-16 | Antigravity | Documentation-only consistency corrections: AUD-01 (deterministic tie-breaking sort order), AUD-02 (unconditional sales immutability trigger), AUD-03 (unknown-cost profit integrity), AUD-04 (category ON DELETE RESTRICT), AUD-05 (inactive SALE_REVERSAL), AUD-06 (status/payment CHECK), AUD-07 (stock stepper COUNT_CORRECTION), AUD-08 (partial active SKU index), AUD-09 (/api/v1 prefix), AUD-10 (server-authoritative totals), AUD-11 (invariants architecture), AUD-12 (role privileges overview). |
| **2.2.3** | 2026-11-16 | Antigravity | **Prior Baseline (Final R&D Closure & Development Readiness Corrections)**:<br>• **SEC-01 (Stock Movement Ledger Immutability)**: Added `trg_stock_movements_immutable` `BEFORE UPDATE OR DELETE` trigger unconditionally rejecting all updates and deletions on `stock_movements`; revoked `UPDATE` and `DELETE` on `stock_movements` from `lumapos_app`.<br>• **SEC-02 (Stock Mutation Architecture & Enforcement)**: Evaluated shared application service vs database-enforced stored function. Formalized the authoritative single-counter architecture: FastAPI `StockMutationService` encapsulates stock changes within database transactions, with explicit documentation of database privileges and stored procedure alternatives.<br>• **SEC-03 (Sale Items Cross-Field Integrity)**: Added `ck_sale_items_custom_product` (`((is_custom = FALSE AND product_id IS NOT NULL) OR (is_custom = TRUE AND product_id IS NULL))`) and `ck_sale_items_catalog_cost` (`(is_custom = TRUE OR cost_unknown = FALSE)`), preventing catalog/custom masquerading and ensuring cost integrity under SQL three-valued logic.<br>• **MATH-01 (Financial Precision & Overflow Pre-Validation)**: Preserved established business input bounds (quantity $\le 10,000$, unit price $\le 99,999,999.99$); mandated application-level pre-INSERT validation of all calculated monetary values (`line_total`, `line_cost`, `line_gross_profit`, `total_amount`, `total_cost`, `gross_profit`) against destination `NUMERIC(12, 2)` bounds ($-9,999,999,999.99$ to $+9,999,999,999.99$), rejecting overflows with `HTTP 422 Unprocessable Entity`; guaranteed strict string-based Python `decimal.Decimal` arithmetic throughout.<br>• **LOCK-01 (Deterministic Concurrency & Deadlock Retries)**: Mandated strict ascending product ID row-lock order (`ORDER BY id ASC`); specified bounded 3-attempt jittered retry for `SQLSTATE 40P01` (deadlock detected) restarting the entire transaction from lock acquisition; clarified PostgreSQL lock compatibility (`FOR KEY SHARE` does not conflict with non-key stock `UPDATE` taking `FOR NO KEY UPDATE`), while noting deadlocks remain possible across concurrent endpoints.<br>• **SEQ-01 (Non-Truncating Sale Number Generation)**: Created explicit `sale_number_seq` sequence; mandated Python minimum-width string formatting (`f"SALE-{date_str}-{seq_val:06d}"`), explicitly rejecting `LPAD(..., 6, '0')` due to silent data truncation beyond 999,999 and rejecting SQL CASE expressions invoking `nextval` multiple times.<br>• **STEP-01 (Zero-Delta Stock Stepper No-Op)**: Specified that stock adjustments where `new_stock == current_stock` ($\Delta = 0$) execute as a successful no-op: no row inserted into `stock_movements`, no `products.stock` mutation, returning `HTTP 200 OK` with current stock.<br>• **SKU-01 (Collision-Resistant SKU & Active Uniqueness)**: Documented replacement of flawed frontend timestamp suffix (`Date.now().slice(-6)`); enforced case-insensitive trimmed active SKU uniqueness via partial index `uq_products_sku_upper`.<br>• **CAT-01 (Category Lifecycle & Referential Consistency)**: Reconciled `categories.is_active` and `DELETE /api/v1/categories/{id}`: hard delete is executed if and only if zero products reference the category (enforced by `ON DELETE RESTRICT`); soft deactivation (`is_active = FALSE`) hides categories from register without affecting historical records.<br>• **ROLE-01 (Auditable Privilege Model)**: Formulated complete SQL DDL/DCL scripts separating `lumapos_admin` (DB owner, migration runner) from `lumapos_app` (runtime least-privilege role); established explicit sequence grants, function execute permissions, and `ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public`.<br>• **SCOPE-01 (Phase 1 Checkout Scope & Unresolved Decisions Separation)**: Explicitly defined Phase 1 baseline checkout: cash payment only, completed status only, tax included in flat price, zero order-level discounts (line-level price negotiation permitted per `EditPricesModal.jsx`), and custom items permitted with unknown cost (`cost_unknown = TRUE`, `total_cost = NULL`, `gross_profit = NULL`) pending owner decision DEC-08. Preserved all owner decisions DEC-02 through DEC-08 as strictly UNDECIDED. |
| **2.2.4** | 2026-11-16 | Antigravity | **Documentation Closure & Pre-Sign-Off Consistency Reconciliation**:<br>• **C-1 & M-4 (ADR-0004 Status)**: Reconciled §6.3 to state Option A is the proposed baseline pending M2 PoC and owner decision.<br>• **C-2 (SC-08 Idempotency)**: Reconciled §3.3 checkout flow with the 9-step transaction-scoped advisory lock pattern.<br>• **H-1 (Retry Bound Definition)**: Clarified §3.4 that retry bound is 1 initial + up to 3 retries (max 4 total attempts).<br>• **H-2 (Scope Baseline Status)**: Reframed §4.3 header and text as engineering baseline pending DEC-05, DEC-08, DEC-09.<br>• **H-4 (Category Share Grouping)**: Corrected §7.2 category share expression to separate custom items from uncategorized catalog items.<br>• **H-6 (Cost Normalization)**: Updated §3.3 canonical hashing to normalize catalog unit_cost_price to null.<br>• **M-1 (Health Probe Lifecycle)**: Clarified §9.1 health endpoint for M1 liveness vs M2+ readiness.<br>• **M-5 (Stock Movement Types CHECK)**: Added explicit `ck_stock_movements_movement_type` constraint in §8.1. |

---

## 1. Project Overview and Scope

### 1.1. Purpose
LumaPOS (POS System by Bitneka) is a point-of-sale system engineered for single-counter retail businesses (e.g., mobile accessories, consumer electronics, pharmacies, general merchants). The system requires a secure, transaction-safe backend to maintain product inventory, manage categories, execute itemized checkouts, preserve immutable historical financial records, maintain an auditable stock movement ledger, and generate real-time analytics.

### 1.2. Scope of this Specification
This document establishes the canonical contract between the existing React Native mobile application (`frontend/mobile`) and the approved FastAPI backend service. It details:
- Exact verified frontend behaviors, source locations, and data shapes.
- Strict requirements for itemized, transaction-safe checkout.
- Database integrity, DDL schemas, constraints, and audit preservation for PostgreSQL 18.
- Concurrency control, pessimistic row locking, and client-enforced idempotency.
- The approved FastAPI backend architecture and implementation roadmap.
- A formal Product Owner Decision Register distinguishing approved architecture from undecided business choices.

### 1.3. Classification Labels
All features, endpoints, and behaviors in this document are strictly classified as:
- `[VERIFIED EXISTING BEHAVIOR]`: Directly verified by inspecting active client source code.
- `[PROPOSED REQUIREMENT]`: Engineered backend requirement necessary to satisfy POS safety, auditability, and data integrity.
- `[REQUIRED FRONTEND CHANGE]`: Client-side modification necessary to connect frontend functionality to the backend contract.
- `[OWNER APPROVED]`: Explicitly approved by the product owner/team as a final architectural decision.
- `[UNRESOLVED OWNER DECISION]`: Strategic, commercial, or hardware decision requiring explicit product owner sign-off.

---

## 2. Verified Existing Frontend Behavior & Gap Status

### 2.1. Client Environment & Application Structure
- **Root Path:** `E:\pos system by bitneks\frontend\mobile` (`[VERIFIED EXISTING BEHAVIOR]` — `frontend/mobile/package.json#L1-L46`)
- **Core Frameworks:** React Native `0.88.1`, React `19.3.0`, React Navigation `7.5.1` (Tabs `7.21.0`, Native-Stack `7.21.0`), Axios `1.21.1`.
- **Navigation Architecture (`App.tsx#L18-L60`):**
  - Bottom Tab Navigator (`MainTabs`):
    - `Register`: `RegisterScreen.jsx` (Cashier register & cart)
    - `Inventory`: `InventoryScreen.jsx` (Stock tracking & item creation)
    - `Analysis`: `AnalysisScreen.jsx` (Analytics dashboard)
    - `Categories`: `CategoriesScreen.jsx` (Category management)
  - Root Stack Navigator: Wraps `MainTabs` and pushes `ProfileScreen.jsx` (`Profile`) over the tabs.
- **API Client (`src/services/api.js#L1-L78`):**
  - Configured Base URL: Currently hardcoded as `http://192.168.0.101:8000` (`api.js#L4`). Must be replaced with a configurable environment variable (`API_BASE_URL`) appending `/api/v1`.
  - Timeout: 10,000 ms (`api.js#L9`).
  - Headers: `{"Content-Type": "application/json"}` (`api.js#L8`).
  - Interceptor: Specifically formats FastAPI validation errors (`error.response?.data?.detail` as string or `{loc, msg}` array, `api.js#L17-L26`).
  - Money Formatter: Formats values as `Rs. X,XXX.XX` in Pakistani/Indian grouping (`en-IN`, `api.js#L33-L38`).

### 2.2. Confirmed Status of Identified Gaps
1. **Checkout Aggregates Disconnect (`[VERIFIED EXISTING BEHAVIOR]` — `RegisterScreen.jsx#L139` & `api.js#L56-L59`)**:
   - The frontend currently invokes `checkoutService.processCheckout(totalPrice, totalItems)`.
   - The Axios request transmits solely `{ "total_amount": totalPrice, "items_count": totalItems }`.
   - Complete cart line items (`product_id`, quantities, negotiated prices, custom items) exist in React state `cart` (`RegisterScreen.jsx#L61-L134`) but are discarded at the network boundary.
   - **Approved Mandate (`[OWNER APPROVED]`):** Itemized checkout is mandatory before the first working backend release. The backend will strictly reject aggregate-only checkouts with `HTTP 422 Unprocessable Entity`.
2. **Hardcoded Register Categories (`[VERIFIED EXISTING BEHAVIOR]` — `RegisterScreen.jsx#L13`)**:
   - `RegisterScreen.jsx` defines `const CATEGORIES = ['All', 'Mobile', 'Pharmacy', 'General'];`.
   - It does not invoke `categoryService.getCategories()`. Newly created backend categories do not appear on the register.
   - `InventoryScreen.jsx#L260-L266` accepts categories as free text (`"Type any category, e.g. Cosmetics"`), not via a category picker.
3. **Mocked Analysis Screen (`[VERIFIED EXISTING BEHAVIOR]` — `AnalysisScreen.jsx#L11-L45`)**:
   - All dashboard figures are hardcoded in `WEEKLY_DATA` and `MOCK_ANALYSIS`.
   - Line 42 (`// const res = await api.get('/analysis');`) is commented out.
4. **Placeholder Logo Upload (`[VERIFIED EXISTING BEHAVIOR]` — `ProfileScreen.jsx#L156-L163`)**:
   - Renders a dashed upload touchable with no `onPress` callback and no native file-picker library. Settings are transferred as pure JSON (`ProfileScreen.jsx#L47`).
5. **Flawed SKU Suffix Generation (`[VERIFIED EXISTING BEHAVIOR]` — `InventoryScreen.jsx#L91`)**:
   - Uses `sku: \`SKU-\${Date.now().toString().slice(-6)}\``.
   - `Date.now().toString().slice(-6)` repeats identical values every $1,000,000\text{ ms}$ (16.6 minutes). Products created ~16.7 minutes apart will produce identical SKUs, colliding on database uniqueness constraints.

---

## 3. Checkout and Sales Contract

### 3.1. Mandatory Itemized Checkout `[OWNER APPROVED]`
- The proposal to silently accept aggregate-only checkouts (`{ total_amount, items_count }`) as valid completed sales is **permanently rejected**.
- Itemized checkout is **mandatory before the first working backend release**.
- **Contract Rule:** The backend endpoint `POST /api/v1/checkout` strictly requires complete cart line items. If an incoming request lacks line items, the server rejects it with `HTTP 422 Unprocessable Entity` (`"Itemized cart lines are mandatory for checkout"`).

### 3.2. Itemized Request Schema & Validation Rules `[PROPOSED REQUIREMENT]`
The client must supply the full cart array, payment method (`"cash"` under current baseline), client-generated UUID idempotency key, and optional client-calculated financial totals:

```json
{
  "idempotency_key": "c7a8b9f0-21a4-4a5e-9f33-18e47265bc10",
  "payment_method": "cash",
  "total_amount": 1900.00,
  "items_count": 3,
  "items": [
    {
      "product_id": 1,
      "item_name": "Fast charging cable",
      "quantity": 2,
      "unit_sale_price": 850.00,
      "is_custom": false
    },
    {
      "product_id": null,
      "item_name": "Screen protector application fee",
      "quantity": 1,
      "unit_sale_price": 200.00,
      "unit_cost_price": 50.00,
      "cost_unknown": false,
      "is_custom": true
    }
  ]
}
```

#### Server-Authoritative Financial Calculations (AUD-10, MATH-01) `[PROPOSED REQUIREMENT]`
The backend is strictly authoritative for all financial figures:
1. **Line Total Calculation:**
   $$\text{line\_total} = \operatorname{ROUND}(\text{quantity} \times \text{unit\_sale\_price\_snapshot}, 2)$$
   Calculated using Python `Decimal` / PostgreSQL `NUMERIC(12, 2)`, never binary floating-point.
2. **Total Amount & Item Count Calculation:**
   $$\text{total\_amount} = \sum \text{line\_total}, \quad \text{items\_count} = \sum \text{quantity}$$
3. **Client Totals Assertion Enforcement:** Client-provided `total_amount` and `items_count` are optional consistency assertions. If supplied:
   - The backend compares the client assertions against the server-calculated values with **exact monetary precision (zero tolerance)**.
   - If a mismatch exists (even by 0.01), the backend rejects the transaction with `HTTP 422 Unprocessable Entity` (`"Financial assertion mismatch: client total does not match server-calculated sum"`).
   - Client totals never overwrite or determine persisted financial values.

#### Bounded Input & Overflow Validation Rules (MATH-01) `[PROPOSED REQUIREMENT]`
To prevent integer overflow, memory exhaustion, or database arithmetic exceptions (`SQLSTATE 22003`), the backend enforces the following validated bounds:
1. **Cart Array Length (`items`):** Minimum `1` line item, maximum `500` distinct line items per checkout request.
2. **Item Quantity (`quantity`):** Integer $\ge 1$, maximum `10,000` units per line item.
3. **Monetary Inputs (`unit_sale_price`, `unit_cost_price`):** Validated decimal numbers $\ge 0.00$, with maximum value `99,999,999.99` matching `NUMERIC(12, 2)`.
4. **Calculated Value Pre-Insertion Validation (MATH-01):**
   - In `NUMERIC(12, 2)`, the maximum representable value is `9,999,999,999.99` (10 integer digits, 2 decimal digits).
   - A quantity of $10,000$ multiplied by a unit price of $99,999,999.99$ produces $999,999,999,900.00$ (12 integer digits), which overflows `NUMERIC(12, 2)`.
   - **Enforcement Rule:** Before executing database `INSERT` operations, FastAPI application services must explicitly validate that all calculated results (`line_total`, `line_cost`, `line_gross_profit`, `total_amount`, `total_cost`, `gross_profit`) satisfy:
     $$-9,999,999,999.99 \le \text{calculated\_value} \le 9,999,999,999.99$$
   - If any calculated figure exceeds these bounds, the request is aborted with `HTTP 422 Unprocessable Entity` (`"Calculated total exceeds maximum supported monetary storage limit"`), preventing an unhandled database exception.
5. **Cost Authority Enforcement:**
   - **Catalog Products (`is_custom = FALSE`):** The backend **retrieves `cost_price` exclusively from the locked catalog product row**. Any client-supplied `unit_cost_price` for catalog items is **strictly ignored**. The client is never authoritative for catalog costs.
   - **Custom Items (`is_custom = TRUE`):** `product_id` must be `NULL`. Client may supply `unit_cost_price` with `cost_unknown = FALSE`, or declare `cost_unknown = TRUE`.

### 3.3. Deterministic Idempotency Canonicalization (AUD-01) `[PROPOSED REQUIREMENT]`
Relying on an initial `SELECT` query prior to starting a transaction is vulnerable to race conditions when two concurrent requests arrive with the same new key. The backend enforces concurrency-safe idempotency directly through PostgreSQL and deterministic SHA-256 payload hashing:

1. **Unique Database Constraint:**
   ```sql
   CONSTRAINT uq_sales_idempotency UNIQUE (idempotency_key)
   ```
2. **Client-Generated UUIDv4:** The client must generate a valid UUIDv4 `idempotency_key` and reuse the **exact same key** across all network retries of that checkout attempt. The backend **never** synthesizes fallback keys from IP addresses, amounts, counts, or timestamps.
3. **Deterministic Canonical Normalization & SHA-256 Hash:**
   - **Item Ordering Semantics:** Client cart items can arrive in arbitrary order. Line order is semantically insignificant to the sale outcome.
   - **Complete Deterministic Tie-Breaking Sort Order:** All line items are canonicalized into normalized objects and sorted deterministically using all defining attributes (including `unit_cost_price`):
     $$\text{Sort Order: } \text{product\_id ASC NULLS LAST} \to \text{item\_name ASC} \to \text{unit\_sale\_price ASC} \to \text{unit\_cost\_price ASC NULLS LAST} \to \text{quantity ASC} \to \text{is\_custom ASC} \to \text{cost\_unknown ASC}$$
   - **Canonical Value Normalization Rules:**
     - *Decimals:* Normalized to fixed-point strings with exactly two decimal places (e.g. `"1900.00"`, `"850.00"`). No raw floats or scientific notation.
     - *Nulls:* Explicit JSON `null`, never omitted keys.
     - *Booleans:* Lowercase JSON literals `true` or `false`.
     - *Strings:* Trimmed of leading/trailing whitespace (`TRIM()`).
     - *Duplicate Identical Lines:* Identical canonical lines produce identical serialized representations and remain adjacent in sort order.
     - *Alphabetical Key Sorting:* All JSON object keys are sorted strictly in alphabetical order.
   - **Canonical Payload Structure:**
     ```json
     {
       "items": [
         {
           "cost_unknown": false,
           "is_custom": false,
           "item_name": "Fast charging cable",
           "product_id": 1,
           "quantity": 2,
           "unit_cost_price": null,
           "unit_sale_price": "850.00"
         },
         {
           "cost_unknown": false,
           "is_custom": true,
           "item_name": "Screen protector application fee",
           "product_id": null,
           "quantity": 1,
           "unit_cost_price": "50.00",
           "unit_sale_price": "200.00"
         }
       ],
       "payment_method": "cash"
     }
     ```
   - **Cost Normalization Rule:** For all catalog lines (`is_custom = FALSE`), client-supplied `unit_cost_price` is strictly ignored and MUST be normalized to `null` before computing the canonical JSON representation. This ensures that whether a client sends `unit_cost_price: null` or passes an arbitrary cost, the generated canonical payload hash is identical.
   - **Hash Calculation:** The canonical JSON string is serialized without indentation or extraneous whitespace (`separators=(',', ':')`, UTF-8 encoded) and hashed via SHA-256 (`payload_hash`).
4. **Concurrency & Advisory Lock Flow (SC-08):**
   - The transaction calculates a signed 32-bit big-endian key hash from the SHA-256 digest: `int.from_bytes(hashlib.sha256(key.encode("utf-8")).digest()[:4], byteorder="big", signed=True)`.
   - The transaction acquires a PostgreSQL transaction-scoped two-integer advisory lock:
     ```sql
     SELECT pg_advisory_xact_lock(104, :key_hash);
     ```
   - The server queries the database by **exact string** `idempotency_key` (never by hash):
     ```sql
     SELECT id, sale_number, total_amount, items_count, payload_hash, status FROM sales WHERE idempotency_key = :key;
     ```
   - **Existing Sale Found:**
     - **Matching Hash:** If `existing_sale.payload_hash == incoming_payload_hash`, the server returns `HTTP 200 OK` with the existing committed sale record. **Zero stock is deducted.**
     - **Mismatched Hash:** If `existing_sale.payload_hash != incoming_payload_hash`, the server rejects the request with `HTTP 409 Conflict` (`"Idempotency key reuse violation: payload does not match original transaction"`).
   - **New Key:**
     - If no record exists, the transaction proceeds to lock catalog products in strict ascending ID order (`ORDER BY id ASC FOR UPDATE`), validate available stock, compute totals, insert into `sales` and `sale_items`, deduct stock, and insert `stock_movements`.
     - The unique constraint `uq_sales_idempotency` remains mandatory as the final database-enforced safeguard against concurrent races.
   - **Hash Collision Invariant:** A 32-bit hash collision between different keys merely serializes execution (one transaction waits for the other to finish); collisions never leak data or return another client's sale because lookup is performed strictly by the exact string key.

### 3.4. Concurrency Control & Pessimistic Row Locking (LOCK-01) `[PROPOSED REQUIREMENT]`
To prevent lost updates, negative inventory, or race-condition deadlocks during checkout:

1. **Deterministic Ascending Row-Lock Order:**
   - Transactions must extract all distinct catalog `product_id`s from the cart and sort them in strict ascending numeric order:
     $$\text{sorted\_ids} = \operatorname{sorted}(\operatorname{list}(\operatorname{set}(\text{line.product\_id})))$$
   - Row locks must be acquired in this exact order:
     ```sql
     SELECT id, stock, cost_price, is_active 
     FROM products 
     WHERE id = ANY(:sorted_ids) 
     ORDER BY id ASC 
     FOR UPDATE;
     ```
   - Ascending ID ordering mathematically eliminates circular wait deadlocks between concurrent checkouts acquiring multiple products.
2. **Duplicate Product Quantity Aggregation:**
   - If multiple cart lines reference the exact same catalog `product_id` (e.g. identical item sold at different negotiated prices), the row is locked exactly once.
   - The total required quantity $\sum \text{quantity}$ across all matching lines is compared against `products.stock`.
   - If $\sum \text{quantity} > \text{products.stock}$, the transaction aborts with `HTTP 409 Conflict` (`"Insufficient stock for product <name>"`).
   - Each distinct cart line is preserved as a distinct row in `sale_items` with its own negotiated price snapshot.
3. **PostgreSQL Row-Lock Compatibility Clarification:**
   - Foreign key checks during `INSERT INTO sale_items (product_id REFERENCES products(id))` acquire `FOR KEY SHARE` locks on referenced `products` rows.
   - Non-key updates (`UPDATE products SET stock = stock - :qty`) acquire `FOR NO KEY UPDATE` locks.
   - Per PostgreSQL documentation ([Explicit Locking Table 13.3](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS)), `FOR KEY SHARE` and `FOR NO KEY UPDATE` are **mutually compatible**. They do not deadlock or conflict with each other.
4. **Deadlock Detection & Bounded Retry Policy:**
   - Deadlocks (`SQLSTATE 40P01`) can still occur across different database transactions (e.g., competing with concurrent inventory audits or maintenance updates). Deadlocks are never claimed to be impossible.
   - **Retry Rule:** On `SQLSTATE 40P01` (deadlock detected), the checkout service retries the transaction: **1 initial attempt + up to 3 retries = maximum 4 total attempts**, with randomized exponential jitter ($50\text{ms} \pm 25\text{ms}$, $100\text{ms} \pm 50\text{ms}$, $200\text{ms} \pm 100\text{ms}$).
   - **Retry Safety:** Every retry aborts the failed transaction via `ROLLBACK` and restarts the entire transaction from the beginning, re-acquiring locks from scratch. The database unique constraint on `idempotency_key` ensures that retries never produce duplicate sales or double-decrement stock.

### 3.5. Sale Number Generation (SEQ-01) `[PROPOSED REQUIREMENT]`
1. **Database Monotonic Sequence:**
   A dedicated PostgreSQL sequence is created:
   ```sql
   CREATE SEQUENCE sale_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
   ```
2. **Non-Truncating Number Formatting:**
   - PostgreSQL `LPAD(string, length, '0')` silently **truncates** strings longer than `length` (e.g., `LPAD('1000000', 6, '0')` produces `'100000'`), causing catastrophic sequence collisions once sales exceed 999,999.
   - SQL `CASE` statements calling `nextval` multiple times (e.g., `CASE WHEN LENGTH(nextval(...)) ... THEN nextval(...)`) advance the sequence twice per transaction.
   - **Approved Implementation:** Format the sale number at the Python application service layer using Python's minimum-width formatting, which pads to 6 digits but **never truncates**:
     ```python
     seq_val = await session.scalar(select(func.nextval("sale_number_seq")))
     date_str = datetime.now(timezone.utc).strftime("%Y%m%d")
     sale_number = f"SALE-{date_str}-{seq_val:06d}"
     # Example seq_val = 104       -> "SALE-20261116-000104"
     # Example seq_val = 1000000   -> "SALE-20261116-1000000" (preserved, non-truncated)
     ```
3. **Sequence Properties:**
   - Scope: Single global monotonic sequence.
   - Gaps: Sequence gaps are permitted (natural consequence of transaction rollbacks).
   - Uniqueness: Guaranteed by `CONSTRAINT uq_sales_sale_number UNIQUE (sale_number)`.

---

## 4. Custom Item Cost Semantics & Financial Calculations

### 4.1. Technical Representation vs. Business Policy (AUD-05) `[PROPOSED REQUIREMENT]`
In `CustomItemModal.jsx#L13-L16`, cashiers add uncataloged items (e.g. repair services, emergency parts). The technical schema supports three explicit states:
1. **Known Zero Cost (`cost_unknown = FALSE, unit_cost_price_snapshot = 0.00`):**
   - Pure service or labor with zero material cost.
   - Line gross profit = `line_total - 0.00 = line_total` (100% margin).
2. **Known Positive Cost (`cost_unknown = FALSE, unit_cost_price_snapshot > 0.00`):**
   - Service with known parts cost, or uncataloged item where cashier entered the purchase cost.
   - Line gross profit = `line_total - (quantity * unit_cost_price_snapshot)`.
3. **Unknown Cost (`cost_unknown = TRUE, unit_cost_price_snapshot = NULL`):**
   - Cashier did not supply an acquisition cost.
   - Line gross profit cannot be calculated.
   - `line_cost = NULL`, `line_gross_profit = NULL`.
   - The sale record marks `has_unknown_costs = TRUE`.

### 4.2. Financial Column Definitions & Formulas (AUD-03) `[PROPOSED REQUIREMENT]`
To ensure absolute consistency across DDL, API responses, and analytics:

| Financial Term / Column | Exact Formula / Meaning | Nullability | Precision |
|---|---|---|---|
| `unit_sale_price_snapshot` | Agreed selling price per unit at moment of checkout | `NOT NULL` | `NUMERIC(12, 2)` |
| `unit_cost_price_snapshot` | Product acquisition cost per unit at moment of checkout (`NULL` if cost unknown) | `NULL` | `NUMERIC(12, 2)` |
| `quantity` | Number of units sold in this line item | `NOT NULL` | `INTEGER` |
| `line_total` | `ROUND(quantity * unit_sale_price_snapshot, 2)` | `NOT NULL` | `NUMERIC(12, 2)` |
| `line_cost` | If `cost_unknown` then `NULL` else `ROUND(quantity * unit_cost_price_snapshot, 2)` | `NULL` | `NUMERIC(12, 2)` |
| `line_gross_profit` | If `cost_unknown` then `NULL` else `line_total - line_cost` | `NULL` | `NUMERIC(12, 2)` |
| `sales.total_amount` | Exact gross revenue collected: $\sum \text{line\_total}$ | `NOT NULL` | `NUMERIC(12, 2)` |
| `sales.items_count` | Total unit count: $\sum \text{quantity}$ across all lines | `NOT NULL` | `INTEGER` |
| `sales.total_cost` | If `has_unknown_costs` then `NULL` else $\sum \text{line\_cost}$ | `NULL` | `NUMERIC(12, 2)` |
| `sales.gross_profit` | If `has_unknown_costs` then `NULL` else `total_amount - total_cost` | `NULL` | `NUMERIC(12, 2)` |
| `sales.has_unknown_costs` | `TRUE` if any line item in the sale has `cost_unknown = TRUE` | `NOT NULL` | `BOOLEAN` |

> [!IMPORTANT]
> **Complete vs. Partial Profit Rule:** When `has_unknown_costs = TRUE`, `sales.total_cost` and `sales.gross_profit` **MUST both be NULL** on the master `sales` record. Partial profit must **never** be exposed as complete sale-level gross profit. Defer partial calculations strictly to analytics, where they are flagged with `gross_profit_is_complete = FALSE`.

### 4.3. Phase 1 Checkout Baseline Scope (SCOPE-01) `[PROPOSED BASELINE — PENDING DEC-05, DEC-08, DEC-09]`
To eliminate ambiguity while product owner decisions remain pending, Phase 1 checkout is locked to the following concrete technical scope (note that cash-only, zero order-level discounts, flat pricing, and unknown cost handling are engineering baselines pending formal product owner decisions):
1. **Payment Methods:** Strictly locked to cash: `payment_method = 'cash'` (Engineering baseline pending DEC-05).
2. **Sale Status:** Strictly locked to completed: `status = 'completed'` (Engineering baseline pending DEC-06).
3. **Tax Handling:** Flat-rate pricing; tax calculation is zero or included in line prices. `shop_settings.tax_info` is an informational header/footer string printed on receipts.
4. **Discounts:** Zero order-level discount engine. Cashier price adjustments occur exclusively via line-item negotiated `unit_sale_price` (as implemented in `EditPricesModal.jsx`).
5. **Custom Items & DEC-08 Policy:** Until DEC-08 is formally decided by the product owner, the Phase 1 engine accepts custom items with `cost_unknown = TRUE`. In accordance with AUD-03, `line_cost = NULL`, `line_gross_profit = NULL`, `sales.total_cost = NULL`, and `sales.gross_profit = NULL`. This allows sales to complete without blocking store operations, while preserving exact financial truth.

---

## 5. Lifecycle Rules: Products, Categories, and Sales

### 5.1. Product Lifecycle & Archival `[PROPOSED REQUIREMENT]`
- **Soft Deletion / Archival:** Products are never permanently deleted from PostgreSQL once active operations begin. Setting `is_active = FALSE` archives the product.
- **Restoration & SKU Conflict Resolution (AUD-08):**
  - Setting `is_active = FALSE` releases that product's normalized SKU for reuse.
  - Setting `is_active = TRUE` attempts to restore an archived product to active inventory.
  - If another active product already owns that normalized SKU, reactivation is **strictly rejected** with `HTTP 409 Conflict` (`"Cannot restore product: SKU is already assigned to an active product"`).
- **Checkout Enforcement:** Archived products (`is_active = FALSE`) **cannot appear in checkout**. Attempting to checkout an archived catalog product causes the transaction to abort with `HTTP 409 Conflict` (`"Product is archived and cannot be sold"`).
- **Referential Protection & Hard Deletion Policy:** Hard deletion of a product row from the database is strictly blocked by foreign key constraints (`ON DELETE RESTRICT`) whenever historical records exist in `sale_items` or `stock_movements`.

### 5.2. Category Lifecycle, Deletion Consistency & Soft Deactivation (CAT-01, AUD-04) `[PROPOSED REQUIREMENT]`
- **Case-Insensitive Uniqueness & Trimming:**
  - Application level: Pydantic input models strip surrounding whitespace (`name.strip()`).
  - Database level: Empty strings are prohibited via CHECK constraint (`CHECK (TRIM(name) != '')`), and case-insensitive uniqueness is enforced:
    ```sql
    CREATE UNIQUE INDEX uq_categories_name_lower ON categories (LOWER(TRIM(name)));
    ```
- **Category Deletion vs. Deactivation Lifecycle:**
  - Foreign key protection: `products.category_id INT NULL REFERENCES categories(id) ON DELETE RESTRICT`.
  - **`DELETE /api/v1/categories/{id}` Execution Rules:**
    1. The server checks whether any products (active or archived) are assigned to the category:
       `SELECT COUNT(*) FROM products WHERE category_id = :id;`
    2. If count $> 0$, the server rejects deletion with `HTTP 409 Conflict` (`"Category cannot be deleted while products are assigned to it"`).
    3. If count $= 0$, the server executes hard deletion (`DELETE FROM categories WHERE id = :id;`), returning `HTTP 204 No Content`.
  - **Soft Deactivation (`is_active = FALSE`):**
    Categories can be set to `is_active = FALSE` via `PUT /api/v1/categories/{id}`. Inactive categories remain associated with existing products but are omitted from active sales register category pickers (`GET /api/v1/categories?is_active=true`).
- **Historical Attribution Preservation:** In `sale_items`, `category_name_snapshot` is permanently captured at checkout. Deleting, renaming, or reassigning a category in the catalog has **zero effect** on past sales records or historical category share reports.
- **SKU Normalization (AUD-08):**
  - The database enforces trimmed, case-insensitive SKU uniqueness only among active products:
    ```sql
    CREATE UNIQUE INDEX uq_products_sku_upper ON products (UPPER(TRIM(sku))) WHERE is_active = TRUE;
    ```

### 5.3. Sales Immutability & Reversal Rules (AUD-02) `[PROPOSED REQUIREMENT]`
- **Immutability Protection Across Architecture Tiers:**
  1. **Application Tier:** The FastAPI router exposes **no update (`PUT/PATCH`) and no delete (`DELETE`) endpoints** for sales or sale line items.
  2. **Database Privileges:** The application's database user role (`lumapos_app`) is granted only `SELECT, INSERT` privileges on `sales` and `sale_items`. No `UPDATE`, `DELETE`, or `TRUNCATE` grants are provided.
  3. **Database Triggers (AUD-02):** Under the current approved baseline, sales records are strictly immutable. Triggers reject **all** updates and deletions unconditionally:
     ```sql
     -- Trigger function preventing sale line item mutation
     CREATE OR REPLACE FUNCTION fn_prevent_sale_items_mutation()
     RETURNS TRIGGER AS $$
     BEGIN
         RAISE EXCEPTION 'Modifications and deletions of sale line items are strictly prohibited.';
     END;
     $$ LANGUAGE plpgsql;

     CREATE TRIGGER trg_sale_items_immutable
     BEFORE UPDATE OR DELETE ON sale_items
     FOR EACH ROW EXECUTE FUNCTION fn_prevent_sale_items_mutation();

     -- Trigger function preventing master sale mutation (Unconditional)
     CREATE OR REPLACE FUNCTION fn_prevent_sales_mutation()
     RETURNS TRIGGER AS $$
     BEGIN
         RAISE EXCEPTION 'Sales records are strictly immutable. Modifications and deletions are prohibited.';
     END;
     $$ LANGUAGE plpgsql;

     CREATE TRIGGER trg_sales_immutable
     BEFORE UPDATE OR DELETE ON sales
     FOR EACH ROW EXECUTE FUNCTION fn_prevent_sales_mutation();
     ```
- **Sales Lifecycle & Undecided Reversals (DEC-06):**
  - All sales are finalized with `status = 'completed'`.
  - Reversals, voids, and refunds remain **UNDECIDED under DEC-06**. Under the current baseline, neither status changes nor `voided_at` transitions are permitted.

---

## 6. Inventory Adjustments & Stock Movement Taxonomy

### 6.1. Concurrency-Safe Stock Adjustments & Zero-Delta Handling (STEP-01) `[PROPOSED REQUIREMENT]`
To prevent lost updates from concurrent cashiers, stock updates must execute inside a single transaction with row-level locking:
1. `SELECT id, stock FROM products WHERE id = :id FOR UPDATE;`
2. `quantity_delta = new_stock - previous_stock;`
3. **Zero-Delta Handling (STEP-01):**
   - If `quantity_delta == 0`:
     - The database transaction does **not** update `products.stock`.
     - The database transaction does **not** insert any row into `stock_movements`.
     - The server returns `HTTP 200 OK` with payload: `{"id": id, "stock": previous_stock, "message": "Stock unchanged"}`.
4. If `quantity_delta != 0`:
   - `UPDATE products SET stock = :new_stock, updated_at = NOW() WHERE id = :id;`
   - `INSERT INTO stock_movements (product_id, product_name_snapshot, sku_snapshot, movement_type, quantity_delta, previous_stock, new_stock, reason, actor_reference, created_at) VALUES (...);`

### 6.2. Movement Reason Taxonomy & Constraints (AUD-05, AUD-07) `[PROPOSED REQUIREMENT]`
The backend strictly categorizes every inventory delta into an explicit movement type:

| Movement Type | Description | Allowed Delta Direction | Triggering Action |
|---|---|---|---|
| `INITIAL_STOCK` | Opening inventory balance when product is created | Positive ($\ge 0, \text{previous} = 0$) | `POST /api/v1/products` |
| `RECEIVING_STOCK` | Stock replenishment from vendor shipments | Positive ($> 0$) | Stock Receiving Entry |
| `COUNT_CORRECTION` | Cycle count or audit discrepancy reconciliation | Positive or Negative ($\ne 0$) | Physical Stock Count Audit / Stepper |
| `DAMAGE_OR_LOSS` | Stock write-off due to damage, breakage, or shrinkage | Negative ($< 0$) | Damaged Goods Write-off |
| `SALE_DEDUCTION` | Automatic stock deduction from completed sale | Negative ($< 0$) | Atomic `POST /api/v1/checkout` |
| `SALE_REVERSAL` | Stock restoration from voided or refunded sale | Positive ($> 0$) | *Strictly Inactive pending DEC-06* |

- **Legacy Stepper Integration (AUD-07):** When the existing mobile client stepper (`PUT /api/v1/products/{id}/stock`) sends `{"stock": newStock}`:
  1. The client **cannot** specify `movement_type`.
  2. The server calculates `quantity_delta = newStock - current_stock`.
  3. If $\Delta \ne 0$, the server enforces `movement_type = 'COUNT_CORRECTION'` and assigns default reason: `"Manual adjustment via inventory stepper"` if omitted.

### 6.3. Stock Mutation Architecture & Enforcement Evaluation (SEC-02) `[PROPOSED REQUIREMENT]`
The architectural audit evaluated two models for controlling mutations to `products.stock`:

#### Option A: Shared Application Service Pattern (Approved Baseline for Single-Counter POS)
- **Mechanism:** A centralized Python service `StockMutationService` encapsulates all stock mutation logic. Both the stepper endpoint (`PUT /api/v1/products/{id}/stock`) and the checkout engine (`POST /api/v1/checkout`) invoke this service within an active `AsyncSession` transaction.
- **Database Grants:** `lumapos_app` is granted `UPDATE` on `products` (required for editing name, prices, stock, and status).
- **Audit Logging:** Every stock modification within the service atomically inserts a corresponding `stock_movements` record.
- **Evaluation:** Provides clean, testable application architecture with zero stored procedure overhead.
- **Threat Model & Residual Risk:** If an attacker achieves arbitrary SQL execution (e.g. through SQL injection), direct `UPDATE products SET stock = X` is permitted by the database role without generating a `stock_movements` row. This risk is mitigated by using SQLAlchemy 2.0 parameterized queries and ORM mappings exclusively.

#### Option B: Database-Enforced Stored Function Pattern (Hardened Alternative)
- **Mechanism:** PostgreSQL column-level privileges revoke `UPDATE (stock)` on `products` from `lumapos_app`. Stock mutations are restricted to a `SECURITY DEFINER` function:
  ```sql
  CREATE OR REPLACE FUNCTION fn_mutate_product_stock(
      p_product_id INT,
      p_new_stock INT,
      p_movement_type VARCHAR(32),
      p_reason VARCHAR(255),
      p_reference_id VARCHAR(64) DEFAULT NULL,
      p_actor VARCHAR(100) DEFAULT NULL
  ) RETURNS INT AS $$
  -- Hardened SECURITY DEFINER implementation
  $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public;
  ```
- **Evaluation:** Provides 100% database-level enforcement against arbitrary SQL, but introduces split business logic, complex debugging, and higher operational overhead.
- **Conclusion:** Option A is the proposed Phase 1 engineering baseline pending ADR-0004 owner decision following the Milestone 2 empirical Proof of Concept. Option B is fully documented as the database-enforced alternative evaluated during the M2 PoC.

---

## 7. Analytics & Timezone Reporting

### 7.1. Timezone-Aware Date Aggregation `[PROPOSED REQUIREMENT]`
- Store operates in configurable wall-clock timezone: `shop_settings.timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Karachi'`.
- Reporting queries convert UTC timestamps to store's local timezone before applying date boundaries:
  ```sql
  WHERE (created_at AT TIME ZONE s.timezone) >= '2026-05-01 00:00:00' 
    AND (created_at AT TIME ZONE s.timezone) < '2026-06-01 00:00:00'
  ```

### 7.2. Analytics Metric Definitions `[PROPOSED REQUIREMENT]`
- **Net Sales:** $\sum \text{sales.total\_amount}$ for all `status = 'completed'` sales within the date boundary.
- **Transactions:** $\text{COUNT}(\text{sales.id})$ for completed sales.
- **Average Bill:** $\text{Net Sales} / \text{Transactions}$ (returns 0.00 if transactions count is 0).
- **Gross Profit & Completeness:**
  $$\text{Gross Profit} = \sum (\text{sale\_items.line\_total} - \text{sale\_items.line\_cost}) \quad \text{for lines where } \text{cost\_unknown} = \text{FALSE}$$
  *If any completed sale in the period has `has_unknown_costs = TRUE`, the analytics response flags `gross_profit_is_complete = FALSE` and returns `unknown_cost_items_count`.*
- **Category Share:**
  - Custom items are grouped under `'Custom Items / Services'`, while uncategorized catalog items are labeled `'Uncategorized'`:
    ```sql
    CASE 
        WHEN is_custom THEN 'Custom Items / Services' 
        ELSE COALESCE(category_name_snapshot, 'Uncategorized') 
    END AS category
    ```
  - Percentages are computed against complete Net Sales denominator so all categories sum to 100%.
- **Weekly Buckets:** Aggregates Net Sales into four weekly periods (Days 1–7, 8–14, 15–21, 22–End of Month).
- **Removal of `current_cart_profit`:** Permanently excluded from backend reporting.

---

## 8. PostgreSQL 18 Relational DDL Schema

### 8.1. Relational Architecture & Invariant Mapping (AUD-11, SEC-01, SEC-03)
The schema enforces integrity through layered controls:
- **Column Constraints:** `NOT NULL`, defaults, and column types.
- **CHECK Constraints:** Intra-row math consistency (`line_total`, `cost_consistency`, `financial_consistency`, `custom_product`, `catalog_cost`).
- **Foreign Keys:** `ON DELETE RESTRICT` preventing accidental or unauthorized cascading deletes.
- **Database Triggers:** Immutability enforcement (`trg_sales_immutable`, `trg_sale_items_immutable`, `trg_stock_movements_immutable`).
- **Transactional Application Logic:** Cross-table aggregate validation ($\text{sales.total\_amount} == \sum \text{line\_total}$, $\text{sales.items\_count} == \sum \text{quantity}$).

```sql
-- PostgreSQL 18 Production Schema for LumaPOS (v2.2.3)

-- 1. Store Receipt & Operational Settings (Singleton)
CREATE TABLE shop_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1,
    shop_name VARCHAR(255) NOT NULL DEFAULT '',
    phone_number VARCHAR(50) NOT NULL DEFAULT '',
    shop_address TEXT NOT NULL DEFAULT '',
    tax_info VARCHAR(100) NOT NULL DEFAULT '',
    logo_url VARCHAR(500) NULL,
    timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Karachi',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_shop_settings_single_row CHECK (id = 1)
);

INSERT INTO shop_settings (id, shop_name, phone_number, shop_address, tax_info, timezone)
VALUES (1, 'LumaPOS Store', '', '', '', 'Asia/Karachi')
ON CONFLICT (id) DO NOTHING;

-- 2. Categories Table
CREATE TABLE categories (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL CHECK (TRIM(name) != ''),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_categories_name_lower ON categories (LOWER(TRIM(name)));

-- 3. Products Table (Soft Delete Support)
CREATE TABLE products (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(255) NOT NULL CHECK (TRIM(name) != ''),
    sku VARCHAR(100) NOT NULL CHECK (TRIM(sku) != ''),
    category_id INT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    cost_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (cost_price >= 0),
    sale_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (sale_price >= 0),
    stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
    min_stock INT NOT NULL DEFAULT 5 CHECK (min_stock >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Partial unique index for active products (AUD-08)
CREATE UNIQUE INDEX uq_products_sku_upper ON products (UPPER(TRIM(sku))) WHERE is_active = TRUE;
CREATE INDEX idx_products_category ON products (category_id);
CREATE INDEX idx_products_active_stock ON products (is_active, stock);

-- 4. Sale Number Sequence (SEQ-01)
CREATE SEQUENCE sale_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;

-- 5. Sales Master Table (Immutable Financial Ledger)
CREATE TABLE sales (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sale_number VARCHAR(64) NOT NULL,
    total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
    items_count INT NOT NULL CHECK (items_count > 0),
    total_cost NUMERIC(12, 2) NULL CHECK (total_cost >= 0),
    gross_profit NUMERIC(12, 2) NULL,
    has_unknown_costs BOOLEAN NOT NULL DEFAULT FALSE,
    payment_method VARCHAR(32) NOT NULL DEFAULT 'cash',
    status VARCHAR(20) NOT NULL DEFAULT 'completed',
    idempotency_key VARCHAR(64) NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    voided_at TIMESTAMPTZ NULL,
    CONSTRAINT uq_sales_sale_number UNIQUE (sale_number),
    CONSTRAINT uq_sales_idempotency UNIQUE (idempotency_key),
    -- Payment method and status constraints (AUD-06)
    CONSTRAINT ck_sales_payment_method CHECK (payment_method IN ('cash')),
    CONSTRAINT ck_sales_status CHECK (status IN ('completed')),
    -- Financial completeness constraint (AUD-03)
    CONSTRAINT ck_sales_financial_consistency CHECK (
        (has_unknown_costs = FALSE AND total_cost IS NOT NULL AND gross_profit IS NOT NULL AND gross_profit = total_amount - total_cost)
        OR
        (has_unknown_costs = TRUE AND total_cost IS NULL AND gross_profit IS NULL)
    )
);
CREATE INDEX idx_sales_created_at ON sales (created_at DESC);
CREATE INDEX idx_sales_status ON sales (status);

-- 6. Sale Line Items (Immutable Historical Snapshots)
CREATE TABLE sale_items (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sale_id BIGINT NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
    product_id INT NULL REFERENCES products(id) ON DELETE RESTRICT,
    item_name VARCHAR(255) NOT NULL CHECK (TRIM(item_name) != ''),
    sku_snapshot VARCHAR(100) NULL,
    category_name_snapshot VARCHAR(100) NULL,
    quantity INT NOT NULL CHECK (quantity > 0),
    unit_sale_price_snapshot NUMERIC(12, 2) NOT NULL CHECK (unit_sale_price_snapshot >= 0),
    unit_cost_price_snapshot NUMERIC(12, 2) NULL CHECK (unit_cost_price_snapshot >= 0),
    cost_unknown BOOLEAN NOT NULL DEFAULT FALSE,
    line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
    line_cost NUMERIC(12, 2) NULL CHECK (line_cost >= 0),
    line_gross_profit NUMERIC(12, 2) NULL,
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Line total consistency constraint
    CONSTRAINT ck_sale_items_line_total CHECK (
        line_total = ROUND(quantity * unit_sale_price_snapshot, 2)
    ),
    -- Cost consistency constraint
    CONSTRAINT ck_sale_items_cost_consistency CHECK (
        (cost_unknown = TRUE AND unit_cost_price_snapshot IS NULL AND line_cost IS NULL AND line_gross_profit IS NULL)
        OR
        (cost_unknown = FALSE AND unit_cost_price_snapshot IS NOT NULL AND line_cost IS NOT NULL AND line_gross_profit IS NOT NULL
         AND line_cost = ROUND(quantity * unit_cost_price_snapshot, 2)
         AND line_gross_profit = line_total - line_cost)
    ),
    -- Custom item vs Catalog product integrity constraint (SEC-03)
    CONSTRAINT ck_sale_items_custom_product CHECK (
        (is_custom = FALSE AND product_id IS NOT NULL)
        OR
        (is_custom = TRUE AND product_id IS NULL)
    ),
    -- Catalog cost integrity constraint (SEC-03)
    CONSTRAINT ck_sale_items_catalog_cost CHECK (
        is_custom = TRUE OR cost_unknown = FALSE
    )
);
CREATE INDEX idx_sale_items_sale ON sale_items (sale_id);
CREATE INDEX idx_sale_items_product ON sale_items (product_id);
CREATE INDEX idx_sale_items_category_snapshot ON sale_items (category_name_snapshot);

-- 7. Stock Movements Audit Ledger
CREATE TABLE stock_movements (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id INT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    product_name_snapshot VARCHAR(255) NOT NULL,
    sku_snapshot VARCHAR(100) NULL,
    movement_type VARCHAR(32) NOT NULL,
    quantity_delta INT NOT NULL,
    previous_stock INT NOT NULL CHECK (previous_stock >= 0),
    new_stock INT NOT NULL CHECK (new_stock >= 0),
    reason VARCHAR(255) NOT NULL,
    reference_id VARCHAR(64) NULL,
    actor_reference VARCHAR(100) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Movement math consistency constraint
    CONSTRAINT ck_stock_movements_delta CHECK (
        quantity_delta = new_stock - previous_stock
    ),
    -- Allowed movement types constraint (AUD-05)
    CONSTRAINT ck_stock_movements_movement_type CHECK (
        movement_type IN ('INITIAL_STOCK', 'RECEIVING_STOCK', 'COUNT_CORRECTION', 'DAMAGE_OR_LOSS', 'SALE_DEDUCTION')
    ),
    -- Movement direction consistency constraint (SALE_REVERSAL excluded per AUD-05)
    CONSTRAINT ck_stock_movements_direction CHECK (
        (movement_type = 'INITIAL_STOCK' AND quantity_delta >= 0 AND previous_stock = 0)
        OR (movement_type = 'RECEIVING_STOCK' AND quantity_delta > 0)
        OR (movement_type = 'COUNT_CORRECTION' AND quantity_delta != 0)
        OR (movement_type = 'DAMAGE_OR_LOSS' AND quantity_delta < 0)
        OR (movement_type = 'SALE_DEDUCTION' AND quantity_delta < 0)
    )
);
CREATE INDEX idx_stock_movements_product ON stock_movements (product_id, created_at DESC);
CREATE INDEX idx_stock_movements_created_at ON stock_movements (created_at DESC);

-- 8. Immutability Triggers (AUD-02, SEC-01)
CREATE OR REPLACE FUNCTION fn_prevent_sales_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Sales records are strictly immutable. Modifications and deletions are prohibited.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sales_immutable
BEFORE UPDATE OR DELETE ON sales
FOR EACH ROW EXECUTE FUNCTION fn_prevent_sales_mutation();

CREATE OR REPLACE FUNCTION fn_prevent_sale_items_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Modifications and deletions of sale line items are strictly prohibited.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sale_items_immutable
BEFORE UPDATE OR DELETE ON sale_items
FOR EACH ROW EXECUTE FUNCTION fn_prevent_sale_items_mutation();

CREATE OR REPLACE FUNCTION fn_prevent_stock_movements_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Stock movement records are strictly immutable. Modifications and deletions are prohibited.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_stock_movements_immutable
BEFORE UPDATE OR DELETE ON stock_movements
FOR EACH ROW EXECUTE FUNCTION fn_prevent_stock_movements_mutation();
```

### 8.2. Database Roles, Ownership & Auditable Privilege Model (ROLE-01, SEC-01)
A production deployment strictly separates schema migration privileges from the runtime connection pool:

```sql
-- Role Setup Script (To be executed by PostgreSQL superuser during environment bootstrap)

-- 1. Create Migration/Admin Role (Object Owner)
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lumapos_admin') THEN
        CREATE ROLE lumapos_admin WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION_ADMIN_SECRET';
    END IF;
END $$;

-- 2. Create Runtime Application Role (Least-Privilege)
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lumapos_app') THEN
        CREATE ROLE lumapos_app WITH LOGIN PASSWORD 'CHANGE_IN_PRODUCTION_APP_SECRET';
    END IF;
END $$;

-- 3. Database Ownership & Schema Privileges
ALTER DATABASE lumapos OWNER TO lumapos_admin;

\connect lumapos

-- Grant schema usage to runtime role
GRANT CONNECT ON DATABASE lumapos TO lumapos_app;
GRANT USAGE ON SCHEMA public TO lumapos_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CREATE ON SCHEMA public TO lumapos_admin;

-- 4. Table Privileges for lumapos_app
-- Mutable catalog and operational tables
GRANT SELECT, INSERT, UPDATE ON TABLE products TO lumapos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE categories TO lumapos_app;
GRANT SELECT, INSERT, UPDATE ON TABLE shop_settings TO lumapos_app;

-- Append-only immutable ledger tables (NO UPDATE, NO DELETE, NO TRUNCATE)
GRANT SELECT, INSERT ON TABLE sales TO lumapos_app;
GRANT SELECT, INSERT ON TABLE sale_items TO lumapos_app;
GRANT SELECT, INSERT ON TABLE stock_movements TO lumapos_app;

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE sales FROM lumapos_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE sale_items FROM lumapos_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE stock_movements FROM lumapos_app;

-- 5. Sequence Privileges
GRANT USAGE, SELECT ON SEQUENCE sale_number_seq TO lumapos_app;
-- Note: GENERATED ALWAYS AS IDENTITY implicit sequences are automatically accessible via table INSERT

-- 6. Trigger Functions Execution
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO lumapos_app;

-- 7. Ensure Default Privileges for Objects Created by lumapos_admin
ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public 
    GRANT SELECT, INSERT ON TABLES TO lumapos_app;
ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public 
    GRANT USAGE, SELECT ON SEQUENCES TO lumapos_app;
ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public 
    GRANT EXECUTE ON FUNCTIONS TO lumapos_app;
```

---

## 9. Complete API Endpoint Specification (AUD-09)

All versioned application endpoints are mounted under the `/api/v1` prefix.

### 9.1. Health & Status
- **`GET /api/v1/health`** (and unversioned alias **`GET /health`**) `[PROPOSED REQUIREMENT]`
  - Purpose: Infrastructure health check for Docker, systemd, and local load balancers.
  - Lifecycle & Milestones:
    - **Milestone 1 (Liveness):** Pre-database application scaffold returns `HTTP 200 OK` with `{"status": "healthy"}`.
    - **Milestone 2+ (Readiness):** Full database-connected health check returns `HTTP 200 OK` with `{"status": "healthy", "database": "connected", "timestamp": "..."}` when connection pool is active; returns `HTTP 503 Service Unavailable` if database check fails.
  - Full Response (200 OK):
    ```json
    {
      "status": "healthy",
      "database": "connected",
      "timestamp": "2026-11-16T00:00:00Z"
    }
    ```

### 9.2. Products & Inventory
- **`GET /api/v1/products`** `[PROPOSED REQUIREMENT]`
  - Query Params: `category_id: Optional[int]`, `query: Optional[str]`, `is_active: bool = True`, `limit: int = 100`, `offset: int = 0`.
  - Response (200 OK): `Array<ProductResponse>`
- **`POST /api/v1/products`** `[PROPOSED REQUIREMENT]`
  - Request: `ProductCreate` (`name`, `sku: Optional[str]`, `category_id: Optional[int]`, `cost_price: Decimal`, `sale_price: Decimal`, `stock: int`, `min_stock: int`). If `sku` is omitted, server generates a unique sequential SKU (`SKU-YYYYMMDD-XXXXX`).
  - Response (201 Created): `ProductResponse`. Errors: `409 Conflict` (Duplicate active SKU), `422 Unprocessable Entity`.
- **`PUT /api/v1/products/{id}/stock`** (AUD-07, STEP-01) `[PROPOSED REQUIREMENT]`
  - Request: `{"stock": int, "reason": Optional[str]}`. Client **cannot** supply `movement_type`.
  - Behavior:
    - Calculates `quantity_delta = stock - current_stock`.
    - If `quantity_delta == 0`: Executes safe no-op. Returns `HTTP 200 OK` with `{"id": int, "stock": int, "message": "Stock unchanged"}`.
    - If `quantity_delta != 0`: Updates stock, assigns `movement_type = 'COUNT_CORRECTION'`, and inserts `stock_movements` record.
  - Response (200 OK): `{"id": int, "stock": int}`.

### 9.3. Categories
- **`GET /api/v1/categories`**: Returns categories array. Query param `is_active: bool = True`.
- **`POST /api/v1/categories`**: `{"name": str}`. Unique trimmed lower check. Returns 201 Created.
- **`PUT /api/v1/categories/{id}`**: `{"name": str, "is_active": Optional[bool]}`. Returns 200 OK.
- **`DELETE /api/v1/categories/{id}`** (AUD-04, CAT-01): Returns 204 No Content. Returns `HTTP 409 Conflict` if any active or archived products are assigned to this category.

### 9.4. Checkout
- **`POST /api/v1/checkout`** `[OWNER APPROVED]`
  - Request: Validated itemized schema (Section 3.2).
  - Validation: Validates all calculated results against destination `NUMERIC(12, 2)` bounds, returning `HTTP 422` on overflow.
  - Concurrency: Acquires locks via `ORDER BY id ASC FOR UPDATE`; executes bounded 3-attempt retry on `SQLSTATE 40P01`.
  - Response (201 Created):
    ```json
    {
      "id": 104,
      "sale_number": "SALE-20261116-000104",
      "total_amount": 1900.00,
      "items_count": 3,
      "status": "completed",
      "created_at": "2026-11-16T00:00:00Z"
    }
    ```
  - Errors: `409 Conflict` (Insufficient stock or idempotency mismatch), `422 Unprocessable Entity` (Assertion mismatch, overflow, or unitemized cart).

### 9.5. Sales Query Endpoints
- **`GET /api/v1/sales`** `[PROPOSED REQUIREMENT]`
  - Query Parameters: `limit: int = 50`, `offset: int = 0`, `start_date: Optional[str]`, `end_date: Optional[str]`, `payment_method: Optional[str]`.
  - Response (200 OK):
    ```json
    {
      "total": 1284,
      "items": [
        {
          "id": 104,
          "sale_number": "SALE-20261116-000104",
          "total_amount": 1900.00,
          "items_count": 3,
          "payment_method": "cash",
          "status": "completed",
          "has_unknown_costs": false,
          "created_at": "2026-11-16T00:00:00Z"
        }
      ]
    }
    ```
- **`GET /api/v1/sales/{id}`** `[PROPOSED REQUIREMENT]`
  - Response (200 OK): Complete itemized sale with line snapshots.
  - Error: `404 Not Found` if sale ID does not exist.

### 9.6. Analytics & Reports
- **`GET /api/v1/analysis`** `[PROPOSED REQUIREMENT]`
  - Query Params: `month: Optional[int]`, `year: Optional[int]`.
  - Response (200 OK): Financial metrics, category share (including `'Custom Items / Services'`), weekly bar buckets.

### 9.7. Settings & Logo
- **`GET /api/v1/settings`**: Returns store settings singleton.
- **`PUT /api/v1/settings`**: Updates store settings via JSON.
- **`POST /api/v1/settings/logo`**: `multipart/form-data` with `file`. Returns `{"logo_url": str}`.

---

## 10. Approved Backend Technology Architecture: FastAPI & PostgreSQL 18

### 10.1. Approved Technology Decisions `[OWNER APPROVED]`
- **Framework:** **FastAPI (Python 3.12+) — OWNER APPROVED**
- **Database:** **PostgreSQL 18 — OWNER APPROVED**
- **Driver & ORM:** `asyncpg` + `SQLAlchemy 2.0` (asynchronous mode)
- **Migrations:** `Alembic` (configured for asynchronous migrations)
- **Data Validation:** `Pydantic v2`
- **Application Server:** `Uvicorn[standard]`

### 10.2. Modular Monolith Architecture Layout
```text
backend/
├── app/
│   ├── main.py                     # App factory; mounts v1_router at /api/v1 and health at /health
│   ├── api/
│   │   ├── deps.py                 # AsyncSession dependency injection
│   │   └── v1/
│   │       ├── router.py           # Top-level v1 router mounting sub-routers
│   │       └── endpoints/
│   │           ├── health.py       # GET /api/v1/health
│   │           ├── products.py     # /api/v1/products, /api/v1/products/{id}/stock
│   │           ├── categories.py   # /api/v1/categories
│   │           ├── checkout.py     # POST /api/v1/checkout
│   │           ├── sales.py        # GET /api/v1/sales, GET /api/v1/sales/{id}
│   │           ├── analysis.py     # GET /api/v1/analysis
│   │           └── settings.py     # /api/v1/settings, /api/v1/settings/logo
│   ├── core/
│   │   ├── config.py               # Pydantic Settings (.env management)
│   │   ├── database.py             # async_engine, async_sessionmaker, Base
│   │   └── exceptions.py           # Custom POS exceptions & HTTP error formatting
│   ├── models/                     # SQLAlchemy 2.0 async declarative models
│   ├── schemas/                    # Pydantic v2 request/response schemas
│   └── services/                   # Business logic (CheckoutEngine, StockMutationService)
├── alembic/                        # Async migration scripts
├── tests/                          # pytest, pytest-asyncio, httpx AsyncClient
├── requirements.txt
├── .env.example
└── README.md
```

---

## 11. Product Owner Decision Register

| Decision ID | Topic | Status | Owner Decision / Requirements Guidance | Can Foundations Proceed? |
|---|---|---|---|---|
| **TECH-01** | **Backend Framework** | **OWNER APPROVED** | **FastAPI (Python 3.12+)** is approved. | ✅ Yes |
| **TECH-02** | **Database Engine** | **OWNER APPROVED** | **PostgreSQL 18** is approved. | ✅ Yes |
| **DEC-01** | **Itemized Checkout Mandate** | **OWNER APPROVED** | **Mandatory before the first working backend release.** The backend strictly requires cart line items; aggregate-only checkouts will be rejected with HTTP 422. `RegisterScreen.jsx#L139` must be updated prior to backend integration. | ✅ Yes |
| **DEC-02** | **Authentication Architecture** | **UNDECIDED** | **Pending Owner Decision.** Options under review: (A) 4-digit Cashier PINs; (B) Terminal API Key per device; (C) Open unauthenticated LAN access with high risk warning. Authentication must not be implemented until approved. | ✅ Yes (Foundations do not require auth) |
| **DEC-03** | **Offline Sales Operation** | **UNDECIDED** | **Pending Owner Decision.** Options under review: (A) Online-LAN only for pilot release; (B) Local SQLite offline sales queue with background synchronization. | ✅ Yes (Backend API contract is identical) |
| **DEC-04** | **Hardware Peripherals** | **UNDECIDED** | **Pending Owner Decision.** Specific ESC/POS thermal printer models (Bluetooth vs. USB vs. LAN) and barcode scanner integration models require hardware inventory confirmation. | ✅ Yes (Peripheral layer isolated to client) |
| **DEC-05** | **Tax and Order Discounts** | **UNDECIDED** | **Pending Owner Decision.** Flat prices with manual overrides currently in use. Phase 1 baseline adopts zero order-level discounts and tax-inclusive flat prices. | ✅ Yes (Baseline handles flat snapshots) |
| **DEC-06** | **Refunds, Voids & Returns** | **UNDECIDED** | **Pending Owner Decision.** Sale voiding and stock reversals remain disabled. Under current baseline, all completed sales are strictly immutable (`status = 'completed'`). | ✅ Yes (Baseline enforces immutability) |
| **DEC-07** | **Multi-Store Scaling** | **UNDECIDED** | **Pending Owner Decision.** Confirm whether LumaPOS remains strictly single-counter or if a multi-branch schema (`store_id` on all tables) is required. | ✅ Yes (Single-counter schema is baseline) |
| **DEC-08** | **Unknown Custom Item Cost Policy** | **UNDECIDED** | **Pending Owner Decision.** Phase 1 baseline accepts custom items with `cost_unknown = TRUE`, setting `total_cost = NULL` and `gross_profit = NULL`. Options: (A) Permit checkout and report partial gross profit; (B) Permit checkout assuming 0 cost; (C) Mandate cost entry before checkout. | ✅ Yes (Baseline schema supports all options) |

---

## 12. Required Frontend Changes (Before Full Integration)

| File Location | Line Number | Current Code | Required Change | Rationale |
|---|---|---|---|---|
| `src/services/api.js` | Line 4 | `baseURL: 'http://192.168.0.101:8000'` | `baseURL: `${API_BASE_URL \|\| 'http://192.168.0.101:8000'}/api/v1`` | Points all API calls to versioned `/api/v1` endpoints with configurable host (AUD-09). |
| `src/screens/RegisterScreen.jsx` | Line 139 | `await checkoutService.processCheckout(totalPrice, totalItems);` | Pass items and UUID: `checkoutService.processCheckout({ idempotency_key: uuidv4(), total_amount: totalPrice, payment_method: 'cash', items: formatCart(cart) })` | Transmits complete cart line items and client UUID. Mandatory per DEC-01. |
| `src/services/api.js` | Lines 56–59 | `processCheckout: async (total_amount, items_count) => ...` | Update payload: `processCheckout: async (checkoutData) => (await api.post('/checkout', checkoutData)).data` | Transmits itemized payload to `/api/v1/checkout`. |
| `src/screens/InventoryScreen.jsx` | Line 92 | `category: category.trim() \|\| 'General'` | Change payload key: `category_id: selectedCategoryId` | Products require integer foreign key reference, not category string. |
| `src/screens/InventoryScreen.jsx` | Line 91 | `sku: \`SKU-\${Date.now().toString().slice(-6)}\`` | Allow manual entry or omit to let server generate collision-resistant SKU | Fixes 16.6-minute cyclical timestamp collision flaw. |
| `src/screens/RegisterScreen.jsx` | Line 13 | `const CATEGORIES = ['All', 'Mobile', ...];` | Dynamically fetch: Load categories via `categoryService.getCategories()` | Enables dynamic backend categories on the register. |
| `src/screens/InventoryScreen.jsx` | Line 261 | `<TextInput placeholder="Type any category" ... />` | Replace with Category Picker dropdown populated by `GET /api/v1/categories` | Prevents category typo duplication and normalizes references. |
| `src/screens/AnalysisScreen.jsx` | Line 42 | `// const res = await api.get('/analysis');` | Uncomment line and bind response data to dashboard state | Connects live performance dashboard to backend aggregations. |
| `src/screens/ProfileScreen.jsx` | Line 156 | `<TouchableOpacity style={styles.uploadBox}>` | Connect to `react-native-image-picker` and upload via `POST /api/v1/settings/logo` | Enables real store logo upload for printed receipts. |

---

## 13. Approved Implementation Roadmap

```mermaid
flowchart LR
    PhaseA[Phase A: Foundation<br>FastAPI + Health] --> PhaseB[Phase B: Database<br>PostgreSQL 18 + Alembic]
    PhaseB --> PhaseC[Phase C: Catalog<br>Products + Categories + Settings]
    PhaseC --> PhaseD[Phase D: Checkout & Sales<br>Mandatory Itemization + Sales API]
    PhaseD --> PhaseE[Phase E: Analytics<br>Timezone Aggregations + Reports]
    PhaseE --> PhaseF[Phase F: Device Integration<br>Android Phone Verification]
```

- **Phase A — Foundation:** FastAPI application scaffold (Python 3.12+), Pydantic v2 settings, structured logging, health probes (`GET /api/v1/health` and `/health`).
- **Phase B — Database Schema:** PostgreSQL 18 connection pool (`asyncpg`), SQLAlchemy 2.0 async models, Alembic migrations for all 6 tables and `sale_number_seq` with standardized financial snapshots, unique lower category index, partial upper SKU index (`WHERE is_active = TRUE`), cross-field integrity constraints, and unconditional immutability triggers on `sales`, `sale_items`, and `stock_movements`.
- **Phase C — Catalog & Settings:** Endpoints for `/api/v1/categories`, `/api/v1/products`, `/api/v1/products/{id}/stock` (controlled `COUNT_CORRECTION` movement auditing with zero-delta no-op), and `/api/v1/settings`.
- **Phase D — Transactional Checkout Engine & Sales:** `POST /api/v1/checkout` with mandatory itemization, deterministic ascending row locking (`ORDER BY id ASC FOR UPDATE`), bounded deadlock retry, atomic inventory reduction, canonical SHA-256 idempotency verification, pre-insertion financial overflow validation, `stock_movements` audit logging, and `GET /api/v1/sales` / `GET /api/v1/sales/{id}` query endpoints.
- **Phase E — Analytics:** `GET /api/v1/analysis` aggregation queries for revenue, gross margin (handling unknown costs), category share (grouping custom items), and weekly buckets.
- **Phase F — Mobile Integration:** End-to-end integration and physical Android device verification over the local Wi-Fi network.

---

*Canonical requirements specification updated to v2.2.3 and frozen for development authorization.*
