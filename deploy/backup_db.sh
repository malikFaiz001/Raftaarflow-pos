#!/usr/bin/env bash
# ==============================================================================
# deploy/backup_db.sh
# Raftaar Flow POS - Non-destructive Database Backup Script for Linux (B4)
# ==============================================================================
set -euo pipefail

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"
DB_NAME="${DB_NAME:-lumapos}"
DB_USER="${DB_USER:-lumapos_admin}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/lumapos}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

# 1. Fail fast if password is not provided in environment (prevent silent hang)
if [ -z "${PGPASSWORD:-}" ]; then
    echo "ERROR: Database password is not provided in PGPASSWORD environment variable." >&2
    echo "Refusing to prompt interactively or hang in automated execution." >&2
    exit 1
fi

# 2. Check for required utilities
for cmd in pg_dump sha256sum find; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "ERROR: Required utility '$cmd' not found in PATH." >&2
        exit 1
    fi
done

# 3. Ensure backup destination directory exists with secure permissions (mode 700)
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_FILE="${BACKUP_DIR}/${DB_NAME}_backup_${TIMESTAMP}.dump"
HASH_FILE="${BACKUP_FILE}.sha256"

echo "=========================================================="
echo " Raftaar Flow POS - Database Backup"
echo "=========================================================="
echo "Source Database : ${DB_NAME} on ${DB_HOST}:${DB_PORT}"
echo "Admin User      : ${DB_USER}"
echo "Target Dump     : ${BACKUP_FILE}"

# 4. Execute pg_dump with -w (never prompt for password) and custom format (-Fc)
pg_dump \
    -h "$DB_HOST" \
    -p "$DB_PORT" \
    -U "$DB_USER" \
    -d "$DB_NAME" \
    -Fc \
    -w \
    -f "$BACKUP_FILE"

# 6. Verify backup file was created and is non-empty
if [ ! -s "$BACKUP_FILE" ]; then
    echo "ERROR: Backup file was not created or is empty (0 bytes)." >&2
    rm -f "$BACKUP_FILE"
    exit 1
fi

# 7. Optional Symmetric Encryption (AES-256-CBC via OpenSSL with PBKDF2)
FINAL_BACKUP="$BACKUP_FILE"
if [ -n "${BACKUP_ENCRYPTION_KEY:-}" ]; then
    echo "Encrypting backup dump with OpenSSL AES-256-CBC (PBKDF2, 100,000 iterations)..."
    openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 \
        -in "$BACKUP_FILE" \
        -out "${BACKUP_FILE}.enc" \
        -pass env:BACKUP_ENCRYPTION_KEY
    rm -f "$BACKUP_FILE"
    FINAL_BACKUP="${BACKUP_FILE}.enc"
else
    echo "WARNING: BACKUP_ENCRYPTION_KEY is unset; backup dump will remain unencrypted." >&2
fi

HASH_FILE="${FINAL_BACKUP}.sha256"

# 8. Compute SHA-256 integrity checksum
(cd "$BACKUP_DIR" && sha256sum "$(basename "$FINAL_BACKUP")") > "$HASH_FILE"
chmod 600 "$FINAL_BACKUP" "$HASH_FILE"

FILE_SIZE="$(stat -c %s "$FINAL_BACKUP" 2>/dev/null || stat -f %z "$FINAL_BACKUP" 2>/dev/null || echo "unknown")"
HASH_VAL="$(awk '{print $1}' "$HASH_FILE")"

echo ""
echo "Backup Completed Successfully!"
echo "Final Archive   : ${FINAL_BACKUP}"
echo "File Size       : ${FILE_SIZE} bytes"
echo "SHA-256 Hash    : ${HASH_VAL}"
echo "Integrity File  : ${HASH_FILE}"

# 9. Apply Retention Policy: clean up backups older than RETENTION_DAYS
if [ "$RETENTION_DAYS" -gt 0 ]; then
    echo "Applying retention policy: removing dumps older than ${RETENTION_DAYS} days..."
    find "$BACKUP_DIR" -type f \( -name "*.dump" -o -name "*.dump.enc" -o -name "*.sha256" \) -mtime +"$RETENTION_DAYS" -delete
fi

echo "=========================================================="
