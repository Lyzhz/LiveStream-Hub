@echo off
chcp 65001 >nul
title Lyzard - Testes automatizados
cd /d "%~dp0Server"
call npm install --no-audit --no-fund --loglevel=error
call npm test
pause
