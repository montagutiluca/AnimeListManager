@echo off
rem Con ALM_INDIRIZZO in .env apre l'app sul NAS; altrimenti la avvia su questo PC.
set "INDIRIZZO="
if exist "%~dp0.env" for /f "usebackq tokens=1,* delims==" %%a in ("%~dp0.env") do if "%%a"=="ALM_INDIRIZZO" set "INDIRIZZO=%%b"
if defined INDIRIZZO (
  start "" "%INDIRIZZO%"
) else (
  start "" http://localhost:4777
  node "%~dp0server\index.ts"
)
