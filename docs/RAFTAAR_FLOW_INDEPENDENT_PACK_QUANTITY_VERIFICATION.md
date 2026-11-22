# RAFTAAR FLOW — INDEPENDENT PACK QUANTITY MIGRATION PREFLIGHT VERIFICATION

**Target migration:** `c3d4e5f6a7b8_add_pack_quantity_to_products.py`
**Target database:** PostgreSQL `lumapos`, port `5433`
**Mode:** STRICT READ-ONLY — no migration applied, no database writes, no config/code/DB object changes, no Git state changes, no credentials disclosed.

---

## 1. FINAL VERDICT

### READY FOR USER APPROVAL

All five conditions for a READY verdict were independently verified against the live database:

| Condition | Status | Evidence |
|---|---|---|
| Live database identity verified | VERIFIED | Read-only app connection: host `127.0.0.1`, port `5433`, database `lumapos`, user `lumapos_app` |
| Migration revision verified | VERIFIED | Live `alembic_version` = `b2c3d4e5f6a7`; repository head = `c3d4e5f6a7b8` |
| Actual live schema verified | VERIFIED | `public.products.pack_quantity` confirmed ABSENT (catalog query); migration not yet applied |
| Data compatibility verified | VERIFIED | Shops 1–3 intact (read-only); 5 products total (shop1=2, shop2=3, shop3=0); zero variants; nullable column whose check constraint permits NULL is safe for all existing rows |
| Credible recovery strategy | VERIFIED (by documentation + existing artifacts) | Documented pg_dump/pg_restore runbook, backup scripts, backup files present on disk, and a prior documented restore drill (checksum-matched, 17 tables restored, scratch DB dropped). Re-restore was NOT re-executed in this session because the restrictions prohibit creating/restoring a backup. |

**Caveats (do not change the verdict, but must be understood before approval):**

1. Both migration files are **untracked** in Git (not part of HEAD `39478b6`). The migration exists only in the working tree. See §Task 1.
2. `ProductCreate` and `ProductUpdate` Pydantic schemas do **not** expose `pack_quantity`; the API only writes it via `VariantCreate` (`POST /products/{id}/variants`). Parent products created/updated through the API keep `pack_quantity = NULL`. This is non-blocking (column is nullable; check constraint permits NULL) but is an API-surface gap worth noting. See §Task 5.
3. A prior independent-audit claim that "`pack_quantity` [is] nowhere in migration, model, or schema" is **false**; it is present in all three (§Task 5). This report supersedes that claim with direct inspection.
4. The recovery strategy was **not re-verified by executing a restore** in this session (prohibited by the restrictions). Credibility rests on documentation, present backup files, and a previously reported verified drill.

> **I have NOT applied, stamped, upgraded, or downgraded any migration, and I am not requesting approval to execute one.** This report is evidence only. The decision to apply remains with the user.

---

## 2. METHODOLOGY AND RESTRICTIONS OBSERVED

- All database access was **read-only SELECT queries** through the application's existing SQLAlchemy/asyncpg connection (`lumapos_app`), plus Alembic read-only commands (`history`, `heads`, `current`). No `INSERT/UPDATE/DELETE/DDL`, no `alembic upgrade/stamp/downgrade`.
- No application code, migration file, configuration, or database object was modified.
- No backup was created or restored.
- Shops 1, 2, and 3 were only **read**; none were modified.
- No database credentials or connection strings containing secrets are printed anywhere in this report. The `.env` file contains `DATABASE_URL` and `DATABASE_ADMIN_URL`; those values were used programmatically but are not disclosed here.
- Tests were NOT run against the live database.
- Git state was not changed.

---

## 3. TASK 1 — REPOSITORY AND MIGRATION

### 3.1 Git branch, HEAD, working-tree status

Commands run from `e:\pos system by bitneks`:

```
git status
git branch -v
git rev-parse HEAD
git log --oneline -10
```

**Verified results:**

- Branch: `main`, tracking `origin/main`
- HEAD: `39478b68da213665aeb2b51a0b87e0a47bede914` ("feat: master grocery POS implementation, offline-first sync, and financial integrity")
- Branch is up to date with `origin/main`.
- Working tree is **dirty**: many tracked files modified; two files are **untracked**:
  - `backend/alembic/versions/b2c3d4e5f6a7_product_variants_descriptions_and_retention.py` (untracked)
  - `backend/alembic/versions/c3d4e5f6a7b8_add_pack_quantity_to_products.py` (untracked)  ← migration under review

