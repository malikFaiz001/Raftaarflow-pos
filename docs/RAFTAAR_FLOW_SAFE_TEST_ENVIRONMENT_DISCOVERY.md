# Raftaar Flow — Safe Personal Test Environment Discovery

**Audit date:** 2026-11-20 (Asia/Karachi)  
**Mode:** read-only environment and database inspection  
**Final verdict:** **NO SEPARATE TEST SHOP FOUND**

## Executive result

The configured application target is PostgreSQL at `127.0.0.1:5433`, database `lumapos`. The authorized inspection tool loaded the same backend configuration module and resolved the same target. The database contains exactly three shops, with IDs 1, 2, and 3. As these are explicitly protected, none can be approved for testing. No fourth or otherwise separate shop was found.

The shop schema has no column that explicitly designates a test, disposable, purpose-specific, or environment-specific shop. Names containing “Test” are not treated as safety evidence. Therefore, no safe personal test environment is confirmed.

## Verified database target

| Item | Result |
| --- | --- |
| Engine | PostgreSQL, accessed by the configured SQLAlchemy asyncpg connection |
| Host | `127.0.0.1` |
| Port | `5433` |
| Database | `lumapos` |
| Application configuration source | `backend/app/core/config.py`, which reads `backend/.env` (`config.py:141-145`) |
| Inspection-tool target | The tool imported the same `app.core.config.settings.database_url`; it resolved `127.0.0.1:5433/lumapos` |
| Same target | Yes — application configuration and the inspection tool resolve to the same configured target |
| Alembic revision | `a1b2c3d4e5f6` |

No connection string, username, password, token, password hash, or private contact data was printed or included.

## Read-only inspection method and evidence

The inspection was run from `backend` using the existing virtual environment and the application configuration module. A process-local `DEBUG=false` value was supplied only because the terminal inherited an invalid `DEBUG=WARN` value that the strict configuration parser rejects; this did not modify files, persistent environment configuration, or the database.

The inspection transaction executed this control statement before all reads:

```sql
SET TRANSACTION READ ONLY;
```

The following SELECT-only statements were executed:

```sql
SELECT version_num FROM alembic_version;
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'shops'
ORDER BY ordinal_position;
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'cashiers'
ORDER BY ordinal_position;
SELECT id, name, is_active FROM shops ORDER BY id;
SELECT id, username, shop_id, is_active FROM cashiers ORDER BY id;
```

Evidence returned:

- transaction mode: `READ ONLY`
- migration revision: `a1b2c3d4e5f6`
- `shops` columns: `id`, `name`, `phone_number`, `shop_address`, `tax_info`, `logo_url`, `timezone`, `is_active`, `created_at`, `updated_at`
- `cashiers` columns: `id`, `username`, `password_hash`, `is_active`, `created_at`, `last_login_at`, `name`, `shop_id`
- explicit test/designation columns in `shops`: none

The results above are limited to the requested non-sensitive identifiers and status fields. In particular, the password-hash column was identified from metadata but never selected.

## Shop and cashier mapping

| Shop ID | Shop name | Shop active | Cashier ID | Username | Cashier active | Relationship/safety conclusion |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Verify Test Shop | Yes | 1 | cashier_1 | Yes | Protected Shop 1. Its name is not proof that it is disposable; do not use it. |
| 2 | Abdullah's Shop | Yes | 2 | abdulli23309_shop | Yes | Protected Shop 2. Do not use it. |
| 3 | Test Cashier's Shop | Yes | 3 | verify_cashier_101 | Yes | Protected Shop 3. Its name is not proof that it is disposable; do not use it. |

No other shop rows were returned. Every discovered cashier is mapped to one of the protected shops. The inspection found no explicit test-environment designation and no separate shop whose ownership or data purpose could be established.

## Protected-shop assessment

Shops **1, 2, and 3** are protected by the audit instruction. They were only read through the SELECT queries above. No records were created, changed, deleted, seeded, transferred, truncated, migrated, or used for a workflow.

Although Shops 1 and 3 have names containing “Test,” a name is not an explicit designation or a data-ownership guarantee. They remain unavailable for personal testing.

## Git preservation check

- Branch: `main`, tracking `origin/main`.
- HEAD: `39478b68da213665aeb2b51a0b87e0a47bede914` (`39478b6`, 2026-11-20 16:28:31 +0500).
- Existing modified file preserved: `frontend/mobile/src/services/api.js`.
- Existing untracked files preserved:
  - `docs/RAFTAAR_FLOW_PERSONAL_UNIT_TESTING_READINESS.md`
  - `docs/RAFTAAR_FLOW_POST_IMPLEMENTATION_VERIFICATION.md`
- This report is an additional untracked audit artifact: `docs/RAFTAAR_FLOW_SAFE_TEST_ENVIRONMENT_DISCOVERY.md`.

No Git history, changes, commits, stashes, resets, or pushes were made.

## Next prerequisites

1. Establish a separate shop and cashier through an approved process outside this audit; do not repurpose Shops 1–3.
2. Record an explicit test-purpose/data-ownership designation for that shop, so its safety is established by evidence rather than by name.
3. After creation is authorized and completed by the responsible owner, repeat this read-only discovery to verify its identifiers, active status, cashier relationship, and separation from protected shops.
4. Only then proceed to the personal Android readiness steps: connect an ADB device, configure safe backend access, and test solely while authenticated as the verified test cashier.

## Audit boundary

This audit performed no application/configuration changes, database writes, migrations, pytest runs, backup/restore operations, Android installation, Git mutations, or operations against Shops 1–3. It stops at this report.
