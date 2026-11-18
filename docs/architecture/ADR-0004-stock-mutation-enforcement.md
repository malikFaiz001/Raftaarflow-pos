# Architecture Decision Record: ADR-0004
# Stock Mutation Security Enforcement Architecture

**Status:** `APPROVED — OPTION B IMPLEMENTED & VERIFIED`  
**Date:** 2026-11-16 (Approved & Implemented 2026-11-17)  
**Deciders:** Product Owner, Lead Backend Architect  
**Technical Scope:** Inventory Mutation Integrity, Privilege Separation, Audit Trail Preservation  
**Target Milestone:** Milestone 3 Remediation / Milestone 4 Baseline  

---

## 1. Context and Problem Statement

In LumaPOS, accurate inventory tracking is a critical business invariant. Product stock levels (`products.stock`) and the historical audit ledger (`stock_movements`) must remain in exact mathematical correspondence at all times:
$$\text{products.stock} = \sum_{\text{movements}} \text{quantity\_delta}$$

Unchecked, direct SQL `UPDATE` operations on `products.stock` without corresponding entries in `stock_movements` introduce silent inventory discrepancies and enable audit evasion.

We must establish an enforcement architecture that guarantees:
1. Every modification of `products.stock` is accompanied by an immutable audit entry in `stock_movements`.
2. The runtime application database role (`lumapos_app`) cannot modify stock without generating this audit record.
3. System behavior remains robust, concurrency-safe, testable, and maintainable under single-counter retail operation.

---

## 2. Alternatives Considered

### Option A: Database-Enforced Stock/Ledger Consistency via Deferred Constraint Trigger (Proposed Engineering Baseline)
- **Mechanism:** Deferred constraint trigger validates consistency at transaction commit time.
- **Trade-offs:** Application keeps Python service logic, but direct SQL updates are only rejected at transaction commit.

### Option B: Restricted `SECURITY DEFINER` Stock Mutation Stored Function (APPROVED & ADOPTED)
- **Mechanism:**
  - Direct `UPDATE (stock)` on `products` is strictly revoked from the runtime role `lumapos_app`. Table-level `UPDATE` on `products` is completely revoked; column-level `UPDATE` is granted only on non-stock mutable columns (`name`, `sku`, `category_id`, `cost_price`, `sale_price`, `min_stock`, `is_active`, `version`, `updated_at`).
  - Direct `INSERT` on `stock_movements` is strictly revoked from `lumapos_app`.
  - Stock mutations can only be executed through a trusted PostgreSQL stored function:
    ```sql
    CREATE OR REPLACE FUNCTION public.fn_mutate_product_stock(
        p_product_id INT,
        p_new_stock INT,
        p_movement_type VARCHAR(32),
        p_reason VARCHAR(255),
        p_reference_id VARCHAR(64) DEFAULT NULL,
        p_actor VARCHAR(100) DEFAULT NULL
    ) RETURNS INT AS $$
    ...
    $$ LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog;
    ```
- **Security Boundaries:**
  - Function is owned by `lumapos_admin`.
  - Search path is locked strictly to `pg_catalog` (no search-path hijacking attacks). All non-catalog tables are explicitly schema-qualified (`public.products`, `public.stock_movements`).
  - `EXECUTE` is granted to `lumapos_app`, and revoked from `PUBLIC`.
  - Atomically locks the target product row via `SELECT ... FOR UPDATE`, validates movement metadata, calculates delta, performs zero-delta no-op return, updates stock, increments `products.version`, and writes an immutable audit record to `stock_movements`.

---

## 3. Owner Decision

**Decision:** **APPROVED — Option B (`SECURITY DEFINER` function with revoked direct stock UPDATE and ledger INSERT).**

---

## 4. Implementation Details

- **Alembic Migration:** `0cfe7756495e_adr0004_security_definer_stock_mutation.py`
  - Revises: `2b38c4e5f6a1`
  - Function: `public.fn_mutate_product_stock(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR) RETURNS INT`
  - Owner: `lumapos_admin`
  - Grants: `GRANT EXECUTE ON FUNCTION public.fn_mutate_product_stock TO lumapos_app`
  - Revocations:
    * `REVOKE UPDATE ON public.products FROM lumapos_app`
    * `GRANT UPDATE (name, sku, category_id, cost_price, sale_price, min_stock, is_active, version, updated_at) ON public.products TO lumapos_app`
    * `REVOKE INSERT ON public.stock_movements FROM lumapos_app`
- **Application Routing:**
  - `StockMovementRepository.mutate_stock(...)` executes the function via `SELECT public.fn_mutate_product_stock(...)`.
  - `ProductService.create_product(...)`:
    * Positive initial stock is created with base stock 0 and atomically initialized via `StockMovementRepository.mutate_stock(...)` with `movement_type='INITIAL_STOCK'`.
    * Zero stock creation does not invoke the function or generate unnecessary movement rows.
    * Re-reads product state via session refresh to prevent stale object state.
    * Concurrency version increments cleanly on stock mutation (`version = version + 1`).

---

## 5. Verification Evidence

- **Pre-ADR-0004 Backup:** `E:\backups\lumapos\lumapos_pre_adr0004.dump` (18,949 bytes, SHA-256: `A75CC4C537EC8114ABCBA23F9781CDB2086716C30C5A51A142BE72A86699CA91`). Restored and verified into disposable `lumapos_restore_verify`.
- **Migration Drill:** Verified forward upgrade to `0cfe7756495e`, schema inspection, check, downgrade `-1`, and re-upgrade on disposable database `lumapos_migration_test`.
- **Test Suite Execution:** 106 passed tests in `backend/tests/` against disposable `lumapos_test_db`.
  * Dedicated test suite: `backend/tests/test_adr0004_security_definer.py` (17 test cases covering positive/negative adjustments, rollback, metadata validation, privilege denial, concurrency, initial stock, and version increment).
- **Live Database Inspection:**
  * Live database `lumapos` upgraded to revision `0cfe7756495e`.
  * Existing rows preserved: categories=1, products=1, shop_settings=1, stock_movements=1.
  * Verified runtime role `lumapos_app` cannot directly update `products.stock` or insert into `stock_movements`.