### 3.2 Migration files — revision IDs and dependencies

**`c3d4e5f6a7b8_add_pack_quantity_to_products.py`** (`backend/alembic/versions/c3d4e5f6a7b8_add_pack_quantity_to_products.py`):

- Line 3: `Revision ID: c3d4e5f6a7b8`; Line 4: `Revises: b2c3d4e5f6a7`
- Line 14: `revision: str = 'c3d4e5f6a7b8'`; Line 15: `down_revision = 'b2c3d4e5f6a7'`
- Line 22: `op.add_column('products', sa.Column('pack_quantity', sa.Numeric(12, 3), nullable=True))`
- Lines 23–27: `op.create_check_constraint('ck_products_pack_quantity_positive', 'products', 'pack_quantity IS NULL OR pack_quantity > 0')`
- Lines 30–32: downgrade drops the constraint then the column.

**`b2c3d4e5f6a7_product_variants_descriptions_and_retention.py`**:

- Line 3: `Revision ID: b2c3d4e5f6a7`; Line 4: `Revises: a1b2c3d4e5f6`
- Line 14: `revision: str = 'b2c3d4e5f6a7'`; Line 15: `down_revision = 'a1b2c3d4e5f6'`

Relevant dependency chain tail: `a1b2c3d4e5f6 → b2c3d4e5f6a7 → c3d4e5f6a7b8 (head)`.

### 3.3 All Alembic version files

Command: `Get-ChildItem -Path 'backend\alembic\versions' -Name`

Files present (plus `__pycache__` and `.gitkeep`):

```
0cfe7756495e_adr0004_security_definer_stock_mutation.py
1a29d3c8a77a_m3_stock_movements_ledger.py
2b38c4e5f6a1_m3_stock_movements_ledger.py
3a4c5e6f7b8a_cashier_authentication.py
4b5d6e7f8a9b_m5_sales_and_checkout_ledger.py
5d7e8f9a0b1c_first_run_registration.py
6f8a9b0c1d2e_add_cashier_name.py
7a8b9c0d1e2f_phase1_multitenancy_shops.py
8c1d2e3f4a5b_tenant_integrity_and_stock_hardening.py
9d2e3f4a5b6c_add_product_unit.py
a1b2c3d4e5f6_master_grocery_pos_and_financial_integrity.py
b2c3d4e5f6a7_product_variants_descriptions_and_retention.py
c3d4e5f6a7b8_add_pack_quantity_to_products.py
faa3da9da0ac_m2_baseline_verification.py
```

### 3.4 `alembic.ini` and `env.py`

- Config file: `backend/alembic.ini` (there is **no** `alembic.ini` at the repository root).
- `backend/alembic.ini` line 5: `script_location = %(here)s/alembic`
- `backend/alembic.ini` line 36: `sqlalchemy.url = postgresql+asyncpg://lumapos_admin:...@127.0.0.1:5433/lumapos` (credential present, not disclosed here).

- `backend/alembic/env.py`:
  - Line 10: `backend_dir = Path(__file__).resolve().parent.parent` → `backend/`, inserted into `sys.path` (lines 11–12), so `from app.core.config import settings` (line 19) and `from app.models import Base` (line 20) work when run from `backend/`.
  - Lines 31–39: **mandatory admin URL** — if `settings.database_admin_url` is falsy, `env.py` raises `ValueError` before any database work; runtime `lumapos_app` fallback is prohibited.
  - Line 41: `migration_url = settings.database_admin_url`
  - Line 42: `config.set_main_option("sqlalchemy.url", migration_url)` — the `.ini` URL is **overridden** by the admin URL from settings/.env.
  - Line 45: `target_metadata = Base.metadata`; Lines 98–106: online mode runs `asyncio.run(run_async_migrations())`.

### 3.5 Why `alembic history` previously exited with code 1 — actual error captured

The previous assessment reported `alembic history` exited with code 1. I reproduced it and captured the actual error.

Command from repository **root** (`e:\pos system by bitneks`):
```
python -m alembic history
```
Actual output:
```
FAILED: No 'script_location' key found in configuration.
```
Exit code: **-1** (non-zero; captured via PowerShell `$LASTEXITCODE`).

Root cause: there is **no** `alembic.ini` at the repository root; the only config is `backend/alembic.ini`. Running from the wrong working directory means Alembic cannot locate a usable `[alembic]` section with `script_location`.

