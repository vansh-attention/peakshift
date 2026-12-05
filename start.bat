@echo off
rem PeakShift one-click launcher: starts the API (which also serves the built web app) and
rem opens it in a Chrome app window. Close the "PeakShift API" window to stop the server.
setlocal EnableExtensions
title PeakShift launcher
cd /d "%~dp0"
set "PYTHONPATH=src;."
set "PYTHONIOENCODING=utf-8"
set "PY=%~dp0.venv\Scripts\python.exe"

if not exist "%PY%" (
  echo [PeakShift] Python not found at .venv\Scripts\python.exe
  echo [PeakShift] Create it:  python -m venv .venv  then  .venv\Scripts\pip install -r requirements-dev.txt
  pause
  exit /b 1
)

rem Port 8000, or 8001 if something is already listening on 8000.
set "PORT=8000"
netstat -ano | findstr /R /C:":8000 .*LISTENING" >nul 2>&1 && set "PORT=8001"
set "URL=http://127.0.0.1:%PORT%/"

echo [PeakShift] Starting the API on %URL%
start "PeakShift API" /min "%PY%" -m uvicorn api.main:app --host 127.0.0.1 --port %PORT%

echo [PeakShift] Waiting for the API (up to 30 s) ...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u = 'http://127.0.0.1:%PORT%/api/meta'; for ($i = 0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri $u; if ($r.StatusCode -eq 200) { exit 0 } } catch { }; Start-Sleep -Seconds 1 }; exit 1"
if errorlevel 1 goto failed

echo [PeakShift] Ready. Opening %URL%
where chrome >nul 2>&1
if not errorlevel 1 (
  start "" chrome --app=%URL%
  goto done
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=%URL%
  goto done
)
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --app=%URL%
  goto done
)
if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" (
  start "" "%LocalAppData%\Google\Chrome\Application\chrome.exe" --app=%URL%
  goto done
)
start "" %URL%

:done
echo [PeakShift] Running at %URL%  (close the "PeakShift API" window to stop)
endlocal
exit /b 0

:failed
echo [PeakShift] The API did not answer on %URL%api/meta within 30 s.
echo [PeakShift] Look at the "PeakShift API" window on the taskbar for the error.
pause
endlocal
exit /b 1
