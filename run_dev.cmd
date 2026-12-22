@echo off
setlocal

cd /d "%~dp0"

:: Check the supported Node.js version
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 24.x is required but was not found on PATH.
  goto :fail
)

node -e "const major = Number(process.versions.node.split('.')[0]); process.exit(major === 24 ? 0 : 1)"
if errorlevel 1 (
  echo This project requires Node.js 24.x. The installed version is:
  node --version
  goto :fail
)

:: Check the pinned package manager version
where pnpm >nul 2>&1
if errorlevel 1 (
  echo pnpm 11.19.0 is required but was not found on PATH.
  echo Install the required pnpm version, then reopen this window and try again.
  goto :fail
)

set "PNPM_VERSION="
for /f "delims=" %%v in ('pnpm --version 2^>nul') do set "PNPM_VERSION=%%v"
if not "%PNPM_VERSION%"=="11.19.0" (
  echo This project requires pnpm 11.19.0. The installed version is %PNPM_VERSION%.
  goto :fail
)

:: Check if Docker is available
docker compose version >nul 2>&1
if errorlevel 1 (
  echo Docker Compose v2 is required. Start Docker Desktop, then try again.
  goto :fail
)

:: Create .env if it doesn't exist
if not exist .env (
  copy .env.example .env >nul
  echo Created .env from .env.example.
)

:: Ensure BETTER_AUTH_URL points to the local Node.js server instead of Caddy
findstr /C:"BETTER_AUTH_URL=http://localhost:8080" .env >nul
if %errorlevel% equ 0 (
  powershell -Command "(Get-Content .env) -replace 'BETTER_AUTH_URL=http://localhost:8080', 'BETTER_AUTH_URL=http://localhost:3000' | Set-Content .env"
  echo Updated BETTER_AUTH_URL in .env to use port 3000.
)

:: Ensure STOREFRONT_INTERNAL_API_URL points to local API on port 3002
findstr /C:"STOREFRONT_INTERNAL_API_URL=" .env >nul
if %errorlevel% neq 0 (
  echo STOREFRONT_INTERNAL_API_URL=http://127.0.0.1:3002>> .env
  echo Added STOREFRONT_INTERNAL_API_URL to .env.
)

echo Starting database in Docker and running local dev servers...
pnpm dev
set "DEV_EXIT_CODE=%ERRORLEVEL%"
if not "%DEV_EXIT_CODE%"=="0" (
  echo Development startup exited with code %DEV_EXIT_CODE%.
  pause
  exit /b %DEV_EXIT_CODE%
)
exit /b 0

:fail
pause
exit /b 1
