# وضع التطوير: API مع إعادة تحميل + Vite على 5173
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "cd '$root'; python -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000"
)

Write-Host "API: http://127.0.0.1:8000/docs" -ForegroundColor Green
Write-Host "Web: http://127.0.0.1:5173 (Vite + proxy)" -ForegroundColor Green
Push-Location apps/web
npm run dev
Pop-Location
