#!/usr/bin/env bash
# /usr/local/bin/wal-sync-s3.sh
# Raftaar Flow POS - Continuous WAL Archiving to Cloud Storage (PROP-11)
set -euo pipefail

WAL_LOCAL_DIR="/var/lib/postgresql/wal_archive"
RCLONE_REMOTE="r2:lumapos-wal-archive"
LOG_TAG="lumapos-wal-sync"

if [ ! -d "$WAL_LOCAL_DIR" ]; then
    logger -t "$LOG_TAG" "WAL archive directory $WAL_LOCAL_DIR does not exist. Skipping."
    exit 0
fi

# Count unsynced files
FILE_COUNT=$(find "$WAL_LOCAL_DIR" -type f | wc -l)
if [ "$FILE_COUNT" -eq 0 ]; then
    exit 0
fi

# Sync WAL segments to external object storage using rclone
if command -v rclone &> /dev/null; then
    rclone sync "$WAL_LOCAL_DIR" "$RCLONE_REMOTE" \
        --transfers 4 \
        --checkers 8 \
        --log-level NOTICE \
        --syslog-tag "$LOG_TAG"
    
    # Prune local WAL segments older than 7 days once synced
    find "$WAL_LOCAL_DIR" -type f -mtime +7 -delete
else
    logger -t "$LOG_TAG" "WARNING: rclone binary not found. WAL files accumulating locally: $FILE_COUNT"
fi
