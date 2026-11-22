# RAFTAAR FLOW — PACK QUANTITY MIGRATION EXECUTION PLAN

**Migration:** `c3d4e5f6a7b8_add_pack_quantity_to_products.py`
**Target database:** PostgreSQL `lumapos`, host `127.0.0.1`, port `5433`
**Status:** FROZEN — approved for execution of migration `c3d4e5f6a7b8` against database `lumapos` at `127.0.0.1:5433`. Plan frozen on 2026-11-21 for this specific migration execution only. No migration applied yet at time of freeze.

---

## 0. PRE-EXECUTION CHECKLIST (read-only, already verified)

All of the following were independently verified against the live database (see `docs/RAFTAAR_FLOW_INDEPENDENT_PACK_QUANTITY_VERIFICATION.md`):

- Repository: `E:\pos system by bitneks`
- Alembic configuration is located in `backend/alembic.ini`; Alembic commands must be run from `backend/`.
- Migration chain: `a1b2c3d4e5f6 → b2c3d4e5f6a7 → c3d4e5f6a7b8`.
- Current live revision: `b2c3d4e5f6a7` (from `alembic_version`). Intended target revision: `c3d4e5f6a7b8`. Migration **not yet applied**.
- Both migration files exist as untracked files; preserve them exactly, do not edit them.
- `public.products.pack_quantity` does **NOT** exist (catalog query, 0 rows). No `pack_quantity` check constraint currently exists.
- Live DB identity: host `127.0.0.1`, port `5433`, database `lumapos`.
- The migration connection uses `settings.database_admin_url`; `backend/alembic/env.py` overrides the URL in `alembic.ini` with `settings.database_admin_url`. The confirmed migration connection identity is `lumapos_admin` (the earlier read-only preflight connected as `lumapos_app`). Never print or reproduce the password or full credential-bearing connection string.
- Existing data compatible: five existing products total; Shop 1 has 2 products, Shop 2 has 3 products, Shop 3 has 0 products; zero variants (`parent_id IS NOT NULL`); all five existing products would receive `NULL` for the new nullable column when the migration is applied; the intended constraint permits `NULL` and requires any non-NULL value to be greater than zero.
- Existing backup `backups\lumapos_backup_20261120_162608.dump` was inspected via `pg_restore --list` and is readable; its archive header identifies `lumapos`. This confirms readability only, not full restore integrity. A fresh backup must be created and verified before migration execution, if separately authorized.
- `alembic history` exit code 0 from `backend/`; exit code **-1** from repository root (`No 'script_location' key found in configuration.`).

**Do not proceed unless all of the above are re-confirmed immediately before execution.**

### Migration file integrity check (pre-execution)

Before any migration execution, the operator must:

1. Confirm both migration files exist:
   - `backend/alembic/versions/b2c3d4e5f6a7_product_variants_descriptions_and_retention.py`
   - `backend/alembic/versions/c3d4e5f6a7b8_add_pack_quantity_to_products.py`
2. Confirm their contents match the reviewed versions.
3. Record SHA-256 hashes of both files before execution.
4. Confirm the migration chain still resolves to the expected target (`c3d4e5f6a7b8`).
5. Stop if either file is missing or has changed unexpectedly.

Do not stage or commit these files as part of the migration procedure. Do not alter any Git state.

### Concurrent-write safeguard (pre-execution)

The pre-migration data expectations (five products, Shop 1 = 2 products, Shop 2 = 3 products, Shop 3 = 0 products, zero variants) can become stale if application writes occur between preflight verification and migration. Before executing the migration:

1. Establish an approved maintenance window or another approved mechanism to prevent conflicting application writes during the final pre-migration verification, backup, and migration sequence.
2. Reconfirm the database identity (`lumapos` at `127.0.0.1:5433`) immediately before migration.
3. Reconfirm the Alembic revision (`b2c3d4e5f6a7`) immediately before migration.
4. Reconfirm product counts, product-to-shop relationships, and protected shop records immediately before migration.
5. Confirm that the fresh backup represents the same intended pre-migration state.
6. Stop if unexpected writes or record changes are detected.
7. Do not claim that backup and migration are atomic, or that a backup alone prevents concurrent writes.

### Offline SQL preview (pre-execution)

Before any migration execution, generate the Alembic SQL preview from `backend/`:

