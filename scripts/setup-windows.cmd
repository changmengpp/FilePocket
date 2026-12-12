@echo off
setlocal
cd /d "%~dp0.."

where pwsh >nul 2>&1
if %ERRORLEVEL% EQU 0 (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-windows.ps1" %*
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-windows.ps1" %*
)

if %ERRORLEVEL% NEQ 0 (
  echo.
  echo Setup failed with exit code %ERRORLEVEL%.
  pause
  exit /b %ERRORLEVEL%
)

echo.
pause
