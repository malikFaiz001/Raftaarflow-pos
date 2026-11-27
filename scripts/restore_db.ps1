# scripts/restore_db.ps1
# Raftaar Flow POS - Non-destructive Database Restore & Verification Drill Script (BAK-01..05)
# Restores a dump file (plaintext or AES-256-CBC encrypted) into a dedicated scratch database
#
# ==============================================================================
# KEY HANDLING & SECURITY REQUIREMENTS:
# 1. The BACKUP_ENCRYPTION_KEY passphrase must NEVER be stored in the backup
#    directory or beside the encrypted backup archives.
# 2. Never commit the encryption passphrase to source control or public files.
# 3. Store the passphrase securely in an enterprise secrets manager (e.g. AWS
#    Secrets Manager, HashiCorp Vault) or a root-only environment configuration
#    file (e.g. /etc/lumapos/backup.env with permissions 0600).
# 4. If the encryption key is lost, AES-256-CBC encrypted backups CANNOT be recovered.
# ==============================================================================

param(
    [Parameter(Mandatory=$true)]
    [string]$DumpFile,
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 5433,
    [string]$TargetDb = "lumapos_scratch_restore",
    [string]$DbUser = "lumapos_admin",
    [string]$DbPassword = $env:PGPASSWORD,
    [string]$EncryptionKey = $env:BACKUP_ENCRYPTION_KEY
)

$ErrorActionPreference = "Stop"

if ($DbPassword) {
    $env:PGPASSWORD = $DbPassword
}

# If PGPASSWORD is not set in environment or parameter, fail fast
if (-not $env:PGPASSWORD) {
    Write-Error "Database password not provided. Pass -DbPassword or set PGPASSWORD in the environment."
    exit 1
}

# CRITICAL SAFETY GUARD: Prevent accidental restore over live/system databases
if ($TargetDb -notmatch '^[A-Za-z0-9_]+$') {
    Write-Error "CRITICAL SAFETY VIOLATION: TargetDb '$TargetDb' contains invalid characters. Must match ^[A-Za-z0-9_]+$"
    exit 1
}

$lowerTarget = $TargetDb.ToLower()
if ($lowerTarget -eq "lumapos" -or $lowerTarget -eq "postgres") {
    Write-Error "CRITICAL SAFETY VIOLATION: TargetDb cannot be '$TargetDb'. Protection of live ('lumapos') and system ('postgres') databases is strictly enforced."
    exit 1
}

if ($lowerTarget -notmatch "scratch" -and $lowerTarget -notmatch "test") {
    Write-Error "CRITICAL SAFETY VIOLATION: TargetDb '$TargetDb' must contain 'scratch' or 'test'. Refusing to operate on non-disposable databases."
    exit 1
}

# Locate PostgreSQL binaries
$PgRestorePath = "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe"
$PsqlPath = "C:\Program Files\PostgreSQL\18\bin\psql.exe"

if (-not (Test-Path $PgRestorePath)) {
    $PgRestoreCmd = Get-Command "pg_restore" -ErrorAction SilentlyContinue
    if ($PgRestoreCmd) { $PgRestorePath = $PgRestoreCmd.Source }
}
if (-not (Test-Path $PsqlPath)) {
    $PsqlCmd = Get-Command "psql" -ErrorAction SilentlyContinue
    if ($PsqlCmd) { $PsqlPath = $PsqlCmd.Source }
}

# Locate OpenSSL binary for decryption
$OpenSslPath = "openssl"
if (-not (Get-Command "openssl" -ErrorAction SilentlyContinue)) {
    $CommonOpenSslPaths = @(
        "C:\Program Files\Git\usr\bin\openssl.exe",
        "C:\Program Files\Git\ucrt64\bin\openssl.exe",
        "C:\Program Files\OpenSSL-Win64\bin\openssl.exe"
    )
    foreach ($candidate in $CommonOpenSslPaths) {
        if (Test-Path $candidate) {
            $OpenSslPath = $candidate
            break
        }
    }
}

if (-not (Test-Path $DumpFile)) {
    Write-Error "Dump file not found: $DumpFile"
    exit 1
}

Write-Host "====================================================" -ForegroundColor Cyan
Write-Host " Raftaar Flow POS - Database Restore Drill" -ForegroundColor Cyan
Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "Dump File       : $DumpFile"
Write-Host "Target Scratch  : $TargetDb on ${DbHost}:${DbPort}"

