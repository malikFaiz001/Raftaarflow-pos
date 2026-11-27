# scripts/backup_db.ps1
# Raftaar Flow POS - Non-destructive Database Backup Script (BAK-01..05)
# Generates timestamped PostgreSQL backup with SHA-256 integrity checksum & AES-256-CBC PBKDF2 encryption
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
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 5433,
    [string]$DbName = "lumapos",
    [string]$DbUser = "lumapos_admin",
    [string]$DbPassword = $env:PGPASSWORD,
    [string]$EncryptionKey = $env:BACKUP_ENCRYPTION_KEY,
    [string]$BackupDir = "backups"
)

$ErrorActionPreference = "Stop"

# Fail fast if password is not available in environment or parameters
if ([string]::IsNullOrWhiteSpace($DbPassword) -and [string]::IsNullOrWhiteSpace($env:PGPASSWORD)) {
    Write-Error "ERROR: Database password is not provided. Set `$env:PGPASSWORD or pass -DbPassword parameter before running backup_db.ps1. Refusing to hang on silent password prompt."
    exit 1
}

if (-not [string]::IsNullOrWhiteSpace($DbPassword)) {
    $env:PGPASSWORD = $DbPassword
}

# Locate PostgreSQL binaries
$PgDumpPath = "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
if (-not (Test-Path $PgDumpPath)) {
    $PgDumpCmd = Get-Command "pg_dump" -ErrorAction SilentlyContinue
    if ($PgDumpCmd) {
        $PgDumpPath = $PgDumpCmd.Source
    } else {
        Write-Error "pg_dump executable not found. Ensure PostgreSQL 18 is installed."
        exit 1
    }
}

# Locate OpenSSL binary for AES-256-CBC PBKDF2 encryption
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

# Ensure backup destination directory exists
if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir | Out-Null
}

$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$BackupFile = Join-Path $BackupDir "${DbName}_backup_${Timestamp}.dump"

Write-Host "====================================================" -ForegroundColor Cyan
Write-Host " Raftaar Flow POS - PostgreSQL Database Backup" -ForegroundColor Cyan
Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "Source Database : $DbName on ${DbHost}:${DbPort}"
Write-Host "Admin User      : $DbUser"
Write-Host "Target Dump     : $BackupFile"

try {
    # Execute pg_dump with -w (never prompt for password) and custom format (-Fc)
    & $PgDumpPath -h $DbHost -p $DbPort -U $DbUser -d $DbName -Fc -w -f $BackupFile
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $BackupFile)) {
        if (Test-Path $BackupFile) { Remove-Item $BackupFile -Force }
        Write-Error "pg_dump failed with exit code $LASTEXITCODE."
        exit 1
    }

    $FileItem = Get-Item $BackupFile
    if ($FileItem.Length -le 0) {
        Write-Error "Backup file was created but is empty (0 bytes)."
        exit 1
    }

    # Optional Symmetric Encryption (AES-256-CBC via OpenSSL with PBKDF2, 100,000 iterations)
    $FinalBackup = $BackupFile
    if (-not [string]::IsNullOrWhiteSpace($EncryptionKey)) {
        Write-Host "Encrypting backup dump with OpenSSL AES-256-CBC (PBKDF2, 100,000 iterations)..."
        $EncryptedFile = "${BackupFile}.enc"
        & $OpenSslPath enc -aes-256-cbc -salt -pbkdf2 -iter 100000 -in $BackupFile -out $EncryptedFile -pass "pass:$EncryptionKey"
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path $EncryptedFile)) {
            Write-Error "Backup encryption failed with exit code $LASTEXITCODE."
            exit 1
        }
        Remove-Item $BackupFile -Force
        $FinalBackup = $EncryptedFile
    } else {
        Write-Warning "BACKUP_ENCRYPTION_KEY is unset; backup dump will remain unencrypted."
    }

    # Compute SHA-256 integrity checksum
    $Hash = (Get-FileHash -Path $FinalBackup -Algorithm SHA256).Hash
    $HashFile = "${FinalBackup}.sha256"
    "$Hash  $([System.IO.Path]::GetFileName($FinalBackup))" | Out-File -FilePath $HashFile -Encoding utf8

    Write-Host "`nBackup Completed Successfully!" -ForegroundColor Green
    Write-Host "Final Archive   : $FinalBackup"
    Write-Host "File Size       : $((Get-Item $FinalBackup).Length) bytes"
    Write-Host "SHA-256 Hash    : $Hash"
    Write-Host "Integrity File  : $HashFile"
} catch {
    Write-Error "Backup failed: $_"
    exit 1
}
