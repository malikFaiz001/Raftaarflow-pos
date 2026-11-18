# LumaPOS Database Administration & Bootstrap Scripts

This directory contains database bootstrapping, role provisioning, and disaster-recovery scripts for LumaPOS.

---

## 1. Role Bootstrap Procedure (`bootstrap_roles.sql`)

### Prerequisites:
- PostgreSQL 18 instance running (default port `5433` on this workstation).
- PostgreSQL Superuser credentials (e.g. `postgres`).

### Provisioning Order:

1. **Step 1 — Provision the `lumapos` database:**
   Before running the role script, explicitly create the `lumapos` database using PostgreSQL administrator credentials:
   ```powershell
   & 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -h 127.0.0.1 -p 5433 -U postgres -c "CREATE DATABASE lumapos;"
   ```

2. **Step 2 — Connect to `lumapos` and execute the bootstrap script:**
   Connect directly to `lumapos` to execute the script (the script contains an internal guard that halts if executed against `postgres` or another maintenance database):
   ```powershell
   & 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -h 127.0.0.1 -p 5433 -U postgres -d lumapos -f backend\scripts\bootstrap_roles.sql
   ```

3. **Step 3 — Verify Roles & Ownership:**
   Verify that `lumapos_admin` and `lumapos_app` exist and that database ownership was reassigned:
   ```powershell
   & 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -h 127.0.0.1 -p 5433 -U postgres -c "\du lumapos*"
   & 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -h 127.0.0.1 -p 5433 -U postgres -c "\l lumapos"
   ```

4. **Step 4 — Configure Environment Secrets in `.env`:**
   Configure `DATABASE_ADMIN_URL` and `DATABASE_URL` separately in `backend/.env`. Never commit credentials to version control.
   ```ini
   DATABASE_ADMIN_URL=postgresql+asyncpg://lumapos_admin:<STRONG_ADMIN_PASSWORD>@127.0.0.1:5433/lumapos
   DATABASE_URL=postgresql+asyncpg://lumapos_app:<STRONG_APP_PASSWORD>@127.0.0.1:5433/lumapos
   ```

---

## 2. Canonical Alembic Migration Workflow

Alembic migrations require the administrative migration role (`lumapos_admin`) configured via `DATABASE_ADMIN_URL`. Silent fallback to runtime application credentials (`lumapos_app`) is blocked because runtime roles cannot create tables.

### Canonical Commands:

- **From repository root (`E:\pos system by bitneks`):**
  ```powershell
  alembic -c backend/alembic.ini current
  alembic -c backend/alembic.ini heads
  alembic -c backend/alembic.ini upgrade head
  ```

- **From `backend` directory:**
  ```powershell
  cd backend
  alembic current
  alembic heads
  alembic upgrade head
  ```

---

## 3. Backup and Disaster Recovery Procedure

See `backend/scripts/backup_restore.md` for runbook instructions and automated drill commands.
