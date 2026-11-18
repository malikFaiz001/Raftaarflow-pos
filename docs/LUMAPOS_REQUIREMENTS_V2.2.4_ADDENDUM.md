# LumaPOS — Requirements Specification v2.2.4 Technical Addendum (Proposed)

**Document Identifier:** `docs/LUMAPOS_REQUIREMENTS_V2.2.4_ADDENDUM.md`  
**Target Workspace:** `E:\pos system by bitneks`  
**Base Canonical Specification:** `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` (v2.2.3 — FROZEN)  
**Status:** PROPOSED TECHNICAL ADDENDUM — PENDING OWNER ADOPTION (NOT YET ADOPTED)  
**Date:** 2026-11-16  
**Auditor / Architect:** Senior Backend Architect, Application Security Reviewer & Independent Technical Auditor  

---

## 1. Scope, Purpose & Governance

This document constitutes the **proposed v2.2.4 Technical Addendum** to the canonical LumaPOS Backend Requirements Specification v2.2.3.

> [!IMPORTANT]
> **Governance and Baseline Rule:**
> - Canonical Specification v2.2.3 (`docs/LUMAPOS_BACKEND_REQUIREMENTS.md`) remains **FROZEN** and is not directly edited or replaced by this addendum.
> - This Addendum is **PROPOSED** and does not constitute an adopted specification until formal written product owner sign-off.
> - Any requirement herein that clarifies, refines, or supplements v2.2.3 is explicitly cataloged under Standard Corrections **SC-01 through SC-19**.
> - Where an SC item introduces an architectural choice or business rule requiring explicit owner confirmation (e.g., SC-10, SC-15, SC-16, SC-19), it is strictly classified as requiring owner approval before implementation in its respective milestone.
> - All verification statuses are evidence-based; technical designs are not marked verified merely because they follow standard engineering patterns.

---

## 2. Standard Corrections Matrix (SC-01 through SC-19)

| ID | Title | Affected v2.2.3 Section | Target Milestone | Evidence-Based Verification Status | Owner Approval Required? |
|---|---|---|---|---|---|
| **SC-01** | Orchestration Layer (`app/use_cases/`) & Dependency Direction | Section 10.2 | M1 / M3 | **Technically reasoned** | No (Technical Architecture) |
| **SC-02** | Transaction Ownership & Unit of Work (`apply_within(uow)`) | Section 6.1, 10.2 | M2 / M4 / M5 | **Technically reasoned** | No (Technical Default) |
| **SC-03** | Product Creation & `INITIAL_STOCK` Atomic Coordination | Section 6.2, 8.1, 9.2 | M3 | **Technically reasoned** | No (Data Integrity) |
| **SC-04** | Monetary Constants & Exact Boundary Validation | Section 3.2, 4.2 | M1 / M5 | **Technically reasoned** | No (Overflow Defense) |
| **SC-05** | Strict Two-Decimal Scale Validation (No Silent Rounding) | Section 3.2 | M1 / M3 / M5 | **Technically reasoned** | No (Technical Precision) |
| **SC-06** | Deterministic Ascending Row Locking (`ORDER BY id ASC`) | Section 3.4 | M5 | **Technically reasoned** | No (Technical Default) |
| **SC-07** | Cart Line Duplicate Product Quantity Aggregation | Section 3.2, 3.4 | M5 | **Technically reasoned** | No (Business Logic) |
| **SC-08** | Two-Integer Advisory Lock Idempotency & Collision Defense | Section 3.3 | M6 | **Technically reasoned (Pending M6 tests)** | No (Concurrency Defense) |
| **SC-09** | Stock Movement Ledger Immutability & Privilege Revocation | Section 5.3, 8.1, 8.2 | M2 | **Technically reasoned (Pending M2 DB test)** | No (Security Baseline) |
| **SC-10** | Stock Mutation Enforcement Architecture & M2 PoC (ADR-0004) | Section 6.3 | M2 (PoC) / M4 | **Pending (PostgreSQL 18 PoC pending in M2)** | **YES (Owner/Lead Decision Required)** |
| **SC-11** | Zero-Delta Stock Adjustment as Successful No-Op | Section 6.1, 9.2 | M4 | **Technically reasoned (Client context noted; M4 test pending)** | No (Technical Default) |
| **SC-12** | Non-Truncating Sale Number Generation (Python Format) | Section 3.5, 8.1 | M5 | **Technically reasoned** | No (Technical Precision) |
| **SC-13** | Collision-Resistant SKU Generation & Active Uniqueness | Section 5.1, 8.1, 9.2 | M3 | **Technically reasoned (Client context noted; M3 test pending)** | No (Data Integrity) |
| **SC-14** | Category Lifecycle & Deactivation Consistency | Section 5.2, 9.3 | M3 | **Technically reasoned (Client context noted; M3 test pending)** | No (Relational Consistency) |
| **SC-15** | Bounded Deadlock Retry Policy (`40P01` Only) | Section 3.4 | M6 | **Proposed; Owner approval pending (Technically reasoned)** | **YES (Owner Approval)** |
| **SC-16** | Payment Method Baseline Clarification | Section 3.2, 4.3, 11 | M5 | **Engineering baseline — not owner approved; Pending (DEC-09)** | **YES (Owner Approval - DEC-09)** |
| **SC-17** | Sale Items Cross-Field Integrity Constraints | Section 8.1 | M2 | **Technically reasoned (Pending M2 DB test)** | No (Data Integrity) |
| **SC-18** | PostgreSQL Role Privilege Model & Default Privileges Scope | Section 8.2 | M2 | **Technically reasoned (Pending M2 role test)** | No (Security Baseline) |
| **SC-19** | Money JSON Representation & M1 Client Spike (ADR-0006) | Section 3.2, 10.2 | M1 (Spike) / M5 | **Pending (Hermes spike pending in M1)** | **YES (Owner Approval)** |

