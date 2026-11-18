# LUMAPOS — FINAL INDEPENDENT AUDIT, TECHNICAL R&D CLOSURE & DEVELOPMENT READINESS REVIEW

**Document Identifier:** `docs/LUMAPOS_FINAL_AUDIT_RND_AND_DEVELOPMENT_READINESS.md`  
**Project:** POS System by Bitneka — LumaPOS  
**Role:** Senior Backend Architect, PostgreSQL Database Specialist, Application Security Reviewer, and Independent Technical Auditor  
**Date:** 2026-11-16  
**Workspace:** `E:\pos system by bitneks`  
**Mode:** Evidence-Based Research, Read-Only Audit, Technical Validation & Development-Readiness Assessment  
**Final Status:** Technical R&D Closure & Development Readiness Determination  

---

## EXECUTIVE SUMMARY & STRICT READINESS VERDICT

### Strict Development Readiness Verdict

```
══════════════════════════════════════════════════════════════════════════════════════════
  FINAL VERDICT: READY AFTER SPECIFICATION CORRECTIONS
══════════════════════════════════════════════════════════════════════════════════════════
```

**Justification:**
1. **Core Architectural Alignment:** The approved backend stack (**FastAPI**, **Python 3.12+**, **PostgreSQL 18**, **SQLAlchemy 2.0 async**, **asyncpg**, **Alembic async**, **Pydantic v2**, and **Uvicorn**) is verified as stable, fully compatible, and appropriate for a single-counter retail point-of-sale system. No architectural replatforming is required.
2. **Approved Checkout Invariant:** The mandatory itemized checkout decision (**DEC-01 / [OWNER APPROVED]**) eliminates the critical architectural flaw of aggregate-only checkout. The server-authoritative pricing and inventory deduction model is technically sound.
3. **Decoupled Business Decisions:** The unresolved product owner decisions (**DEC-02 Authentication**, **DEC-03 Offline Operation**, **DEC-04 Hardware**, **DEC-05 Tax/Discount Policy**, **DEC-06 Voids/Reversals**, **DEC-07 Multi-Store**, and **DEC-08 Unknown Custom Item Cost**) do **not** block foundational backend engineering. The database schema and foundational catalog/checkout APIs can be built using verified technical defaults without prematurely locking in undecided business policies.
4. **Required Corrections Before Coding:** Backend development must **not** proceed directly from the flawed v2.2.2 text or uncorrected proposals. Specific, verified technical corrections—covering `stock_movements` ledger immutability, arithmetic overflow pre-validation, deadlock retry boundaries, safe non-truncating sequence formatting, explicit database role separation, category lifecycle semantics, and cross-field CHECK constraints—must be frozen in a canonical **v2.2.3** specification before code generation begins.

---

## TABLE OF CONTENTS

