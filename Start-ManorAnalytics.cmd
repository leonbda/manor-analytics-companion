@echo off
powershell.exe -NoProfile -File "%~dp0dashboard\start.ps1"
if errorlevel 1 pause
