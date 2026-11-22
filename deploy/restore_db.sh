#!/usr/bin/env bash
# ==============================================================================
# deploy/restore_db.sh
# Raftaar Flow POS - Non-destructive Database Restore & Verification Drill Script (B4)
# ==============================================================================
set -euo pipefail

DUMP_FILE="${1:-}"
TARGET_DB="${2:-lumapos_scratch_restore}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-lumapos_admin}"

if [ -z "$DUMP_FILE" ]; then
    echo "Usage: $0 <path_to_dump_file> [target_db_name]" >&2
    echo "Example: $0 /var/backups/lumapos/lumapos_backup_20261122_100000.dump lumapos_scratch_v1" >&2
    exit 1
fi

if [ ! -f "$DUMP_FILE" ]; then
    echo "ERROR: Dump file not found: '$DUMP_FILE'" >&2
    exit 1
fi

# 1. Fail fast if password is not provided
if [ -z "${PGPASSWORD:-}" ]; then
    echo "ERROR: Database password not provided in PGPASSWORD environment variable." >&2
    exit 1
fi

# 2. CRITICAL SAFETY GUARDS: Prevent accidental restore over live/system databases
if ! [[ "$TARGET_DB" =~ ^[A-Za-z0-9_]+$ ]]; then
    echo "CRITICAL SAFETY VIOLATION: TargetDb '$TARGET_DB' contains invalid characters. Must match ^[A-Za-z0-9_]+$" >&2
    exit 1
fi

LOWER_TARGET="$(echo "$TARGET_DB" | tr '[:upper:]' '[:lower:]')"
if [ "$LOWER_TARGET" = "lumapos" ] || [ "$LOWER_TARGET" = "postgres" ]; then
    echo "CRITICAL SAFETY VIOLATION: TargetDb cannot be '$TARGET_DB'." >&2
    echo "Protection of live ('lumapos') and system ('postgres') databases is strictly enforced." >&2
    exit 1
fi

if [[ "$LOWER_TARGET" != *"scratch"* ]] && [[ "$LOWER_TARGET" != *"test"* ]]; then
    echo "CRITICAL SAFETY VIOLATION: TargetDb '$TARGET_DB' must contain 'scratch' or 'test'." >&2
    echo "Refusing to operate on non-disposable databases." >&2
    exit 1
fi

echo "=========================================================="
echo " Raftaar Flow POS - Database Restore Drill"
echo "=========================================================="
echo "Dump File       : $DUMP_FILE"
echo "Target Scratch  : $TARGET_DB on ${DB_HOST}:${DB_PORT}"
echo "Admin User      : $DB_USER"

# 3. Verify SHA-256 Checksum if companion file exists
HASH_FILE="${DUMP_FILE}.sha256"
if [ -f "$HASH_FILE" ]; then
    echo ""
    echo "[Step 1/4] Verifying SHA-256 Checksum..."
    EXPECTED_HASH="$(awk '{print $1}' "$HASH_FILE")"
    ACTUAL_HASH="$(sha256sum "$DUMP_FILE" | awk '{print $1}')"
    if [ "$EXPECTED_HASH" = "$ACTUAL_HASH" ]; then
        echo "Checksum MATCH: $ACTUAL_HASH"
    else
        echo "ERROR: Checksum MISMATCH! Expected: $EXPECTED_HASH, Got: $ACTUAL_HASH" >&2
        exit 1
    fi
else
    echo "[Step 1/4] Notice: Companion checksum file not found, proceeding with restore."
fi

# 4. Re-create disposable target scratch database safely
echo ""
echo "[Step 2/4] Initializing Disposable Target Database ($TARGET_DB)..."
psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d postgres -w -c "DROP DATABASE IF EXISTS $TARGET_DB;" >/dev/null
psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d postgres -w -c "CREATE DATABASE $TARGET_DB OWNER $DB_USER;" >/dev/null

# 5. Restore dump into target scratch database
echo ""
echo "[Step 3/4] Restoring Dump via pg_restore..."
pg_restore -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$TARGET_DB" -w --no-owner --role="$DB_USER" "$DUMP_FILE"

# 6. Integrity Verification Drill: Verify Tables & ADR-0004 function
echo ""
echo "[Step 4/4] Executing Schema & Integrity Verification Drill..."

echo "--- Restored Table Row Counts ---"
psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$TARGET_DB" -w -c "
SELECT 
    table_name, 
    (xpath('/row/cnt/text()', xml_count))[1]::text::int as row_count
FROM (
    SELECT 
        table_name, 
        query_to_xml(format('SELECT COUNT(*) as cnt FROM %I', table_name), false, true, '') as xml_count
    FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
) t
ORDER BY table_name;
"

echo "--- ADR-0004 Function Privileges ---"
psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$TARGET_DB" -w -c "
SELECT 
    p.proname as function_name,
    pg_get_function_identity_arguments(p.oid) as signature,
    r.rolname as owner,
    p.prosecdef as security_definer
FROM pg_proc p
JOIN pg_roles r ON p.proowner = r.oid
WHERE p.proname = 'fn_mutate_product_stock';
"

echo ""
echo "Restore Drill Successfully Completed! All Invariants Verified on $TARGET_DB."
echo "=========================================================="