Command from the correct directory (`backend/`):
```
python -m alembic history
```
Exit code: **0**. Output (full linear chain):
```
b2c3d4e5f6a7 -> c3d4e5f6a7b8 (head), Add independent numeric pack_quantity to products table.
a1b2c3d4e5f6 -> b2c3d4e5f6a7, Product variants, descriptions, bill descriptions, and data retention settings.
... (chain continues to base) ...
<base> -> faa3da9da0ac, m2_baseline_verification
```

`alembic heads` (from `backend/`): exit code **0**, output `c3d4e5f6a7b8 (head)`.

**Conclusion:** the exit-code-1 was a **working-directory / config-location artifact**, not a real Alembic or database problem. When invoked correctly from `backend/`, `alembic history` succeeds and reports head `c3d4e5f6a7b8`.

---

## 4. TASK 2 — LIVE DATABASE IDENTITY AND REVISION

Connected read-only through the existing application connection (SQLAlchemy asyncpg engine using `settings.database_url`, user `lumapos_app`). Query:

```sql
SELECT current_database() AS db,
       current_user AS user,
       inet_server_addr() AS host,
       inet_server_port() AS port;
```

**Verified result:**

| Property | Value |
|---|---|
| Host | `127.0.0.1` |
| Port | `5433` |
| Database | `lumapos` |
| Connected user | `lumapos_app` |

Current Alembic revision, confirmed two independent ways:

1. `alembic current` (from `backend/`): exit code **0**, output `Rev: b2c3d4e5f6a7` / `Parent: a1b2c3d4e5f6` (the admin URL shown by SQLAlchemy logging has its password redacted as `***`; not disclosed here).
2. Direct catalog query: `SELECT version_num FROM alembic_version;` → `b2c3d4e5f6a7`.

**Live database is at revision `b2c3d4e5f6a7`, NOT `c3d4e5f6a7b8`.** The pack_quantity migration has **not** been applied to the live database. The live revision was taken from the live `alembic_version` table, **not** inferred from repository files or model definitions.

---

## 5. TASK 3 — ACTUAL LIVE SCHEMA

### 5.1 Does `public.products.pack_quantity` exist?

Catalog query (read-only):

```sql
SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name='products'
  AND column_name='pack_quantity';
```

**Result: zero rows → `pack_quantity` does NOT exist in `public.products`.**

### 5.2 Full `public.products` column list (catalog evidence, not model inference)

Query: `SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='products' ORDER BY ordinal_position;`

| column_name | data_type | precision | scale | nullable | default |
|---|---|---|---|---|---|
| id | integer | 32 | 0 | NO | nextval(...) |
| name | character varying | | | NO | |
| sku | character varying | | | NO | |
| category_id | integer | 32 | 0 | YES | |
| cost_price | numeric | 12 | 2 | NO | 0.00 |
| sale_price | numeric | 12 | 2 | NO | 0.00 |
| stock | numeric | 12 | 3 | NO | 0.000 |
| min_stock | numeric | 12 | 3 | NO | 5.000 |
| is_active | boolean | | | NO | true |
| version | integer | 32 | 0 | NO | 1 |
| created_at | timestamp with time zone | | | NO | now() |
| updated_at | timestamp with time zone | | | NO | now() |
| shop_id | bigint | 64 | 0 | NO | |
| unit | character varying | | | NO | 'Piece' |
| parent_id | integer | 32 | 0 | YES | |
| variant_name | character varying | | | YES | |
| description | character varying | | | YES | |
| has_variants | boolean | | | NO | false |

No `pack_quantity` column. Schema taken from the live catalog, **not** inferred from SQLAlchemy models.

### 5.3 Check constraints on `public.products`

Query: `SELECT conname, pg_get_constraintdef(oid) AS defn FROM pg_constraint WHERE conrelid='public.products'::regclass AND contype='c' ORDER BY conname;`

Result:
- `ck_products_cost_price_non_negative`
- `ck_products_min_stock_non_negative`
- `ck_products_name_not_empty`
- `ck_products_sale_price_non_negative`
- `ck_products_sku_not_empty`
- `ck_products_stock_non_negative`

**There is no `ck_products_pack_quantity_positive` constraint**, consistent with the column not existing. The migration would add it.

### 5.4 Data for `pack_quantity`

Since the column does not exist, there are no existing `pack_quantity` values and no invalid-value counts to report. Once applied, all existing rows would receive `NULL`, which satisfies `pack_quantity IS NULL OR pack_quantity > 0` (§Task 4).

