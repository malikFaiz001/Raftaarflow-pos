# LumaPOS — Specification Changelog: Version 2.2.2 to 2.2.3

**Target Workspace:** `E:\pos system by bitneks`  
**Document:** `docs/LUMAPOS_V2.2.3_CHANGELOG.md`  
**Date:** 2026-11-16  
**Auditor / Architect:** Senior Backend Architect & Independent Technical Auditor  
**Scope:** Definitive record of all technical corrections, DDL changes, and contract reconciliations applied to `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` transitioning from v2.2.2 to v2.2.3.

---

## 1. Executive Summary of Changes

Version 2.2.3 represents the **final technical closure** of the LumaPOS backend specification prior to implementation. While v2.2.2 established the foundational relational schema and mandatory itemized checkout, it contained several critical edge-case defects, missing DDL constraints, unhandled arithmetic overflows, and incomplete privilege definitions. 

Version 2.2.3 systematically corrects all verified defects without inventing arbitrary business rules or prematurely deciding open owner policies.

---

## 2. Detailed Technical Correction Matrix

| Issue ID | Domain | v2.2.2 Baseline State | v2.2.3 Corrected Specification | Rationale & Authoritative Evidence |
|---|---|---|---|---|
| **SEC-01** | **Stock Movement Immutability** | No trigger on `stock_movements`; `lumapos_app` granted `UPDATE` (`#L532`). | Added `trg_stock_movements_immutable` `BEFORE UPDATE OR DELETE` trigger; revoked `UPDATE, DELETE, TRUNCATE` on `stock_movements` from `lumapos_app`. | An inventory movement log is an append-only historical audit ledger. Modifying or deleting past entries destroys auditability. |
| **SEC-02** | **Stock Mutation Enforcement** | `lumapos_app` had table-level `UPDATE` on `products`, allowing direct stock modification without audit trail. | Formalized the single-counter architecture: FastAPI `StockMutationService` encapsulates stock changes within database transactions. Documented both application-level service and database-enforced `SECURITY DEFINER` stored function models. | A table-level `UPDATE` grant in PostgreSQL overrides column-level restrictions. For a single-counter retail POS, application service encapsulation is maintainable and testable. |
| **SEC-03** | **Sale Items Cross-Field Integrity** | Missing cross-field checks: custom items could have `product_id`, catalog items could declare `cost_unknown = TRUE`. | Added `ck_sale_items_custom_product` (`((is_custom = FALSE AND product_id IS NOT NULL) OR (is_custom = TRUE AND product_id IS NULL))`) and `ck_sale_items_catalog_cost` (`(is_custom = TRUE OR cost_unknown = FALSE)`). | Prevents data masquerading. Addresses SQL three-valued logic where `NULL` evaluation could inadvertently pass check constraints. |
| **MATH-01** | **Arithmetic Overflow & Validation** | $10,000 \times 99,999,999.99 = 999,999,999,900.00$ overflows `NUMERIC(12, 2)` (max 10 integer digits), causing unhandled database exceptions (`SQLSTATE 22003`). | Preserved established business input limits (qty $\le 10,000$, price $\le 99,999,999.99$); mandated application-level pre-INSERT validation of all calculated monetary values against `NUMERIC(12, 2)` bounds (`-9,999,999,999.99` to `+9,999,999,999.99`), returning `HTTP 422`. Python `decimal.Decimal` required throughout. | Lowering product price caps is a business policy, not an engineering overflow defense. Pre-insertion validation prevents 500 errors and guarantees financial safety. |
| **LOCK-01** | **Checkout Concurrency & Deadlocks** | Ambiguous lock order; incorrect audit claim that FK checks conflict with stock updates. | Specified deterministic ascending row locking (`ORDER BY id ASC FOR UPDATE`); aggregated duplicate product quantities; specified bounded 3-attempt jittered retry for `SQLSTATE 40P01` restarting transaction from lock acquisition. Clarified lock compatibility (`FOR KEY SHARE` compatible with `FOR NO KEY UPDATE`). | Eliminates circular wait conditions during multi-product checkouts while providing safe retry handling for external contention. |
| **SEQ-01** | **Sale Number Formatting** | `LPAD(val, 6, '0')` proposed in earlier audits silently truncates values $\ge 1,000,000$ to 6 digits, causing number collisions. | Created dedicated `sale_number_seq` sequence; mandated Python minimum-width string formatting (`f"SALE-{date_str}-{seq_val:06d}"`), explicitly rejecting `LPAD` and multi-call SQL `CASE` expressions. | PostgreSQL `LPAD` documentation confirms strings longer than length are truncated on the right. Python formatting pads without truncation. |
| **STEP-01** | **Zero-Delta Stock Adjustment** | If `new_stock == current_stock`, $\Delta = 0$ violated `ck_stock_movements_direction`, causing transaction failure. | Defined zero-delta adjustments as a successful no-op: no update to `products.stock`, no row inserted into `stock_movements`, returning `HTTP 200 OK` with current stock. | Steppers and audits frequently confirm current counts without requiring physical inventory delta records. |
| **SKU-01** | **SKU Generation Flaw** | Frontend generated `SKU-${Date.now().toString().slice(-6)}`, repeating identical suffixes every 16.6 minutes. | Replaced with requirement for client-entered SKU or server-generated collision-resistant sequential format (`SKU-YYYYMMDD-XXXXX`); enforced database uniqueness via partial index `uq_products_sku_upper`. | Eliminates guaranteed timestamp collisions in multi-product creation sessions. |
| **CAT-01** | **Category Deletion Lifecycle** | Contradiction between `categories.is_active` column and `DELETE /api/v1/categories/{id}` endpoint. | Harmonized lifecycle: `DELETE` endpoint executes hard deletion if and only if zero products reference the category; `ON DELETE RESTRICT` enforces this at the DB level (HTTP 409 if assigned). Soft deactivation (`is_active = FALSE`) hides category from register. | Provides unambiguous referential safety without orphan records. |
| **ROLE-01** | **PostgreSQL Privilege Model** | Prose description lacked full role creation scripts, sequence grants, and object ownership. | Created complete DDL/DCL scripts for `lumapos_admin` (DB owner, migration runner) and `lumapos_app` (least-privilege runtime role). Set default privileges via `ALTER DEFAULT PRIVILEGES FOR ROLE lumapos_admin`. | Separates migration authority from runtime application pool; prevents privilege escalation or accidental schema drops. |
| **SCOPE-01** | **Phase 1 Checkout Scope** | Unresolved decisions created ambiguity regarding tax, discounts, and custom item profit. | Explicitly locked Phase 1 baseline checkout: cash payment only, completed status only, tax included in flat price, zero order-level discounts (line-level negotiation permitted per `EditPricesModal.jsx`), custom items accepted with `cost_unknown = TRUE` (`total_cost = NULL`, `gross_profit = NULL`). | Decouples immediate backend development from pending owner decisions DEC-02 through DEC-08. |

