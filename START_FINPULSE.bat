@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>&1 || (echo Node.js required & exit /b 1)
where npm.cmd >nul 2>&1 || (echo npm required & exit /b 1)
where docker.exe >nul 2>&1 || (echo Docker Desktop required & exit /b 1)
node scripts/launcher.mjs main start %*
exit /b %errorlevel%