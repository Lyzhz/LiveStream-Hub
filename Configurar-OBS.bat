@echo off
chcp 65001 >nul
title Lyzard - Configurar OBS
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
cd /d "%~dp0Server"
if not exist ".env" copy ".env.example" ".env" >nul
where npm >nul 2>nul && call npm install --omit=dev --no-audit --no-fund --loglevel=error
echo.
echo  Deixe o OBS ABERTO (com o WebSocket ativo) e NAO esteja ao vivo nem gravando.
echo  As escolhas (cenas, resolucao, encoder, webcam, placa de captura, audio) vem do
echo  painel, aba "Configurar OBS". La tambem da para configurar com um clique.
echo.
node scripts\setup-obs.js
pause
