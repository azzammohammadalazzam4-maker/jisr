# تشغيل كل الاختبارات: بايثون + فحص أنواع TypeScript
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "== pytest ==" -ForegroundColor Cyan
python -m pytest backend/tests -q

Write-Host "== tsc ==" -ForegroundColor Cyan
Push-Location apps/web
npx tsc --noEmit
Pop-Location

Write-Host "الكل سليم." -ForegroundColor Green
