@echo off
chcp 65001 >nul
title Lyzard Streaming - servidor (deixe esta janela aberta durante a live)
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
cd /d "%~dp0Server"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e rode de novo.
  start "" https://nodejs.org
  pause
  exit /b 1
)
if not exist ".env" copy ".env.example" ".env" >nul
where npm >nul 2>nul && call npm install --omit=dev --no-audit --no-fund --loglevel=error
call :checkTunnel
start "" cmd /c "timeout /t 3 >nul & start http://localhost:3333/dashboard"
rem O painel tem o botao "Reiniciar servidor": o Node sai com codigo 75 e este laco sobe de novo
set LYZARD_SUPERVISED=1
:run
node src\index.js
if "%errorlevel%"=="75" (
  echo.
  echo  ==== Reiniciando o servidor ====
  echo.
  goto run
)
echo.
echo  O servidor parou. Veja a mensagem acima.
pause
exit /b 0

:checkTunnel
rem Tunel rapido do Cloudflare (necessario so para os eventos da Kick)
where cloudflared >nul 2>nul && exit /b 0
if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" exit /b 0
if exist "%ProgramFiles%\cloudflared\cloudflared.exe" exit /b 0
if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe" exit /b 0
echo.
echo  O cloudflared (tunel da Kick) nao esta instalado.
where winget >nul 2>nul || (echo  Instale manualmente: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ & exit /b 0)
choice /c SN /t 20 /d N /m " Instalar agora pelo winget"
if errorlevel 2 exit /b 0
winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
exit /b 0
