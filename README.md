# Lyzard Streaming

Ecossistema local para lives: configura o OBS (perfil, cenas, áudio, transição e atalhos), traz overlays prontos, alertas e chat unificado de Twitch, YouTube e Kick, "Jogando agora" automático, thumbnails e um painel de controle no navegador. Roda na sua máquina, sem conta e sem mensalidade; temas, marca e textos são trocáveis pelo painel.

## Começo rápido

1. Instale pelo `Lyzard-Setup.exe` da página de Releases (quando publicado) ou rode `Iniciar-Lyzard-Streaming.bat` com Node.js 20+ instalado.
2. O painel abre em `http://localhost:3333/dashboard`. Na primeira vez, o Assistente pede nome do canal, logo, tema e as conexões de cada plataforma.
3. Com o OBS aberto, vá em **Configurar OBS**, escolha cenas e qualidade e clique em **Configurar agora**. Antes de mexer, ele faz backup do seu OBS; nada do que você já tem é apagado.
4. Em **Conexões**, conecte Twitch, YouTube e Kick. Na página **Início**, use o teste rápido para ver um alerta no OBS.

O servidor precisa ficar rodando durante a live (ícone na bandeja ou janela do `.bat`).

## Segurança

- Chaves de transmissão e tokens **nunca** entram no repositório: ficam no `.env`/armazenamento local criptografado.
- Os backups automáticos do OBS são gravados fora da pasta do projeto, na pasta de dados do usuário, e **não incluem** os arquivos de chave (`service.json`, `obs-multi-rtmp.json`). Ao restaurar, as chaves já presentes no OBS são mantidas.
- O servidor escuta só em `127.0.0.1`. Detalhes em [Documentation/SEGURANCA.md](Documentation/SEGURANCA.md).

## Documentação

Guias completos em [Documentation/](Documentation/README.md): integrações, configuração do OBS, overlays, artes das plataformas, segurança e testes.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `Server/` | Servidor local (Node.js): integrações, painel, alertas, chat e OBS |
| `Launcher/` | Código do app de bandeja e do instalador (Go) |
| `Overlays/` | Telas do OBS como Browser Sources |
| `Branding/`, `Twitch/`, `YouTube/`, `Kick/` | Artes e identidade visual |
| `Documentation/` | Guias de uso e segurança |

## Testes

```sh
cd Server
npm test
```
