@echo off
setlocal
cd /d "%~dp0"
node -e "if (Number(process.versions.node.split('.')[0]) < 24) process.exit(1)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org/ and open this file again.
  pause
  exit /b 1
)
set "HOST=127.0.0.1"
set "PORT=3100"
set "PUBLIC_ORIGIN="
set "CHAINVAULT_DB=data/registry.sqlite"
echo ChainVault local setup
node server/manage.js setup College
if errorlevel 1 (
  pause
  exit /b 1
)
echo Save any new key before continuing. Keep this window open while using ChainVault.
pause
cls
echo Open http://127.0.0.1:3100 in your browser after the server starts.
node server/index.js
if errorlevel 1 pause
endlocal
