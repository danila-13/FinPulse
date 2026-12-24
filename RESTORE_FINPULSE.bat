@echo off
cd /d "%~dp0"
docker compose up -d --wait postgres || exit /b 1
node scripts/backup-verify.mjs restore %*
if errorlevel 1 exit /b 1
