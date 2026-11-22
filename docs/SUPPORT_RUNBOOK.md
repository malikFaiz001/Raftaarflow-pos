# Raftaar Flow POS — Operations & Support Runbook

This runbook contains operational and troubleshooting procedures for system administrators supporting a live Raftaar Flow POS server.

---

## 1. Quick Emergency Reference

| Scenario | Action | Command |
| :--- | :--- | :--- |
| **Cashier Locked Out / Forgotten Password** | Reset password via server CLI | `sudo -u lumapos /opt/lumapos/venv/bin/python -m app.cli reset-password <username>` |
| **API Down / Not Responding** | Restart systemd service & view logs | `sudo systemctl restart lumapos-api && sudo journalctl -u lumapos-api -n 50 -f` |
| **Nginx Bad Gateway (502)** | Check if uvicorn is running | `sudo systemctl status lumapos-api` |
| **Manual Backup Needed** | Run non-interactive backup script | `sudo -u lumapos /opt/lumapos/backup_db.sh` |
| **Restore Verification Drill** | Restore into a disposable scratch DB | `sudo -u lumapos /opt/lumapos/restore_db.sh <dump_file> <scratch_db>` |

---

## 2. Cashier Password Reset & Lockout Clearance (CLI)

When a cashier forgets their credentials or gets locked out by rate limiting:

1. SSH into the server as an administrator.
2. Run the secure interactive CLI tool (does not reveal password in shell history):
   ```bash
   cd /opt/lumapos/repo/backend
   sudo -u lumapos /opt/lumapos/venv/bin/python -m app.cli reset-password cashier_username
   ```
3. Enter the new password twice (minimum 8 characters).
4. The CLI automatically:
   - Validates the account exists.
   - Hashes the password using Argon2id with unique salt.
   - Updates `cashiers.password_hash`.
   - Clears any active lockout counters in `login_attempts` for that username.
   - Revokes all active tokens for this cashier by recording a user-wide revocation marker in `revoked_tokens`.
   - Writes an immutable audit entry to `audit_logs` (`action="PASSWORD_RESET"`).

---

## 3. Investigating Logs

### API Service Logs
```bash
# Real-time tailing of application logs
sudo journalctl -u lumapos-api -f

# View last 100 log lines
sudo journalctl -u lumapos-api -n 100 --no-pager

# View error entries only
sudo journalctl -u lumapos-api -p err -n 50
```

### Nginx Reverse Proxy Logs
```bash
# Nginx access logs
sudo tail -f /var/log/nginx/access.log

# Nginx error logs (TLS issues, upstream timeouts, 502/504 errors)
sudo tail -f /var/log/nginx/error.log
```

### PostgreSQL Database Logs
```bash
sudo tail -f /var/log/postgresql/postgresql-15-main.log
```

---

## 4. Database Backup & Restore Procedures

### Running an Immediate Manual Backup
```bash
sudo -u lumapos /opt/lumapos/backup_db.sh
```
This produces:
- `/var/backups/lumapos/lumapos_backup_YYYYMMDD_HHMMSS.dump` (compressed binary pg_dump)
- `/var/backups/lumapos/lumapos_backup_YYYYMMDD_HHMMSS.dump.sha256` (checksum file)

### Testing a Restore Drill
> [!IMPORTANT]
> The restore script **strictly refuses** to overwrite `lumapos` or `postgres`. It requires a database name containing `scratch` or `test`.

```bash
# 1. Choose a dump file
DUMP="/var/backups/lumapos/lumapos_backup_20261122_090852.dump"

# 2. Run restore into scratch database
sudo -u lumapos /opt/lumapos/restore_db.sh "$DUMP" lumapos_scratch_drill

# 3. Clean up scratch database after verification
sudo -u postgres psql -c "DROP DATABASE lumapos_scratch_drill;"
```

---

## 5. Security & Rate Limiting Management

### Checking Active Lockouts
To view IP/username pairs currently experiencing rate limit lockout:
```bash
sudo -u postgres psql -d lumapos -c "
  SELECT username, client_ip, failed_count, locked_until 
  FROM login_attempts 
  WHERE locked_until > NOW();
"
```

### Unlocking a Specific Cashier Manually
```bash
# Option A: Run password reset CLI (recommended)
sudo -u lumapos /opt/lumapos/venv/bin/python -m app.cli reset-password cashier_username

# Option B: Delete lockout record directly in SQL
sudo -u postgres psql -d lumapos -c "
  DELETE FROM login_attempts WHERE username = 'cashier_username';
"
```

---

## 6. ADR-0004 Stock Integrity Verification

To verify that the ADR-0004 stock mutation security boundary remains intact:
```bash
# 1. Verify app role cannot UPDATE products.stock
sudo -u postgres psql -d lumapos -c "
  SELECT column_name, privilege_type 
  FROM information_schema.column_privileges 
  WHERE table_name = 'products' AND grantee = 'lumapos_app' AND column_name = 'stock';
"
# Expected result: 0 rows (no UPDATE privilege).

# 2. Verify fn_mutate_product_stock is SECURITY DEFINER
sudo -u postgres psql -d lumapos -c "
  SELECT proname, prosecdef, pg_get_userbyid(proowner) AS owner 
  FROM pg_proc 
  WHERE proname = 'fn_mutate_product_stock';
"
# Expected result: prosecdef = t, owner = lumapos_admin.
```
