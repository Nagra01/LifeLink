@echo off
title LifeLink - Setup
echo ============================================================
echo  LifeLink - Blood Delivery Routing System (Jammu City)
echo  Windows Setup Script
echo ============================================================
echo.

cd /d "%~dp0"

echo [1/4] Checking Python...
python --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Python was not found on PATH. Install Python 3.10+ and retry.
    pause
    exit /b 1
)

if not exist "backend\.venv" (
    echo [2/4] Creating Python virtual environment in backend\.venv...
    python -m venv backend\.venv
) else (
    echo [2/4] Using existing backend\.venv
)

echo [3/4] Installing Python backend dependencies...
call backend\.venv\Scripts\activate.bat
pip install -r backend\requirements.txt

echo [4/4] Installing Frontend Node.js dependencies...
call npm --prefix frontend install

if not exist "data\network\jammu_graph.json" (
    echo.
    echo Cached Jammu road network missing. Downloading from OpenStreetMap...
    python scripts\download_network.py
    python scripts\prepare_graph.py
) else (
    echo.
    echo Cached Jammu road network found at data\network\jammu_graph.json.
)

echo.
echo ============================================================
echo  Setup Complete! Double-click start.bat to launch LifeLink.
echo ============================================================
pause