---

## 6. TASK 4 — EXISTING DATA AND PROTECTED SHOPS

Read-only queries only; **no records were changed**.

### 6.1 Shops 1, 2, 3

```sql
SELECT id, name FROM shops WHERE id IN (1,2,3) ORDER BY id;
```

| id | name |
|---|---|
| 1 | Verify Test Shop |
| 2 | Ayesha Meri jaan general Store |
| 3 | Test Cashier's Shop |

All three protected shops exist and were only read.

### 6.2 Product counts by shop

```sql
SELECT shop_id, count(*) AS n FROM products GROUP BY shop_id ORDER BY shop_id;
```

| shop_id | n |
|---|---|
| 1 | 2 |
| 2 | 3 |

Shop 3 has **0 products** (no row returned).

### 6.3 Variants (products with `parent_id`)

```sql
SELECT shop_id, count(*) AS n FROM products WHERE parent_id IS NOT NULL GROUP BY shop_id ORDER BY shop_id;
```

Result: **zero rows** — there are no variant products in the live database.

### 6.4 Data compatibility conclusion

The migration `upgrade()` only:
1. Adds a **nullable** `pack_quantity Numeric(12,3)` column (no default, no backfill), and
2. Adds check constraint `pack_quantity IS NULL OR pack_quantity > 0`.

All 5 existing products would get `pack_quantity = NULL`, which passes the check constraint. There are no variants and no existing `pack_quantity` values that could violate the constraint. **Existing data is fully compatible with the proposed migration.** No records were changed during this verification.

---

## 7. TASK 5 — APPLICATION COMPATIBILITY

Comparison of the migration against the application surface. `pack_quantity` references found across the codebase (73 matches).

### 7.1 SQLAlchemy model — CONSISTENT

`backend/app/models/product.py`, lines 85–89:

```python
pack_quantity: Mapped[Optional[Decimal]] = mapped_column(
    Numeric(12, 3),
    nullable=True,
    default=None,
)
```

Matches the migration exactly (`Numeric(12, 3)`, nullable, no server default).

### 7.2 Pydantic schemas — MOSTLY CONSISTENT, one gap

`backend/app/schemas/product.py`:

- `VariantCreate`, line 26:
  ```python
  pack_quantity: Optional[Decimal] = Field(default=None, gt=0, description="Independent numeric pack quantity (e.g. 250, 500, 1.5)")
  ```
  `gt=0` plus `Optional` is consistent with the DB check constraint `IS NULL OR > 0`.

- `ProductVariantResponse`, line 172, and `ProductResponse`, line 235:
  ```python
  pack_quantity: Optional[Decimal] = None
  ```
  with a `pack_quantity` field serializer (lines 194–204 and 258–268). Consistent for reads.

- **Gap:** `ProductCreate` (lines 49–63) and `ProductUpdate` (lines 101–114) do **not** declare `pack_quantity`. Therefore:
  - Creating a parent product via the API always leaves `pack_quantity = NULL`.
  - `PATCH /products/{id}` cannot update `pack_quantity` on an existing product.
  - `pack_quantity` is only writable through `POST /products/{id}/variants` (which uses `VariantCreate`).

This is a **minor API-surface inconsistency** (the column lives on the `products` table, including parent rows, but the API only writes it for variants). It is **non-blocking** because the column is nullable and the check constraint permits NULL; applying the migration does not break any existing endpoint.

### 7.3 Product service — CONSISTENT

`backend/app/services/product_service.py` — variant creation goes through `add_variant(...)` using `VariantCreate` (which carries `pack_quantity`). No evidence that the service rejects or mishandles `pack_quantity`.

### 7.4 Product endpoints — CONSISTENT

`backend/app/api/v1/endpoints/products.py`:
- Line 58: CSV export header includes "Pack Quantity".
- Line 71: `...p.pack_quantity if getattr(p, "pack_quantity", None) is not None else ""` — defensive read, consistent.
- Lines 282–291: `POST /{product_id}/variants` uses `VariantCreate` → writes `pack_quantity`. Consistent.

### 7.5 Mobile product/variant forms — CONSISTENT (with legacy parallel field)

`frontend/mobile/src/screens/InventoryScreen.jsx`:
- Lines 98, 324, 499: variant forms initialize both `pack_quantity: ''` and `packSize: ''`.
- Lines 407, 473: `packQtyNum` computed from `v.pack_quantity` with fallback to `v.packSize`.
- Lines 1164–1168, 1701–1702: `pack_quantity` input is rendered and `onChangeText` updates **both** `pack_quantity` and `packSize` (kept in sync).