```powershell
# From: e:\pos system by bitneks\backend
Set-Location 'e:\pos system by bitneks\backend'
python -m alembic upgrade c3d4e5f6a7b8 --sql
```

Requirements:

- This is intended to generate SQL without applying the migration.
- The operator must inspect the generated SQL and compare it with the actual migration file.
- Confirm that it contains only the intended nullable `NUMERIC(12,3)` column addition and positive-value check constraint.
- Confirm that it does not contain unrelated schema changes.
- Do not claim this command is guaranteed to work until the Alembic environment has been checked for offline-mode support.
- If offline SQL generation is unsupported or fails, stop and document the issue. Do not silently substitute a manually reconstructed SQL statement as proof of the migration output.
- Do not run this command as part of the current documentation-only task.
- Clearly distinguish reviewing generated SQL (this step) from applying the migration (Section 3). They are separate operations.

---

## 1. EXACT BACKUP COMMAND (pre-migration)

Run **before** any migration. Produces a custom-format (`-Fc`) dump and a SHA-256 checksum companion file.

Using the existing project script `scripts/backup_db.ps1` (host `127.0.0.1`, port `5433`, database `lumapos`, admin user `lumapos_admin`, backup dir `backups`):

```powershell
# From repository root: e:\pos system by bitneks
Set-Location 'e:\pos system by bitneks'

# Provide the admin password securely for this session only (never hardcode in source)
$env:PGPASSWORD = "<ADMIN_PASSWORD>"

try {
    # Execute the existing, reviewed backup script
    & ./scripts/backup_db.ps1 -DbHost 127.0.0.1 -DbPort 5433 -DbName lumapos -DbUser lumapos_admin -BackupDir backups

    if ($LASTEXITCODE -ne 0) {
        throw "Backup command failed. Stop and inspect the backup."
    }
}
finally {
    $env:PGPASSWORD = $null
}
```

### Backup script exit-code requirement (pre-execution)

Before relying on `$LASTEXITCODE` from `scripts/backup_db.ps1`, the operator must inspect `scripts/backup_db.ps1` and confirm:

1. The script immediately checks the native `pg_dump.exe` process exit code after running `pg_dump`.
2. The script stops execution on `pg_dump` failure (throws or exits non-zero) — it must **not** proceed to checksum generation as though a failed dump were successful.
3. The script validates that the backup file is non-empty before computing its SHA-256 hash.
4. If `scripts/backup_db.ps1` does not meet all of the above, stop and do not rely on its exit code as proof of a successful backup. Document the deficiency before proceeding.

`scripts/backup_db.ps1` internals (lines 42–65): runs
```
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" -h 127.0.0.1 -p 5433 -U lumapos_admin -d lumapos -Fc -f <BackupFile>
```
then validates non-zero size and computes:
```
(Get-FileHash -Path $BackupFile -Algorithm SHA256).Hash
```
writes `<BackupFile>.sha256`.

### Backup metadata record (pre-migration)

Before proceeding, record the following in the migration log:

- Exact backup path and filename
- Target database name: `lumapos`
- Host: `127.0.0.1`
- Port: `5433`
- Backup creation timestamp
- File size (bytes)
- SHA-256 hash
- `pg_restore --list` exit status
- Confirmation that the archive header identifies `lumapos` (not a test or scratch database)

### Backup verification commands (pre-migration)

After backup completes, verify integrity:

```powershell
# 1. Checksum verification — the two hash values must match exactly
Get-FileHash -Path '<FULL_BACKUP_PATH>' -Algorithm SHA256 | Format-List
Get-Content '<FULL_BACKUP_PATH>.sha256'

# 2. Archive readability — verifies the archive can be parsed (NOT full restore integrity)
pg_restore --list '<FULL_BACKUP_PATH>'
```

- Do not proceed if the backup file is missing, empty (0 bytes), or the hash mismatches.
- A successful `pg_restore --list` verifies archive readability only; it does **not** prove that a complete database restore will succeed.
- A separate restore drill into an isolated scratch database is stronger evidence, but it requires its own explicit authorization and is not part of this plan's current execution.
- Never restore into live `lumapos` as a verification test.
- Never use `pg_restore --clean` against the live database.

### Credential handling

