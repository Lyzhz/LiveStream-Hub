# Artes das plataformas

Todas em PNG, prontas para subir, separadas por plataforma e no tamanho oficial de cada uma.

| Arquivo | Onde subir | Tamanho / regra oficial |
|---|---|---|
| `Twitch/Banners/twitch-banner-1200x480.png` | Painel do criador → Configurações → Canal → Banner do perfil | 1200×480 recomendado (o avatar cobre o canto inferior esquerdo, por isso o conteúdo fica à direita) |
| `Twitch/Offline/twitch-offline-1920x1080.png` | Configurações → Canal → Faixa do player de vídeo | 1920×1080 |
| `Twitch/Profile/twitch-avatar-800x800.png` | Foto do perfil | mín. 256×256 |
| `Twitch/Panels/painel-*-320x100.png` | Página "Sobre" → Editar painéis | 320 px de largura (versões @2x de 640 px também incluídas) |
| `YouTube/Banners/youtube-banner-2560x1440.png` | YouTube Studio → Personalização → Imagem do banner | 2560×1440; todo o conteúdo na área segura central de 1546×423 |
| `YouTube/Graphics/youtube-avatar-800x800.png` | Foto do perfil | 800×800 |
| `YouTube/Graphics/youtube-watermark-150x150.png` | Personalização → Marca d'água do vídeo | 150×150, PNG transparente |
| `YouTube/Graphics/thumbnail-template-1280x720.png` | Modelo de miniatura (veja abaixo) | 1280×720 |
| `YouTube/Graphics/youtube-aguardando-live-1920x1080.png` | Miniatura de lives agendadas | 1280×720 ou maior, 16:9 |
| `Kick/Banners/kick-banner-1920x1080.png` | Configurações → Perfil → Banner | mín. 1280×700, até 4 MB |
| `Kick/Offline/kick-offline-1920x1080.png` | Configurações → Canal → Banner offline | 16:9 |
| `Kick/Profile/kick-avatar-800x800.png` | Foto do perfil | mín. 128×128 |
| `Kick/Panels/painel-*-320x100.png` | Sobre → Painéis | 320 px de largura |

## Regenerar com outro usuário, agenda ou título
Com o servidor ligado, abra no navegador, por exemplo:
- `http://localhost:3333/Branding/Generator/?a=twitch-banner&handle=lyzardh&sched=Ter%20•%20Qui%20—%2021h`
- Miniatura: `?a=thumbnail&title=Zerando%20o%20Templo%20do%20Tempo`
- Painéis: `?a=panel-sobre-mim`, `panel-redes-sociais`, `panel-regras`, `panel-setup`, `panel-agenda`, `panel-apoie`, `panel-comandos`, `panel-discord`, `panel-donate`, `panel-doacoes`, `panel-about-me`

Para salvar: no Chrome, F12 → Ctrl+Shift+P → "Capture full size screenshot".