---

## 3. Normative Specifications

### SC-01: Orchestration Layer (`app/use_cases/`) & Dependency Direction
- **Affected v2.2.3 Section:** Section 10.2 (Architecture Layout).
- **Original Issue:** v2.2.3 depicted routers directly importing domain services, creating ambiguity over where transaction boundaries, multi-service orchestration, and cross-aggregate validations reside.
- **Normative Requirement:**
  1. The backend application introduces a mandatory orchestration layer located at `app/use_cases/`.
  2. Strict dependency direction:
     $$\text{API Endpoints (Routers)} \longrightarrow \text{Use Cases} \longrightarrow \text{Domain Services / Repositories} \longrightarrow \text{SQLAlchemy Models}$$
  3. API routers are strictly restricted to HTTP request deserialization, status code mapping, and response serialization. Routers must never execute raw database transactions or coordinate multiple services directly.
  4. Use cases encapsulate business workflows (e.g. `CheckoutUseCase`, `AdjustStockUseCase`, `CreateProductUseCase`).
- **Milestone:** M1 (scaffold), M3 (catalog), M4 (stock), M5 (checkout).
- **Verification Status:** **Technically reasoned.**
- **Required Automated Verification:** Static architecture import-linter test asserting that endpoint modules import exclusively from `app.schemas` and `app.use_cases`.
- **Owner Approval Required:** No.

---

### SC-02: Transaction Ownership & Unit of Work (`apply_within(uow)`)
- **Affected v2.2.3 Section:** Section 6.1 (Stock Adjustments), Section 10.2.
- **Original Issue:** Individual domain services (e.g., `StockMutationService`) managing their own database transactions make it impossible to compose multi-service workflows (such as checkout deducting stock and creating sales) into a single atomic ACID transaction.
- **Normative Requirement:**
  1. The outermost use case owns exactly one **Unit of Work** (`uow`) wrapping an active SQLAlchemy `AsyncSession` transaction:
     ```python
     async with uow.transaction():
         # All domain operations execute within this boundary
     ```
  2. Domain services (e.g. `StockMutationService`, `PricingService`) must be stateless and must accept the active unit of work or session:
     ```python
     await stock_service.apply_within(uow, product_id=pid, delta=qty_delta, ...)
     ```
  3. Domain services must **never** call `session.commit()` or `session.rollback()` independently.
- **Milestone:** M2 (UoW pattern), M4 (stock), M5 (checkout).
- **Verification Status:** **Technically reasoned.**
- **Required Automated Verification:** Unit test verifying that an exception raised in `CheckoutUseCase` after stock deduction rolls back both the product stock change and the sale record atomically.
- **Owner Approval Required:** No.

---

### SC-03: Product Creation & `INITIAL_STOCK` Atomic Coordination
- **Affected v2.2.3 Section:** Section 6.2 (Movement Reason Taxonomy), Section 8.1, Section 9.2.
- **Original Issue:** v2.2.3 specifies `movement_type = 'INITIAL_STOCK'` with $\Delta \ge 0, \text{previous} = 0$, but does not define how `POST /api/v1/products` coordinates inserting the product row and the movement row.
- **Normative Requirement:**
  1. In `CreateProductUseCase`, when a product is created with initial `stock > 0`:
     - The product row is inserted into `products`.
     - An initial stock movement row is inserted into `stock_movements`:
       ```python
       stock_movement = StockMovement(
           product_id=product.id,
           product_name_snapshot=product.name,
           sku_snapshot=product.sku,
           movement_type="INITIAL_STOCK",
           quantity_delta=product.stock,
           previous_stock=0,
           new_stock=product.stock,
           reason="Initial inventory opening balance",
           created_at=datetime.now(timezone.utc)
       )
       ```
     - Both inserts execute within the same Unit of Work transaction.
  2. If `stock == 0` upon creation, no movement row is inserted, preserving the invariant that `quantity_delta != 0` for operational movement auditing.
- **Milestone:** M3 (Catalog APIs).
- **Verification Status:** **Technically reasoned.**
- **Required Automated Verification:** Integration test calling `POST /api/v1/products` with `stock: 25`; asserts product exists and exactly one `INITIAL_STOCK` movement record exists with `quantity_delta = 25, previous_stock = 0, new_stock = 25`.
- **Owner Approval Required:** No.

