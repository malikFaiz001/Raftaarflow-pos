# Deploy & Pilot-Gate Runbook: Production Secret Rotation & Migration Order

This document defines the strict, non-destructive deployment procedure for the **Raftaar Flow POS** pilot gate on the production VPS (`https://theluma.tweenova.online`).

---

## 1. Prerequisites & Secret Generation

The production server **will refuse to start** (`validate_production_invariants`) if placeholder values or debug mode are detected when `APP_ENV=production`.

### Step 1.1: Generate Cryptographically Secure JWT Secret Key
Generate a 256-bit random hex string:
```bash
openssl rand -hex 32
```
*Example output:* `9f2b80a1c7d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9`

> [!WARNING]
> **Token Invalidation Notice:** Rotating `JWT_SECRET_KEY` immediately invalidates all active sessions and refresh tokens. All logged-in cashiers and shop owners must re-authenticate with their username and password upon deployment.

### Step 1.2: Generate Database Application Password
Generate a strong password for `lumapos_app`:
```bash
openssl rand -base64 24
```

Update the password in PostgreSQL via `psql` (as postgres / superuser):
```sql
ALTER ROLE lumapos_app WITH PASSWORD '<NEW_GENERATED_PASSWORD>';
```

---

## 2. Production Environment Configuration (`.env`)

Edit `/etc/lumapos/.env` (or `/home/deploy/lumapos/backend/.env`) on the VPS:

```ini
APP_NAME=LumaPOS
APP_ENV=production
DEBUG=false
LOG_LEVEL=INFO

# Application Runtime Database URL
DATABASE_URL=postgresql+asyncpg://lumapos_app:<NEW_GENERATED_PASSWORD>@127.0.0.1:5432/lumapos
DATABASE_ADMIN_URL=postgresql+asyncpg://lumapos_admin:<ADMIN_PASSWORD>@127.0.0.1:5432/lumapos

# JWT Authentication
JWT_SECRET_KEY=<NEW_GENERATED_32_BYTE_HEX>
JWT_ALGORITHM=HS256
JWT_ACCESS_TOKEN_EXPIRE_MINUTES=480

# Rate Limiting & Lockout
LOCKOUT_DURATION_SECONDS=900
LOCKOUT_MAX_ATTEMPTS=5
REGISTRATION_MAX_PER_IP=5
REGISTRATION_WINDOW_SECONDS=600

# Trusted Proxies (Local Nginx reverse proxy)
TRUSTED_PROXIES=["127.0.0.1", "::1"]

# CORS (Strict production domain - wildcard '*' is strictly blocked at startup)
ALLOWED_ORIGINS=["https://theluma.tweenova.online"]
```

---

## 3. Strict Deployment Order (Zero-Lockout Procedure)

To guarantee that shop owners and existing cashiers **never lose access or get locked out**:

### Step 3.1: Run Database Migration First
Run the Alembic migration **before** restarting the application service:
```bash
cd /home/deploy/lumapos/backend
source .venv/bin/activate
alembic upgrade head
```

#### Why Migration First?
- Revision `f6a7b8c9d0e1` adds the `role` column to the `cashiers` table with `server_default='owner'`.
- It executes:
  ```sql
  UPDATE cashiers SET role = 'owner';
  ```
- This ensures that every pre-existing account is designated as `'owner'`.
- If the application code restarted before the migration, queries expecting the `role` column would fail with HTTP 500.

### Step 3.2: Verify Role Assignment in PostgreSQL
Confirm all existing accounts are owners:
```bash
sudo -u postgres psql -d lumapos -c "SELECT id, username, role, is_active FROM cashiers;"
```
Expected output: All active single-operator accounts must have `role = 'owner'`.

### Step 3.3: Restart Application Service
```bash
sudo systemctl restart lumapos
sudo systemctl status lumapos
```

### Step 3.4: Verify Startup Logs & Health Check
```bash
# Check journal logs for startup preflight confirmation
sudo journalctl -u lumapos -n 50 --no-pager

# Check health endpoint
curl -s http://127.0.0.1:8000/health
curl -s http://127.0.0.1:8000/ready
```

---

## 4. Rollback Procedure

If any issue arises during deployment:

```bash
# 1. Stop backend service
sudo systemctl stop lumapos

# 2. Downgrade Alembic migration by 1 step
cd /home/deploy/lumapos/backend
source .venv/bin/activate
alembic downgrade -1

# 3. Check out previous commit
git checkout <PREVIOUS_COMMIT_SHA>

# 4. Restart backend service
sudo systemctl start lumapos
```
