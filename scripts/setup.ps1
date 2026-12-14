# 1) تنصيب كل المتطلبات ثم بناء الواجهة.
# التشغيل:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "== [1/4] متطلبات بايثون ==" -ForegroundColor Cyan
python -m pip install -r backend/requirements.txt

Write-Host "== [2/4] متطلبات الواجهة ==" -ForegroundColor Cyan
Push-Location apps/web
npm install
Pop-Location

Write-Host "== [3/4] موديلات MediaPipe (محلياً) ==" -ForegroundColor Cyan
$env:PYTHONIOENCODING = "utf-8"
python scripts/fetch_models.py

Write-Host "== [4/4] بناء الواجهة ==" -ForegroundColor Cyan
Push-Location apps/web
npm run build
Pop-Location

Write-Host ""
Write-Host "تم. شغّل الآن:  scripts\run.ps1" -ForegroundColor Green
