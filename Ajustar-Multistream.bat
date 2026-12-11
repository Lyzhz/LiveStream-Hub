@echo off
chcp 65001 >nul
title Lyzard - Ajustar multistream (YouTube + Kick)
tasklist /FI "IMAGENAME eq obs64.exe" | find /I "obs64.exe" >nul
if not errorlevel 1 (
  echo.
  echo  Feche o OBS antes de continuar ^(ele sobrescreveria o ajuste ao sair^).
  pause
  exit /b 1
)
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
cd /d "%~dp0Server"
node scripts\sync-multi-rtmp.js
pause
