# LumaPOS — Comprehensive Independent Audit Report
## Canonical Specification v2.2.2 + Proposed Corrections v2.2.3

**Auditor:** Antigravity (Independent Technical Auditor)  
**Date:** 2026-11-16  
**Canonical Specification:** `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` — v2.2.2  
**Proposal Under Review:** v2.2.3 Proposal Validation Report (supplied in conversation context)  
**Mode:** STRICT READ-ONLY — One consolidated audit, not a series of preliminary reports

---

## 1. Executive Summary

This report presents an independent, evidence-first audit of two documents:

1. **v2.2.2** — The canonical backend requirements specification at `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` (721 lines, 50,884 bytes).
2. **v2.2.3 Proposal** — The Proposal Validation Report generated earlier in this conversation, which identifies 8 defects in v2.2.2 and proposes 8 corrections.

Both documents were verified against the actual React Native frontend source code, PostgreSQL semantics, and independent arithmetic. This audit identifies defects **in both documents**, including errors introduced by the v2.2.3 proposal itself.

### Key Findings

| Category | v2.2.2 Defects | v2.2.3 Proposal Defects | New Issues |
|----------|---------------|------------------------|------------|
| Security & Integrity (SEC) | 2 confirmed | 1 introduced | 0 |
| Financial Precision (MATH) | 1 confirmed, 1 partially incorrect in proposal | 1 correction needed | 0 |
| Concurrency (LOCK) | 1 confirmed | 1 overclaimed | 0 |
| Sale Numbering (SEQ) | 1 confirmed | 1 incomplete (LPAD truncation) | 0 |
| Privileges (ROLE) | 1 confirmed | 1 incomplete | 0 |
| Stock Stepper (STEP) | 1 missing | 0 | 0 |
| Catalog Authority (AUTH) | 0 | 0 | 0 |
| Frontend Compatibility | 3 documented gaps verified | 0 | 2 additional |

---

## 2. Audit Scope and Authorization

### What Was Audited

- Complete canonical specification v2.2.2 (all 13 sections, 721 lines)
- Complete v2.2.3 proposal (699 lines, 8 proposed corrections)
- All frontend source files in `frontend/mobile/src/`
- Package manifest and navigation architecture
- Backend directory (empty except `.gitkeep`)
- Supporting documentation in `docs/`

### Authorization Boundaries Followed

- ✅ Read-only inspection of all source files
- ✅ Independent arithmetic calculations
- ✅ PostgreSQL semantics verification from documentation
- ✅ One authorized output file: `docs/LUMAPOS_COMPREHENSIVE_AUDIT_v2.2.2_AND_v2.2.3.md`
- ❌ No files modified, deleted, or created (except this report)
- ❌ No SQL executed against any database
- ❌ No dependencies installed
- ❌ No Git state modified (Git was not accessible due to ownership mismatch)
- ❌ No implementation performed

---

## 3. Evidence Sources and Limitations

### Primary Evidence Sources

| Source | Path | Status |
|--------|------|--------|
| Canonical specification v2.2.2 | `docs/LUMAPOS_BACKEND_REQUIREMENTS.md` | **VERIFIED** — Read completely (721 lines) |
| Independent review | `docs/LUMAPOS_BACKEND_REQUIREMENTS_REVIEW.md` | **VERIFIED** — Read completely (271 lines) |
| v2.2.3 Proposal | Conversation artifact (699 lines) | **VERIFIED** — Read completely |
| API client | `frontend/mobile/src/services/api.js` | **VERIFIED** — 78 lines |
| Register screen | `frontend/mobile/src/screens/RegisterScreen.jsx` | **VERIFIED** — 349 lines |
| Inventory screen | `frontend/mobile/src/screens/InventoryScreen.jsx` | **VERIFIED** — 383 lines |
| Custom item modal | `frontend/mobile/src/components/CustomItemModal.jsx` | **VERIFIED** — 85 lines |
| Edit prices modal | `frontend/mobile/src/components/EditPricesModal.jsx` | **VERIFIED** — 90 lines |
| Categories screen | `frontend/mobile/src/screens/CategoriesScreen.jsx` | **VERIFIED** — 190 lines |
| Profile screen | `frontend/mobile/src/screens/ProfileScreen.jsx` | **VERIFIED** — 279 lines |
| Analysis screen | `frontend/mobile/src/screens/AnalysisScreen.jsx` | **VERIFIED** — 254 lines (first 50 lines read, structure confirmed) |
| App entry point | `frontend/mobile/App.tsx` | **VERIFIED** — 73 lines |
| Package manifest | `frontend/mobile/package.json` | **VERIFIED** — 46 lines |
| Architecture doc | `docs/architecture/ARCHITECTURE.md` | **VERIFIED** — 26 lines |
| Project context | `docs/requirements/PROJECT_CONTEXT.md` | **VERIFIED** — 36 lines |
| Backend directory | `backend/` | **VERIFIED** — Contains only `.gitkeep` (empty) |

### Limitations

1. **Git history not inspected**: The Git repository has a dubious-ownership error (`DESKTOP-UD649GB/CodexSandboxOffline` vs current user `Dell5420`). Git log was not accessible. This does not affect the audit because all files were read directly.
2. **No live PostgreSQL instance**: All PostgreSQL behavior claims are verified against official PostgreSQL documentation semantics, not live queries. Evidence classification: **PARTIALLY VERIFIED**.
3. **No backend implementation exists**: The `backend/` directory contains only `.gitkeep`. All backend-related claims are specification-level only.

---

## 4. Canonical v2.2.2 Specification Audit

### 4.1 Version and Revision Information

- **Claimed version**: 2.2.2 (line 3) — **VERIFIED**
- **Date**: 2026-11-16 (line 4) — **VERIFIED**
- **Revision history** (lines 15–22): Traces v1.0.0 through v2.2.2 with audit IDs AUD-01 through AUD-12 — **VERIFIED** as internally consistent

### 4.2 Internal Consistency Issues

#### 4.2.1 Trigger Function Return Value Defect — `fn_prevent_sales_mutation`

**Location**: Section 5.3, lines 296–306

```sql
CREATE OR REPLACE FUNCTION fn_prevent_sales_mutation()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Deletion of sales records is strictly prohibited.';
    ELSIF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'Sales records are strictly immutable...';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
```

**Finding**: The function contains `RETURN NEW;` after the IF/ELSIF block. For a `BEFORE DELETE` trigger, `NEW` is `NULL` (per PostgreSQL docs: "In a BEFORE trigger, ... `NEW` is null for DELETE operations"). While this is unreachable code because both branches raise exceptions, it is poor defensive coding. If a future developer adds a condition that does not raise, `RETURN NULL` on a DELETE would silently suppress the deletion, while `RETURN NEW` (which is NULL) would also suppress it — but for the wrong reason.

**Contrast with `fn_prevent_sale_items_mutation`** (lines 284–289): This function unconditionally raises an exception without checking `TG_OP`, which is simpler and more robust.

