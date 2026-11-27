@echo off
cd /d "%~dp0"
if not exist "data" mkdir data
if not exist ".env" (
  echo DATABASE_URL=file:data/gasonor.db> .env
  echo AUTH_SECRET=gasonor-cambiar-en-produccion>> .env
  echo HOST=0.0.0.0>> .env
  echo PORT=4321>> .env
)
call npm install
if not exist "dist\server\entry.mjs" call npm run build
set HOST=0.0.0.0
set PORT=4321
echo Gasonor en http://localhost:4321/
node dist/server/entry.mjs
