@echo off
chcp 65001 >nul
title Lyzard - Limpar arquivos da versao anterior
cd /d "%~dp0"
echo.
echo  Move os arquivos da versao 1.x para a pasta _antigos (nada e apagado).
echo  Feche o servidor Lyzard antes. Pressione uma tecla para continuar ou feche a janela.
pause >nul
for %%F in (
  "Server\setup-obs-live.js" "Server\generate-obs-scene.js" "Server\generate-banners.js" "Server\generate-panels.js" "Server\sync-multi-rtmp.js"
  "Server\src\events.js" "Server\src\obs.js" "Server\src\twitch.js" "Server\src\kick.js" "Server\src\youtube.js"
  "Overlays\Common\css\lyzard-theme.css" "Overlays\Common\js\lyzard-client.js"
  "Branding\Logo\lyzard-icon.svg" "Branding\Logo\lyzard-logo-full.svg" "Branding\Logo\lyzard-badge.svg" "Branding\design-tokens.json"
  "Branding\Textures\reptile-scales.svg" "Branding\Textures\reptile-scales-subtle.svg" "Branding\Textures\zonai-swirl.svg"
  "Twitch\Banners\banner-profile-1200x480.svg" "Twitch\Offline\twitch-offline-1920x1080.svg"
  "Twitch\Panels\panel-about.svg" "Twitch\Panels\panel-discord.svg" "Twitch\Panels\panel-donate.svg" "Twitch\Panels\panel-rules.svg" "Twitch\Panels\panel-schedule.svg" "Twitch\Panels\panel-setup.svg" "Twitch\Panels\panel-socials.svg"
  "Kick\Banners\banner-profile-1280x288.svg" "Kick\Offline\kick-offline-1920x1080.svg" "Kick\Panels\panel-about.svg" "Kick\Panels\panel-rules.svg" "Kick\Panels\panel-setup.svg" "Kick\Panels\panel-socials.svg"
  "YouTube\Banners\youtube-banner-2560x1440.svg" "YouTube\Graphics\youtube-avatar-800x800.svg" "YouTube\Graphics\youtube-watermark-150x150.svg"
  "OBS\Scenes\Lyzard-Streaming.json" "OBS\Profiles\Lyzard-RTX4060\basic.ini" "OBS\Profiles\Lyzard-RTX4060\streamEncoder.json" "OBS\Profiles\Lyzard-RTX4060\service.json" "OBS\Profiles\Lyzard-RTX4060\obs-multi-rtmp.json"
  "Tests\test-system.js"
) do (
  if exist "%%~F" (
    for %%G in ("_antigos\%%~F") do if not exist "%%~dpG" mkdir "%%~dpG"
    move /Y "%%~F" "_antigos\%%~F" >nul && echo   movido: %%~F
  )
)
for %%D in ("Branding\Icons" "Branding\Backgrounds" "Overlays\Common\assets" "Tests\Audit-Screenshots") do (
  if exist "%%~D" (
    for %%G in ("_antigos\%%~D") do if not exist "%%~dpG" mkdir "%%~dpG"
    move /Y "%%~D" "_antigos\%%~D" >nul && echo   movido: %%~D
  )
)
echo.
echo  Pronto. Confira a pasta _antigos e apague quando quiser.
pause