---

### SC-04: Monetary Constants & Exact Boundary Validation
- **Affected v2.2.3 Section:** Section 3.2 (Bounded Inputs), Section 4.2.
- **Original Issue:** Input caps and destination column storage bounds were conflated, risking unhandled `SQLSTATE 22003` numeric field overflow exceptions.
- **Normative Requirement:**
  1. The application defines explicit, exact monetary boundary constants distinguishing input limits from destination storage limits:
     ```python
     MAX_INPUT_MONEY = Decimal("99999999.99")      # Maximum single input: 99,999,999.99 (99.99 million)
     MAX_DATABASE_MONEY = Decimal("9999999999.99") # Maximum storage in NUMERIC(12,2): 9,999,999,999.99 (9.99 billion)
     MIN_DATABASE_MONEY = Decimal("-9999999999.99")# Minimum storage in NUMERIC(12,2): -9,999,999,999.99
     ```
  2. **Input Validation:** Client-provided inputs (`unit_sale_price`, `unit_cost_price`, `cost_price`, `sale_price`) exceeding `MAX_INPUT_MONEY` are rejected at the Pydantic schema validation boundary with `HTTP 422 Unprocessable Entity`.
  3. **Arithmetic & Precision Rules:**
     - Strict `decimal.Decimal` arithmetic throughout; IEEE-754 binary floating-point numbers (`float`) are strictly prohibited for monetary calculations.
     - Reject `NaN`, `+Infinity`, and `-Infinity`.
     - Two-decimal scale validation: numbers with $> 2$ decimal places are rejected with `HTTP 422` (no silent rounding).
  4. **Pre-Persistence Validation of All Calculated Values:** Every server-calculated monetary value must be validated against destination `NUMERIC(12, 2)` bounds before SQL execution:
     $$\text{MIN\_DATABASE\_MONEY} \le \text{calculated\_value} \le \text{MAX\_DATABASE\_MONEY}$$
     This applies independently to:
     - Individual sale-line totals (`line_total = quantity * unit_sale_price`)
     - Individual sale-line costs (`line_cost = quantity * unit_cost_price`)
     - Individual sale-line gross profits (`line_gross_profit = line_total - line_cost`)
     - Sale subtotals
     - Discounts, when defined
     - Taxes, when defined
     - Final sale totals (`total_amount = sum(line_total)`)
     - Final sale costs (`total_cost = sum(line_cost)`)
     - Final gross profits (`gross_profit = total_amount - total_cost`)
     - Any other persisted monetary aggregate.
  5. **Independent Calculation Defense:** Valid inputs do not guarantee a valid aggregate. If any calculated value is strictly $> \text{MAX\_DATABASE\_MONEY}$ (`9,999,999,999.99`) or strictly $< \text{MIN\_DATABASE\_MONEY}$, the transaction aborts with `HTTP 422 Unprocessable Entity` (`"Calculated total exceeds maximum monetary storage limit"`), preventing an unhandled database overflow.
  6. **Exact Limit Guarantee:** The threshold is strictly the exact database maximum (`9,999,999,999.99`), **never a rounded $10^{10}$ approximation**. No arbitrary lower business cap is introduced.
- **Milestone:** M1 (constants), M3 (products), M5 (checkout).
- **Verification Status:** **Technically reasoned.** (Derived from relational storage limits and decimal arithmetic analysis; live API integration tests pending M1/M5).
- **Required Automated Verification:** Test asserting `POST /api/v1/checkout` with line producing total $> 9,999,999,999.99$ returns `HTTP 422` and logs no database exception.
- **Owner Approval Required:** No.

---

### SC-05: Strict Two-Decimal Scale Validation (No Silent Rounding)
- **Affected v2.2.3 Section:** Section 3.2 (Server-Authoritative Financial Calculations).
- **Original Issue:** Silently rounding client financial inputs with $> 2$ decimal places (e.g. `10.999`) can hide client-server precision mismatches.
- **Normative Requirement:**
  1. All incoming monetary fields in Pydantic schemas must validate that the number of fractional decimal digits is strictly $\le 2$:
     ```python
     if value.as_tuple().exponent < -2:
         raise ValueError("Monetary values must have at most 2 decimal places")
     ```
  2. The server must **never** silently round incoming prices. Any payload with excess scale must be rejected with `HTTP 422 Unprocessable Entity`.
- **Milestone:** M1 (common schemas).
- **Verification Status:** **Technically reasoned.**
- **Required Automated Verification:** Pydantic schema unit test asserting `"850.555"` raises validation error; `"850.50"` and `"850"` pass cleanly.
- **Owner Approval Required:** No.

---

