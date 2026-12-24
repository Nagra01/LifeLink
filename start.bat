@echo off
setlocal
title LifeLink - Local dispatch
cd /d "%~dp0"
echo Starting LifeLink locally. Press Ctrl+C in this window to stop.
if exist "backend\.venv\Scripts\python.exe" (
  "backend\.venv\Scripts\python.exe" scripts\start_local.py --open
) else (
  python scripts\start_local.py --open
)
if errorlevel 1 pause