`frontend/mobile/src/screens/RegisterScreen.jsx`, lines 1067–1069: renders `variant.pack_quantity` as the pack label.

The mobile UI sends `pack_quantity` to the API and keeps a legacy `packSize` string in sync. Consistent with the migration; `packSize` is a parallel display convenience, not a schema conflict.

### 7.6 Offline storage and synchronization

`frontend/mobile/src/services/offlineDb.js` — Keychain-backed shop-scoped JSON blobs (not a relational local DB, no local migration mechanism). Product catalog snapshots are JSON; if the API returns `pack_quantity` (which `ProductResponse` does), it is persisted as part of the blob. No local schema migration is required for `pack_quantity`. Consistent / non-blocking.

### 7.7 Correction of a prior claim

A prior independent audit (`docs/RAFTAAR_FLOW_INDEPENDENT_POST_IMPLEMENTATION_AUDIT.md`) asserted "There is **no `pack_quantity` field anywhere** in migration, model, or schema." Direct inspection in this verification shows that is **false**: `pack_quantity` is present in the migration (`c3d4e5f6a7b8`, line 22), the model (`models/product.py`, line 85), and the schema (`schemas/product.py`, lines 26/172/235). This report supersedes that claim with direct inspection.

---

## 8. TASK 6 — BACKUP READINESS

### 8.1 Backup artifacts physically present (read-only listing only; no backup created or restored)

Repository `backups/`:
- `lumapos_backup_20261120_162534.dump` (61,684 bytes) + `.sha256`
- `lumapos_backup_20261120_162608.dump` (92,420 bytes) + `.sha256`

