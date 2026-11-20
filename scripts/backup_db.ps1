# scripts/backup_db.ps1
# Raftaar Flow POS - Non-destructive Database Backup Script (BAK-01..05)
# Generates timestamped PostgreSQL backup with SHA-256 integrity checksum

param(
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 5433,
    [string]$DbName = "lumapos",
    [string]$DbUser = "lumapos_admin",
    [string]$BackupDir = "backups"
)

$ErrorActionPreference = "Stop"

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
    # Execute pg_dump using custom format (-Fc) for atomic compression and flexible restore
    & $PgDumpPath -h $DbHost -p $DbPort -U $DbUser -d $DbName -Fc -f $BackupFile

    if (-not (Test-Path $BackupFile)) {
        Write-Error "Backup file was not created."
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