- `<ADMIN_PASSWORD>` is a placeholder. Supply it interactively or via a secure secret store at execution time. Never write it to source control, commit it, or print it in logs.
- `PGPASSWORD` should **not** be described as fully secure. If the backup script requires it, explain the exposure risk and require that it not be printed, logged, committed, or left set after the operation. The command block above uses `try/finally` to ensure `$env:PGPASSWORD` is unset even if the backup command terminates unexpectedly.
- The backup script `scripts/backup_db.ps1` itself must be inspected by the operator before execution to understand how it handles `pg_dump` failures and exit codes. Do not modify the backup script under the current documentation-only scope.
- Do not document a real password or credential-bearing connection string.
- Do not modify the backup script or configuration to improve credential handling. Document any limitation instead.

---

## 2. SQL PREVIEW (illustrative expected representation)

The SQL below is an **illustrative expected representation** of what the migration will run, derived by reading the migration source file. It is **not** the authoritative preview.

### Upgrade (`upgrade()`) — file `backend/alembic/versions/c3d4e5f6a7b8_add_pack_quantity_to_products.py`, lines 20–27

```sql
-- Add independent nullable Numeric(12,3) pack_quantity column (no default, no backfill)
ALTER TABLE public.products ADD COLUMN pack_quantity NUMERIC(12, 3) NULL;

-- Add check constraint permitting NULL or positive values only
ALTER TABLE public.products
  ADD CONSTRAINT ck_products_pack_quantity_positive
  CHECK (pack_quantity IS NULL OR pack_quantity > 0);
```

Expected effect on existing data: all current rows get `pack_quantity = NULL`, which passes the constraint. No rows are modified, rewritten, or backfilled.

### Authoritative preview

The **authoritative** preview is the generated offline SQL from the Alembic command in Section 0 (Offline SQL preview):

```powershell
# From: e:\pos system by bitneks\backend
Set-Location 'e:\pos system by bitneks\backend'
python -m alembic upgrade c3d4e5f6a7b8 --sql
```

Requirements:

- The operator must inspect the generated offline SQL and compare it with this illustrative SQL and with the actual migration file.
- If the generated SQL differs from the illustrative SQL or the migration source, **stop and investigate**. Do not assume either version is correct without resolving the discrepancy.
- The generated offline SQL is the authoritative generated preview for inspection. The operator should also verify that the migration's online execution path performs the same intended operations; do not claim equivalence without checking the migration source and the Alembic environment.

### Downgrade (`downgrade()`) — same file, lines 30–32

```sql
-- Drop the check constraint first
ALTER TABLE public.products DROP CONSTRAINT ck_products_pack_quantity_positive;

-- Then drop the column
ALTER TABLE public.products DROP COLUMN pack_quantity;
```

---

## 3. MIGRATION COMMAND

Run **only after** the pre-migration backup and checksum verification succeed.

Alembic must be invoked from the `backend/` directory (the only location containing `alembic.ini`):

```powershell
# From: e:\pos system by bitneks\backend
Set-Location 'e:\pos system by bitneks\backend'

# Upgrade to the pack_quantity migration head
python -m alembic upgrade c3d4e5f6a7b8
```

Equivalent to `python -m alembic upgrade head` since `c3d4e5f6a7b8` is the current head. Target revision `c3d4e5f6a7b8` depends on `b2c3d4e5f6a7` (the current live revision), so Alembic will apply exactly this single migration.

**Strict prohibitions (do not run):**
- `alembic stamp`, `alembic downgrade`, `alembic upgrade` to any other revision
- Any manual `ALTER TABLE` / `DROP COLUMN` / `INSERT` / `UPDATE` / `DELETE` against the live DB outside Alembic
- Running Alembic from the repository root (will fail with `No 'script_location' key`)

---

## 4. POST-MIGRATION VERIFICATION QUERIES (read-only)

Run these immediately after `alembic upgrade` to confirm the migration landed correctly. All are `SELECT`-only.

### 4.1 Alembic revision advanced to head

```sql
SELECT version_num FROM alembic_version;
```
Expected: `c3d4e5f6a7b8`

### 4.2 Column exists with correct type/precision/scale/nullability/default

```sql
SELECT column_name,
       data_type,
       numeric_precision,
       numeric_scale,
       is_nullable,
       column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'products'
  AND column_name = 'pack_quantity';
```
Expected:
| column_name | data_type | precision | scale | is_nullable | column_default |
|---|---|---|---|---|---|
| pack_quantity | numeric | 12 | 3 | YES | (null) |

### 4.3 Check constraint present

