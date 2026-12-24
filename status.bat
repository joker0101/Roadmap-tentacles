@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Tentacles - Status
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\status.ps1"
echo.
pause
