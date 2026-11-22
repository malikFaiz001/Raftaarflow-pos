# Raftaar Flow POS — Linux VPS Deployment Guide

This guide covers the deployment of the Raftaar Flow POS backend on a single Linux VPS (Ubuntu 22.04 LTS or Ubuntu 24.04 LTS) running PostgreSQL, a Python virtual environment, systemd, and Nginx as a reverse proxy.

---

## 1. Target Architecture & Prerequisites

- **Host Operating System:** Ubuntu 22.04 or 24.04 LTS (x86_64 or ARM64)
- **Minimum Specs:** 2 vCPU, 2 GB RAM, 20 GB SSD storage
- **Runtime Components:**
  - **Database:** PostgreSQL 15+ (local UNIX socket or localhost `127.0.0.1:5432`)
  - **Application Server:** Python 3.11 or 3.12, Uvicorn ASGI server (4 worker processes) managed by systemd
  - **Web Server / Reverse Proxy:** Nginx 1.18+ with TLS 1.2/1.3 (Let's Encrypt Certbot)
  - **Process User:** Dedicated unprivileged system user `lumapos`
- **Security Boundaries:**
  - PostgreSQL uses role separation: `lumapos_admin` (schema owner, DDL migrations) and `lumapos_app` (runtime DML, stock mutation via ADR-0004 `public.fn_mutate_product_stock`).
  - Uvicorn binds strictly to `127.0.0.1:8000`. Only Nginx accepts external traffic on ports 80/443.

---

## 2. System Packages & Base OS Hardening

```bash
# 1. Update system packages
sudo apt update && sudo apt upgrade -y

# 2. Install required packages
sudo apt install -y python3-pip python3-venv python3-dev build-essential \
  postgresql postgresql-contrib nginx certbot python3-certbot-nginx \
  ufw fail2ban git logrotate

# 3. Configure firewall (UFW)
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp comment "SSH"
sudo ufw allow 80/tcp comment "HTTP"
sudo ufw allow 443/tcp comment "HTTPS"
sudo ufw enable
sudo ufw status verbose

# 4. Create dedicated service user
sudo useradd -r -s /bin/bash -d /opt/lumapos lumapos
sudo mkdir -p /opt/lumapos /var/log/lumapos /var/backups/lumapos
sudo chown -R lumapos:lumapos /opt/lumapos /var/log/lumapos /var/backups/lumapos
sudo chmod 700 /var/backups/lumapos
```

---

## 3. PostgreSQL Database Setup & Role Separation

Raftaar Flow enforces strict role separation and ADR-0004:
- `lumapos_admin`: Database owner, runs Alembic migrations, owns `public.fn_mutate_product_stock`.
- `lumapos_app`: Runtime user. Has `SELECT`, `INSERT`, `UPDATE`, `DELETE` on operational tables, but **CANNOT** update `products.stock` directly.

```bash
# 1. Copy the bootstrap script
sudo -u postgres psql -f /opt/lumapos/repo/deploy/postgres_bootstrap.sql

# NOTE: Before running, edit deploy/postgres_bootstrap.sql or execute manually:
# Set strong, generated passwords for lumapos_admin and lumapos_app:
# CREATE ROLE lumapos_admin WITH LOGIN ENCRYPTED PASSWORD 'GENERATE_STRONG_PASS_ADMIN';
# CREATE ROLE lumapos_app WITH LOGIN ENCRYPTED PASSWORD 'GENERATE_STRONG_PASS_APP';
# CREATE DATABASE lumapos OWNER lumapos_admin;
```

---

## 4. Repository & Python Environment

```bash
# 1. Clone repository to /opt/lumapos/repo as user lumapos
sudo -u lumapos git clone https://github.com/your-org/raftaar-flow.git /opt/lumapos/repo
cd /opt/lumapos/repo/backend

# 2. Create Python virtual environment
sudo -u lumapos python3 -m venv /opt/lumapos/venv

# 3. Upgrade pip and install dependencies
sudo -u lumapos /opt/lumapos/venv/bin/pip install --upgrade pip setuptools wheel
sudo -u lumapos /opt/lumapos/venv/bin/pip install -r requirements.txt
```

---

## 5. Environment Configuration (`.env`)

Create `/opt/lumapos/repo/backend/.env` based on `backend/.env.example`:

```bash
sudo -u lumapos cp /opt/lumapos/repo/backend/.env.example /opt/lumapos/repo/backend/.env
sudo chmod 600 /opt/lumapos/repo/backend/.env
```

Generate secure secrets:
```bash
# Generate 64-character hex keys for secrets:
python3 -c "import secrets; print('JWT_SECRET_KEY=' + secrets.token_hex(32))"
python3 -c "import secrets; print('SECRET_KEY=' + secrets.token_hex(32))"
```

Edit `/opt/lumapos/repo/backend/.env`:
```ini
APP_ENV=production
DEBUG=false
APP_NAME="Raftaar Flow POS"

# Database URLs (lumapos_admin for migrations, lumapos_app for runtime)
DATABASE_URL=postgresql+asyncpg://lumapos_app:GEN_APP_PASSWORD@127.0.0.1:5432/lumapos
DATABASE_ADMIN_URL=postgresql+asyncpg://lumapos_admin:GEN_ADMIN_PASSWORD@127.0.0.1:5432/lumapos

# Security & Secrets
JWT_SECRET_KEY=<GENERATED_64_CHAR_HEX>
SECRET_KEY=<GENERATED_64_CHAR_HEX>
JWT_ALGORITHM=HS256
JWT_ACCESS_TOKEN_EXPIRE_MINUTES=480

# Rate Limiting & Proxy
LOCKOUT_DURATION_SECONDS=120
LOCKOUT_MAX_ATTEMPTS=5
REGISTRATION_MAX_PER_IP=5
REGISTRATION_WINDOW_SECONDS=600
TRUSTED_PROXIES=127.0.0.1,::1

# CORS (specify mobile client origin or production domain)
ALLOWED_ORIGINS=https://pos.yourstore.com
```

---

## 6. Database Migrations

### Migration Revision Context:
- **Existing Live Database (`lumapos`):** Currently at revision `d4e5f6a7b8c9` (hierarchical categories & brand). Only revision `e5f6a7b8c9d0` (`pack_quantity`) is pending.
- **Fresh VPS Install:** Starts from `base` and applies all 16 revisions up to `head` (`e5f6a7b8c9d0`).

### Mandatory Pre-Migration Backup (For existing databases):
Before applying any migration to an existing production database, always generate a verifiable snapshot:
```bash
sudo -u lumapos /opt/lumapos/backup_db.sh
```

### Applying Migrations (Target-Guarded):
The migration engine enforces target guards. Operating against `lumapos` requires explicit confirmation via environment variable and CLI option:
```bash
cd /opt/lumapos/repo/backend
sudo -u lumapos CONFIRM_DB=lumapos /opt/lumapos/venv/bin/alembic -c alembic.ini -x confirm_db=lumapos upgrade head
```

### Emergency Rollback (If needed):
If upgrading an existing database from `d4e5f6a7b8c9` and a post-migration health check fails:
```bash
cd /opt/lumapos/repo/backend
sudo -u lumapos CONFIRM_DB=lumapos /opt/lumapos/venv/bin/alembic -c alembic.ini -x confirm_db=lumapos downgrade d4e5f6a7b8c9
```

### Verify ADR-0004 & Schema Privileges:
Verify that all tables and the ADR-0004 function are present:
```bash
sudo -u postgres psql -d lumapos -c "SELECT proname, prosecdef FROM pg_proc WHERE proname = 'fn_mutate_product_stock';"
```

---

## 7. Systemd Service Configuration

Install and start the systemd service:

```bash
sudo cp /opt/lumapos/repo/deploy/lumapos-api.service /etc/systemd/system/lumapos-api.service
sudo systemctl daemon-reload
sudo systemctl enable lumapos-api.service
sudo systemctl start lumapos-api.service

# Check status and recent logs:
sudo systemctl status lumapos-api.service
sudo journalctl -u lumapos-api.service -n 50 -f
```

---

## 8. Nginx Reverse Proxy & TLS Configuration

```bash
# 1. Copy Nginx configuration
sudo cp /opt/lumapos/repo/deploy/nginx-lumapos.conf /etc/nginx/sites-available/lumapos.conf
sudo ln -s /etc/nginx/sites-available/lumapos.conf /etc/nginx/sites-enabled/

# 2. Test configuration syntax
sudo nginx -t

# 3. Obtain TLS certificate using Let's Encrypt Certbot
sudo certbot --nginx -d pos-api.yourstore.com

# 4. Reload Nginx
sudo systemctl reload nginx
```

---

## 9. Automated Backups & Log Rotation

```bash
# 1. Install backup script and permissions
sudo cp /opt/lumapos/repo/deploy/backup_db.sh /opt/lumapos/backup_db.sh
sudo cp /opt/lumapos/repo/deploy/restore_db.sh /opt/lumapos/restore_db.sh
sudo chmod 700 /opt/lumapos/backup_db.sh /opt/lumapos/restore_db.sh
sudo chown lumapos:lumapos /opt/lumapos/backup_db.sh /opt/lumapos/restore_db.sh

# 2. Install systemd backup timer (03:00 AM daily)
sudo cp /opt/lumapos/repo/deploy/lumapos-backup.service /etc/systemd/system/
sudo cp /opt/lumapos/repo/deploy/lumapos-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now lumapos-backup.timer
sudo systemctl list-timers --all | grep lumapos

# 3. Install logrotate configuration
sudo cp /opt/lumapos/repo/deploy/logrotate-lumapos /etc/logrotate.d/lumapos
sudo logrotate -d /etc/logrotate.d/lumapos
```

---

## 10. Post-Deployment Verification & Smoke Test

```bash
# 1. Local Health Check
curl -i http://127.0.0.1:8000/health
# Expected: HTTP/1.1 200 OK, {"status":"healthy"}

# 2. Security Headers Check
curl -I https://pos-api.yourstore.com/health
# Expected: X-Content-Type-Options: nosniff, X-Frame-Options: DENY, Strict-Transport-Security

# 3. Test Manual Backup Execution
sudo -u lumapos /opt/lumapos/backup_db.sh
ls -lh /var/backups/lumapos/

# 4. Test Backup Restore Drill (into scratch database only!)
sudo -u lumapos /opt/lumapos/restore_db.sh /var/backups/lumapos/lumapos_backup_LATEST.dump lumapos_scratch_test
```