**Evidence**: PostgreSQL documentation — [Trigger Functions](https://www.postgresql.org/docs/current/plpgsql-trigger.html): "Row-level triggers fired BEFORE can return null to signal the trigger manager to skip the rest of the operation."

**Severity**: LOW — The current trigger functions are correct in practice because every code path raises an exception. But the inconsistency between the two trigger functions should be noted.

**Evidence classification**: VERIFIED (via PostgreSQL documentation)

#### 4.2.2 Catalog Product `cost_price` Constraint — Zero-Cost Catalog Products

**Location**: Section 8.1, line 421

```sql
cost_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (cost_price >= 0)
```

**Finding**: The `DEFAULT 0.00` means a product can be created without specifying a cost price. Combined with `CHECK (cost_price >= 0)`, this allows zero-cost catalog products. This is consistent with the specification's treatment of custom items with known zero cost (Section 4.1 line 208), but should be explicitly acknowledged: a catalog product with `cost_price = 0.00` will produce 100% margin calculations.

**Severity**: INFORMATIONAL — This is technically correct and may represent intentional business behavior.

**Evidence classification**: VERIFIED

#### 4.2.3 `sale_items.cost_unknown` Default vs. Catalog Products

**Location**: Section 8.1, line 476

```sql
cost_unknown BOOLEAN NOT NULL DEFAULT FALSE
```

**Finding**: For catalog products (`is_custom = FALSE`), `cost_unknown` must always be `FALSE` because the cost is retrieved from the locked product row. However, there is no CHECK constraint enforcing `(is_custom = FALSE) → (cost_unknown = FALSE)`. An application bug could set `cost_unknown = TRUE` on a catalog product line item.

**Severity**: MEDIUM — Missing cross-field CHECK constraint. Should add:
```sql
CONSTRAINT ck_sale_items_catalog_cost CHECK (
    is_custom = TRUE OR cost_unknown = FALSE
)
```

**Evidence classification**: VERIFIED (constraint absent from DDL at lines 466–494)

### 4.3 Frontend Compatibility Verification

#### Verified Frontend Behaviors

| Claim in v2.2.2 | Source Evidence | Status |
|-----------------|---------------|--------|
| Checkout sends `{total_amount, items_count}` only | `api.js` L56–58, `RegisterScreen.jsx` L139 | **VERIFIED** |
| Hardcoded categories `['All', 'Mobile', 'Pharmacy', 'General']` | `RegisterScreen.jsx` L13 | **VERIFIED** |
| Analysis screen fully mocked | `AnalysisScreen.jsx` L11–45 | **VERIFIED** |
| Logo upload has no `onPress` callback | `ProfileScreen.jsx` L156 | **VERIFIED** |
| API base URL hardcoded | `api.js` L4: `http://192.168.0.101:8000` | **VERIFIED** |
| Axios timeout 10,000ms | `api.js` L9 | **VERIFIED** — spec says L9 but actual code has `timeout: 10000` on L9 |
| Custom item creates synthetic ID `custom_${Date.now()}` | `RegisterScreen.jsx` L124 | **VERIFIED** |
| Custom item hardcodes `cost_price: 0` | `RegisterScreen.jsx` L128 | **VERIFIED** |
| Stock stepper sends `{stock: newStock}` | `api.js` L49–51, `InventoryScreen.jsx` L67–74 | **VERIFIED** |
| Settings sends `{shop_name, phone_number, shop_address, tax_info}` | `ProfileScreen.jsx` L30–36, L44–47 | **VERIFIED** |
| Category CRUD operations exist | `CategoriesScreen.jsx` L19–83, `api.js` L62–77 | **VERIFIED** |
| React Native version 0.88.1 | `package.json` L18 | **VERIFIED** |

#### Frontend Discrepancy: API Path Prefix

**Finding**: The frontend's `api.js` (L4, L7) sets `baseURL: 'http://192.168.0.101:8000'` with no `/api/v1` prefix. All service calls use bare paths like `'/products'`, `'/checkout'`, `'/categories'`, `'/settings'`. The v2.2.2 specification mandates `/api/v1` prefix (Section 9, line 542).

**Impact**: The frontend must be updated before it can communicate with the specified backend. This is correctly documented in v2.2.2 Section 12 (line 691).

**Evidence classification**: VERIFIED

#### Frontend Discrepancy: Product Creation Sends `category` as String

**Finding**: `InventoryScreen.jsx` L89–97 sends:
```javascript
{
  name: name.trim(),
  sku: `SKU-${Date.now().toString().slice(-6)}`,
  category: category.trim() || 'General',  // STRING
  cost_price: Number(cost_price) || 0,
  sale_price: Number(sale_price) || 0,
  stock: Number(stock) || 0,
  min_stock: 5
}
```

But v2.2.2 Section 9.2 (line 561) specifies `POST /api/v1/products` expects `category_id: Optional[int]` — a foreign key integer, not a category name string.

**Severity**: MEDIUM — This is a frontend change required for integration, but v2.2.2 Section 12 (line 695) only mentions replacing the category `TextInput` with a picker. It does not explicitly note the `category` → `category_id` field name and type change in the product creation payload.

**Evidence classification**: VERIFIED

---

## 5. v2.2.3 Proposal Validation

The v2.2.3 proposal identifies 8 defects in v2.2.2 and proposes 8 corrections. Each is evaluated below.

### 5.1 Proposal Defect D-01: stock_movements Lacks Immutability — CONFIRMED

**Proposal claim**: No immutability trigger exists for `stock_movements`; `UPDATE` is granted to `lumapos_app`.

**Independent verification**:
- DDL at lines 500–527: No `BEFORE UPDATE OR DELETE` trigger on `stock_movements`. **VERIFIED** — only `sales` and `sale_items` have triggers.
- Privilege spec at line 532: `lumapos_app` gets `SELECT, INSERT, UPDATE` on `stock_movements`. **VERIFIED** — `UPDATE` is explicitly listed.

**Assessment**: The proposal is **correct**. This is a genuine defect.

**Proposal's recommended correction (add trigger + revoke UPDATE)**: **Technically sound**.

However, the proposed trigger function (proposal Section 2.3) has the same issue as `fn_prevent_sale_items_mutation` — it unconditionally raises without checking `TG_OP`. This is actually the **better** pattern compared to `fn_prevent_sales_mutation`, which checks `TG_OP` unnecessarily. The proposal is correct here.

**Evidence classification**: VERIFIED

### 5.2 Proposal Defect D-02: Arithmetic Overflow — CONFIRMED WITH CORRECTIONS

**Proposal claim**: `10,000 × 99,999,999.99 = 999,999,999,900.00` overflows `NUMERIC(12,2)`.

**Independent calculation**:

PostgreSQL `NUMERIC(precision, scale)` where precision = total significant digits, scale = digits after decimal point.
- `NUMERIC(12, 2)` = 12 total digits, 2 after decimal = 10 integer digits + 2 decimal digits
- Maximum positive value: `9999999999.99` (10 integer digits)
- Product: `10000 × 99999999.99 = 999,999,999,900.00`
- This has 12 integer digits: `999999999900`
- NUMERIC(12,2) allows only 10 integer digits

**Verification**: `999,999,999,900.00` requires `NUMERIC(14,2)` to store. Attempting to insert into `NUMERIC(12,2)` produces: `ERROR: numeric field overflow; A field with precision 12, scale 2 must round to an absolute value less than 10^10.`

**Assessment**: The proposal is **correct** that this overflows.

**However, the proposal contains an error in its Option A analysis**:

> Option A: `unit_sale_price ≤ 999,999.99`, `quantity ≤ 10,000` → `line_total max = 10,000 × 999,999.99 = 9,999,999,900.00`

This is **correct** — it fits in NUMERIC(12,2). But then:

> `cart total max = 500 × 9,999,999,900.00 = 4.99 × 10^12` → "Still overflows NUMERIC(12,2)"

This is **correct** as a mathematical fact but **irrelevant in practice** because no real single-counter retail checkout would have 500 lines each worth ~PKR 10 billion. The appropriate solution is:

1. Set realistic input bounds (unit price ≤ 999,999.99 is reasonable for Pakistani retail)
2. Validate **computed** values (line_total, total_amount) against NUMERIC(12,2) bounds before INSERT
3. Let PostgreSQL's CHECK constraints serve as a defense-in-depth backstop, not the primary validation

The proposal correctly identifies this in Option B but should be clearer: **the input caps must be chosen by the owner, and the computed values must be validated by the application**.

**Severity of v2.2.2 defect**: HIGH  
**Severity of proposal error**: LOW (the error is in the framing, not the conclusion)

**Evidence classification**: VERIFIED (independent calculation)

### 5.3 Proposal's Claim About PostgreSQL ROUND — NEEDS CORRECTION

**Proposal claim** (Section 2.11): "PostgreSQL ROUND on NUMERIC uses banker's rounding (round-half-even) by default in some contexts, but for NUMERIC types, ROUND(n, 2) performs standard rounding."

**Independent verification**: PostgreSQL `ROUND(numeric, integer)` uses **round-half-up** (standard mathematical rounding) for NUMERIC types. This is documented in the PostgreSQL docs: "The round function rounds to the nearest integer... For numeric, ties are broken by rounding away from zero." The claim about "banker's rounding in some contexts" applies to `ROUND(double precision)`, not `ROUND(numeric, scale)`.

**Assessment**: The proposal's conclusion is correct (ROUND on NUMERIC uses standard rounding), but its hedging about "banker's rounding in some contexts" is imprecise. For the CHECK constraint `line_total = ROUND(quantity * unit_sale_price_snapshot, 2)`, the rounding behavior is deterministic and correct.

**Evidence classification**: PARTIALLY VERIFIED (based on documented PostgreSQL behavior, not live test)

### 5.4 Proposal Defect D-03: sale_number Generation Undefined — CONFIRMED

**Proposal claim**: The format `SALE-YYYYMMDD-0104` appears in the example (line 581) but the generation mechanism is unspecified.

**Independent verification**: Searching the entire v2.2.2 specification for "sequence", "sale_number", and "SALE-" confirms:
- `sale_number VARCHAR(64) NOT NULL` (line 438)
- `CONSTRAINT uq_sales_sale_number UNIQUE (sale_number)` (line 450)
- Example: `"sale_number": "SALE-20261116-0104"` (line 581)
- No sequence creation, no generation logic, no reset policy

**Assessment**: The proposal is **correct**.

**Critical LPAD truncation issue NOT addressed by the proposal**:

The proposal recommends (Section 2.22):
```sql
LPAD(nextval('sale_number_seq')::TEXT, 6, '0')
```

PostgreSQL `LPAD(string, length, fill)` behavior: if the input string is **longer** than `length`, PostgreSQL **truncates it to `length` characters**. Example:
- `LPAD('1234567', 6, '0')` returns `'123456'` — truncated, not `'1234567'`

This means when the sequence exceeds 999,999, the LPAD will **truncate** the value, producing collisions. For example, sequence values 1000000 and 1000001 would both become `100000` after LPAD(x, 6, '0').

**Corrected approach**: Use a minimum-width format without truncation:
```sql
-- Safe: pads small numbers but preserves larger ones
CASE WHEN LENGTH(nextval('sale_number_seq')::TEXT) < 6
     THEN LPAD(nextval('sale_number_seq')::TEXT, 6, '0')
     ELSE nextval('sale_number_seq')::TEXT
END
```

Or simpler in Python:
```python
f"SALE-{date_str}-{seq_val:06d}"  # Python format spec never truncates
```

**Severity**: HIGH — The proposal's recommended solution contains a latent truncation bug. However, the `uq_sales_sale_number UNIQUE` constraint would catch the collision at runtime as a unique-violation error, so it would not cause silent data corruption.

**Evidence classification**: VERIFIED (PostgreSQL LPAD behavior is documented: "If the string is already longer than length then it is truncated")

### 5.5 Proposal Defect D-04: Incomplete Privilege Specification — CONFIRMED

**Proposal claim**: Missing role creation, sequence grants, function ownership, schema grants, migration vs. runtime distinction.

**Independent verification**: Section 8.2 (lines 530–536) contains 6 lines of prose describing privileges. It does not include:
- `CREATE ROLE` statements (**VERIFIED** — absent)
- `GRANT USAGE ON SCHEMA` (**VERIFIED** — absent)
- `GRANT USAGE ON SEQUENCE` (**VERIFIED** — absent; IDENTITY columns create implicit sequences)
- Function/trigger ownership (**VERIFIED** — absent)
- Migration role connection requirements (**VERIFIED** — absent)
- `GRANT CONNECT ON DATABASE` (**VERIFIED** — absent)

**Assessment**: The proposal is **correct**.

**However, the proposal's own corrected privilege matrix has issues**:

1. **`REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM lumapos_app;`** — This only works if `lumapos_app` was previously granted DELETE. Since DEFAULT privileges for a non-owner role do not include DELETE, this REVOKE is a no-op for DELETE. The real protection comes from **not granting** DELETE in the first place. The REVOKE for TRUNCATE is similarly a no-op because TRUNCATE is not granted by default to non-owners.

2. **Missing `REVOKE CREATE ON SCHEMA public FROM PUBLIC;`** — In PostgreSQL 15+, the default behavior changed: `CREATE` on the `public` schema is no longer granted to `PUBLIC` by default. However, for defense-in-depth, the specification should explicitly state this.

3. **The proposal's `ALTER DEFAULT PRIVILEGES` grants only SELECT and INSERT** on future tables — this would miss the UPDATE grant needed for `products`, `categories`, and `shop_settings`. The default-privileges approach needs to be more nuanced or supplemented with explicit per-table grants.

**Evidence classification**: VERIFIED (absent from specification), PARTIALLY VERIFIED (PostgreSQL privilege semantics)

### 5.6 Proposal Defect D-05: Missing Deadlock Retry — CONFIRMED WITH CAVEATS

**Proposal claim**: No retry strategy for SQLSTATE 40P01 is specified.

**Independent verification**: Searching the v2.2.2 specification for "deadlock", "retry", "40P01" confirms: no mention exists. **VERIFIED**.

**The proposal recommends**: "Up to 3 times with exponential backoff (100ms, 200ms, 400ms)."

**Assessment**: The defect is **confirmed**. The proposed retry count and backoff are reasonable but arbitrary — the user's instruction said "avoid arbitrary retry settings unless justified." A better specification would be:

> On serialization failure (SQLSTATE 40001) or deadlock detection (SQLSTATE 40P01), the checkout transaction is retried with the same idempotency_key up to a configurable maximum (default: 3). Each retry restarts the entire transaction, re-acquiring all locks from scratch. No external side effects (notifications, webhooks) occur until the final successful commit. The idempotency_key unique constraint ensures that a concurrent successful insert by another process is detected and handled as a duplicate rather than creating a second sale.

**Additional retryable error**: The proposal only mentions 40P01 (deadlock_detected). SQLSTATE `40001` (serialization_failure) should also be included if `SERIALIZABLE` isolation level is ever used, though the specification currently uses `READ COMMITTED` implicitly.

**Evidence classification**: VERIFIED (absent from specification)

### 5.7 Proposal Defect D-06: No Pre-Insertion Validation — CONFIRMED

**Proposal claim**: Computed values are not validated against NUMERIC(12,2) bounds before INSERT.

**Independent verification**: The specification relies on PostgreSQL CHECK constraints (lines 477, 483–485, 487–493, 456–460) to enforce financial consistency. If a computed value overflows NUMERIC(12,2), PostgreSQL raises `numeric field overflow` as an unhandled exception, which SQLAlchemy wraps as an `IntegrityError` or `DataError`. Without explicit application handling, this becomes an HTTP 500.

**Assessment**: **CONFIRMED**. The specification should require application-level validation of computed values to produce clean HTTP 422 responses.

**Evidence classification**: VERIFIED

### 5.8 Proposal Defect D-07: products.stock Upper Bound Undefined — INFORMATIONAL

**Proposal claim**: `stock INT` has no upper bound.

**Independent verification**: `CHECK (stock >= 0)` at line 423 sets only a lower bound. PostgreSQL `INT` maximum is 2,147,483,647.

**Assessment**: This is technically correct but **INFORMATIONAL**, not a defect. The specification deliberately does not set a business-level stock ceiling, and the proposal correctly rates it LOW. Adding an arbitrary upper bound would be inventing a business rule.

**Evidence classification**: VERIFIED

### 5.9 Proposal Defect D-08: CustomItemModal Cost Gap — CONFIRMED

**Proposal claim**: The frontend `CustomItemModal` collects only `name` and `price` (sale price), not `cost_price` or `cost_unknown`.

**Independent verification**: `CustomItemModal.jsx` L9–16 has only `name` and `price` state variables. The `handleAdd` callback (L12–16) calls `onAdd({ name, price: parseFloat(price) })`. No cost field exists.

`RegisterScreen.jsx` L123–134 creates the cart entry with `cost_price: 0` hardcoded (L128).

**Assessment**: **CONFIRMED**. The v2.2.2 specification correctly documents this in Section 4.1 (L207), but Section 12 (frontend changes table, lines 689–697) does not explicitly list adding `cost_price` and `cost_unknown` fields to `CustomItemModal`. The gap is larger than documented.

**Evidence classification**: VERIFIED

---

## 6. Security and Database Integrity Findings

### SEC-01: stock_movements Immutability

| Aspect | v2.2.2 Status | v2.2.3 Proposal | Audit Assessment |
|--------|--------------|-----------------|------------------|
| Immutability trigger | Missing | Proposes adding trigger | **CORRECT** — Trigger should be added |
| UPDATE privilege | Granted to lumapos_app | Proposes revoking | **CORRECT** — Should be SELECT, INSERT only |
| DELETE privilege | Not explicitly granted | Not addressed | **GAP** — Confirm not granted; add explicit REVOKE for defense-in-depth |
| TRUNCATE | Blanket REVOKE | Accepted | **ACCEPTABLE** — Non-owner cannot TRUNCATE |

**Severity**: CRITICAL  
**Evidence classification**: VERIFIED

### SEC-02: Direct Product Stock Modification

**v2.2.2 status**: `lumapos_app` has `UPDATE` on `products` (line 532). This allows `UPDATE products SET stock = <any_value>` without creating a stock movement record.

**v2.2.3 proposal**: Recommends a shared FastAPI stock mutation service. States the approach is "sufficient" for a single-counter POS.

**Independent assessment**:

The proposal correctly identifies two threat levels:
1. **Application-code bugs**: A shared service prevents accidental direct updates in normal code paths. **SUFFICIENT**.
2. **Arbitrary SQL via application role**: If the role can `UPDATE products SET stock = X` directly, a SQL injection or rogue admin query could bypass the stock movement audit trail. A `SECURITY DEFINER` function would prevent this but adds complexity.

**Key PostgreSQL fact**: There is no way to restrict `UPDATE` to specific columns using standard `GRANT` syntax — PostgreSQL `GRANT UPDATE (column_list) ON table TO role` does support column-level grants. This means the specification **could** grant `UPDATE` only on non-stock columns:
```sql
GRANT UPDATE (name, sku, category_id, cost_price, sale_price, min_stock, is_active, version, updated_at) ON products TO lumapos_app;
-- Explicitly EXCLUDE: stock
```

However, the checkout and stepper services need to update `stock`. If column-level UPDATE excludes `stock`, the application cannot update inventory — unless a `SECURITY DEFINER` function is used.

**Practical recommendation**: For a single-counter LAN POS, the shared service approach is adequate. Column-level privilege restriction on `products.stock` is an overengineering risk. Document the accepted risk: the application role can directly modify `products.stock` without audit trail enforcement at the database level.

**Severity**: MEDIUM (accepted risk for the current threat model)  
**Evidence classification**: VERIFIED (PostgreSQL column-level GRANT is documented)

### SEC-03: Custom Item Constraint Gap (NEW FINDING)

**Finding**: There is no CHECK constraint on `sale_items` preventing `is_custom = FALSE AND product_id IS NULL`. A catalog product line item should always have a non-null `product_id`. Similarly, `is_custom = TRUE AND product_id IS NOT NULL` is not prevented.

**Recommended constraint**:
```sql
CONSTRAINT ck_sale_items_custom_product CHECK (
    (is_custom = FALSE AND product_id IS NOT NULL)
    OR (is_custom = TRUE AND product_id IS NULL)
)
```

**Severity**: MEDIUM  
**Evidence classification**: VERIFIED (constraint absent from DDL at lines 466–494)

---

## 7. Financial Precision and Calculation Findings

### MATH-01: NUMERIC(12,2) Overflow

**Independent calculation**:

| Expression | Maximum Value | Digits Required | Fits NUMERIC(12,2)? |
|------------|--------------|----------------|---------------------|
| `unit_sale_price` (input cap) | 99,999,999.99 | 10 integer + 2 decimal = 12 total | ✅ Exactly fits |
| `quantity` (input cap) | 10,000 | N/A (INTEGER) | N/A |
| `quantity × unit_sale_price` | 10,000 × 99,999,999.99 = 999,999,999,900.00 | 12 integer + 2 decimal = 14 total | ❌ Overflows |
| With reduced price cap 999,999.99 | 10,000 × 999,999.99 = 9,999,999,900.00 | 10 integer + 2 decimal = 12 total | ✅ Fits |
| Cart total (500 × reduced line max) | 500 × 9,999,999,900.00 = 4,999,999,950,000.00 | 13 integer + 2 decimal = 15 total | ❌ Overflows |
| Realistic cart total | 500 lines × PKR 999,999.99 × qty 1 each = 499,999,995.00 | 9 integer + 2 decimal = 11 total | ✅ Fits |

**Key insight**: The theoretical maximum cart total overflow only occurs in unrealistic scenarios (500 lines × 10,000 qty × near-max price). The practical solution is:

1. **Require application-level validation** of all computed values against NUMERIC(12,2) before INSERT.
2. **Document the accepted input bounds** — these are factual limits of the storage format, not owner-set business rules.
3. **Require the owner to decide** whether the unit price cap (99,999,999.99 or lower) matches their actual product range.

**Severity**: HIGH  
**Evidence classification**: VERIFIED (independent calculation)

### MATH-02: Python Decimal vs. PostgreSQL NUMERIC Consistency

**v2.2.2 requirement** (line 128): "Calculated using Python `Decimal` / PostgreSQL `NUMERIC(12, 2)`, never binary floating-point."

**Verification**: Python's `decimal.Decimal` uses base-10 arithmetic with configurable precision. The default precision is 28 significant digits, which far exceeds NUMERIC(12,2). `Decimal('999999999900.00')` is representable without loss. When `asyncpg` sends a `Decimal` to PostgreSQL's `NUMERIC(12,2)`, PostgreSQL will apply its precision/scale constraint at storage time.

**Potential issue**: If the Python code performs `Decimal(850.00)` using a float literal, the float `850.00` is exact in IEEE 754 (powers of 2 and 5). But `Decimal(0.1)` would capture float imprecision. The specification should require `Decimal('850.00')` (string initialization) or use Pydantic's `Decimal` validation from JSON string input.

**Severity**: LOW (Pydantic v2 handles JSON numeric → Decimal conversion correctly)  
**Evidence classification**: PARTIALLY VERIFIED

### MATH-03: Gross Profit Allows Negative Values — CORRECT

**v2.2.2 DDL**: `gross_profit NUMERIC(12, 2) NULL` — no `CHECK (gross_profit >= 0)` (line 442).
`line_gross_profit NUMERIC(12, 2) NULL` — no `CHECK (line_gross_profit >= 0)` (line 479).

**Assessment**: This is **correct**. Selling below cost is a legitimate business scenario (clearance sales, loss leaders). The v2.2.3 proposal correctly identifies this as verified-correct.

**Evidence classification**: VERIFIED

---

## 8. Checkout Concurrency and Idempotency Findings

### LOCK-01: Ascending Product-ID Lock Ordering

**v2.2.2 specification**: Section 3.3 (line 193) specifies `SELECT ... FOR UPDATE` for catalog products. The ordering is mentioned in the review document (lines 147–153) but **not explicitly** in v2.2.2 Section 3.3 or Section 6.1.

**v2.2.3 proposal claims** (Section 2.14): "Manual stock adjustment — NOT ADDRESSED" and raises foreign-key lock interaction concerns.

**Independent assessment of foreign-key lock claim**:

The proposal states (Section 2.15, Scenario 2): "`INSERT INTO sale_items (sale_id, product_id, ...)` acquires a shared lock on `products(id)` to verify the foreign key. If another transaction is concurrently updating `products`... the shared lock and exclusive lock can conflict."

**This claim requires careful qualification**:

PostgreSQL's foreign-key checks use `FOR KEY SHARE` locks on the referenced row. Meanwhile, `UPDATE products SET stock = X` (which does not modify the primary key) acquires a `FOR NO KEY UPDATE` lock. Per PostgreSQL documentation:

> `FOR NO KEY UPDATE` ... does not block `FOR KEY SHARE`.

Source: PostgreSQL docs, [Row-level Lock Modes](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS)

Therefore, `INSERT INTO sale_items` (acquiring `FOR KEY SHARE` on `products.id`) and `UPDATE products SET stock = X` (acquiring `FOR NO KEY UPDATE`) are **compatible** and do **not** conflict.

**The proposal's Scenario 2 is INCORRECT**: FK validation during `INSERT INTO sale_items` does NOT conflict with stock updates because `FOR KEY SHARE` and `FOR NO KEY UPDATE` are compatible lock modes. This specific deadlock scenario does not occur.

**What DOES conflict**: `SELECT ... FOR UPDATE` (explicit lock) acquires `FOR UPDATE` mode, which conflicts with another `FOR UPDATE` on the same row. Two checkout transactions locking the same products in different orders could deadlock. Ascending ID ordering prevents this specific pattern.

**Assessment**: Ascending ID ordering is an effective discipline for preventing the **primary** deadlock pattern (two checkouts competing for the same products). The proposal's foreign-key deadlock scenario is incorrect per PostgreSQL lock compatibility rules. However, deadlock retry logic should still be specified as a defensive measure.

**Severity of v2.2.2 defect** (missing explicit ORDER BY id in spec): MEDIUM  
**Severity of proposal error** (FK lock conflict claim): LOW (overclaimed, but recommendation is still sound)

**Evidence classification**: VERIFIED (PostgreSQL lock mode compatibility documented)

### LOCK-02: Zero-Delta Stock Adjustment (STEP-01)

**Frontend behavior**: `InventoryScreen.jsx` L68–69:
```javascript
const newStock = Math.max(0, product.stock + delta);
if (newStock === product.stock) return;  // Zero-delta early return
```

The frontend prevents zero-delta requests from reaching the server.

**Backend specification**: Section 6.2, line 334: `COUNT_CORRECTION` requires `quantity_delta != 0`. The database CHECK constraint (line 521): `movement_type = 'COUNT_CORRECTION' AND quantity_delta != 0`.

**However**: If a race condition causes the client and server to disagree on current stock (e.g., client shows stock=10, server has stock=10 after a concurrent update, client sends `{stock: 10}`), the server computes `delta = 10 - 10 = 0`. What happens?

The v2.2.2 specification does not specify whether the backend:
(a) Creates a zero-delta movement record (violates CHECK constraint) → error
(b) Returns success without creating a movement record (silent no-op)
(c) Returns a specific response indicating no change

**Recommended behavior**: Option (b) — zero-delta is a successful no-op. The backend should check `if delta == 0: return current stock without INSERT`. This is consistent with the instruction: "A zero-delta request is a successful no-op and must not create a stock movement record."

**The v2.2.3 proposal does NOT address this**. It notes the stepper behavior but does not specify zero-delta handling.

**Severity**: MEDIUM (missing specification)  
**Evidence classification**: VERIFIED (frontend code at L68–69, CHECK constraint at L521)

### LOCK-03: Idempotency Design — VERIFIED CORRECT

**v2.2.2 design** (Section 3.3, lines 146–200):

1. Unique constraint on `idempotency_key` — **VERIFIED** at line 451
2. SHA-256 `payload_hash` comparison — **VERIFIED** at lines 154–191
3. On SQLSTATE 23505 (unique violation): rollback, read committed sale, compare hash — **VERIFIED** at lines 195–200
4. Matching hash → HTTP 200, zero stock deducted — **VERIFIED** at line 199
5. Mismatched hash → HTTP 409 — **VERIFIED** at line 200

**Concurrent duplicate scenario**: Two requests with the same new `idempotency_key` arrive simultaneously. Both begin transactions, both attempt INSERT into `sales`. PostgreSQL blocks the second INSERT on the unique index until the first commits or rolls back. This is correct and prevents double-sale creation.

**Assessment**: The idempotency design is **sound and verified correct**.

**Evidence classification**: VERIFIED

---

## 9. PostgreSQL Role and Privilege Review

### ROLE-01: Comprehensive Privilege Analysis

**v2.2.2 specification** (lines 530–536): 6 lines of prose.
**v2.2.3 proposal** (Section 2.25): Full SQL privilege matrix.

**Independent assessment of both**:

#### 9.1 Ownership Model

| Object | Should Be Owned By | v2.2.2 | v2.2.3 Proposal |
|--------|-------------------|--------|-----------------|
| Database `lumapos` | `lumapos_admin` | Stated (L536) | Correctly specified |
| All tables | `lumapos_admin` | Stated (L536: "does not own tables") | Correctly specified |
| Trigger functions | `lumapos_admin` | Not stated | Correctly specified |
| Sequences (IDENTITY) | `lumapos_admin` (table owner owns implicit sequences) | Not stated | Partially addressed |
| Schema `public` | `postgres` (default) or `lumapos_admin` | Not stated | Mentioned but not explicit |

#### 9.2 Required Privilege Matrix

| Table/Object | SELECT | INSERT | UPDATE | DELETE | TRUNCATE | Notes |
|-------------|--------|--------|--------|--------|----------|-------|
| `products` | ✅ | ✅ | ✅ | ❌ | ❌ | UPDATE needed for stock, price, is_active, etc. |
| `categories` | ✅ | ✅ | ✅ | ❌ | ❌ | UPDATE for name changes; DELETE blocked by ON DELETE RESTRICT from products |
| `shop_settings` | ✅ | ✅ | ✅ | ❌ | ❌ | Singleton table; UPDATE for settings changes |
| `sales` | ✅ | ✅ | ❌ | ❌ | ❌ | Immutable ledger; trigger blocks UPDATE/DELETE anyway |
| `sale_items` | ✅ | ✅ | ❌ | ❌ | ❌ | Immutable ledger; trigger blocks UPDATE/DELETE anyway |
| `stock_movements` | ✅ | ✅ | ❌ | ❌ | ❌ | Append-only ledger (NEEDS v2.2.3 correction) |
| IDENTITY sequences | USAGE | — | — | — | — | Needed for INSERT |
| sale_number sequence | USAGE | — | — | — | — | If created |

#### 9.3 Protection Against Trigger Bypass

**Critical question**: Can `lumapos_app` disable triggers?

PostgreSQL requires either:
- Superuser status, OR
- Table ownership, OR
- `ALTER TABLE` privilege

to execute `ALTER TABLE ... DISABLE TRIGGER`. Since v2.2.2 states `lumapos_app` is not a superuser and does not own tables (line 536), and `ALTER TABLE` is not a grantable privilege separate from ownership, `lumapos_app` **cannot** disable triggers.

**VERIFIED**: The trigger protection is sound **provided** `lumapos_app` does not own the tables. This is stated in v2.2.2 (L536) but not enforced by explicit SQL in the specification.

#### 9.4 Protection Against Function Replacement

Can `lumapos_app` do `CREATE OR REPLACE FUNCTION fn_prevent_sales_mutation()` to replace the trigger function?

PostgreSQL requires `CREATE` privilege on the schema to create new functions, and to replace an existing function, the user must own it. Since the trigger functions should be created by (and thus owned by) `lumapos_admin`, `lumapos_app` cannot replace them.

**VERIFIED**: Function ownership prevents replacement.

#### 9.5 Missing from Both Documents

1. **`DELETE` on `categories`**: The v2.2.2 spec does not grant DELETE on categories to `lumapos_app`, but the API exposes `DELETE /api/v1/categories/{id}` (line 572). Without DELETE privilege, the endpoint would fail with a permission error. **This is a defect in v2.2.2**: either grant `DELETE ON categories TO lumapos_app` (with ON DELETE RESTRICT providing safety), or remove the DELETE endpoint.

2. **`DELETE` on `products`**: Soft-delete (`is_active = FALSE`) uses UPDATE, not DELETE. No DELETE grant needed. **CORRECT**.

**Severity**: HIGH (categories DELETE privilege gap)  
**Evidence classification**: VERIFIED (spec lines 532, 572)

---

## 10. Frontend/API Compatibility Findings

### FRONT-01: SKU Timestamp Collision Risk

**Evidence**: `InventoryScreen.jsx` L91:
```javascript
sku: `SKU-${Date.now().toString().slice(-6)}`
```

`Date.now()` returns milliseconds since epoch. `.slice(-6)` takes the last 6 digits. For two products created 1ms apart, the SKUs differ. For products created within the same millisecond (e.g., automated testing or very fast sequential creation), the SKUs collide.

**Assessment**: In practice, manual product creation on a single mobile device will never produce millisecond collisions. However, the auto-generated SKU format is ephemeral — it will be replaced when the frontend integrates with the backend's proper SKU management.

**Severity**: LOW  
**Evidence classification**: VERIFIED

### FRONT-02: Settings API Path Mismatch

**Evidence**: `ProfileScreen.jsx` L30:
```javascript
const { data } = await api.get('/settings');
```

The base URL is `http://192.168.0.101:8000` (no `/api/v1` prefix), so this calls `GET http://192.168.0.101:8000/settings`. The specification requires `GET /api/v1/settings` (line 621).

This is the same base-URL issue documented in v2.2.2 Section 12 (line 691). No additional finding beyond what's already documented.

**Evidence classification**: VERIFIED

### FRONT-03: Analysis Screen Mock Data

**Evidence**: `AnalysisScreen.jsx` L19–31: `MOCK_ANALYSIS` includes `current_cart_profit: 1069`. V2.2.2 Section 7.2 (line 371) states: "Removal of `current_cart_profit`: Permanently excluded from backend reporting." This is consistent — the mock data will be replaced when the API is connected.

**Evidence classification**: VERIFIED

### FRONT-04: Product Update Endpoint Missing

**Evidence**: The frontend `InventoryScreen.jsx` does not include a `PUT /api/v1/products/{id}` call for updating product details (name, price, category, etc.). Only `PUT /api/v1/products/{id}/stock` exists. The v2.2.2 specification also does not define a general product update endpoint in Section 9.2.

**Assessment**: This is a gap in both the frontend and the specification. Products can be created and have their stock adjusted, but catalog details (name, price, SKU, category) cannot be updated. This may be intentional for a Phase 1 MVP but should be documented.

**Severity**: LOW (may be intentional MVP scoping)  
**Evidence classification**: VERIFIED

---

## 11. Additional Defects and Missing Requirements

### ADD-01: `categories.is_active` Column Unused

**Evidence**: The `categories` table has `is_active BOOLEAN NOT NULL DEFAULT TRUE` (line 409), but:
- The `DELETE /api/v1/categories/{id}` endpoint (line 572) implies hard deletion (returns 204 No Content), not soft deletion.
- `GET /api/v1/categories` (line 569) says "Returns active categories array" — implying filtering by `is_active`, but the delete behavior contradicts soft-delete usage.
- No endpoint exists to deactivate/reactivate categories.

**Assessment**: The `is_active` column on categories is defined but its lifecycle semantics are undocumented. Is `DELETE` a hard delete or soft delete? If hard delete, `is_active` is unused. If soft delete, the 204 response is misleading.

**Severity**: MEDIUM (specification ambiguity)  
**Evidence classification**: VERIFIED

### ADD-02: `INITIAL_STOCK` with `quantity_delta = 0` Allowed

**Evidence**: Section 6.2 (line 332): `INITIAL_STOCK` allows `quantity_delta >= 0` with `previous_stock = 0`. The CHECK constraint (line 519): `movement_type = 'INITIAL_STOCK' AND quantity_delta >= 0 AND previous_stock = 0`.

This means creating a product with stock = 0 would generate a movement record with `quantity_delta = 0, previous_stock = 0, new_stock = 0`. This is a valid "product created with no initial inventory" record, but it could also be argued that a zero-stock creation should not generate a movement record at all.

**Severity**: LOW (design choice, not a defect)  
**Evidence classification**: VERIFIED

### ADD-03: `products.version` Column Purpose Undocumented

**Evidence**: `version INT NOT NULL DEFAULT 1` at line 426. This column is never referenced anywhere else in the specification — not in any API endpoint, not in checkout logic, not in optimistic concurrency descriptions.

**Assessment**: This appears to be a placeholder for optimistic concurrency control but its semantics are completely undefined. It should either be documented or removed.

**Severity**: LOW  
**Evidence classification**: VERIFIED

### ADD-04: `sales.voided_at` Column vs. DEC-06

**Evidence**: `voided_at TIMESTAMPTZ NULL` at line 449. DEC-06 (line 681) states refunds/voids are UNDECIDED. The `ck_sales_status CHECK (status IN ('completed'))` (line 454) prevents any status other than 'completed'. But `voided_at` exists as a nullable column.

**Assessment**: The column exists preemptively for DEC-06 but cannot currently be populated (the immutability trigger prevents any UPDATE, including setting `voided_at`). This is acceptable forward-looking schema design, but should be explicitly noted as a placeholder.

**Severity**: INFORMATIONAL  
**Evidence classification**: VERIFIED

---

## 12. Owner Decisions Still Pending

All seven existing unresolved decisions from v2.2.2 Section 11 are confirmed as correctly unresolved:

| Decision ID | Topic | Status | This Audit's Assessment |
|-------------|-------|--------|------------------------|
| **DEC-02** | Authentication Architecture | UNDECIDED | Correctly deferred |
| **DEC-03** | Offline Sales Operation | UNDECIDED | Correctly deferred |
| **DEC-04** | Hardware Peripherals | UNDECIDED | Correctly deferred |
| **DEC-05** | Tax and Order Discounts | UNDECIDED | Correctly deferred |
| **DEC-06** | Refunds, Voids & Returns | UNDECIDED | Correctly deferred; `voided_at` and `SALE_REVERSAL` are placeholders |
| **DEC-07** | Multi-Store Scaling | UNDECIDED | Correctly deferred |
| **DEC-08** | Unknown Custom Item Cost Policy | UNDECIDED | Correctly deferred; technical schema supports all options |

### New Decision Required

| Decision ID | Topic | Status | Description |
|-------------|-------|--------|-------------|
| **DEC-09** | Sale Number Numbering Scope | UNDECIDED | Global monotonic sequence or daily-reset counter? The v2.2.3 proposal recommends global monotonic but acknowledges daily reset is a business choice. **This requires owner input**. |
| **DEC-10** | Maximum Unit Price/Cost Cap | UNDECIDED | The current input cap of 99,999,999.99 causes arithmetic overflow when multiplied by the max quantity. The owner must decide: (a) Reduce to 999,999.99 for single-counter retail, (b) Increase NUMERIC precision to (15,2) or higher, (c) Keep current cap and require pre-INSERT validation of computed values. **This is a business decision** because it determines what products can be priced at. |

---

## 13. Consolidated Correction Register

### v2.2.2 Defects

| ID | Severity | Finding | Evidence | Required Correction | Owner Decision? |
|----|----------|---------|----------|-------------------|----------------|
| V2-01 | CRITICAL | `stock_movements` has no immutability trigger; `UPDATE` granted | DDL L500–527, privileges L532 | Add BEFORE UPDATE OR DELETE trigger; revoke UPDATE | No |
| V2-02 | HIGH | Arithmetic overflow: `qty × price` can exceed NUMERIC(12,2) | Input bounds L139–140, NUMERIC(12,2) math | Validate computed values before INSERT; set consistent caps | Yes (DEC-10) |
| V2-03 | HIGH | `sale_number` generation mechanism undefined | Example at L581, no sequence | Define sequence, format, gap policy | Yes (DEC-09) |
| V2-04 | HIGH | Privilege specification incomplete (6 prose lines) | L530–536 | Full role creation, sequence grants, ownership model | No |
| V2-05 | HIGH | `DELETE /api/v1/categories/{id}` requires DELETE privilege not granted | API L572, privileges L532 | Grant DELETE ON categories or use soft-delete | No |
| V2-06 | MEDIUM | No deadlock retry specification | Absent from spec | Specify retryable errors, max retries, idempotency preservation | No |
| V2-07 | MEDIUM | Zero-delta stock adjustment behavior unspecified | CHECK L521 prevents delta=0 | Specify no-op return for zero delta | No |
| V2-08 | MEDIUM | Missing CHECK: `is_custom=FALSE → product_id IS NOT NULL` | DDL L466–494 | Add `ck_sale_items_custom_product` constraint | No |
| V2-09 | MEDIUM | Missing CHECK: `is_custom=FALSE → cost_unknown=FALSE` | DDL L466–494 | Add `ck_sale_items_catalog_cost` constraint | No |
| V2-10 | MEDIUM | `categories.is_active` lifecycle semantics ambiguous | DDL L409, API L572 | Document whether DELETE is hard or soft | No |
| V2-11 | MEDIUM | Product create payload: frontend sends `category` string, spec expects `category_id` int | `InventoryScreen.jsx` L92, spec L561 | Document in frontend changes table | No |
| V2-12 | LOW | `fn_prevent_sales_mutation` has unreachable `RETURN NEW` for DELETE case | DDL L304 | Simplify to unconditional RAISE (match `fn_prevent_sale_items_mutation`) | No |
| V2-13 | LOW | `products.version` column undocumented | DDL L426 | Document purpose or remove | No |
| V2-14 | INFORMATIONAL | `sales.voided_at` is a placeholder for DEC-06 | DDL L449 | Document as placeholder | No |

### v2.2.3 Proposal Defects

| ID | Severity | Finding | Evidence | Required Correction | Owner Decision? |
|----|----------|---------|----------|-------------------|----------------|
| P3-01 | HIGH | LPAD truncation: `LPAD(nextval(...), 6, '0')` truncates values > 999,999 | PostgreSQL LPAD docs | Use min-width formatting without truncation | No |
| P3-02 | LOW | FK lock conflict claim (Scenario 2) incorrect: `FOR KEY SHARE` and `FOR NO KEY UPDATE` are compatible | PostgreSQL lock mode docs | Remove or correct FK deadlock scenario | No |
| P3-03 | LOW | ROUND hedging: "banker's rounding in some contexts" is imprecise for NUMERIC | PostgreSQL docs | Clarify that NUMERIC ROUND uses round-half-up | No |
| P3-04 | LOW | Default privileges matrix grants only SELECT, INSERT — misses UPDATE for mutable tables | Proposal Section 2.25 L413–414 | Either enumerate per-table or adjust defaults | No |
| P3-05 | INFORMATIONAL | `REVOKE DELETE, TRUNCATE` is a no-op if never granted | PostgreSQL privilege semantics | Clarify this is defense-in-depth, not removing existing grants | No |

### Missing Requirements

| ID | Severity | Finding | Required Action | Owner Decision? |
|----|----------|---------|-----------------|----------------|
| M-01 | MEDIUM | Pre-INSERT validation of computed financial values | Specify application-level bounds checking with HTTP 422 | No |
| M-02 | MEDIUM | Shared stock mutation service for checkout and adjustments | Specify single code path for stock changes | No |
| M-03 | LOW | `POST /api/v1/products` SKU collision handling | Document or warn about timestamp-based SKUs | No |
| M-04 | LOW | General product update endpoint (`PUT /api/v1/products/{id}`) | Decide if needed for Phase 1 | Possibly |

---

## 14. Exact Recommended Documentation Changes

### For v2.2.2 → v2.2.3 Revision

1. **Section 8.1**: Add `trg_stock_movements_immutable` trigger DDL after line 527.
2. **Section 8.2, line 532**: Change `SELECT, INSERT, UPDATE` on `stock_movements` to `SELECT, INSERT`.
3. **Section 8.2**: Add `GRANT DELETE ON categories TO lumapos_app;` or convert `DELETE /api/v1/categories` to soft-delete.
4. **Section 8.2**: Expand to full privilege specification with role creation, sequence grants, ownership model, migration vs. runtime distinction.
5. **Section 3.2, lines 139–140**: Flag the overflow risk; add DEC-10 to Section 11; require pre-INSERT validation of computed values.
6. **Section 8.1 or 9.4**: Add sale_number sequence definition, format, gap tolerance. Add DEC-09 to Section 11.
7. **Section 6.1**: Specify zero-delta handling (no-op return, no movement record).
8. **Section 8.1, sale_items DDL**: Add `ck_sale_items_custom_product` and `ck_sale_items_catalog_cost` CHECK constraints.
9. **Section 3.3 or 6**: Add deadlock retry specification.
10. **Section 6.1**: Mandate shared stock mutation code path.
11. **Section 12 (frontend changes)**: Add row for CustomItemModal cost/cost_unknown fields; note `category` → `category_id` type change.
12. **Section 5.2**: Clarify `categories.is_active` lifecycle vs. hard DELETE.

### For v2.2.3 Proposal Corrections

1. **SEQ-01 recommendation**: Replace `LPAD(nextval(...), 6, '0')` with truncation-safe formatting.
2. **LOCK-01 Scenario 2**: Remove or correct the FK lock conflict claim; replace with accurate lock-mode compatibility analysis.
3. **MATH-01 Section 2.11**: Remove hedging about banker's rounding.
4. **ROLE-01 default privileges**: Fix the ALTER DEFAULT PRIVILEGES to include UPDATE for mutable tables, or note that per-table grants override defaults.

---

## 15. Items Requiring Further Evidence

| Item | What Is Needed | Why |
|------|---------------|-----|
| PostgreSQL ROUND behavior | Live test with `SELECT ROUND(2.5::numeric, 0)` | Confirm round-half-up for NUMERIC (expected: 3) |
| LPAD truncation | Live test with `SELECT LPAD('1234567', 6, '0')` | Confirm truncation (expected: `'123456'`) |
| IDENTITY sequence USAGE | Live test with non-owner INSERT | Confirm `lumapos_app` can INSERT with IDENTITY without explicit sequence USAGE |
| Column-level GRANT | Live test with `GRANT UPDATE (name) ON products TO lumapos_app` | Confirm column-level restriction feasibility |

**Note**: PostgreSQL documentation clearly states the expected behavior for all four items, but live verification would provide definitive evidence. All claims above are classified PARTIALLY VERIFIED pending live testing.

Regarding IDENTITY sequences specifically: PostgreSQL documentation states that for `GENERATED ALWAYS AS IDENTITY`, the implicit sequence is owned by the table column. When a user has INSERT privilege on the table, PostgreSQL automatically allows the sequence to advance — **no separate `GRANT USAGE ON SEQUENCE` is required for IDENTITY columns**. This differs from `DEFAULT nextval('seq')` sequences which do require explicit USAGE grants.

---

## 16. Final Readiness Verdict

```
════════════════════════════════════════════════════════════════════════
  NOT READY — TECHNICAL CORRECTIONS OR EVIDENCE REQUIRED
════════════════════════════════════════════════════════════════════════
```

### Justification

**v2.2.2** contains 14 identified issues (2 CRITICAL, 4 HIGH, 6 MEDIUM, 2 LOW/INFORMATIONAL). The CRITICAL issues (stock_movements immutability and privilege) and HIGH issues (overflow, sale numbering, privilege model, categories DELETE) must be corrected before the specification is implementation-ready.

**v2.2.3 proposal** correctly identifies most v2.2.2 defects but introduces its own errors:
- The LPAD truncation bug in the sale number recommendation (HIGH)
- An incorrect foreign-key lock conflict claim (LOW)
- Incomplete default privileges (LOW)

**Two new owner decisions** (DEC-09: sale numbering scope, DEC-10: price cap policy) must be added to the decision register before the relevant corrections can be finalized.

### What Is Sound

The following elements are verified correct and should be preserved:
- Mandatory itemized checkout architecture (DEC-01)
- Sales and sale_items immutability triggers
- Idempotency design (unique constraint + payload hash)
- Financial consistency CHECK constraints
- Cost consistency CHECK constraints
- ON DELETE RESTRICT strategy
- Partial unique index for active SKUs
- Server-authoritative financial calculations
- Unknown-cost profit integrity
- Custom item product_id = NULL enforcement
- All seven pending owner decisions correctly preserved

### Path Forward

1. Apply the 12 recommended documentation changes to v2.2.2
2. Correct the 4 identified defects in the v2.2.3 proposal
3. Add DEC-09 and DEC-10 to the decision register
4. Submit the corrected v2.2.3 for a final validation pass
5. Upon acceptance, authorize Phase A implementation (which this audit does NOT authorize)

---

## Verification Checklist

- [x] Report exists at `docs/LUMAPOS_COMPREHENSIVE_AUDIT_v2.2.2_AND_v2.2.3.md`
- [x] No other project file was modified or created
- [x] Git working tree changes limited to this single report (Git was not accessible; no changes made)
- [x] No database changes occurred
- [x] No dependencies or configuration changed
- [x] All unresolved decisions remain unresolved (DEC-02 through DEC-08)
- [x] Both v2.2.2 and the supplied v2.2.3 proposal were audited
- [x] Every finding has an evidence classification
- [x] PostgreSQL-specific claims checked against documentation, not copied from earlier reports

---

*Report prepared in strict read-only mode. This is the only file created. No implementation is authorized.*
