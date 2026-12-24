@echo off
title LifeLink - Launcher
echo ============================================================
echo  Starting LifeLink (Backend + Frontend)
echo ============================================================
cd /d "%~dp0"

set "PY_BIN=python"
if exist "backend\.venv\Scripts\python.exe" (
    set "PY_BIN=%~dp0backend\.venv\Scripts\python.exe"
)

echo Starting FastAPI backend on http://127.0.0.1:8000 ...
start "LifeLink Backend" cmd /k "cd /d "%~dp0backend" && "%PY_BIN%" -m uvicorn main:app --host 127.0.0.1 --port 8000"

timeout /t 4 /nobreak >nul

echo Starting Vite frontend on http://localhost:5173 ...
start "LifeLink Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

timeout /t 3 /nobreak >nul
start http://localhost:5173
echo LifeLink is running! Close the two terminal windows to stop.
