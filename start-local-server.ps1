$ErrorActionPreference = "Stop"

$localBackend = Join-Path $PSScriptRoot "backend"
$fallbackBackend = "C:\Users\Admin\.gemini\antigravity\scratch\Althaf Food Court EXE\Original Project Copy\backend"
$backendDir = if (Test-Path (Join-Path $localBackend "src\server.js")) { $localBackend } else { $fallbackBackend }
$entry = Join-Path $backendDir "src\server.js"

if (-not (Test-Path $entry)) {
    Write-Error "Backend entry not found at $entry"
    exit 1
}

# Detect active LAN IPv4 address (excluding loopback and link-local)
$lanIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
        $_.IPAddress -notlike "127.*" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.InterfaceAlias -notmatch "Loopback|vEthernet|WSL|Hyper-V|Bluetooth"
    } |
    Select-Object -ExpandProperty IPAddress

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  ALTHAF FOOD COURT - Central LAN Backend + Real-Time Sync" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Listening on: http://0.0.0.0:5000" -ForegroundColor Green
if ($lanIps) {
    foreach ($ip in $lanIps) {
        Write-Host "Android APK Server URL: http://${ip}:5000" -ForegroundColor Yellow
    }
} else {
    Write-Host "Android APK Default URL: http://192.168.1.9:5000" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "Tip: Run your existing 'ALTHAF FOOD COURT.exe' normally."
Write-Host "Both Admin EXE and Android APKs sync in real time via MongoDB Atlas."
Write-Host ""

$env:HOST = "0.0.0.0"
$env:PORT = "5000"

Set-Location $backendDir
node src/server.js