---

## 3. Exact DDL Schema & Constraint Diffs

### 3.1. New Sequence
```sql
CREATE SEQUENCE sale_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
```

### 3.2. New Immutability Trigger on `stock_movements`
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

### 3.3. New Cross-Field CHECK Constraints on `sale_items`
```sql
-- Custom item vs Catalog product integrity constraint
CONSTRAINT ck_sale_items_custom_product CHECK (
    (is_custom = FALSE AND product_id IS NOT NULL)
    OR
    (is_custom = TRUE AND product_id IS NULL)
),
-- Catalog cost integrity constraint
CONSTRAINT ck_sale_items_catalog_cost CHECK (
    is_custom = TRUE OR cost_unknown = FALSE
)
```

### 3.4. Simplified Master Sales Trigger Function
```sql
CREATE OR REPLACE FUNCTION fn_prevent_sales_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Sales records are strictly immutable. Modifications and deletions are prohibited.';
END;
$$ LANGUAGE plpgsql;
```
*(Removed unreachable `RETURN NEW` on `DELETE` and unnecessary `TG_OP` branching).*

---

## 4. API Contract & Validation Reconciliations

1. **`POST /api/v1/checkout`:**
   - Pre-validation added: Validates that all calculated line totals and master totals do not exceed $\pm 9,999,999,999.99$. If exceeded, returns `HTTP 422 Unprocessable Entity`.
   - Concurrency: Acquires row locks using `ORDER BY id ASC FOR UPDATE`.
   - Idempotency: Re-queries committed sale on unique conflict (`SQLSTATE 23505`) and compares SHA-256 canonical hash.
2. **`PUT /api/v1/products/{id}/stock`:**
   - Zero-delta handling added: If `stock == current_stock`, returns `HTTP 200 OK` with `{"id": id, "stock": current_stock, "message": "Stock unchanged"}` without inserting a movement record.
3. **`DELETE /api/v1/categories/{id}`:**
   - Defined strict conflict response: Returns `HTTP 409 Conflict` if active or archived products are assigned; returns `HTTP 204 No Content` on successful deletion of empty categories.
4. **`POST /api/v1/products`:**
   - SKU field made optional in schema: If client omits `sku`, backend generates a unique sequential SKU (`SKU-YYYYMMDD-XXXXX`). Client-supplied SKUs are normalized (trimmed, uppercase) and checked against `uq_products_sku_upper`.

---

## 5. Owner Decision Register Status

All seven unresolved owner decisions remain strictly preserved and decoupled from Phase 1 engineering:

- **DEC-01 (Mandatory Itemized Checkout):** **[OWNER APPROVED]** — Preserved as mandatory.
- **DEC-02 (Authentication):** **[UNDECIDED]** — Deferred to Phase 8. Baseline foundations require no authentication.
- **DEC-03 (Offline Operation):** **[UNDECIDED]** — Deferred to Phase 9. Backend API contracts remain identical in online and offline-sync architectures.
- **DEC-04 (Hardware Peripherals):** **[UNDECIDED]** — Deferred. Isolated to client hardware layer.
- **DEC-05 (Tax & Order Discounts):** **[UNDECIDED]** — Phase 1 baseline uses flat-rate tax-inclusive pricing and zero order-level discounts.
- **DEC-06 (Refunds & Voids):** **[UNDECIDED]** — Phase 1 baseline enforces strict sales immutability (`status = 'completed'`).
- **DEC-07 (Multi-Store Scaling):** **[UNDECIDED]** — Single-counter store architecture adopted as baseline.
- **DEC-08 (Unknown Custom Item Cost):** **[UNDECIDED]** — Phase 1 baseline accepts custom items with `cost_unknown = TRUE`, reporting `total_cost = NULL` and `gross_profit = NULL`.

---

*Changelog formally closes R&D phase and verifies specification v2.2.3 consistency.*