`E:\backups\lumapos\`:
- `lumapos_m2_drill.dump` (18,949 bytes)
- `lumapos_post_m3_final.dump` (18,949 bytes)
- `lumapos_pre_adr0004.dump` (18,949 bytes)
- `lumapos_pre_m3.dump` (3,146 bytes)
- `lumapos_pre_m4.dump` (26,095 bytes)
- `lumapos_pre_m5.dump` (31,606 bytes)

The `lumapos_backup_20261120_162608.dump` (92,420 bytes, with `.sha256`) matches the backup cited in `docs/RAFTAAR_FLOW_MASTER_IMPLEMENTATION_REPORT.md`.

### 8.2 Documented restore procedure

- `backend/scripts/backup_restore.md` — runbook: `pg_dump -Fc` custom-format backup; non-destructive restore into a verification database (`lumapos_verify_restore`) using `pg_restore --clean --if-exists`; integrity verification via `psql`; then drop the scratch database. Targets host `127.0.0.1`, port `5433`, database `lumapos`.
- `scripts/backup_db.ps1` — `pg_dump.exe -Fc` with SHA-256 checksum file; no hardcoded passwords.
- `scripts/restore_db.ps1` — referenced as the restore drill target (`lumapos_scratch_restore`).

### 8.3 Prior verified drill (documented, not re-executed here)

`docs/RAFTAAR_FLOW_POST_IMPLEMENTATION_VERIFICATION.md` lines 412–413 mark **BAK-01 (Automated Backup Script)** and **BAK-02 (Restore Verification Drill)** as **VERIFIED** via live execution drill. `docs/RAFTAAR_FLOW_MASTER_IMPLEMENTATION_REPORT.md` documents a drill: checksum matched, 17 tables restored (including `alembic_version`), scratch database dropped cleanly.

### 8.4 Recovery-readiness conclusion

A **documented, credible recovery path exists** (runbook + scripts + backup files with checksums + a previously reported verified drill). Limitation: I did **not** re-execute a restore in this session because the restrictions prohibit creating or restoring a backup; credibility therefore rests on documentation and existing artifacts rather than a fresh drill performed by me.

---

## 9. TASK 7 — FINAL VERDICT (SUMMARY)

### READY FOR USER APPROVAL

All READY preconditions independently verified against the live database:

1. ✅ Live database identity: `127.0.0.1:5433`, database `lumapos`, user `lumapos_app` (read-only app connection).
2. ✅ Migration revision: live `alembic_version = b2c3d4e5f6a7`; repository head `c3d4e5f6a7b8`; migration not yet applied.
3. ✅ Actual schema: `public.products.pack_quantity` confirmed ABSENT by catalog query; no conflicting check constraint.
4. ✅ Data compatibility: shops 1–3 intact (read-only), 5 products total, zero variants, no existing `pack_quantity` data; nullable column + NULL-permitting check constraint is safe for all existing rows.
5. ✅ Credible recovery strategy: documented pg_dump/pg_restore runbook, backup scripts, backup files present on disk, prior documented verified drill (not re-executed by me due to restrictions).

### Known non-blocking items to communicate to the approver

- Both migration files are **untracked** (not in Git HEAD `39478b6`).
- `ProductCreate`/`ProductUpdate` do not expose `pack_quantity`; the API writes it only via variants (`VariantCreate`). Non-blocking (nullable column).
- Recovery strategy was not re-verified by executing a restore (prohibited).

### What was explicitly NOT done (per restrictions)

No migration applied/stamped/upgraded/downgraded; no database writes; no code/config/DB-object changes; no backup created or restored; no Git state changes; no tests run against the live DB; no credentials disclosed; shops 1–3 untouched.

---

## 10. VERIFIED FACTS vs ASSUMPTIONS

### Verified facts (directly observed in this session)

- Git branch/HEAD/working-tree status; both migration files untracked (§Task 1 / §3).
- Migration revision IDs, `down_revision`, and DDL (`op.add_column` + check constraint) (§Task 1 / §3).
- Full Alembic version-file list (§Task 1 / §3).
- `alembic.ini` / `env.py` config-loading mechanism and why `alembic history` failed from the wrong directory; actual error text captured (§Task 1 / §3).
- Live DB host/port/database/user and `alembic_version = b2c3d4e5f6a7` via a real read-only connection (§Task 2 / §4).
- `public.products.pack_quantity` does NOT exist (catalog query) and full column list (§Task 3 / §5).
- Shop and product/variant counts; no records changed (§Task 4 / §6).
- `pack_quantity` present in model, schema, endpoints, and mobile forms; `ProductCreate`/`ProductUpdate` gap (§Task 5 / §7).
- Backup files present on disk; documented restore runbook; prior drill documented as verified (§Task 6 / §8).

### Assumptions / limitations (not independently proven in this session)

- The `lumapos_backup_20261120_162608.dump` contents match the live database at revision `b2c3d4e5f6a7` — not proven, because restoring to check is prohibited. File size and a prior documented drill support it, but the restore was not re-run by me.
- Applying the migration will not break the mobile offline cache beyond the documented `pack_quantity` field — reasoned from JSON-blob storage, not tested offline.
- The prior drill's "VERIFIED" status is accepted from documentation; I did not independently re-run it.

---

## 11. COMMANDS AND EXIT CODES (REFERENCE)

All run from `e:\pos system by bitneks` unless noted. PowerShell `$LASTEXITCODE` used for native-command exit codes.

| # | Command | Directory | Exit code | Result |
|---|---|---|---:|---|
| 1 | `git status` / `git branch -v` / `git rev-parse HEAD` / `git log --oneline -10` | repo root | 0 | `main`, HEAD `39478b6`, dirty tree, migrations untracked |
| 2 | `python -m alembic history` | `backend/` | **0** | head `c3d4e5f6a7b8`, full linear chain |
| 3 | `python -m alembic history` | repo root | **-1** | `FAILED: No 'script_location' key found in configuration.` (wrong CWD) |
| 4 | `python -m alembic heads` | `backend/` | **0** | `c3d4e5f6a7b8 (head)` |
| 5 | `python -m alembic current` | `backend/` | **0** | live revision `b2c3d4e5f6a7` |
| 6 | `SELECT current_database(), current_user, inet_server_addr(), inet_server_port()` | live DB (app user `lumapos_app`) | — | `lumapos`, `lumapos_app`, `127.0.0.1`, `5433` |
| 7 | `SELECT version_num FROM alembic_version` | live DB | — | `b2c3d4e5f6a7` |
| 8 | `information_schema.columns` for `products.pack_quantity` | live DB | — | **0 rows → column does not exist** |
| 9 | `pg_constraint` check constraints on `products` | live DB | — | 6 constraints; none for `pack_quantity` |
| 10 | Shop/product/variant count queries | live DB | — | shops 1–3 exist; products 2/3/0; variants 0 |

**Report end.** No migration was applied. No approval to execute was requested.

> **I have NOT applied, stamped, upgraded, or downgraded any migration, and I am not requesting approval to execute one.** This report is evidence only. The decision to apply remains with the user.
