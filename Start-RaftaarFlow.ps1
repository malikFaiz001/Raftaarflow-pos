<#
.SYNOPSIS
    Starts the Raftaar Flow development environment (FastAPI backend and React Native Metro bundler).

.DESCRIPTION
    Validates required directories, the backend virtual environment, Node.js, and npm.
    Launches:
      1. FastAPI backend on http://0.0.0.0:8000 in a dedicated PowerShell window.
      2. React Native Metro bundler in a dedicated PowerShell window.
    Detects whether the backend (port 8000) or Metro (port 8081) is already active to avoid
    launching duplicate instances.

.EXAMPLE
    .\Start-RaftaarFlow.ps1
    .\Start-RaftaarFlow.ps1 -PreflightOnly
    .\Start-RaftaarFlow.ps1 -Force
#>

[CmdletBinding()]
param(
    [switch]$Force,
    [switch]$PreflightOnly
)

# Resolve project root dynamically based on script directory or current location
$ProjectRoot = $PSScriptRoot
if (-not $ProjectRoot) {
    $ProjectRoot = (Get-Location).Path
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "      [RAFT] Raftaar Flow POS - Development Launcher      " -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "Project Root: $ProjectRoot" -ForegroundColor DarkGray
Write-Host ""

# 1. Directory validations
$BackendDir = Join-Path $ProjectRoot "backend"
$FrontendDir = Join-Path $ProjectRoot "frontend\mobile"

if (-not (Test-Path -Path $BackendDir -PathType Container)) {
    Write-Error "Backend directory not found at: '$BackendDir'. Ensure you run this script from the project root."
    exit 1
}

if (-not (Test-Path -Path $FrontendDir -PathType Container)) {
    Write-Error "Frontend directory not found at: '$FrontendDir'. Ensure you run this script from the project root."
    exit 1
}

# 2. Virtual environment validation
$PythonExe = Join-Path $BackendDir ".venv\Scripts\python.exe"
if (-not (Test-Path -Path $PythonExe -PathType Leaf)) {
    Write-Error "Backend virtual environment python.exe not found at: '$PythonExe'."
    Write-Host "Ensure the Python virtual environment is set up at backend\.venv." -ForegroundColor Yellow
    exit 1
}

# 3. Node.js and npm validation
$NodeCmd = Get-Command "node" -ErrorAction SilentlyContinue
$NpmCmd = Get-Command "npm" -ErrorAction SilentlyContinue

if (-not $NodeCmd) {
    Write-Error "Node.js ('node') was not found in PATH. Please install Node.js (v18+) to run the frontend."
    exit 1
}

if (-not $NpmCmd) {
    Write-Error "npm was not found in PATH. Please ensure npm is installed and added to PATH."
    exit 1
}

$NodeVersion = (& node -v 2>$null)
$NpmVersion = (& npm -v 2>$null)

Write-Host "[OK] Preflight checks passed:" -ForegroundColor Green
Write-Host "  - Backend Directory : $BackendDir" -ForegroundColor Gray
Write-Host "  - Frontend Directory: $FrontendDir" -ForegroundColor Gray
Write-Host "  - Python Interpreter: $PythonExe" -ForegroundColor Gray
Write-Host "  - Node.js Version   : $NodeVersion" -ForegroundColor Gray
Write-Host "  - npm Version       : $NpmVersion" -ForegroundColor Gray
Write-Host ""

# 4. Duplicate instance detection via TCP ports
$BackendPortActive = $false
$MetroPortActive = $false

try {
    $conn8000 = Get-NetTCPConnection -LocalPort 8000 -ErrorAction SilentlyContinue
    if ($conn8000) {
        $BackendPortActive = $true
    }
} catch {
    # If network inspection is restricted, proceed without failing
}

try {
    $conn8081 = Get-NetTCPConnection -LocalPort 8081 -ErrorAction SilentlyContinue
    if ($conn8081) {
        $MetroPortActive = $true
    }
} catch {
}

# Preflight Only early exit
if ($PreflightOnly) {
    Write-Host "[PREFLIGHT ONLY] All preflight directory, Python, and Node checks passed successfully." -ForegroundColor Green
    Write-Host "  - Backend listener (port 8000): $(if ($BackendPortActive) { 'ACTIVE (would skip unless -Force)' } else { 'IDLE (would launch)' })" -ForegroundColor Gray
    Write-Host "  - Metro listener   (port 8081): $(if ($MetroPortActive) { 'ACTIVE (would skip unless -Force)' } else { 'IDLE (would launch)' })" -ForegroundColor Gray
    Write-Host "No child processes were spawned." -ForegroundColor DarkGray
    return
}

# Launch Backend
if ($BackendPortActive -and -not $Force) {
    Write-Host "[SKIP] Backend port 8000 is already in use by an active listener." -ForegroundColor Yellow
    Write-Host "       A backend instance appears to be running. Pass -Force to launch anyway." -ForegroundColor DarkGray
} else {
    Write-Host "[STARTING] Launching FastAPI backend in a new PowerShell window..." -ForegroundColor Cyan
    # A parent shell may define DEBUG as a logging-level string (for example,
    # "WARN"). The backend's DEBUG setting is boolean, so remove that inherited
    # value and allow backend/.env to provide its validated boolean setting.
    $backendCmd = "Remove-Item Env:DEBUG -ErrorAction SilentlyContinue; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000"
    Start-Process powershell.exe -WorkingDirectory $BackendDir -ArgumentList "-NoExit", "-Command", $backendCmd
    Write-Host "[OK] Backend launched: http://0.0.0.0:8000 (uvicorn app.main:app)" -ForegroundColor Green
}

# Launch Frontend Metro Server
if ($MetroPortActive -and -not $Force) {
    Write-Host "[SKIP] Metro port 8081 is already in use by an active listener." -ForegroundColor Yellow
    Write-Host "       A Metro instance appears to be running. Pass -Force to launch anyway." -ForegroundColor DarkGray
} else {
    Write-Host "[STARTING] Launching React Native Metro bundler in a new PowerShell window..." -ForegroundColor Cyan
    $frontendCmd = "npm start"
    Start-Process powershell.exe -WorkingDirectory $FrontendDir -ArgumentList "-NoExit", "-Command", $frontendCmd
    Write-Host "[OK] Frontend Metro bundler launched (npm start)" -ForegroundColor Green
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "Services status:" -ForegroundColor Cyan
Write-Host "  - Backend (FastAPI):  http://localhost:8000 or http://10.0.2.2:8000 (Android)" -ForegroundColor Gray
Write-Host "  - Metro (Bundler):   http://localhost:8081" -ForegroundColor Gray
Write-Host "Terminal windows remain open to display real-time logs." -ForegroundColor DarkGray
Write-Host "============================================================" -ForegroundColor Cyan