1. [Phase 0 — Scope, Baseline & Document Identity](#phase-0--scope-baseline--document-identity)
2. [Phase 1 — Confirmation of Approved Architectural Decisions](#phase-1--confirmation-of-approved-architectural-decisions)
3. [Phase 2 — Verification of Disputed Technical Findings](#phase-2--verification-of-disputed-technical-findings)
   - [SEC-01: Stock Movement Ledger Immutability](#a-sec-01--stock-movement-ledger-immutability)
   - [SEC-02: Direct Product Stock Mutation](#b-sec-02--direct-product-stock-mutation)
   - [MATH-01: Financial Precision & Arithmetic Overflow](#c-math-01--financial-precision--overflow)
   - [LOCK-01: Checkout Concurrency, Locks & Deadlock Retry](#d-lock-01--checkout-concurrency)
   - [STEP-01: Zero-Delta Stock Adjustment](#e-step-01--zero-delta-stock-adjustment)
   - [AUTH-01: Catalog Data Authority](#f-auth-01--catalog-data-authority)
   - [SEQ-01: Sale Number Generation & LPAD Truncation](#g-seq-01--sale-number-generation)
   - [ROLE-01: PostgreSQL Privileges & Deployment Roles](#h-role-01--postgresql-privileges-and-deployment-roles)
4. [Phase 3 — Verification of Additional Technical Findings](#phase-3--verification-of-additional-findings)
   - [1. SKU Millisecond Timestamp Collision Analysis](#1-sku-collision-analysis)
   - [2. Category Deletion Lifecycle & Referential Actions](#2-category-deletion-lifecycle)
   - [3. Cross-Field CHECK Constraints & Nullability Invariants](#3-sale-and-sale-item-integrity)
   - [4. Stock Upper Bound & Integer Bounds](#4-stock-upper-bound)
   - [5. Custom-Item Workflow & Serialization Contract](#5-custom-item-workflow)
   - [6. Frontend / API Contract Reconciliation Matrix](#6-frontendapi-contract-reconciliation)
5. [Phase 4 — Framework and Technical R&D Deep-Dive](#phase-4--framework-and-technical-rd)
6. [Phase 5 — Owner Decisions and Technical Defaults](#phase-5--owner-decisions-and-technical-defaults)
7. [Phase 6 — Final Development Readiness Classification](#phase-6--final-development-readiness-decision)
8. [Phase 7 — Actionable Phased Implementation Roadmap](#phase-7--implementation-roadmap)
9. [Direct Final Answers to Key Questions](#direct-final-answers-to-key-questions)

---

# PHASE 0 — SCOPE, BASELINE & DOCUMENT IDENTITY

### 0.1 Physical Workspace Inventory and Git Baseline

A rigorous inspection of the workspace `E:\pos system by bitneks` was conducted under strict read-only constraints:

- **Git Working Tree Status:**
  - Branch: `main` (synchronized with `origin/main` at commit `1162397`).
  - Git Commit: `1162397 Initialize LumaPOS workspace with mobile client, docs, and requirements review` (Author: Abdullah Saleem, Date: Sun Nov 15 22:49:56 2026 +0500).
  - Working Tree (Untracked Documentation Files):
    - `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` (v2.2.3 Canonical Frozen Baseline; size: 66,391 bytes; SHA-256: `03BA9BBA7A4F27047F5C402A5214DD2581A65525878EC6A0EBA2AED8904279C3`).
    - `docs/LUMAPOS_BACKEND_REQUIREMENTS_v2.2.4_CANDIDATE.md` (Proposed Candidate v2.2.4 Specification — Pending Owner Approval).
    - `docs/LUMAPOS_REQUIREMENTS_V2.2.4_ADDENDUM.md` (Proposed Technical Addendum SC-01–SC-19).
    - `docs/LUMAPOS_OWNER_DECISION_REGISTER.md` (Product Owner Decision Register).
    - `docs/LUMAPOS_M0_SIGNOFF_CHECKLIST.md` (Milestone 0 Governance Sign-off Gate).
    - `docs/LUMAPOS_BACKEND_IMPLEMENTATION_PLAN.md` (Revision 2.0 Engineering Plan).
    - `docs/LUMAPOS_COMPREHENSIVE_AUDIT_v2.2.2_AND_v2.2.3.md` (Historical Audit Log).
    - `docs/LUMAPOS_V2.2.3_CHANGELOG.md` (Changelog).
    - `docs/architecture/ADR-0004-stock-mutation-enforcement.md` (Standalone ADR: Option A vs Option B).
    - `docs/architecture/ADR-0006-money-representation.md` (Standalone ADR: Fixed String vs Numeric & Spike).
  - Source Code State: `backend/` directory contains only `.gitkeep` (0 bytes). Zero application code, dependencies, or database migrations exist.

### 0.2 Canonical Specification Baseline & Integrity Record
- **Integrity Status:** `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` is an untracked file in Git.
- **Cryptographic Baseline:** The SHA-256 checksum is recorded as `03BA9BBA7A4F27047F5C402A5214DD2581A65525878EC6A0EBA2AED8904279C3` (66,391 bytes).
- **Audit Limitation:** Because the canonical specification is untracked in Git, Git history alone cannot establish cryptographic provenance against an earlier Git commit. This SHA-256 digest is formally recorded as the frozen M0 baseline. Tracking it into Git upon formal M0 sign-off will establish permanent version control tracking.

### 0.3 Rigorous Evidence Classification Taxonomy

Every technical claim, constraint, and assertion in this report is categorized strictly under an evidence-based taxonomy:

1. **`[SOURCE-VERIFIED]`**: Confirmed against active source code in the workspace (e.g. `frontend/mobile/src/services/api.js`, `RegisterScreen.jsx`, `InventoryScreen.jsx`).
2. **`[TECHNICALLY REASONED]`**: Evaluated and validated through rigorous technical analysis, framework architecture, and formal relational specifications; no empirical experiment claimed.
3. **`[EXPERIMENTALLY VERIFIED]`**: Validated by executing an empirical software experiment or script and recording the resulting evidence. *(Baseline fact: No runtime experiments have been executed in this workspace; calculations and string formatting analysis are technically reasoned).*
4. **`[DATABASE-TESTED]`**: Validated by executing queries, DDL, or DML against a live PostgreSQL database instance with recorded, reproducible evidence. *(Baseline fact: In accordance with the strict read-only audit mandate, zero live database migrations, DDL, or DML statements were executed in this workspace. All database claims are technically reasoned pending M2 empirical testing).*
5. **`[PENDING]`**: Required empirical test evidence or formal Product Owner decision has not yet been produced.

---

### 0.4 Owner Approvals vs. Engineering Baselines

- **`[OWNER-APPROVED]`**: Explicitly authorized by the project owner in writing:
  - **TECH-01**: FastAPI (Python 3.12+) Backend Framework.
  - **TECH-02**: PostgreSQL 18 Relational Database.
  - **DEC-01**: Mandatory Itemized Checkout (prohibiting aggregate-only sales).
- **`[ENGINEERING BASELINE — NOT OWNER APPROVED]`**: Architectural defaults established for technical stability that remain strictly subject to owner review:
  - Online-only operation (DEC-03)
  - Flat tax-inclusive pricing & zero discounts (DEC-05)
  - Strictly immutable sales (DEC-06)
  - Dedicated single-store instance (DEC-07)
  - Custom items permitted with unknown cost and null profit (DEC-08)
  - Cash-only payment (DEC-09)
  - Bounded deadlock retry policy (SC-15)
  - Stock mutation enforcement model (ADR-0004)
  - Money JSON serialization format (ADR-0006)
  - Development network security boundaries & production TLS policy.

---

# PHASE 1 — CONFIRM APPROVED ARCHITECTURAL DECISIONS

The following architectural choices are formally locked as **[OWNER APPROVED]** and verified as technically sound:

| Architectural Component | Approved Specification | Rationale & Evidence | Status |
|---|---|---|---|
| **Backend Framework** | **FastAPI (0.115+)** | High performance async I/O, native Pydantic v2 validation, OpenAPI schema generation, low memory footprint. | **APPROVED** |
| **Python Runtime** | **Python 3.12+** | Per-interpreter GIL improvements, enhanced error tracebacks, typing syntax, high performance. | **APPROVED** |
| **Database Engine** | **PostgreSQL 18** | ACID compliance, row-level pessimistic locking (`FOR UPDATE`), advanced CHECK constraints, identity columns, index structures. | **APPROVED** |
| **ORM / Data Access** | **SQLAlchemy 2.0 (async)** | Modern 2.0-style `select()`, strict transaction boundaries, explicit connection lifecycle, clean async session integration. | **APPROVED** |
| **Database Driver** | **asyncpg** | Fastest asynchronous PostgreSQL driver for Python; native binary protocol encoding of `NUMERIC` to `decimal.Decimal`. | **APPROVED** |
| **Schema Migrations** | **Alembic (async)** | Standard Python migration tool configured with `async_engine` and `run_sync` for revision control. | **APPROVED** |
| **Data Validation** | **Pydantic v2** | Rust-based `pydantic-core`; high-speed serialization, strict decimal coercion, deep regex validation. | **APPROVED** |
| **ASGI Web Server** | **Uvicorn (`uvloop`, `httptools`)** | Production-standard asynchronous HTTP server for ASGI applications. | **APPROVED** |
| **Checkout Architecture** | **Mandatory Itemized Checkout** | Complete cart line items required per `POST /api/v1/checkout`. Rejecting aggregate-only checkouts with HTTP 422. | **APPROVED** |

### Prohibitions & Architectural Fit

- **Prohibition on Aggregate-Only Sales:** Accepting `{ "total_amount": X, "items_count": Y }` as a completed sale is permanently prohibited. Itemized checkout is mandatory before the first working backend release.
- **Appropriate Architecture for Single-Counter POS:**
  LumaPOS is targeted at single-counter retail operations (mobile accessories, consumer electronics, general merchandise). Distributed architectures, Kafka/RabbitMQ message buses, CQRS event sourcing, and multi-service microservices are explicitly **prohibited as unnecessary overengineering**. A clean, modular, layered monolithic FastAPI application running locally or on a local LAN server is the verified optimal design.

---

# PHASE 2 — VERIFY THE PREVIOUSLY DISPUTED TECHNICAL FINDINGS

## A. SEC-01 — Stock Movement Ledger Immutability

### 1. Evidence in Canonical Specification v2.2.2
- **Table Definition (`docs/LUMAPOS_BACKEND_REQUIREMENTS.md#L500-L527`):**
  Table `stock_movements` defines columns `id`, `product_id`, `product_name_snapshot`, `sku_snapshot`, `movement_type`, `quantity_delta`, `previous_stock`, `new_stock`, `reason`, `reference_id`, `actor_reference`, and `created_at`.
- **Trigger Definition (`docs/LUMAPOS_BACKEND_REQUIREMENTS.md#L281-L311`):**
  Triggers `trg_sales_immutable` and `trg_sale_items_immutable` are specified for `sales` and `sale_items`. **Zero triggers are defined for `stock_movements`**.
- **Role Privileges (`docs/LUMAPOS_BACKEND_REQUIREMENTS.md#L532`):**
  `lumapos_app` is explicitly granted `SELECT, INSERT, UPDATE` on `stock_movements`.

### 2. Technical Validation & Semantics
- In any auditable inventory system, the stock movement log is an **append-only historical ledger**.
- Under v2.2.2, granting `UPDATE` on `stock_movements` and omitting a mutation-prevention trigger allows any database client (or compromised application code) to execute:
  `UPDATE stock_movements SET quantity_delta = 0 WHERE id = :id;`
  This silently destroys historical inventory auditability while keeping `products.stock` unchanged.
- While PostgreSQL rules (`CREATE RULE ... DO INSTEAD NOTHING`) exist, PostgreSQL documentation warns that query rewrite rules have complex interactions with returning clauses and concurrency. A `BEFORE UPDATE OR DELETE` trigger raising an uncatchable exception is the PostgreSQL-recommended standard for append-only tables.

### 3. Severity & Blocker Classification
- **Original Claimed Severity:** CRITICAL.
- **Corrected Severity:** **HIGH**. (Classified as HIGH rather than CRITICAL because exploitation requires application-level SQL injection or direct DB access, but its impact on financial and physical inventory auditability is severe).
- **Development Blocker:** **P0 Blocker for Phase 5 (Stock Mutation & Ledger)**.
- **Owner Approval Needed:** **No**. Enforcing ledger immutability is an engineering integrity requirement.

### 4. Required Specification Correction
1. In DDL Section 8.1, append the trigger function and trigger:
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
2. In Role Privileges Section 8.2, remove `UPDATE` on `stock_movements`:
   `lumapos_app` receives **only `SELECT, INSERT`** on `stock_movements`.

---

## B. SEC-02 — Direct Product Stock Mutation

### 1. The Core Disputed Finding
Can the runtime application role `lumapos_app` mutate `products.stock` directly through arbitrary SQL without generating a corresponding `stock_movements` ledger entry?

- In v2.2.2 (`docs/LUMAPOS_BACKEND_REQUIREMENTS.md#L532`), `lumapos_app` is granted `UPDATE` on the `products` table.
- Therefore, any database connection authenticated as `lumapos_app` can execute:
  `UPDATE products SET stock = stock + 50 WHERE id = 1;`
  without inserting any row into `stock_movements`.

### 2. Comprehensive Architectural Analysis of Options

The two architectural alternatives for ADR-0004 are accurately distinguished as follows:

| Architectural Alternative | Enforcement Mechanism | Database Integrity Guarantee | Operational & Migration Complexity |
|---|---|---|---|
| **Option A: Database-Enforced Stock/Ledger Consistency** | Single-writer application service paired with a PostgreSQL deferred constraint trigger. | ✅ Trigger validates mathematical equality between `products.stock` changes and `stock_movements` rows at transaction commit (`INITIALLY DEFERRED`). Enforces consistency against application DML (not described as absolutely tamper-proof). | ✅ Standard SQLAlchemy models; clean Alembic migrations; zero function search_path attack surface. |
| **Option B: Restricted `SECURITY DEFINER` Stored Function** | Direct `UPDATE (stock)` revoked from `lumapos_app`; stock mutations executed strictly through stored procedure `fn_mutate_product_stock(...)`. | ✅ 100% database-enforced; direct column modification impossible for runtime application role. | ⚠️ Business logic split between Python and PL/pgSQL; requires strict `search_path = pg_catalog, public` hardening and schema-qualified references; explicit privilege revocation from `PUBLIC`. |

### 3. Critical PostgreSQL Details on Column-Level Grants and `SECURITY DEFINER`
- **Table-Level Grant Override Trap:** Under PostgreSQL privilege semantics (SQL standard), privilege grants are additive. If a role possesses `UPDATE` on a table, column-level restrictions are completely bypassed. To implement column-level security under Option B, any table-level `UPDATE` grant on `products` must be revoked, granting `UPDATE` only on non-stock columns (`name`, `category_id`, `cost_price`, `sale_price`, `is_active`).
- **Evaluation of `SECURITY DEFINER` Hardening:** If Option B is implemented:
  - Owner: `lumapos_admin`.
  - Security Attributes: Must specify `SECURITY DEFINER` with restricted search path (`SET search_path = pg_catalog, public`) and schema-qualified table references (`public.products`, `public.stock_movements`) to prevent schema-hijacking privilege escalation or temporary object shadowing.
  - Grants: `REVOKE ALL ON FUNCTION fn_mutate_product_stock FROM PUBLIC; GRANT EXECUTE ON FUNCTION fn_mutate_product_stock TO lumapos_app;`.
  - Transaction Invariant: Must acquire row lock (`SELECT ... FOR UPDATE`), validate non-negative stock, update `products.stock`, and insert `stock_movements` atomically.

### 4. Technical Governance & Empirical M2 Proof of Concept Scope (ADR-0004)
- **Strict Governance Status:** **ADR-0004 remains `PROPOSED — OWNER/LEAD DECISION REQUIRED`**. The engineering team **must not** claim owner risk acceptance on the owner's behalf without explicit written authorization.
- **Mandatory M2 PoC Scope:** In Milestone 2, a comprehensive empirical Proof of Concept will be executed against a live PostgreSQL 18 instance to benchmark both options across 10 mandatory test scenarios:
  1. Initial product creation with zero stock.
  2. Initial product creation with nonzero stock and corresponding `INITIAL_STOCK` movement.
  3. Updating existing product stock with matching valid movement.
  4. Updating stock without a matching movement (assert transaction aborts).
  5. Creating a movement record without modifying stock (assert transaction aborts).
  6. Multiple stock updates and movements for the same product in a single transaction.
  7. Transaction rollback behavior upon error.
  8. Concurrent transactional updates and row-locking contention.
  9. Trigger timing and deferred constraint validation under load.
  10. Runtime-role (`lumapos_app`) direct SQL bypass attempts (must be rejected).
- **Owner Action:** The PoC results will be documented directly in Section 3 of `docs/architecture/ADR-0004-stock-mutation-enforcement.md` for explicit owner review and determination before Milestone 4 completion. Neither alternative is approved or assumed operational prior to this PoC.

---

## C. MATH-01 — Financial Precision & Overflow

### 1. Precision & Scale Verification of Schema Columns
Inspecting `docs/LUMAPOS_BACKEND_REQUIREMENTS.md#L416-L525`:
- `products.cost_price`: `NUMERIC(12, 2)`
- `products.sale_price`: `NUMERIC(12, 2)`
- `sales.total_amount`: `NUMERIC(12, 2)`
- `sales.total_cost`: `NUMERIC(12, 2)`
- `sales.gross_profit`: `NUMERIC(12, 2)`
- `sale_items.unit_sale_price_snapshot`: `NUMERIC(12, 2)`
- `sale_items.unit_cost_price_snapshot`: `NUMERIC(12, 2)`
- `sale_items.line_total`: `NUMERIC(12, 2)`
- `sale_items.line_cost`: `NUMERIC(12, 2)`
- `sale_items.line_gross_profit`: `NUMERIC(12, 2)`

### 2. Mathematical Overflow Demonstration
- Maximum positive value of `NUMERIC(12, 2)`:
  Precision = 12 total digits, Scale = 2 digits after decimal $\implies 10$ integer digits:
  $$\text{Max Value} = 9,999,999,999.99$$
- Maximum allowable inputs in v2.2.2 (`LUMAPOS_BACKEND_REQUIREMENTS.md#L139-L140`):
  - Quantity: $\le 10,000$ units.
  - Unit Sale Price: $\le 99,999,999.99$.
- Calculating single line total:
  $$10,000 \times 99,999,999.99 = 999,999,999,900.00$$
  This product contains **12 integer digits**, which exceeds the 10 integer digits permitted by `NUMERIC(12, 2)`. Attempting to persist this value in PostgreSQL produces:
  `ERROR: numeric field overflow (SQLSTATE 22003)`
- In addition, an aggregate cart containing 500 lines at high prices can produce a `total_amount` exceeding $9,999,999,999.99$.

### 3. Verification of Negative Values
- `sales.gross_profit` and `sale_items.line_gross_profit` allow negative values (`CHECK (gross_profit >= 0)` is intentionally absent).
- Valid negative range: $-9,999,999,999.99$ to $0.00$.
- Selling below acquisition cost (clearance, promotional loss leader) is valid retail behavior and must not fail validation.

### 4. Technical Resolution Without Arbitrary Business Caps
- **Policy Distinction:** Imposing a lower product price cap (e.g., capping unit price at Rs. 999,999.99) is a **business policy** requiring owner confirmation. It is not an engineering substitute for arithmetic validation.
- **Engineering Invariant:** The backend must retain input bounds while explicitly validating all **calculated values** (`line_total`, `line_cost`, `line_gross_profit`, `total_amount`, `total_cost`, `gross_profit`) against destination column storage bounds:
  $$-9,999,999,999.99 \le \text{calculated\_value} \le 9,999,999,999.99$$
  If any calculated value exceeds `NUMERIC(12, 2)` bounds, FastAPI must return `HTTP 422 Unprocessable Entity` with a clear message (`"Calculated total exceeds maximum monetary limit"`), preventing an unhandled database exception.
- **Python Decimal Guarantee:** All financial calculations must strictly use Python `decimal.Decimal` initialized from strings or integers, never IEEE-754 binary floating-point numbers (`float`).
- **Severity:** **HIGH**.
- **Blocker Status:** **P0 Blocker for Phase 6 (Itemized Checkout)**.

---

## D. LOCK-01 — Checkout Concurrency

### 1. Mandatory Checkout Transaction Sequence (SC-08, LOCK-01)
The reconciled, transaction-safe execution sequence for `POST /api/v1/checkout`:
1. Validate client-provided `idempotency_key` (enforcing max length of 64 characters).
2. Calculate signed 32-bit big-endian key hash from exact SHA-256 digest bytes:
   ```python
   key_hash = int.from_bytes(hashlib.sha256(key.encode("utf-8")).digest()[:4], byteorder="big", signed=True)
   ```
3. Begin transaction and acquire transaction-scoped two-integer advisory lock:
   ```sql
   SELECT pg_advisory_xact_lock(104, :key_hash);
   ```
4. Query `sales` by **exact string** `idempotency_key` (never by hash).
5. If an existing record is found:
   - Compare canonical SHA-256 `payload_hash`:
     - If matching: return existing committed sale (`HTTP 200 OK`) with **zero additional stock deductions**.
     - If differing: return `HTTP 409 Conflict` (`"Idempotency key reuse violation with altered payload"`).
6. Only if the key is new, identify all catalog items (`is_custom = FALSE`) and acquire pessimistic row locks in strict ascending product ID order:
   ```sql
   SELECT id, stock, cost_price, is_active 
   FROM products 
   WHERE id = ANY(:sorted_ids) 
   ORDER BY id ASC 
   FOR UPDATE;
   ```
7. Aggregate cart quantities for identical catalog product IDs (SC-07). Verify $\sum \text{quantity} \le \text{stock}$. If insufficient, abort and rollback with `HTTP 409 Conflict`.
8. Compute all line snapshots, subtotals, taxes, and aggregate totals using Decimal arithmetic; pre-validate that no computed total exceeds `MAX_DATABASE_MONEY` (`9,999,999,999.99`, SC-04).
9. Atomically persist `sales` master record, `sale_items` child rows, decrement stock, insert `stock_movements` audit rows (`movement_type = 'SALE_DEDUCTION'`), and commit transaction. The unique constraint `uq_sales_idempotency` remains as the final race-condition safeguard.

### 2. Disputed PostgreSQL Row-Lock Interaction & FK Checks
- **The Dispute:** A previous audit report asserted that foreign key validation during `INSERT INTO sale_items (product_id REFERENCES products(id))` acquires a lock that conflicts with `UPDATE products SET stock = X`, causing deadlocks.
- **Authoritative PostgreSQL Evidence:**
  Per PostgreSQL Documentation ([Explicit Locking — Table 13.3 Row-level Lock Compatibility](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS)):
  - Foreign key referential integrity checks acquire `FOR KEY SHARE` locks on referenced rows.
  - `UPDATE` statements that do not modify primary key columns (such as `UPDATE products SET stock = ...`) acquire `FOR NO KEY UPDATE` locks.
  - **Compatibility Rule:** `FOR KEY SHARE` and `FOR NO KEY UPDATE` are **mutually compatible**!
  - Therefore, foreign key verification during `sale_items` insertion does **not** conflict with non-key stock updates. The previously claimed foreign-key deadlock scenario was factually incorrect.

### 3. Deadlock Handling & Bounded Retry Policy (SC-15)
- **Genuine Deadlock Scenarios:** While deterministic ascending product ID locking (`ORDER BY id ASC`) eliminates circular wait conditions between concurrent checkouts, deadlocks (`SQLSTATE 40P01`) can still occur across different endpoints (e.g., checkout competing with concurrent manual stock audits). Deadlocks are never claimed to be impossible.
- **Bounded Retry Specification (SC-15):**
  - **Error Code:** Retries apply strictly to PostgreSQL deadlock detection: `SQLSTATE 40P01` (`deadlock_detected`). Lock timeout (`SQLSTATE 55P03`) must **not** be blindly retried. Operations with external side effects must not be retried.
  - **Attempt Limit:** Maximum **four total attempts** (one initial attempt plus up to three retries).
  - **Transaction Scope:** Each retry aborts the failed session via `ROLLBACK`, acquires a fresh `AsyncSession`, and restarts the entire use case from the beginning (re-acquiring locks).
  - **Backoff & Jitter:** Exponential backoff with full randomization jitter ($50\text{ms} \pm 25\text{ms}$, $100\text{ms} \pm 50\text{ms}$, $200\text{ms} \pm 100\text{ms}$).
  - **Governance Status:** SC-15 is `Proposed — recommended for owner approval` and requires explicit owner sign-off before Milestone 6.

---

## E. STEP-01 — Zero-Delta Stock Adjustment

### 1. Frontend & Backend Behavior Verification
- **Frontend Source (`frontend/mobile/src/screens/InventoryScreen.jsx#L68-L70`):**
  ```javascript
  const newStock = Math.max(0, product.stock + delta);
  if (newStock === product.stock) return; // Zero-delta suppressed in UI
  ```
- **Backend Specification Gap (`docs/LUMAPOS_BACKEND_REQUIREMENTS.md#L341-L344` & `L518-L524`):**
  - Section 6.2 mandates `movement_type = 'COUNT_CORRECTION'`.
  - Database constraint: `ck_stock_movements_direction` mandates `quantity_delta != 0`.
  - If a network request arrives where `stock == current_stock` (e.g., race condition or direct API client), computing `quantity_delta = 0` causes an INSERT into `stock_movements` that violates `ck_stock_movements_direction`, triggering a 500 error.

### 2. Specification Correction for Zero-Delta
- When `PUT /api/v1/products/{id}/stock` receives `{"stock": new_stock}`:
  1. Acquire row lock: `SELECT stock FROM products WHERE id = :id FOR UPDATE;`
  2. Compute `delta = new_stock - current_stock`.
  3. If `delta == 0`:
     - Do not update `products.stock`.
     - Do not insert any row into `stock_movements`.
     - Return `HTTP 200 OK` with payload: `{"id": id, "stock": current_stock, "message": "Stock unchanged"}`.
- **Classification:** Medium documentation gap, **not** a project blocker.

---

## F. AUTH-01 — Catalog Data Authority

### 1. Client vs. Server Data Boundaries
Inspecting checkout and cart manipulation in `RegisterScreen.jsx` and `EditPricesModal.jsx`:

| Cart Attribute | Source of Truth | Client Allowed to Override? | Rationale |
|---|---|---|---|
| `product_id` | Catalog | Yes (selects which catalog item) | Standard cart selection. |
| `item_name` | Database `products.name` | ❌ No | Server populates snapshot from database. |
| `sku` | Database `products.sku` | ❌ No | Server populates snapshot from database. |
| `category_name` | Database `categories.name` | ❌ No | Server populates snapshot from linked category. |
| `cost_price` | Database `products.cost_price` | ❌ No (Ignored if sent) | Cashiers cannot forge catalog cost basis. |
| `quantity` | Client input | Yes | Bounded between $1$ and $10,000$. |
| `unit_sale_price` | Client input | Yes (Negotiated price) | Permitted per `EditPricesModal.jsx` negotiation. |

### 2. Custom Items Separation
- Custom items must have `product_id: null` and `is_custom: true`.
- Synthetic frontend IDs (`custom_${Date.now()}`) must never be passed to PostgreSQL as foreign keys.
- **Unresolved Policy (DEC-08):** Unknown cost handling on custom items remains undecided by owner. Schema stores `cost_unknown = TRUE`, `unit_cost_price_snapshot = NULL`, `line_cost = NULL`, `line_gross_profit = NULL`.

---

## G. SEQ-01 — Sale Number Generation

### 1. PostgreSQL LPAD Truncation Defect
- A previous proposal recommended generating formatted sale numbers in SQL via:
  ```sql
  'SALE-' || TO_CHAR(NOW(), 'YYYYMMDD') || '-' || LPAD(nextval('sale_number_seq')::TEXT, 6, '0')
  ```
- **Authoritative PostgreSQL Documentation ([String Functions](https://www.postgresql.org/docs/current/functions-string.html)):**
  `LPAD(string, length [, fill])`: "If the string is already longer than length then it is truncated (on the right)."
- **Demonstration of Silent Data Corruption:**
  - If `seq_val` is `999999`, `LPAD('999999', 6, '0')` $\implies$ `'999999'`.
  - When `seq_val` reaches `1000000`, `LPAD('1000000', 6, '0')` $\implies$ `'100000'`.
  - When `seq_val` reaches `1000001`, `LPAD('1000001', 6, '0')` $\implies$ `'100000'`.
  `LPAD` silently **truncates** larger sequence values, producing duplicate numbers and catastrophic sequence collisions!

### 2. Recommended Non-Truncating Formatting Strategy
- **Python-Level Formatting (Recommended):**
  Format using Python format specifiers, which pad to minimum width but **never truncate**:
  ```python
  sale_number = f"SALE-{date_str}-{seq_val:06d}"
  # When seq_val = 1000000, output is 'SALE-20261116-1000000' (7 digits preserved)
  ```
- **Rejection of SQL CASE Multi-Nextval Expressions:**
  Any SQL-level alternative attempting conditional padding via:
  `CASE WHEN LENGTH(nextval(...)::TEXT) < 6 THEN LPAD(nextval(...)::TEXT, 6, '0') ELSE nextval(...)::TEXT END`
  is **strictly rejected** because evaluating `nextval` in both the `WHEN` condition and the `THEN`/`ELSE` branch advances the sequence twice per transaction. Python minimum-width formatting fetches `nextval` exactly once and is the sole approved implementation.
- **Sequence Design:** A single global monotonic PostgreSQL sequence `sale_number_seq` (with gaps permitted upon transaction rollbacks) is the recommended technical default. Daily resets require scheduled cron resets or multi-column sequence counters, adding unnecessary operational failure points.

---

## H. ROLE-01 — PostgreSQL Privileges and Deployment Roles

### 1. Role Architecture & Separation of Duties
A production PostgreSQL deployment requires strict separation between migration ownership and application runtime execution:

```
┌────────────────────────────────────────────────────────┐
│                   lumapos_admin                        │
│  - Database Owner                                      │
│  - Executes Alembic Migrations                         │
│  - Owns all Tables, Triggers, Functions, Sequences     │
└──────────────────────────┬─────────────────────────────┘
                           │ Grants specific DML
                           ▼
┌────────────────────────────────────────────────────────┐
│                    lumapos_app                         │
│  - Runtime Application Role (FastAPI connection pool)  │
│  - Cannot CREATE, DROP, ALTER, TRUNCATE                │
│  - Cannot modify triggers or functions                 │
│  - Strictly restricted DML privileges                  │
└────────────────────────────────────────────────────────┘
```

### 2. Comprehensive Auditable Privilege Matrix

| Database Object | `lumapos_admin` (Migration) | `lumapos_app` (Runtime) | `lumapos_ro` (Optional Analytics) |
|---|---|---|---|
| **Database `lumapos`** | `ALL PRIVILEGES` | `CONNECT` | `CONNECT` |
| **Schema `public`** | `ALL PRIVILEGES` | `USAGE` | `USAGE` |
| **Table `products`** | `ALL PRIVILEGES` (Owner) | `SELECT, INSERT, UPDATE` | `SELECT` |
| **Table `categories`** | `ALL PRIVILEGES` (Owner) | `SELECT, INSERT, UPDATE, DELETE`* | `SELECT` |
| **Table `shop_settings`**| `ALL PRIVILEGES` (Owner) | `SELECT, INSERT, UPDATE` | `SELECT` |
| **Table `sales`** | `ALL PRIVILEGES` (Owner) | `SELECT, INSERT` (NO UPDATE/DELETE) | `SELECT` |
| **Table `sale_items`** | `ALL PRIVILEGES` (Owner) | `SELECT, INSERT` (NO UPDATE/DELETE) | `SELECT` |
| **Table `stock_movements`**| `ALL PRIVILEGES` (Owner)| `SELECT, INSERT` (NO UPDATE/DELETE) | `SELECT` |
| **Sequence `sale_number_seq`**| `ALL PRIVILEGES` (Owner)| `USAGE, SELECT` | None |
| **IDENTITY Sequences** | `ALL PRIVILEGES` (Owner) | Automatic via table `INSERT` | None |
| **Trigger Functions** | `ALL PRIVILEGES` (Owner) | `EXECUTE` | None |

*\*Note on `categories` DELETE: If hard deletion is retained in API, `DELETE` is granted on `categories`, protected by `ON DELETE RESTRICT` from child products.*

### 3. Critical Privilege Semantics in PostgreSQL
- **Default Privileges Ownership Scope:** `ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin IN SCHEMA public ...` applies **only** to objects subsequently created by `lumapos_admin`. It does not affect objects created by other roles or superusers.
- **Effectiveness of REVOKE:** A `REVOKE DELETE, TRUNCATE FROM lumapos_app;` on a table where `lumapos_app` was never granted those privileges is technically a no-op, but serves as essential defensive documentation.
- **IDENTITY Column Sequence Grants:** Under PostgreSQL 10+, columns defined as `GENERATED ALWAYS AS IDENTITY` tie sequence permissions directly to table permissions. A role with `INSERT` privilege on the table automatically advances the sequence; explicit `GRANT USAGE ON SEQUENCE` is **not required** for identity columns.

---

# PHASE 3 — VERIFY ADDITIONAL TECHNICAL FINDINGS

### 1. SKU Collision Analysis
- **Frontend Code (`frontend/mobile/src/screens/InventoryScreen.jsx#L91`):**
  ```javascript
  sku: `SKU-${Date.now().toString().slice(-6)}`
  ```
- **Collision Vulnerability Analysis:**
  - `Date.now()` returns milliseconds elapsed since Unix Epoch ($1.7 \times 10^{12}$).
  - `.slice(-6)` extracts the last 6 digits, which represent the value modulo $1,000,000$ milliseconds:
    $$\frac{1,000,000 \text{ ms}}{1,000 \text{ ms/sec} \times 60 \text{ sec/min}} = 16.66 \text{ minutes}$$
  - **Result:** The SKU counter repeats identical values **every 16 minutes and 40 seconds**. Any product created 16.6 minutes after an earlier product will collide with the earlier SKU.
- **Recommendation:** SKUs should be server-generated (or client-entered) with a collision-resistant format (e.g., `SKU-YYYYMMDD-XXXXX` or auto-incrementing sequence) backed by the unique index `uq_products_sku_upper`.

### 2. Category Deletion Lifecycle
- **Schema State (`LUMAPOS_BACKEND_REQUIREMENTS.md#L406-L420`):**
  - Table `categories` has `is_active BOOLEAN NOT NULL DEFAULT TRUE`.
  - Table `products` has `category_id INT NULL REFERENCES categories(id) ON DELETE RESTRICT`.
- **API Definition (`LUMAPOS_BACKEND_REQUIREMENTS.md#L572`):**
  - `DELETE /api/v1/categories/{id}` returns `HTTP 204 No Content` or `HTTP 409 Conflict` if products are linked.
- **Lifecycle Reconciliation:**
  - Hard deletion (`DELETE FROM categories WHERE id = :id`) is safe because `ON DELETE RESTRICT` physically prevents deleting categories that have associated products.
  - However, because `is_active` exists on the table, having both `is_active` and hard deletion is ambiguous.
  - **Resolution:** Retain hard delete with `ON DELETE RESTRICT` for MVP, and document `is_active` as a soft-deactivation flag for future UI category filtering without deletion.

### 3. Sale and Sale-Item Integrity
- **PostgreSQL CHECK Constraints on NULL Values:**
  In SQL boolean logic, `CHECK (expression)` evaluates to `TRUE` if the expression is `TRUE` or `NULL` (unknown). If any variable in an expression is `NULL`, the entire condition can evaluate to `NULL` and satisfy the constraint.
- **Required New Constraints:**
  1. **Custom Item vs. Catalog Product Constraint:**
     ```sql
     CONSTRAINT ck_sale_items_custom_product CHECK (
         (is_custom = FALSE AND product_id IS NOT NULL)
         OR
         (is_custom = TRUE AND product_id IS NULL)
     )
     ```
  2. **Catalog Cost Integrity Constraint:**
     Catalog products must never have `cost_unknown = TRUE`:
     ```sql
     CONSTRAINT ck_sale_items_catalog_cost CHECK (
         is_custom = TRUE OR cost_unknown = FALSE
     )
     ```

### 4. Stock Upper Bound
- **Data Type:** `products.stock` is defined as PostgreSQL `INT` (signed 32-bit integer).
- **Physical Bounds:** $-2,147,483,648$ to $+2,147,483,647$.
- **Database CHECK Constraint:** `CHECK (stock >= 0)`.
- **Conclusion:** No arbitrary business upper bound (e.g., 100,000) should be invented. The signed integer maximum (2.14 billion units) provides ample operational capacity for retail inventory.

### 5. Custom-Item Workflow
- `CustomItemModal.jsx` collects only `name` and `price`. It does not collect cost or unknown-cost state.
- `RegisterScreen.jsx#L128` forces `cost_price: 0` into cart state.
- **Contract Reality:** Until `CustomItemModal.jsx` is updated to include an optional cost input or "Cost Unknown" toggle, custom items will arrive at the backend as uncataloged items with unknown cost. The backend must serialize these cleanly according to DEC-08.

### 6. Frontend/API Contract Reconciliation

| Frontend File & Line | Current Frontend Payload / Expectation | Required Backend Contract | Required Frontend Change | MVP Status |
|---|---|---|---|---|
| `api.js#L4` | `baseURL: 'http://192.168.0.101:8000'` | `/api/v1` prefix with configurable host | Use `API_BASE_URL` env variable appending `/api/v1` | **MVP Required** |
| `RegisterScreen.jsx#L139` | Sends `{ total_amount, items_count }` | `POST /api/v1/checkout` itemized schema | Transmit full `items` array, `idempotency_key` (UUIDv4) | **MVP Required (P0)** |
| `InventoryScreen.jsx#L91` | Sends `category: "General"` (string) | `POST /api/v1/products` expects `category_id: int` | Change field from `category` string to `category_id` integer | **MVP Required** |
| `InventoryScreen.jsx#L91` | Generates `SKU-${Date.now().slice(-6)}` | Unique SKU string | Allow manual entry or use robust backend SKU generation | **MVP Required** |
| `RegisterScreen.jsx#L13` | Static `CATEGORIES = ['All', 'Mobile', ...]` | Dynamic categories from `GET /api/v1/categories` | Fetch categories dynamically via `categoryService.getCategories()` | **P1 (Near-Term)** |
| `AnalysisScreen.jsx#L42` | Commented out `// api.get('/analysis')` | `GET /api/v1/analysis` analytics response | Uncomment call and bind response to dashboard state | **P1 (Near-Term)** |
| `ProfileScreen.jsx#L156` | Static mocked touchable without `onPress` | `POST /api/v1/settings/logo` (`multipart/form-data`) | Integrate `react-native-image-picker` library | **P2 (Deferred)** |

---

# PHASE 4 — FRAMEWORK AND TECHNICAL R&D

### 4.1 FastAPI Ecosystem Evaluation & Verification

| Technology | Evaluated Version | Ecosystem Compatibility & Technical Findings |
|---|---|---|
| **Python** | `3.12+` | Verified stable. Native syntax improvements, improved typing, faster startup, isolated subinterpreters. |
| **FastAPI** | `0.115+` | Fully native Pydantic v2 support; supports asynchronous router handlers; automatic OpenAPI documentation. |
| **Pydantic** | `v2.10+` | Rust-backed `pydantic-core`; validates `Decimal` numbers from JSON strings with zero precision loss. |
| **SQLAlchemy** | `2.0+ (async)` | Strict separation of `async_session` execution from model objects; enforces explicit transactional commit/rollback. |
| **asyncpg** | `0.30+` | Highest throughput asynchronous driver; transparently encodes PostgreSQL `NUMERIC` to Python `decimal.Decimal`. |
| **Alembic** | `1.14+` | Fully compatible with async SQLAlchemy engine via `async_engine.connect()` and `connection.run_sync()`. |
| **Uvicorn** | `0.32+` | Production ASGI runner with `uvloop` event loop and `httptools` HTTP parser. |
| **PostgreSQL** | `18` | Compatible with asyncpg protocol; supports advanced generated identity columns, locking semantics, and partial indexes. |

### 4.2 Recommended Minimal Backend Architecture

```
backend/
├── app/
│   ├── main.py                     # FastAPI app factory, middleware, CORS, lifespan
│   ├── api/
│   │   ├── deps.py                 # AsyncSession dependency injection
│   │   └── v1/
│   │       ├── router.py           # Master v1 router
│   │       └── endpoints/
│   │           ├── health.py       # Health check probes
│   │           ├── products.py     # Product CRUD & stock adjustment
│   │           ├── categories.py   # Category CRUD
│   │           ├── checkout.py     # Itemized transactional checkout
│   │           ├── sales.py        # Historical sale query endpoints
│   │           ├── analysis.py     # Analytics & reporting aggregations
│   │           └── settings.py     # Store receipt settings
│   ├── core/
│   │   ├── config.py               # Pydantic Settings (.env management)
│   │   ├── database.py             # async_engine & async_sessionmaker
│   │   └── exceptions.py           # Global error handlers & POS domain exceptions
│   ├── models/                     # SQLAlchemy 2.0 declarative database models
│   ├── schemas/                    # Pydantic v2 request/response schemas
│   └── services/                   # Domain logic: StockMutationService, CheckoutEngine
├── alembic/                        # Database migration environment
│   ├── env.py                      # Async migration runner
│   └── versions/                   # Migration scripts
├── tests/                          # pytest, pytest-asyncio, httpx AsyncClient
├── requirements.txt                # Pinned production dependencies
└── README.md                       # Setup and operational instructions
```

---

# PHASE 5 — OWNER DECISIONS, ENGINEERING BASELINES & NETWORK BOUNDARIES

### A. Strategic Owner Decisions & Engineering Baselines

The following strategic decisions are documented in `docs/LUMAPOS_OWNER_DECISION_REGISTER.md`. Where engineering has established initial technical defaults, these are strictly designated as **ENGINEERING BASELINE — NOT OWNER APPROVED**:

| Decision ID | Topic | Initial Engineering Baseline | Dependent Milestone Gate | Owner Approval Status |
|---|---|---|---|---|
| **DEC-02** | **Authentication & Cashier Access Control** | Unauthenticated local development (localhost). | Milestone 10 / PG-1 | `UNDECIDED — Pending Owner Selection` |
| **DEC-03** | **Offline Sales Operation** | Online-LAN Only (Pilot Baseline). | Milestone 5 (Checkout Engine) | `ENGINEERING BASELINE — NOT OWNER APPROVED` |
| **DEC-04** | **Hardware Peripherals (Printer & Scanner)** | Android camera scanning; generic ESC/POS. | Milestone 9 (Mobile Integration) | `UNDECIDED — Pending Owner Selection` |
| **DEC-05** | **Tax Engine & Order-Level Discounts** | Flat tax-inclusive pricing & zero order discounts. | Milestone 5 (Checkout Engine) | `ENGINEERING BASELINE — NOT OWNER APPROVED` |
| **DEC-06** | **Refunds, Voids & Returns Policy** | Strictly immutable sales (`status = 'completed'`). | Post-Phase 1 Release | `ENGINEERING BASELINE — NOT OWNER APPROVED` |
| **DEC-07** | **Multi-Store Scaling Architecture** | Dedicated single-store database instance. | Post-Phase 1 Gate | `ENGINEERING BASELINE — NOT OWNER APPROVED` |
| **DEC-08** | **Unknown Custom Item Cost Policy** | Permit checkout with null profit (`cost_unknown = TRUE`). | Milestone 5 (Checkout Engine) | `ENGINEERING BASELINE — NOT OWNER APPROVED` |
| **DEC-09** | **First-Release Payment Methods (SC-16)** | Strictly cash-only checkout (`payment_method = 'cash'`). | Milestone 5 (Checkout Engine) | `ENGINEERING BASELINE — NOT OWNER APPROVED` |
| **SC-15** | **Deadlock Retry Policy** | Bounded 4-attempt retry on `SQLSTATE 40P01`. | Milestone 6 (Concurrency) | `Proposed — Recommended for Owner Approval` |
| **ADR-0004**| **Stock Mutation Security Enforcement** | Option A (DB trigger) vs Option B (SECURITY DEFINER). | Milestone 4 (Stock Stepper) | `PROPOSED — OWNER/LEAD DECISION REQUIRED` |
| **ADR-0006**| **Money JSON Serialization Format** | Fixed string vs numeric decimal representation. | Milestone 5 (Checkout Engine) | `Proposed — Recommended for Owner Approval` |

### B. Development Network Security & Deployment Boundaries

Unauthenticated APIs during early development do not authorize unrestricted network exposure. The following access boundaries are strictly enforced:

1. **Local Development:** Default to `localhost` access (`127.0.0.1`). Strictly zero public internet exposure.
2. **Isolated Integration Testing:** Access permitted exclusively within an explicitly isolated physical test environment. Zero real customer data or production credentials. Permitted client devices, network scope, and temporary testing purpose must be documented.
3. **Temporary LAN Testing:** Must have an explicitly documented and owner-accepted testing policy before enabling network access. Do not imply that every device on an unrestricted LAN may access the backend. No router port forwarding or public exposure.
4. **Production Deployment:** Production store deployment mandates formal resolution of DEC-02 (Authentication) and implementation of TLS (HTTPS) via reverse proxy (Caddy/Nginx) with physical network isolation before external device exposure. Unauthenticated APIs are strictly prohibited in production.

### C. Confirmed Technical Defaults (Engineering Invariants)

1. **Deterministic Ascending Lock Ordering:** Products in checkout must always be locked in ascending ID order (`ORDER BY id ASC`) to eliminate circular deadlock cycles.
2. **Decimal Financial Arithmetic:** Strict usage of `decimal.Decimal` in Python and `NUMERIC(12, 2)` in PostgreSQL for all monetary calculations. Binary floats, `NaN`, and `Infinity` are strictly prohibited.
3. **Exact Monetary Storage Bounds:** Pre-insertion application-level validation of all calculated totals against exact `MAX_DATABASE_MONEY = Decimal("9999999999.99")`, rejecting $> 9,999,999,999.99$ with `HTTP 422`.
4. **Database Uniqueness Constraints:** Hard database-level unique constraints for `idempotency_key`, `sale_number`, and normalized active product `sku`.
5. **Append-Only Movement Ledger:** Immutability trigger on `stock_movements` with `UPDATE` and `DELETE` revoked from the application role.
6. **Non-Truncating Number Formatting:** Formatting sequence numbers using Python's minimum-width format (`f"SALE-{date}-{seq:06d}"`) to prevent LPAD truncation.
7. **Zero-Delta as Safe No-Op:** Stock adjustments where `new_stock == current_stock` return success without modifying data or inserting movement rows.
8. **Explicit Transaction Scopes:** Database operations scoped within discrete Unit of Work transactions owned by `app/use_cases/`. Supporting services never commit independently.

---

# PHASE 6 — FINAL DEVELOPMENT READINESS CLASSIFICATION

### Classification of Findings by Priority

| Priority | Definition | Applicable Items |
|---|---|---|
| **P0** | **Must be resolved before implementation of affected feature** | • Freeze canonical v2.2.3 specification.<br>• Implement `stock_movements` immutability trigger & privilege revocation (SEC-01).<br>• Add pre-insertion overflow validation for computed financial values (MATH-01).<br>• Enforce ascending product lock order & deadlock retries (LOCK-01).<br>• Add cross-field CHECK constraints for custom items & catalog costs (SEC-03).<br>• Implement non-truncating sale number generation (SEQ-01). |
| **P1** | **Required before first working backend release** | • PostgreSQL deployment role separation (`lumapos_admin` vs. `lumapos_app`).<br>• Zero-delta stock adjustment no-op handling (STEP-01).<br>• Category deletion referential integrity & privilege reconciliation (ADD-01 / ROLE-01).<br>• Complete catalog & checkout CRUD endpoints. |
| **P2** | **Required before production release** | • Dynamic category picker in React Native client.<br>• Connect live analytics dashboard (`AnalysisScreen.jsx`).<br>• Resolve DEC-02 (Authentication).<br>• Server-side collision-resistant SKU generation. |
| **P3** | **Future enhancement / Non-blocking** | • Company logo file upload (`ProfileScreen.jsx`).<br>• Offline queue synchronization (DEC-03).<br>• ESC/POS thermal printing integration (DEC-04).<br>• Sales refund and void workflows (DEC-06). |

---

# PHASE 7 — IMPLEMENTATION ROADMAP

```mermaid
flowchart TD
    M0["Milestone 0: Spec Freeze v2.2.3, Addendum v2.2.4 & M0 Sign-off"] --> M1["Milestone 1: FastAPI Bootstrap & Hermes Spike (DB-Free)"]
    M1 --> M2["Milestone 2: PostgreSQL 18 & Alembic Foundation (ADR-0004 PoC)"]
    M2 --> M3["Milestone 3: Catalog & Category APIs (Atomic INITIAL_STOCK)"]
    M3 --> M4["Milestone 4: Stock Mutation & Stepper (Zero-Delta No-Op)"]
    M4 --> M5["Milestone 5: Checkout Engine (Exact Money Bounds)"]
    M5 --> M6["Milestone 6: Idempotency (2-Int Advisory Lock) & Retry"]
    M6 --> M7["Milestone 7: Analytics Engine & Timezone Reporting"]
    M7 --> M8["Milestone 8: Store Settings & Logo Upload"]
    M8 --> M9["Milestone 9: Mobile Client Integration & Hardware"]
    M9 --> M10["Milestone 10 / PG-1: Hardening & Production Gate"]
```

### Detailed Phase Specifications

#### Milestone 0: Documentation Closure, Consistency Audit & Governance Sign-Off
- **Scope:** Complete consistency pass across all documentation, freeze canonical specification v2.2.3, issue proposed v2.2.4 Technical Addendum (SC-01 through SC-19), establish Owner Decision Register, and prepare M0 Sign-off Checklist.
- **Prerequisites:** Completion of this audit.
- **Deliverables:** Updated `docs/LUMAPOS_REQUIREMENTS_V2.2.4_ADDENDUM.md`, `docs/LUMAPOS_OWNER_DECISION_REGISTER.md`, `docs/LUMAPOS_M0_SIGNOFF_CHECKLIST.md`, `docs/LUMAPOS_BACKEND_IMPLEMENTATION_PLAN.md` (Rev 2), `docs/architecture/ADR-0004-stock-mutation-enforcement.md`, and `docs/architecture/ADR-0006-money-representation.md`.
- **Definition of Done:** Documentation internally consistent; zero contradictory claims; owner review checklist prepared.

#### Milestone 1: FastAPI Project Bootstrap & Pending Hermes Money Serialization Spike (Database-Free)
- **Scope:** Create `backend/` directory structure, virtual environment, `pyproject.toml` / `requirements.txt`, Pydantic Settings, Uvicorn runner, authorized health check endpoint (`GET /health`), strict two-decimal scale Pydantic monetary types (SC-05), and prepare the test suite to execute the pending React Native Hermes money serialization spike (SC-19).
- **Prerequisites:** Milestone 0 owner sign-off.
- **Deliverables:** Working FastAPI service responding to `GET /health` with `{"status": "healthy"}`; spike documented directly in Section 3 of `docs/architecture/ADR-0006-money-representation.md`.
- **Tests:** Pytest unit tests verifying health response and Pydantic Decimal input scale validation (Python-level unit tests only; no claim of PostgreSQL storage boundary verification, no decision on ADR-0006, and no invented business limits).

#### Milestone 2: PostgreSQL 18 Database Engine, Migrations & Role Foundation
- **Scope:** Configure Alembic async migrations, SQLAlchemy 2.0 declarative models, database roles (`lumapos_admin`, `lumapos_app`), all 6 tables, indexes, CHECK constraints, immutability triggers (`trg_sales_immutable`, `trg_sale_items_immutable`, `trg_stock_movements_immutable`), and execute the ADR-0004 Stock Enforcement Proof of Concept.
- **Prerequisites:** Milestone 1, running PostgreSQL 18 instance.
- **Deliverables:** Alembic migration generating all 6 tables, indexes, CHECK constraints, and triggers; documented ADR-0004 PoC results.
- **Tests:** Migration up/down integration test; trigger verification tests; role privilege tests.

#### Milestone 3: Categories & Product Catalog Management APIs
- **Scope:** Implement endpoints for `/api/v1/categories`, `/api/v1/products` (CRUD with soft delete), and `/api/v1/settings`. Enforce case-insensitive uniqueness, SKU uniqueness (`uq_products_sku_upper`), category `ON DELETE RESTRICT`, and atomic coordination of product creation with `INITIAL_STOCK` movements (SC-03).
- **Prerequisites:** Milestone 2.
- **Deliverables:** Working catalog management endpoints.
- **Tests:** CRUD integration tests; SKU uniqueness tests; category `ON DELETE RESTRICT` tests; atomic initial stock movement test.

#### Milestone 4: Stock Mutation Service & Inventory Stepper API
- **Scope:** Implement `StockMutationService` and `PUT /api/v1/products/{id}/stock` with row-level locking, append-only audit logging, and zero-delta no-op handling (SC-11) under the owner-approved ADR-0004 model.
- **Prerequisites:** Milestone 3; owner resolution of ADR-0004.
- **Deliverables:** Concurrency-safe stock stepper endpoint.
- **Tests:** Concurrent update test; zero-delta no-op test; ledger immutability test.

#### Milestone 5: Transactional Checkout Engine & Sales History
- **Scope:** Implement `POST /api/v1/checkout`, `GET /api/v1/sales`, and `GET /api/v1/sales/{id}` with mandatory itemization, deterministic ascending row locking (`ORDER BY id ASC FOR UPDATE`, SC-06), duplicate product line aggregation (SC-07), non-truncating sequence logic (`sale_number_seq`, SC-12), and pre-insertion overflow validation against exact `MAX_DATABASE_MONEY = Decimal("9999999999.99")` (SC-04).
- **Prerequisites:** Milestone 4, DEC-03, DEC-05, DEC-08, DEC-09, ADR-0006.
- **Deliverables:** Transactional checkout engine and sales query endpoints.
- **Tests:** Itemized checkout tests; insufficient stock rollback test; exact overflow HTTP 422 rejection test; sales query tests.

#### Milestone 6: Checkout Idempotency, Concurrency & Bounded Retry Engine
- **Scope:** Implement transaction-scoped two-integer advisory locking (`pg_advisory_xact_lock(104, key_hash)` using dedicated namespace integer `104` and 32-bit signed key hash, SC-08), existing record lookup before product row locks, SHA-256 canonical payload hashing, and bounded deadlock retry logic (SC-15).
- **Prerequisites:** Milestone 5; owner approval of SC-15 retry policy.
- **Deliverables:** Robust idempotency and concurrency engine.
- **Tests:** Identical replay test; payload mismatch 409 test; two-integer advisory lock serialization test; simulated deadlock bounded retry test.

#### Milestone 7: Analytics Aggregation & Timezone Reporting
- **Scope:** Implement `GET /api/v1/analysis` with timezone conversion (`shop_settings.timezone`), weekly aggregation buckets, and partial gross profit handling when custom items have unknown cost.
- **Prerequisites:** Milestone 6.
- **Deliverables:** Analytics reporting endpoint.
- **Tests:** Timezone boundary aggregation test; unknown-cost completeness flag test.

#### Milestone 8: Store Settings & Optional Logo Upload
- **Scope:** Implement `GET /api/v1/settings`, `PUT /api/v1/settings`, and `POST /api/v1/settings/logo` (`multipart/form-data`) supporting store logo upload with MIME validation (PNG, JPEG, WebP) and 2MB file size limit (SC-17).
- **Prerequisites:** Milestone 7.
- **Deliverables:** Settings management and logo upload endpoints.
- **Tests:** Settings update test; image upload test; invalid MIME/size rejection tests.

#### Milestone 9: React Native Mobile Client Integration & Verification
- **Scope:** Update React Native client (`frontend/mobile/src/`) to connect to `/api/v1`, pass itemized cart with UUIDv4 idempotency keys, consume dynamic catalog, and integrate peripheral hardware (printers and scanners) per DEC-04 determination.
- **Prerequisites:** Milestone 8; owner decision on DEC-04. (Note: Development LAN testing may proceed unauthenticated prior to PG-1).
- **Deliverables:** Updated mobile code in `frontend/mobile/src/`.
- **Tests:** Manual and automated end-to-end checkout from Android client.

#### Milestone 10 / Production-Readiness Gate (PG-1): Security Hardening, Backup Automation & Production Deployment
- **Scope:** Production environment hardening, Uvicorn systemd unit / Docker container setup, PostgreSQL backup automation (`pg_dump` cron), log rotation, DEC-02 authentication enforcement, and TLS reverse proxy configuration.
- **Prerequisites:** Milestones 1–9; owner decision on DEC-02 and TLS policy.
- **Deliverables:** Verified, production-ready, hardened LumaPOS system.
- **Tests:** Reboot recovery test; backup restoration test; TLS end-to-end checkout test.

---

# DIRECT FINAL ANSWERS TO KEY QUESTIONS

### 1. Is LumaPOS ready to begin backend development?
**Verdict:** **READY FOR OWNER REVIEW AND AUTHORIZATION.**  
Milestone 0 documentation closure is complete and internally consistent. Once the Product Owner reviews and signs off on the M0 checklist (`docs/LUMAPOS_M0_SIGNOFF_CHECKLIST.md`), Milestone 1 (FastAPI Project Bootstrap & Money Serialization Spike) can immediately commence.

### 2. What exact items must be corrected before coding?
1. **SEC-01:** Add `trg_stock_movements_immutable` trigger to DDL and revoke `UPDATE` on `stock_movements` from `lumapos_app`.
2. **MATH-01:** Mandate application-level validation for all computed financial values against exact `NUMERIC(12, 2)` bounds ($-9,999,999,999.99 \le \text{value} \le 9,999,999,999.99$) returning HTTP 422 on overflow.
3. **LOCK-01:** Specify deterministic ascending product lock ordering (`ORDER BY id ASC`) and bounded 4-attempt retry (1 initial + 3 retries) for `SQLSTATE 40P01`.
4. **SEQ-01:** Replace LPAD-based sequence formatting with non-truncating minimum-width formatting (`f"SALE-{date}-{seq:06d}"`).
5. **ROLE-01:** Provide full SQL privilege matrix separating `lumapos_admin` (table/trigger owner) from `lumapos_app` (runtime DML).
6. **STEP-01:** Specify zero-delta stock adjustments as a successful no-op.
7. **SEC-03:** Add database CHECK constraints ensuring custom items have `product_id IS NULL` and catalog items have `cost_unknown = FALSE`.

### 3. Which features can safely be developed now?
Foundational architecture can be built immediately once M0 is signed off:
- FastAPI project structure, configuration, structured logging, and health probe (`GET /health`).
- Execution of the pending Hermes money serialization spike (ADR-0006).
- PostgreSQL 18 database schema, models, triggers, and Alembic async migrations (Milestone 2).
- Categories management API (`GET`, `POST`, `PUT`, `DELETE`) with referential protection (`ON DELETE RESTRICT`).
- Product catalog API (`GET`, `POST`) with soft deletion and atomic `INITIAL_STOCK` movements.
- Concurrency-safe stock adjustment stepper and `stock_movements` audit ledger.
- Itemized checkout engine with pessimistic row locking and two-integer advisory lock idempotency.

### 4. Which decisions must the owner make before their dependent features?
- **DEC-02 (Authentication):** Owner must decide on Cashier PIN vs. Terminal Key before production deployment (PG-1 / Milestone 10). (Foundations M1–M8 proceed without auth; local dev testing can run on isolated LAN).
- **DEC-03 (Offline Mode):** Owner must decide on online-only vs. offline sync before Milestone 5 (Checkout Engine).
- **DEC-04 (Hardware):** Owner must specify printer/scanner models before Milestone 9 (Mobile Integration).
- **DEC-05 (Tax & Discounts):** Owner must decide on tax engine and order discount policy before Milestone 5 (Checkout Engine).
- **DEC-06 (Refunds & Voids):** Owner must decide on return policies before post-Phase 1 feature release.
- **DEC-07 (Multi-Store):** Owner must confirm single-store standalone model before post-Phase 1 architecture gates.
- **DEC-08 (Unknown Custom Item Cost):** Owner must decide whether custom items with unknown costs are permitted or rejected at checkout (before Milestone 5).
- **DEC-09 (First-Release Payment Methods):** Owner must confirm whether first release is strictly cash-only or includes card terminal tracking (before Milestone 5).
- **SC-15 (Deadlock Retry Policy):** Owner must approve bounded 4-attempt retry policy on `SQLSTATE 40P01` (before Milestone 6).
- **ADR-0004 (Stock Mutation Enforcement):** Owner must review M2 proof-of-concept results and approve application service vs. stored procedure (before Milestone 4).
- **ADR-0006 (Money Serialization):** Owner must review M1 Hermes spike results and approve fixed-point string vs numeric (before Milestone 5).

### 5. What is the first authorized development milestone that should follow this audit?
**Milestone 1: FastAPI Project Bootstrap & Pending Hermes Money Serialization Spike (Database-Free)**, which sets up the virtual environment, pinned dependencies, Pydantic Settings, `GET /health` probe, and runs the Hermes serialization test suite. M1 can begin immediately upon formal Product Owner sign-off of the M0 checklist.

---

*Report prepared in strict read-only audit mode. No application source code, databases, or canonical requirements were modified during this review.*
