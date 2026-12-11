@echo off
chcp 65001 >nul
title Lyzard - Testar thumbnail automática
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
cd /d "%~dp0Server"
where node >nul 2>nul || (echo  O Node.js não foi encontrado. Abra pelo Lyzard.exe ou instale o Node.js LTS. & pause & exit /b 1)
if not exist ".env" copy ".env.example" ".env" >nul

:pergunta
echo.
echo  ============================================================
echo   Teste da thumbnail automática
echo   Busca imagens do jogo na internet (IGDB e Steam), baixa e
echo   cria thumbnails de teste na galeria do painel.
echo  ============================================================
echo.
set "JOGO="
set /p "JOGO=  Nome do jogo (como aparece na Twitch): "
if "%JOGO%"=="" goto pergunta

set "ESTILOS="
set /p "ESTILOS=  Criar uma de cada estilo (8) para comparar? (S/N): "
if /i "%ESTILOS%"=="S" goto todos
node scripts\testar-thumbnail.js "%JOGO%"
goto fim
:todos
node scripts\testar-thumbnail.js --estilos "%JOGO%"
:fim

echo.
set "DENOVO="
set /p "DENOVO=  Testar outro jogo? (S/N): "
if /i "%DENOVO%"=="S" goto pergunta
