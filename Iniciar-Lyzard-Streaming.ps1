# Atalho PowerShell: apenas chama o .bat (mesmo comportamento).
Start-Process -FilePath (Join-Path $PSScriptRoot 'Iniciar-Lyzard-Streaming.bat') -WorkingDirectory $PSScriptRoot
