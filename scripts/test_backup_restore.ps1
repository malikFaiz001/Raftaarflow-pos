# scripts/test_backup_restore.ps1
# Raftaar Flow POS - Automated Verification Drill for Backup Encryption & Restoration
# Verifies pg_dump -> OpenSSL AES-256-CBC PBKDF2 encryption -> SHA-256 checksum -> Decryption -> pg_restore cycle

param(
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 5433,
    [string]$DbName = "lumapos",
    [string]$DbUser = "lumapos_admin",
    [string]$DbPassword = $env:PGPASSWORD,
    [string]$TestPassword = "TestEnterpriseSecretKey987!"
)

$ErrorActionPreference = "Stop"

if (-not $DbPassword -and -not $env:PGPASSWORD) {
    Write-Error "ERROR: PGPASSWORD must be set to run the backup and restore verification drill."
    exit 1
}

$TestDir = Join-Path ([System.IO.Path]::GetTempPath()) "lumapos_backup_test_$(Get-Date -Format 'yyyyMMddHHmmss')"
New-Item -ItemType Directory -Path $TestDir -Force | Out-Null

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Running Automated Backup & Restore Drill with Encryption" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "Test Working Directory: $TestDir"

try {
    # 1. Execute backup with AES-256-CBC PBKDF2 encryption
    Write-Host "`n[1/4] Running encrypted backup..." -ForegroundColor Yellow
    $backupScript = Join-Path $PSScriptRoot "backup_db.ps1"
    & $backupScript -DbHost $DbHost -DbPort $DbPort -DbName $DbName -DbUser $DbUser -DbPassword $DbPassword -EncryptionKey $TestPassword -BackupDir $TestDir

    $encFiles = Get-ChildItem -Path $TestDir -Filter "*.dump.enc"
    if ($encFiles.Count -eq 0) {
        Write-Error "FAILED: No .dump.enc encrypted backup file was produced."
        exit 1
    }
    $encDump = $encFiles[0].FullName
    $shaFile = "${encDump}.sha256"

    if (-not (Test-Path $shaFile)) {
        Write-Error "FAILED: Checksum file $shaFile was not produced."
        exit 1
    }

    Write-Host "Encrypted Backup Created: $encDump" -ForegroundColor Green
    Write-Host "Checksum File Created  : $shaFile" -ForegroundColor Green

    # 2. Verify Wrong Key Rejection
    Write-Host "`n[2/4] Verifying wrong decryption key is strictly rejected..." -ForegroundColor Yellow
    $restoreScript = Join-Path $PSScriptRoot "restore_db.ps1"
    $failedWrongKey = $false
    try {
        & $restoreScript -DumpFile $encDump -DbHost $DbHost -DbPort $DbPort -DbUser $DbUser -DbPassword $DbPassword -EncryptionKey "CompletelyWrongPassphrase999!" -TargetDb "lumapos_scratch_test" -ErrorAction Stop
    } catch {
        $failedWrongKey = $true
        Write-Host "Correct: Decryption with wrong password failed as expected." -ForegroundColor Green
    }
    if (-not $failedWrongKey) {
        Write-Error "SECURITY FAILURE: Restore did not fail with wrong encryption key!"
        exit 1
    }

    # 3. Restore with correct key into scratch test database
    Write-Host "`n[3/4] Restoring encrypted dump into scratch database..." -ForegroundColor Yellow
    & $restoreScript -DumpFile $encDump -DbHost $DbHost -DbPort $DbPort -DbUser $DbUser -DbPassword $DbPassword -EncryptionKey $TestPassword -TargetDb "lumapos_scratch_test"
    Write-Host "Scratch database restoration succeeded." -ForegroundColor Green

    # 4. Clean up disposable scratch test database
    Write-Host "`n[4/4] Cleaning up scratch test database..." -ForegroundColor Yellow
    $psqlCmd = Get-Command "psql" -ErrorAction SilentlyContinue
    $psqlPath = if ($psqlCmd) { $psqlCmd.Source } else { "C:\Program Files\PostgreSQL\18\bin\psql.exe" }
    & $psqlPath -h $DbHost -p $DbPort -U $DbUser -d postgres -w -c "DROP DATABASE IF EXISTS lumapos_scratch_test;" | Out-Null

    Write-Host "`n==========================================================" -ForegroundColor Green
    Write-Host " SUCCESS: Backup encryption, checksum & restore drill PASSED!" -ForegroundColor Green
    Write-Host "==========================================================" -ForegroundColor Green
} finally {
    if (Test-Path $TestDir) {
        Remove-Item -Path $TestDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