```sql
SELECT conname, pg_get_constraintdef(oid) AS defn
FROM pg_constraint
WHERE conrelid = 'public.products'::regclass
  AND contype = 'c'
ORDER BY conname;
```
Expected to include `ck_products_pack_quantity_positive` with defn `CHECK ((pack_quantity IS NULL OR pack_quantity > (0)::numeric))`.

### 4.4 All existing rows have NULL pack_quantity (no unexpected data)

```sql
SELECT pack_quantity, count(*) AS n
FROM public.products
GROUP BY pack_quantity
ORDER BY pack_quantity;
```
Expected: a single row `(NULL, 5)` — i.e., all 5 existing products have `pack_quantity = NULL`.

```sql
SELECT count(*) AS invalid_nonpositive
FROM public.products
WHERE pack_quantity IS NOT NULL AND pack_quantity <= 0;
```
Expected: `0`.

### 4.5 Protected shops and product counts unchanged

```sql
SELECT id, name FROM shops WHERE id IN (1,2,3) ORDER BY id;
SELECT shop_id, count(*) AS n FROM products GROUP BY shop_id ORDER BY shop_id;
```
Expected: shops 1–3 present; counts shop1=2, shop2=3, shop3=0; zero variants (`SELECT count(*) FROM products WHERE parent_id IS NOT NULL` → `0`).

### 4.6 Alembic heads consistent

From `backend/`:
```powershell
python -m alembic heads
```
Expected: `c3d4e5f6a7b8 (head)`

### 4.7 `alembic current` matches head

From `backend/`:
```powershell
python -m alembic current
```
Expected: `Rev: c3d4e5f6a7b8`

---

## 5. RECOVERY PROCEDURE (if anything goes wrong)

Two recovery options, in order of preference:

### Option A — Alembic downgrade (fast, targeted)

If the migration applied but needs to be undone and the database is otherwise healthy:

```powershell
# From: e:\pos system by bitneks\backend
python -m alembic downgrade b2c3d4e5f6a7
```

The downgrade target is the prior revision (`b2c3d4e5f6a7`), not a two-revision range. Do not use `python -m alembic downgrade c3d4e5f6a7b8 b2c3d4e5f6a7`.

This reverses the upgrade steps:
- `DROP CONSTRAINT ck_products_pack_quantity_positive`
- `DROP COLUMN pack_quantity`

**Authorization and data-preservation checks before downgrade:**

- Downgrade is a recovery option requiring separate authorization. It must **not** run automatically if application testing fails.
- Before any downgrade, the operator must first determine whether non-NULL `pack_quantity` values or other data depending on the new column have been written. If data exists, stop and assess data preservation before considering downgrade.

Then re-run the post-migration verification queries (expecting revision back to `b2c3d4e5f6a7` and the `pack_quantity` column gone).

### Option B — Scratch database restore for verification (not live recovery)

Use the backup created in §1. Restores must go into a scratch/verification database, never directly over `lumapos` unless a full rollback is explicitly authorized.

#### Scratch database restore procedure

Prerequisites (all must hold before proceeding):

- Confirm the scratch database `lumapos_verify_restore` does **not** already exist.
- Confirm `lumapos_verify_restore` is the intended isolated scratch database (not `lumapos`, not any production database).
- Verify how each account authenticates (`postgres`, `lumapos_admin`, `lumapos_app`). Do not assume permissions exist merely because the accounts exist.
- Confirm that the account used to create the scratch database (`postgres`) has the required privileges.
- Confirm that `lumapos_admin` can restore the archive's objects, ownership, and required database objects.
- Confirm that `lumapos_app` can connect to the restored scratch database and perform the documented read-only verification queries.
- Check whether the archive contains ownership or privilege statements requiring additional handling.
- Do not add passwords, secrets, or credential-bearing connection strings. Do not invent authentication configuration or change database permissions.
- Require separate explicit authorization to create, use, and drop the scratch database — a scratch database is still a real database.

```powershell
# 1. Confirm scratch database does not already exist
# (Operator: verify no lumapos_verify_restore database exists on 127.0.0.1:5433)

# 2. Create temporary verification database
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U postgres `
    -c "CREATE DATABASE lumapos_verify_restore;"

