# scripts/backup_db.ps1
# Raftaar Flow POS - Non-destructive Database Backup Script (BAK-01..05)
# Generates timestamped PostgreSQL backup with SHA-256 integrity checksum

param(
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 5433,
    [string]$DbName = "lumapos",
    [string]$DbUser = "lumapos_admin",
    [string]$DbPassword = $env:PGPASSWORD,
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

    # Compute SHA-256 integrity checksum
    $Hash = (Get-FileHash -Path $BackupFile -Algorithm SHA256).Hash
    $HashFile = "${BackupFile}.sha256"
    "$Hash  $([System.IO.Path]::GetFileName($BackupFile))" | Out-File -FilePath $HashFile -Encoding utf8

    Write-Host "`nBackup Completed Successfully!" -ForegroundColor Green
    Write-Host "File Size       : $($FileItem.Length) bytes"
    Write-Host "SHA-256 Hash    : $Hash"
    Write-Host "Integrity File  : $HashFile"
} catch {
    Write-Error "Backup failed: $_"
    exit 1
}