### SC-06: Deterministic Ascending Row Locking (`ORDER BY id ASC`)
- **Affected v2.2.3 Section:** Section 3.4 (Concurrency Control & Pessimistic Row Locking).
- **Original Issue:** Locking catalog products in arbitrary order during multi-item checkouts allows concurrent transactions to acquire locks in opposing orders, causing circular-wait deadlocks.
- **Normative Requirement:**
  1. In `CheckoutUseCase`, catalog product IDs must be deduplicated and sorted in strict ascending integer order:
     ```python
     sorted_product_ids = sorted(list({item.product_id for item in cart.items if item.product_id is not None}))
     ```
  2. Products must be locked using:
     ```sql
     SELECT id, stock, cost_price, is_active 
     FROM products 
     WHERE id = ANY(:sorted_product_ids) 
     ORDER BY id ASC 
     FOR UPDATE;
     ```
  3. No catalog product row may be locked outside this sorted sequence during checkout.
- **Milestone:** M5 (Checkout engine).
- **Verification Status:** **Technically reasoned.**
- **Required Automated Verification:** Integration concurrency test simulating two simultaneous checkouts with cart lines `[Product A, Product B]` and `[Product B, Product A]`; asserts zero deadlocks occur between the transactions.
- **Owner Approval Required:** No.

---

### SC-07: Cart Line Duplicate Product Quantity Aggregation
- **Affected v2.2.3 Section:** Section 3.2, 3.4.
- **Original Issue:** A customer cart may contain multiple lines for the same catalog product (e.g., standard price and negotiated discount price). Evaluating stock per-line causes duplicate locking and false-positive availability checks.
- **Normative Requirement:**
  1. When validating and deducting stock, `CheckoutUseCase` aggregates quantities for identical `product_id`s:
     $$\text{total\_required}(p) = \sum_{i \in \text{items}, i.\text{product\_id} = p} i.\text{quantity}$$
  2. Total required quantity is compared once against the locked `products.stock`.
  3. Inventory deduction updates `products.stock` exactly once per distinct product:
     $$\text{new\_stock}(p) = \text{locked\_stock}(p) - \text{total\_required}(p)$$
  4. Each distinct cart line item is preserved as an individual historical row in `sale_items` with its own negotiated `unit_sale_price_snapshot`.
- **Milestone:** M5 (Checkout engine).
- **Verification Status:** **Technically reasoned.**
- **Required Automated Verification:** Checkout test with two lines for Product 1 (qty 3 @ Rs. 100, qty 2 @ Rs. 90, stock 4) $\implies$ rejected with 409 Conflict (needs 5, has 4). With stock 5 $\implies$ succeeds, stock becomes 0, two `sale_items` rows created.
- **Owner Approval Required:** No.

---

### SC-08: Two-Integer Advisory Lock Idempotency & Collision Defense
- **Affected v2.2.3 Section:** Section 3.3 (Deterministic Idempotency Canonicalization).
- **Original Issue:** Uncoordinated checkout requests could race between product row locking and sale insertion. Relying on single-integer `hashtext()` without a namespace risked advisory lock collisions with other subsystems.
- **Normative Requirement:**
  1. **Mandatory Execution Ordering:**
     - **Step 1:** Validate and obtain the client-provided `idempotency_key` (enforcing max length of 64 characters).
     - **Step 2:** Calculate the deterministic advisory-lock key hash integer using SHA-256.
     - **Step 3:** Acquire the PostgreSQL transaction-scoped two-integer advisory lock (`pg_advisory_xact_lock(104, key_hash)`).
     - **Step 4:** Query the database for an existing sale by the **exact string** `idempotency_key` (never by hash).
     - **Step 5:** If an existing record is found:
       - Compare canonical SHA-256 `payload_hash`:
         - If matching: return the existing committed sale (HTTP 200 OK) with **zero additional stock deductions**.
         - If different: return `HTTP 409 Conflict` (`"Idempotency key reuse violation with altered payload"`).
     - **Step 6:** Only if the key is new, acquire pessimistic row locks on catalog products in strict ascending ID order (`ORDER BY id ASC FOR UPDATE`).
     - **Step 7:** Validate available stock, calculate line totals, subtotals, and profits, and validate bounds.
     - **Step 8:** Atomically persist the sale, sale lines, stock movements, and idempotency record within the same transaction.
     - **Step 9:** Retain the unique database constraint `uq_sales_idempotency` as the final race-condition safeguard.
  2. **Explicit Hash Implementation:**
     - For the two-integer advisory lock `pg_advisory_xact_lock(namespace_int, key_hash_int)`:
       - **Namespace integer:** Constant integer `104` (dedicated to LumaPOS checkout idempotency).
       - **Hash algorithm:** SHA-256.
       - **Input:** Exact UTF-8 bytes of the validated `idempotency_key` string.
       - **Extraction:** First 4 digest bytes.
       - **Byte order:** Big-endian.
       - **Conversion:** Signed 32-bit integer (`-2,147,483,648` to `2,147,483,647`).
       - **Equivalent Python Calculation:**
         ```python
         key_hash = int.from_bytes(
             hashlib.sha256(key.encode("utf-8")).digest()[:4],
             byteorder="big",
             signed=True
         )
         ```
       - **PostgreSQL Invocation:**
         ```sql
         SELECT pg_advisory_xact_lock(104, :key_hash);
         ```
     - Language-dependent hashes, unparameterized hashes, and PostgreSQL `hashtext()` are strictly prohibited.
  3. **Critical Correctness & Collision Invariants:**
     - **Exact-Key Lookup:** The database query must compare the actual `idempotency_key` string, never merely its hash. The hash is never used as the primary identity of an idempotency record.
     - **Unique Constraint:** The unique database constraint `uq_sales_idempotency` on `sales.idempotency_key` remains mandatory.
     - **Hash Collisions:** A 32-bit hash collision between different keys will merely cause temporary serialization (one waits for the other to commit/rollback). A hash collision **never** causes one request to receive another request's sale, because Step 4 queries by the exact string key.
     - **Deterministic Invariant:** The identical deterministic algorithm must be executed for every checkout request.