# 3. Restore the pre-migration dump into the scratch database
# Substitute the exact verified backup path created and verified in Section 1:
$BackupFile = '<FULL_VERIFIED_BACKUP_PATH>'   # <-- REPLACE with exact verified path
$env:PGPASSWORD = "<ADMIN_PASSWORD>"
try {
    & 'C:\Program Files\PostgreSQL\18\bin\pg_restore.exe' `
        -h 127.0.0.1 `
        -p 5433 `
        -U lumapos_admin `
        -d lumapos_verify_restore `
        --clean `
        --if-exists `
        --verbose `
        $BackupFile

    if ($LASTEXITCODE -ne 0) {
        throw "Restore into scratch database failed. Stop and inspect."
    }
}
finally {
    $env:PGPASSWORD = $null
}

# 4. Verify integrity (read-only)

**Important:** Do not assume the current live database matches this older backup. Do not treat matching aggregate counts as proof that individual records match. Do not invent expected IDs, product names, object counts, or database contents. If no reliable backup-time comparison baseline exists, the operator must obtain and document one before claiming restore integrity.

# 4a. Confirm connection to the scratch database:
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT current_database(), current_user, version();"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: scratch database connection check. Stop and inspect." }
# Requirement: the query must return a result row confirming connection to lumapos_verify_restore as lumapos_app.

# 4b. Confirm expected Alembic revision in the restored backup:
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT version_num FROM alembic_version;"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: Alembic revision check. Stop and inspect." }
# Requirement: the query must return b2c3d4e5f6a7 (the pre-migration revision).

# 4c. Confirm required tables exist, explicitly including public.products and public.shops:
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name;"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: table listing check. Stop and inspect." }
# Requirement: the query must return public.products and public.shops among the listed tables.

# 4d. Confirm protected Shop 1, Shop 2, and Shop 3 records:
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT id, name FROM shops WHERE id IN (1,2,3) ORDER BY id;"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: shop records check. Stop and inspect." }
# Requirement: the query must return the three protected shops (id 1, 2, 3) with their names.

# 4e. Confirm product IDs and product-to-shop relationships (not merely aggregate counts):
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT id, shop_id, name, sku FROM products ORDER BY id;"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: product records check. Stop and inspect." }
# Requirement: compare these product IDs and product-to-shop relationships against the actual backup contents.

# 4f. Confirm product-to-shop relationships for protected shops 1, 2, and 3:
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT id, shop_id, name, sku FROM products WHERE shop_id IN (1,2,3) ORDER BY shop_id, id;"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: protected shop product check. Stop and inspect." }
# Requirement: confirm Shop 1 has 2 products, Shop 2 has 3 products, Shop 3 has 0 products, matching the backup.

# 4g. Confirm relevant constraints and indexes exist:
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT conname, pg_get_constraintdef(oid) AS defn FROM pg_constraint WHERE conrelid='public.products'::regclass ORDER BY conname;"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: constraint check. Stop and inspect." }

& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='products' ORDER BY indexname;"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: index check. Stop and inspect." }

# 4h. Confirm no pack_quantity column (expected, since this is the pre-migration backup):
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='pack_quantity';"
if ($LASTEXITCODE -ne 0) { throw "psql verification failed: pack_quantity absence check. Stop and inspect." }
# Requirement: this query must return zero rows (pack_quantity does not exist in the pre-migration backup).

# Comparison note:
# Compare all results above against the actual backup contents (pg_restore --list output)
# or a reliable backup-time snapshot. Do not use the current live database as the baseline.

# 5. Drop the scratch database when done (requires explicit authorization)
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U postgres `
    -c "DROP DATABASE lumapos_verify_restore;"
```

- The operator must substitute the exact verified backup filename (e.g., `backups\lumapos_backup_20261120_162608.dump`), not a placeholder.
- `pg_restore --clean --if-exists` against the scratch database is acceptable because it is an isolated database, not the live database.

#### Full live database restore — potentially destructive

If a full rollback of the live `lumapos` database is required, it is a **potentially destructive full-database recovery operation**, not an ordinary fallback to a failed migration. Any legitimate records created after the pre-migration backup could be lost.

**Important limitation of `pg_restore --clean --if-exists`:** This command drops only objects included in the archive before recreating them. It does **not** remove database objects created after the backup that are absent from the archive. Therefore, running `pg_restore --clean --if-exists` against the live `lumapos` database does **not** guarantee that the database will exactly match the pre-migration backup state. Objects and data created after the backup may remain, and the restored state may not match expectations.

