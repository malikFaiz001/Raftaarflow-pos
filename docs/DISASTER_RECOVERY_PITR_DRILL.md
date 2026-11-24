# Disaster Recovery & Point-In-Time Recovery (PITR) Drill (PROP-11)

This runbook defines the continuous WAL (Write-Ahead Logging) archiving architecture and verified Point-In-Time Recovery (PITR) drill for **Raftaar Flow POS**.

---

## 1. Resilience Architecture & Objective

- **RPO (Recovery Point Objective):** < 60 seconds (down from 24 hours with daily dumps alone).
- **RTO (Recovery Time Objective):** < 15 minutes to spin up a replacement PostgreSQL instance and replay WAL transactions up to the exact minute of failure.
- **Off-Site Replication:** Continuous synchronization of WAL segments (`/var/lib/postgresql/wal_archive/`) to Cloudflare R2 / AWS S3 via `rclone`.

---

## 2. PostgreSQL Server Configuration (`/etc/postgresql/18/main/postgresql.conf`)

Add the following directives to enable continuous archiving on the production VPS:

```ini
# Continuous Archiving Configuration
wal_level = replica
archive_mode = on
archive_command = 'test ! -f /var/lib/postgresql/wal_archive/%f && cp %p /var/lib/postgresql/wal_archive/%f'
archive_timeout = 300  # Force a segment switch at least every 5 minutes if idle
```

Ensure archive directory exists and is owned by `postgres`:
```bash
sudo mkdir -p /var/lib/postgresql/wal_archive
sudo chown -R postgres:postgres /var/lib/postgresql/wal_archive
sudo chmod 700 /var/lib/postgresql/wal_archive
```

Reload PostgreSQL configuration:
```bash
sudo systemctl reload postgresql
```

---

## 3. Automated Object Storage Sync (`rclone` + Systemd Timer)

Deploy the sync script and timer:
```bash
sudo cp deploy/wal/wal-sync-s3.sh /usr/local/bin/wal-sync-s3.sh
sudo chmod +x /usr/local/bin/wal-sync-s3.sh
sudo cp deploy/wal/wal-sync.service /etc/systemd/system/
sudo cp deploy/wal/wal-sync.timer /etc/systemd/system/

sudo systemctl daemon-reload
sudo systemctl enable --now wal-sync.timer
```

Verify timer status:
```bash
systemctl list-timers wal-sync.timer
```

---

## 4. PITR Drill Execution (Step-by-Step Restoration)

When disaster strikes (e.g. disk corruption, accidental DROP TABLE, or VPS hardware loss):

### Step 4.1: Take Base Backup or Fetch Latest Nightly Dump
Fetch the base backup from the object storage bucket:
```bash
rclone copy r2:lumapos-backups/latest-base.tar.gz /tmp/
sudo -u postgres tar -xzf /tmp/latest-base.tar.gz -C /var/lib/postgresql/18/main/
```

### Step 4.2: Fetch WAL Archive Segments
```bash
rclone sync r2:lumapos-wal-archive/ /var/lib/postgresql/wal_restore/
sudo chown -R postgres:postgres /var/lib/postgresql/wal_restore/
```

### Step 4.3: Configure Recovery Target
In PostgreSQL 12+, recovery settings are placed directly in `postgresql.conf` or `postgresql.auto.conf`, accompanied by an empty signal file `recovery.signal`:

```bash
sudo -u postgres touch /var/lib/postgresql/18/main/recovery.signal
```

Append recovery commands to `/var/lib/postgresql/18/main/postgresql.auto.conf`:
```ini
restore_command = 'cp /var/lib/postgresql/wal_restore/%f %p'
recovery_target_time = '2026-11-24 14:00:00+05'
recovery_target_action = 'promote'
```

### Step 4.4: Start PostgreSQL and Verify Promotion
```bash
sudo systemctl start postgresql
sudo journalctl -u postgresql -n 100 --no-pager
```

Check the log for:
```text
LOG:  starting point-in-time recovery to 2026-11-24 14:00:00+05
LOG:  restored log file "000000010000000000000002" from archive
...
LOG:  recovery stopping before commit of transaction ...
LOG:  database system was not properly shut down; automatic recovery in progress
LOG:  redo starts at ...
LOG:  consistent recovery state reached at ...
LOG:  database system is ready to accept connections
```

### Step 4.5: Assert Integrity and Reconnect Application
Verify table counts and latest checkout receipts in `psql`:
```sql
SELECT count(*) FROM sales;
SELECT count(*) FROM stock_movements;
```

Restart application service:
```bash
sudo systemctl restart lumapos
```