- **Milestone:** M6 (Idempotency engine).
- **Verification Status:** **Technically reasoned (Implementation pending M6 backend integration tests).**
- **Required Automated Verification:** Concurrency test sending 10 simultaneous identical checkout requests with the same `idempotency_key`; exactly one creates a sale; 9 return HTTP 200 with matching sale record; exactly one stock deduction occurs; simulated hash collision tests verifying serialized execution without data leakage.
- **Owner Approval Required:** No.

---

### SC-09: Stock Movement Ledger Immutability & Privilege Revocation
- **Affected v2.2.3 Section:** Section 5.3, 8.1, 8.2.
- **Original Issue:** v2.2.2 lacked a database trigger on `stock_movements` and granted `UPDATE` to the runtime role.
- **Normative Requirement:**
  1. The database trigger `trg_stock_movements_immutable` unconditionally raises an exception on any `UPDATE` or `DELETE`:
     ```sql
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
  2. Database permissions for `lumapos_app` strictly exclude `UPDATE`, `DELETE`, and `TRUNCATE` on `stock_movements`.
- **Milestone:** M2 (Database foundation).
- **Verification Status:** **Technically reasoned (Database execution pending in Milestone 2).**
- **Required Automated Verification:** Integration test executing `UPDATE stock_movements SET quantity_delta = 0` as `lumapos_app`; asserts PostgreSQL exception is raised.
- **Owner Approval Required:** No.

---

### SC-10: Stock Mutation Enforcement Architecture & M2 Proof of Concept (ADR-0004)
- **Affected v2.2.3 Section:** Section 6.3 (Stock Mutation Architecture).
- **Original Issue:** Previous reports conflated application-level encapsulation with database enforcement and claimed unapproved owner risk acceptance.
- **Normative Requirement:**
  1. Retain ADR-0004 strictly in status:
     $$\text{PROPOSED — OWNER/LEAD DECISION REQUIRED}$$
  2. In Milestone 2, engineering will execute a comprehensive empirical Proof of Concept on PostgreSQL 18 comparing the two actual architectural alternatives:
     - **Option A — Database-Enforced Stock/Ledger Consistency:**
       - Application uses a single-writer stock mutation architecture.
       - A PostgreSQL deferred constraint trigger enforces strict mathematical consistency between `products.stock` changes and corresponding `stock_movements` ledger rows.
       - The trigger validates the invariant at transaction completion (`INITIALLY DEFERRED`).
       - Application-level encapsulation alone is recognized as insufficient; the database trigger serves as the authoritative enforcement mechanism against standard application DML (noting that triggers enforce consistency against application DML, but database superuser operations, schema migrations, and trigger configuration remain distinct administrative boundaries; Option A is not described as absolutely tamper-proof).
     - **Option B — Restricted `SECURITY DEFINER` Stock Mutation:**
       - Direct `UPDATE` on `products.stock` is revoked from `lumapos_app` (`REVOKE UPDATE (stock) ON products FROM lumapos_app`).
       - Stock changes are executed strictly through a hardened stored function `fn_mutate_product_stock(...)`.
       - Function ownership is assigned to `lumapos_admin`.
       - Strict security settings: `SECURITY DEFINER` with a strictly restricted search path (`SET search_path = pg_catalog, public`) and fully schema-qualified object references (`public.products`, `public.stock_movements`), explicitly preventing search-path manipulation or temporary object shadowing.
       - Default execute permissions revoked from `PUBLIC` (`REVOKE ALL ON FUNCTION fn_mutate_product_stock FROM PUBLIC`), and granted strictly to `lumapos_app` (`GRANT EXECUTE ON FUNCTION fn_mutate_product_stock TO lumapos_app`).
  3. **Mandatory M2 PoC Test Scope:**
     - The M2 PoC must evaluate both alternatives against a live PostgreSQL 18 instance with explicit automated test cases:
       - **Test 1:** Initial product creation with zero stock.
       - **Test 2:** Initial product creation with nonzero stock and corresponding `INITIAL_STOCK` movement.
       - **Test 3:** Updating existing product stock with matching valid movement.
       - **Test 4:** Updating existing stock without a matching movement (must abort transaction with error).
       - **Test 5:** Creating a movement record without modifying product stock (must abort transaction with error).
       - **Test 6:** Multiple stock updates and movements for the same product within a single transaction.
       - **Test 7:** Full transaction rollback behavior upon error.
       - **Test 8:** Concurrent transactional updates and locking contention.
       - **Test 9:** Trigger execution timing and deferred constraint validation under load.
       - **Test 10:** Runtime-role (`lumapos_app`) direct SQL update bypass attempts (must be rejected).
  4. Neither alternative shall be claimed as working or approved until the required PoC is formally executed against PostgreSQL 18 and documented in `docs/architecture/ADR-0004-stock-mutation-enforcement.md`.
  5. The final selection between Option A and Option B requires explicit Product Owner / Lead determination before Milestone 4 completion.
- **Milestone:** M2 (PoC execution), M4 (decision gate).
- **Verification Status:** **Pending (PostgreSQL 18 Proof of Concept execution pending in Milestone 2).**
- **Required Automated Verification:** Automated execution and recorded evidence of all 10 PoC test cases documented directly in `docs/architecture/ADR-0004-stock-mutation-enforcement.md`.
- **Owner Approval Required:** **YES (Owner/Lead decision required before Milestone 4)**.

---

### SC-11: Zero-Delta Stock Adjustment as Successful No-Op
- **Affected v2.2.3 Section:** Section 6.1 (Stock Adjustments), Section 9.2.
- **Original Issue:** When `PUT /api/v1/products/{id}/stock` receives `stock == current_stock`, computing $\Delta = 0$ violated the database constraint `ck_stock_movements_direction`, triggering an unhandled 500 error.
- **Normative Requirement:**
  1. In `AdjustStockUseCase`, after acquiring row lock:
     ```python
     delta = new_stock - current_stock
     if delta == 0:
         return StockResponse(id=product.id, stock=current_stock, message="Stock unchanged")
     ```
  2. Zero-delta requests must **never** update `products.stock` and must **never** insert a row into `stock_movements`.
  3. The endpoint returns `HTTP 200 OK` with the current unchanged stock value.
- **Milestone:** M4 (Stock stepper API).
- **Verification Status:** **Technically reasoned** (Client UI context noted from `frontend/mobile/src/screens/InventoryScreen.jsx#L68-L70`; backend no-op logic and database constraint compliance pending M4 tests).
- **Required Automated Verification:** Test calling `PUT /api/v1/products/1/stock` with current stock value; asserts HTTP 200, `"Stock unchanged"`, and total rows in `stock_movements` unchanged.
- **Owner Approval Required:** No.

