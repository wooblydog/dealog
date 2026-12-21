@echo off
setlocal
cd /d "%~dp0"

where node.exe >nul 2>nul
if not errorlevel 1 (
  node.exe dev-server.mjs
  exit /b %errorlevel%
)

set "FORMLINE_CODEX_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if exist "%FORMLINE_CODEX_NODE%" (
  "%FORMLINE_CODEX_NODE%" dev-server.mjs
  exit /b %errorlevel%
)

echo Node.js was not found. Install Node.js 20 or newer, then run start.cmd again.
pause
exit /b 1