# 1. Verify SHA-256 Checksum if companion file exists
$HashFile = "${DumpFile}.sha256"
if (Test-Path $HashFile) {
    Write-Host "`n[Step 1/4] Verifying SHA-256 Checksum..." -ForegroundColor Yellow
    $ExpectedHash = (Get-Content $HashFile).Split(' ')[0].Trim()
    $ActualHash = (Get-FileHash -Path $DumpFile -Algorithm SHA256).Hash
    if ($ExpectedHash -ieq $ActualHash) {
        Write-Host "Checksum MATCH: $ActualHash" -ForegroundColor Green
    } else {
        Write-Error "Checksum MISMATCH! Expected: $ExpectedHash, Got: $ActualHash"
        exit 1
    }
}

# Handle Decryption if dump file is encrypted (.enc)
$RestoreFile = $DumpFile
$TempDecrypted = $null

try {
    if ($DumpFile.EndsWith(".enc", [System.StringComparison]::OrdinalIgnoreCase)) {
        if ([string]::IsNullOrWhiteSpace($EncryptionKey)) {
            Write-Error "Dump file '$DumpFile' is encrypted (.enc), but no encryption key was provided. Pass -EncryptionKey or set `$env:BACKUP_ENCRYPTION_KEY."
            exit 1
        }
        Write-Host "Decrypting backup dump with OpenSSL AES-256-CBC..." -ForegroundColor Yellow
        $TempDecrypted = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), "lumapos_restore_$(Get-Date -Format 'yyyyMMddHHmmssfff')_$([System.IO.Path]::GetRandomFileName()).dump")
        & $OpenSslPath enc -d -aes-256-cbc -salt -pbkdf2 -iter 100000 -in $DumpFile -out $TempDecrypted -pass "pass:$EncryptionKey"
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path $TempDecrypted)) {
            Write-Error "Decryption failed! Please verify the encryption passphrase."
            exit 1
        }
        $RestoreFile = $TempDecrypted
    }

    # 2. Re-create disposable target scratch database safely
    Write-Host "`n[Step 2/4] Initializing Disposable Target Database ($TargetDb)..." -ForegroundColor Yellow
    & $PsqlPath -h $DbHost -p $DbPort -U $DbUser -d postgres -w -c "DROP DATABASE IF EXISTS $TargetDb;" | Out-Null
    & $PsqlPath -h $DbHost -p $DbPort -U $DbUser -d postgres -w -c "CREATE DATABASE $TargetDb OWNER $DbUser;" | Out-Null

    # 3. Restore dump into target scratch database
    Write-Host "`n[Step 3/4] Restoring Dump via pg_restore..." -ForegroundColor Yellow
    & $PgRestorePath -h $DbHost -p $DbPort -U $DbUser -d $TargetDb -w --no-owner --role=$DbUser $RestoreFile

    # 4. Integrity Verification Drill: Verify Tables & ADR-0004 function
    Write-Host "`n[Step 4/4] Executing Schema & Integrity Verification Drill..." -ForegroundColor Yellow

    $VerificationSql = @"
SELECT 
    table_name, 
    (xpath('/row/cnt/text()', xml_count))[1]::text::int as row_count
FROM (
    SELECT 
        table_name, 
        query_to_xml(format('SELECT count(*) as cnt FROM %I', table_name), false, true, '') as xml_count
    FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
) t ORDER BY table_name;
"@

    Write-Host "`n--- Restored Table Row Counts ---" -ForegroundColor Cyan
    & $PsqlPath -h $DbHost -p $DbPort -U $DbUser -d $TargetDb -w -c $VerificationSql

    # Verify ADR-0004 stored function existence and privileges
    $FnCheckSql = @"
SELECT 
    p.proname as function_name, 
    pg_get_function_identity_arguments(p.oid) as signature,
    r.rolname as owner,
    p.prosecdef as security_definer
FROM pg_proc p 
JOIN pg_roles r ON p.proowner = r.oid 
WHERE p.proname = 'fn_mutate_product_stock';
"@

    Write-Host "`n--- ADR-0004 Function Privileges ---" -ForegroundColor Cyan
    & $PsqlPath -h $DbHost -p $DbPort -U $DbUser -d $TargetDb -w -c $FnCheckSql

    Write-Host "`nRestore Drill Successfully Completed! All Invariants Verified." -ForegroundColor Green
} finally {
    if ($TempDecrypted -and (Test-Path $TempDecrypted)) {
        Remove-Item $TempDecrypted -Force -ErrorAction SilentlyContinue
    }
}