---

### SC-12: Non-Truncating Sale Number Generation (Python Format)
- **Affected v2.2.3 Section:** Section 3.5, 8.1.
- **Original Issue:** Database `LPAD(string, 6, '0')` silently truncates strings $> 6$ digits to 6 characters, causing sequence collisions. Proposed SQL `CASE` calling `nextval` twice burns sequence values.
- **Normative Requirement:**
  1. Create a single monotonic PostgreSQL sequence:
     ```sql
     CREATE SEQUENCE sale_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
     ```
  2. In `CheckoutUseCase`, fetch nextval exactly once:
     ```python
     seq_val = await session.scalar(select(func.nextval("sale_number_seq")))
     date_str = datetime.now(timezone.utc).strftime("%Y%m%d")
     sale_number = f"SALE-{date_str}-{seq_val:06d}"
     ```
  3. Python's `06d` format specifier guarantees padding to at least 6 digits without ever truncating values exceeding 6 digits (e.g. sequence value $1,000,000 \implies \text{"SALE-20261116-1000000"}$).
  4. SQL `CASE` statements calling `nextval` multiple times are strictly prohibited.
- **Milestone:** M5 (Checkout engine).
- **Verification Status:** **Technically reasoned** (String formatting logic reviewed; automated execution pending M5 implementation).
- **Required Automated Verification:** Unit test formatting numbers 1, 999999, 1000000, and 12345678; asserts all retain full integrity and length $\ge 20$ characters.
- **Owner Approval Required:** No.

---

### SC-13: Collision-Resistant SKU Generation & Active Uniqueness
- **Affected v2.2.3 Section:** Section 5.1, 8.1, 9.2.
- **Original Issue:** Frontend `SKU-${Date.now().toString().slice(-6)}` repeats identical suffixes every $1,000,000\text{ ms}$ (16.6 minutes), guaranteeing collisions.
- **Normative Requirement:**
  1. If client supplies `sku` in `POST /api/v1/products`, the server trims and validates it.
  2. If `sku` is omitted or empty, the backend generates a collision-resistant sequential or hashed SKU:
     $$\text{SKU} = \text{"SKU-" } || \text{YYYYMMDD} || \text{"-" } || \text{HEX(UUID4)[0:6].upper()}$$
  3. The database enforces case-insensitive trimmed SKU uniqueness exclusively among active products:
     ```sql
     CREATE UNIQUE INDEX uq_products_sku_upper ON products (UPPER(TRIM(sku))) WHERE is_active = TRUE;
     ```
