@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Tentacles - Stop
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\stop.ps1"
echo.
pause
