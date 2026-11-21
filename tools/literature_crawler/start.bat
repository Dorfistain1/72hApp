@echo off
rem Opens the litcrawl control panel. It also starts Docker Desktop + SearXNG if they are down.
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo .venv missing. Run: python -m venv .venv ^&^& .venv\Scripts\pip install -e ".[browser,web]"
  pause
  exit /b 1
)
".venv\Scripts\python.exe" launcher.py