- **Milestone:** M3 (Catalog APIs).
- **Verification Status:** **Technically reasoned** (Client timestamp flaw noted from `frontend/mobile/src/screens/InventoryScreen.jsx#L91`; backend generator and partial unique index pending M3 tests).
- **Required Automated Verification:** Test creating 1,000 products in a rapid loop without SKU; asserts zero SKU collisions and 1,000 unique records.
- **Owner Approval Required:** No.

---

### SC-14: Category Lifecycle & Deactivation Consistency
- **Affected v2.2.3 Section:** Section 5.2, 9.3.
- **Original Issue:** Ambiguity between `categories.is_active` soft-deactivation and `DELETE /api/v1/categories/{id}` hard deletion.
- **Normative Requirement:**
  1. `DELETE /api/v1/categories/{id}` checks if any products (active or archived) reference the category:
     - If referencing products exist: rejected with `HTTP 409 Conflict` (`"Category cannot be deleted while products are assigned to it"`). Enforced by database constraint `products.category_id REFERENCES categories(id) ON DELETE RESTRICT`.
     - If zero referencing products exist: executes hard delete (`DELETE FROM categories WHERE id = :id`), returning `HTTP 204 No Content`.
  2. `PUT /api/v1/categories/{id}` allows toggling `is_active = FALSE`. Inactive categories remain linked to existing products but are filtered from register category pickers (`GET /api/v1/categories?is_active=true`).
- **Milestone:** M3 (Catalog APIs).
- **Verification Status:** **Technically reasoned** (Client category toggle noted from `frontend/mobile/src/screens/InventoryScreen.jsx`; backend ON DELETE RESTRICT and deactivation semantics pending M3 tests).
- **Required Automated Verification:** Test attempting delete on category with linked product (returns 409); unlinking product and deleting (returns 204).
- **Owner Approval Required:** No.

---

### SC-15: Bounded Deadlock Retry Policy (`40P01` Only)
- **Affected v2.2.3 Section:** Section 3.4.
- **Original Issue:** Unbounded or imprecise retry logic risking duplicate sales, unhandled side effects, or masking permanent errors.
- **Normative Requirement:**
  1. **Scope:** Retries apply strictly to transaction-level deadlock detection: PostgreSQL `SQLSTATE 40P01` (`deadlock_detected`).
  2. **Exclusions:** Lock timeout (`SQLSTATE 55P03`) and serialization failures (`SQLSTATE 40001` under Read Committed) must **never** be blindly retried. Operations with external side effects (e.g. network calls, payment gateway triggers) must never be wrapped in database retries.
  3. **Attempt Bounds:** Maximum **four total attempts** (one initial attempt plus up to three retries).
  4. **Transaction Boundary:** Each retry must execute `ROLLBACK` on the failed session, close the session, acquire a fresh `AsyncSession`, and restart the **entire use case from the beginning** (including advisory lock and product lock acquisition).
  5. **Backoff & Jitter:** Exponential backoff with full randomization jitter:
     - Retry 1: $50\text{ms} \pm 25\text{ms}$ ($25\text{ms} - 75\text{ms}$)
     - Retry 2: $100\text{ms} \pm 50\text{ms}$ ($50\text{ms} - 150\text{ms}$)
     - Retry 3: $200\text{ms} \pm 100\text{ms}$ ($100\text{ms} - 300\text{ms}$)
  6. **Exhaustion:** If deadlock persists after attempt 4, return a controlled transient error: `HTTP 503 Service Unavailable` with `Retry-After: 1` header.
- **Milestone:** M6 (Checkout Concurrency).
- **Verification Status:** **Proposed; Owner approval pending (Technically reasoned).**
- **Required Automated Verification:** Pytest unit test mocking `asyncpg.exceptions.DeadlockDetectedError` asserting exactly 3 retries occur with exponential sleep delays before raising transient HTTP exception.
- **Owner Approval Required:** **YES (Owner approval required before M6)**.

---

### SC-16: Payment Method Baseline Clarification
- **Affected v2.2.3 Section:** Section 3.2, 4.3, 11 (DEC-06, DEC-09).
- **Original Issue:** v2.2.2 and v2.2.3 changelogs ambiguously implied that locking checkout to cash-only was an owner-approved business decision.
- **Normative Requirement:**
  1. Cash-only checkout is strictly designated as an:
     $$\text{ENGINEERING BASELINE — NOT OWNER APPROVED}$$
  2. Decision **DEC-09 (First-Release Payment Methods)** is formally recorded as an unresolved owner decision in `docs/LUMAPOS_OWNER_DECISION_REGISTER.md`.
  3. The engineering baseline accepts cash-only in database constraints (`CHECK (payment_method IN ('cash'))`) solely as a technical placeholder to prevent arbitrary unvalidated strings.
  4. Final payment methods (cash, card terminal, split tender, mobile wallet) must be approved by the product owner before Milestone 5 (Checkout Implementation).
