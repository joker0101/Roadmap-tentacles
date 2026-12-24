@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Tentacles - Start
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\start.ps1"
if errorlevel 1 (
  echo.
  echo Launch failed. Please read the message above or open INSTRUKCIYA file.
  pause
  exit /b 1
)
echo.
pause