This plan does **not** document an executable full live-restore command. Any future full recovery procedure must be separately designed and reviewed, and must explicitly address:

- Separate, explicit owner authorization before any action.
- Objects and data created after the pre-migration backup.
- Database ownership and privileges.
- Roles and permissions.
- Legitimate records that must be preserved.
- Concurrent database connections and application writes.
- Exact target database verification before executing any restore.
- Recovery verification after completion.

**Do not create, reset, or drop the live `lumapos` database without explicit owner authorization.**

**Shops 1, 2 and 3 contain protected records.** Any live restore must be assessed for impact on these records before execution.

This documentation does **not** authorize a live restore. A separate human review and explicit authorization are required before any full recovery procedure can be designed or executed.

---

## 5.5. EXPLICIT STOP CONDITIONS

Stop without retrying if any of the following occurs:

- Live database identity is not exactly `lumapos` at `127.0.0.1:5433`.
- The current Alembic revision is not `b2c3d4e5f6a7`.
- The target migration file `c3d4e5f6a7b8_add_pack_quantity_to_products.py` is missing or has changed unexpectedly.
- The migration chain does not resolve as expected (`a1b2c3d4e5f6 → b2c3d4e5f6a7 → c3d4e5f6a7b8`).
- The fresh backup is missing.
- Backup hash verification fails.
- `pg_restore --list` fails.
- The backup archive header identifies a different database (not `lumapos`).
- Offline SQL preview cannot be generated or reviewed.
- Generated SQL contains unexpected operations.
- The migration command reports an error.
- Post-migration verification does not match the expected schema, revision, constraint, or record counts.

**For a failed migration:**

- Do not blindly rerun the migration.
- Do not automatically downgrade.
- Do not automatically restore the backup.
- First inspect the actual Alembic revision, database schema, transaction outcome, and whether the column or constraint was created.
- Stop and report the observed state before proposing recovery.

**For post-migration verification:**

- Confirm the target revision is `c3d4e5f6a7b8`.
- Confirm `public.products.pack_quantity` exists.
- Confirm its type is `NUMERIC(12,3)`.
- Confirm it is nullable.
- Confirm the intended positive-value check constraint exists.
- Confirm all five existing products remain present and their `pack_quantity` values are NULL.
- Confirm shop product counts remain 2, 3, and 0 for Shops 1, 2, and 3.
- Confirm no unrelated records or protected shop relationships were changed.

---

## 5.6. SEPARATE FUTURE AUTHORIZATIONS

The plan distinguishes these actions; each requires explicit user authorization:

**A. Fresh backup creation and verification**

- Reads the live database.
- Writes a backup file locally.
- Does not intentionally change the database.
- Requires separate authorization before migration execution.

**B. Migration execution**

- Changes the live database schema.
- Must not occur until the backup and all pre-execution checks pass.
- Requires separate authorization.

**C. Recovery**

- Downgrade or restore actions can change the database.
- Require separate authorization after inspecting the actual failure state.

Do not treat approval for one operation as approval for the others. Do not interpret confirmation of read-only checks as authorization to execute anything.

---

## 6. EXECUTION SUMMARY (order of operations)

| Step | Action | Command | Writes to DB? |
|---|---|---|---|
| 1 | Confirm preconditions (revision, schema, identity) | read-only queries + `alembic current`/`history` from `backend/` | No |
| 2 | Migration file integrity check | confirm both files exist, record SHA-256 hashes, verify chain resolves | No |
| 3 | Offline SQL preview | `python -m alembic upgrade c3d4e5f6a7b8 --sql` from `backend/`; inspect output, do not apply | No |
| 4 | Pre-migration backup | `scripts/backup_db.ps1` (`pg_dump -Fc`) | No (backup file only) |
| 5 | Backup verification | record metadata; `Get-FileHash` vs `.sha256`; `pg_restore --list` | No (read archive only) |
| 6 | Apply migration | `python -m alembic upgrade c3d4e5f6a7b8` (from `backend/`) | **Yes — DDL** |
| 7 | Post-migration verification | read-only queries in §4 | No |
| 8 | (Only if needed) Recover | Option A: separately authorized Alembic downgrade. Option B: scratch restore for verification only. Full live recovery: separate procedure, separate review, explicit owner authorization. | Yes — only on failure |

**End of plan. Nothing in this document has been executed.**