- **Milestone:** M5 (Checkout engine).
- **Verification Status:** **Engineering baseline — not owner approved; Technically reasoned; Pending owner decision (DEC-09).**
- **Required Automated Verification:** Constraint inspection test confirming `ck_sales_payment_method` matches the approved payment methods list.
- **Owner Approval Required:** **YES (Owner decision DEC-09 required before M5)**.

---

### SC-17: Sale Items Cross-Field Integrity Constraints
- **Affected v2.2.3 Section:** Section 8.1.
- **Original Issue:** Under SQL three-valued logic, `CHECK (condition)` evaluates to `TRUE` if condition is `TRUE` or `NULL`. A custom item with `product_id IS NOT NULL` could bypass constraints if not rigorously structured.
- **Normative Requirement:**
  1. `sale_items` must enforce exact custom vs catalog mutually exclusive states:
     ```sql
     CONSTRAINT ck_sale_items_custom_product CHECK (
         (is_custom = FALSE AND product_id IS NOT NULL)
         OR
         (is_custom = TRUE AND product_id IS NULL)
     ),
     CONSTRAINT ck_sale_items_catalog_cost CHECK (
         is_custom = TRUE OR cost_unknown = FALSE
     )
     ```
  2. Columns `is_custom`, `cost_unknown`, and `quantity` must be defined as `NOT NULL`.
- **Milestone:** M2 (Database foundation).
- **Verification Status:** **Technically reasoned (Database execution pending in Milestone 2).**
- **Required Automated Verification:** Database tests asserting:
  - `is_custom = FALSE, product_id = NULL` $\implies$ rejected.
  - `is_custom = TRUE, product_id = 1` $\implies$ rejected.
  - `is_custom = FALSE, cost_unknown = TRUE` $\implies$ rejected.
- **Owner Approval Required:** No.

---

### SC-18: PostgreSQL Role Privilege Model & Default Privileges Scope
- **Affected v2.2.3 Section:** Section 8.2.
- **Original Issue:** Unclear role ownership, unverified default privileges scope, and missing sequence permissions.
- **Normative Requirement:**
  1. Separation of duties:
     - `lumapos_admin`: Database owner, runs Alembic migrations, owns all tables, triggers, functions, sequences.
     - `lumapos_app`: Runtime application role, used by FastAPI `asyncpg` pool. Granted only necessary DML.
  2. `lumapos_app` table grants:
     - `products`: `SELECT, INSERT, UPDATE`
     - `categories`: `SELECT, INSERT, UPDATE, DELETE`
     - `shop_settings`: `SELECT, INSERT, UPDATE`
     - `sales`: `SELECT, INSERT` (NO UPDATE, NO DELETE, NO TRUNCATE)
     - `sale_items`: `SELECT, INSERT` (NO UPDATE, NO DELETE, NO TRUNCATE)
     - `stock_movements`: `SELECT, INSERT` (NO UPDATE, NO DELETE, NO TRUNCATE)
  3. Sequences:
     - Explicit sequence: `GRANT USAGE, SELECT ON SEQUENCE sale_number_seq TO lumapos_app;`
     - Identity columns: Table `INSERT` permission automatically authorizes sequence advancement under PostgreSQL 18.
  4. Default Privileges: Must be explicitly scoped to `lumapos_admin`:
     ```sql
     ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public 
         GRANT SELECT, INSERT ON TABLES TO lumapos_app;
     ```
- **Milestone:** M2 (Database foundation).
- **Verification Status:** **Technically reasoned (Database privilege execution pending in Milestone 2).**
- **Required Automated Verification:** Security test connecting with `lumapos_app` asserting it cannot drop tables, alter schema, or truncate ledger tables.
- **Owner Approval Required:** No.

---

### SC-19: Money JSON Representation & M1 Client Spike (ADR-0006)
- **Affected v2.2.3 Section:** Section 3.2, 10.2.
- **Original Issue:** Representing monetary values as fixed-point strings (e.g. `"1900.00"`) vs float/number (e.g. `1900.00`) in API responses affects React Native JSON deserialization in Hermes.
- **Normative Requirement:**
  1. Keep ADR-0006 in `Proposed — recommended for owner approval` status.
  2. In Milestone 1, execute an M1 serialization spike:
     - Verify how React Native `0.88.1` (Hermes engine) and Axios parse fixed-point strings vs IEEE-754 numbers.
     - Verify `formatMoney` helper in `frontend/mobile/src/services/api.js#L33-L38` with both types.
  3. Freeze the final response serialization format (fixed-point string vs decimal numeric) before Milestone 5 checkout implementation.
- **Milestone:** M1 (Spike execution), M5 (Contract freeze).
- **Verification Status:** **Proposed; Hermes spike pending in Milestone 1.**
- **Required Automated Verification:** React Native Hermes test script parsing 10,000 money values in both formats verifying precision preservation.
- **Owner Approval Required:** **YES (Technical recommendation subject to client validation)**.

---

*Normative addendum prepared for formal owner review. Canonical specification v2.2.3 remains unaltered.*
