@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Tentacles - Reset Database
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\reset.ps1"
echo.
pause
