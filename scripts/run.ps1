# تشغيل جِسر على http://127.0.0.1:8000
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path "apps/web/dist/index.html")) {
    Write-Host "لم يُبنَ الواجهة بعد. شغّل: scripts\setup.ps1" -ForegroundColor Yellow
    exit 1
}
if (-not (Test-Path "apps/web/dist/models/hand_landmarker.task")) {
    Write-Host "موديلات MediaPipe غير موجودة. شغّل: python scripts\fetch_models.py" -ForegroundColor Yellow
}

# Host 127.0.0.1 = this PC only. Set JISR_HOST=0.0.0.0 to open the site from a
# phone on the same Wi-Fi network (the QR code on the start screen follows it).
$hostAddress = if ($env:JISR_HOST) { $env:JISR_HOST } else { "127.0.0.1" }
$shown = if ($hostAddress -eq "0.0.0.0") { "شبكة الواي فاي + 127.0.0.1" } else { "127.0.0.1" }

Write-Host "جِسر يعمل على http://127.0.0.1:8000 ($shown)  (Ctrl+C للإيقاف)" -ForegroundColor Green
python -m uvicorn app.main:app --app-dir backend --host $hostAddress --port 8000
