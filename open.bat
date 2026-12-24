@echo off
cd /d "%~dp0"
title Tentacles
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\open.ps1"
if errorlevel 1 pause
