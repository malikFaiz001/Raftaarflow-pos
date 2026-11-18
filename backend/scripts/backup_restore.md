# LumaPOS — PostgreSQL 18 Backup and Restore Verification Procedure

**Target Engine:** PostgreSQL 18.6 (x64)  
**Binary Location:** `C:\Program Files\PostgreSQL\18\bin`  
**Default Port:** `5433`  

---

## 1. Backup Strategy & Format

LumaPOS uses the PostgreSQL **Custom Archive Format (`-Fc`)** for database backups:
- **Compressed & Binary:** Reduces disk usage and guarantees lossless export of binary and custom types.
- **Selective Restore Support:** Allows selective restoration of individual tables, schemas, or data.
- **Trigger & Constraint Integrity:** Correctly preserves schema definitions, foreign key relationships, triggers, and sequences.

---

## 2. Backup Command (pg_dump)

Run `pg_dump` targeting the development/production database:

```powershell
# Set environment password securely in session
$env:PGPASSWORD = "<ADMIN_PASSWORD>"

# Create timestamped backup directory if not exists
$backupDir = "E:\pos system by bitneks\backups"
if (!(Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir }

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupFile = "$backupDir\lumapos_backup_$timestamp.dump"

# Execute pg_dump using Custom Archive Format (-Fc)
& 'C:\Program Files\PostgreSQL\18\bin\pg_dump.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_admin `
    -d lumapos `
    -Fc `
    --verbose `
    -f $backupFile

$env:PGPASSWORD = $null
```

---

## 3. Disaster Recovery Drill (Controlled Non-Destructive Restore)

To verify the integrity of the backup without overwriting the active database:

### Step 1: Create a Separate Temporary Verification Database
```powershell
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U postgres `
    -c "CREATE DATABASE lumapos_verify_restore;"
```

### Step 2: Restore into the Verification Database
```powershell
$env:PGPASSWORD = "<ADMIN_PASSWORD>"

& 'C:\Program Files\PostgreSQL\18\bin\pg_restore.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_admin `
    -d lumapos_verify_restore `
    --clean `
    --if-exists `
    --verbose `
    $backupFile

$env:PGPASSWORD = $null
```

### Step 3: Verify Integrity & Connectivity of Restored Database
```powershell
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U lumapos_app `
    -d lumapos_verify_restore `
    -c "SELECT current_database(), current_user, version();"
```

### Step 4: Tear Down Temporary Verification Database
```powershell
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' `
    -h 127.0.0.1 `
    -p 5433 `
    -U postgres `
    -c "DROP DATABASE lumapos_verify_restore;"
```
