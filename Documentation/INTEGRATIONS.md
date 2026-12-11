# Integrações: Twitch, YouTube, Kick e LivePix

Tudo usa **APIs oficiais**. Credenciais ficam em `Server/.env` (Client ID/Secret) e os tokens de acesso ficam criptografados em `Server/data/tokens.enc`. Nada disso vai para os overlays ou para o navegador.

O painel (**Conexões**) tem o passo a passo com botões de copiar. O **Assistente** (botão no rodapé do menu) grava Client ID e Secret direto no `Server/.env`, com cópia em `Server/data/env-backups`; o painel nunca mostra segredos já salvos. Resumo:

## Twitch: alertas, chat e "Jogando agora"

1. Em https://dev.twitch.tv/console/apps, registre um app (cliente **Confidencial**).
2. URL de redirecionamento OAuth: `http://localhost:3333/auth/twitch/callback`
3. Preencha `TWITCH_CLIENT_ID` e `TWITCH_CLIENT_SECRET` em `Server/.env` e reinicie o servidor.
4. No painel, clique em **Conectar Twitch**.

**Como funciona:** token de usuário (OAuth Authorization Code) com renovação automática e validação a cada hora (exigência da Twitch). Os eventos chegam pelo **EventSub via WebSocket**, sem precisar de endereço público.

| Evento | Assinatura EventSub | Permissão |
|---|---|---|
| Follow | `channel.follow` v2 | `moderator:read:followers` |
| Sub / Resub / Gift | `channel.subscribe`, `channel.subscription.message`, `channel.subscription.gift` | `channel:read:subscriptions` |
| Bits | `channel.cheer` | `bits:read` |
| Raid | `channel.raid` | nenhuma |
| Chat + moderação | `channel.chat.message`, `.message_delete`, `.clear`, `.clear_user_messages` | `user:read:chat` |
| Jogo / live | `channel.update` v2, `stream.online`, `stream.offline` + Helix `/streams` a cada 90 s | nenhuma |

Reconexão: segue o `session_reconnect` da Twitch sem perder eventos. Em queda de rede, reconecta com espera progressiva e reassina tudo. Entregas repetidas são descartadas pelo `message_id`.

## YouTube: chat, Super Chat, Super Sticker, membros e novos inscritos

1. No Google Cloud Console, crie um projeto e ative a **YouTube Data API v3**.
2. **Tela de consentimento OAuth**: tipo Externo; adicione seu e-mail como usuário de teste. Depois clique em **Publicar app**. Enquanto o app fica em "Teste", o Google expira o acesso a cada 7 dias e você teria que reconectar toda semana.
3. **Credenciais → ID do cliente OAuth → App para computador**. O servidor usa o retorno `http://127.0.0.1:3333/auth/youtube/callback`.
4. Preencha `YOUTUBE_CLIENT_ID` e `YOUTUBE_CLIENT_SECRET` e clique em **Conectar YouTube**. O aviso de "app não verificado" é esperado, porque o app é seu.

**Como funciona:** a cada 60 s o servidor procura uma live ativa (`liveBroadcasts.list`). Quando encontra, abre o **`liveChatMessages.streamList`** (conexão contínua, 5 unidades de cota por conexão). Se o streaming não estiver disponível, passa a consultar `liveChatMessages.list` respeitando o `pollingIntervalMillis` e um mínimo de 10 s, para proteger a cota de 10.000 unidades/dia. O painel mostra a cota estimada.

Eventos: `superChatEvent`, `superStickerEvent`, `newSponsorEvent` (novo membro), `memberMilestoneChatEvent`, `membershipGiftingEvent`. Mensagens apagadas (`tombstone`) e banimentos (`userBannedEvent`) somem do overlay. As mensagens antigas que a API devolve na primeira resposta **não** viram alerta.

> **Limitação oficial: novo inscrito.** O YouTube não oferece evento em tempo real de inscrição. A alternativa legítima usada aqui é `subscriptions.list(myRecentSubscribers=true)`, consultada a cada 60 s durante a live. Ela só mostra quem tem **inscrições públicas** e pode atrasar até 1 minuto.
>
> **Limitação: categoria do jogo.** A API do YouTube não informa o jogo da live. O "Jogando agora" vem da Twitch (prioridade) ou da Kick.

## Kick: chat, follow, subs, gifts e Kicks

1. Em https://kick.com/settings/developer, crie um app.
2. Redirect URL: `http://localhost:3333/auth/kick/callback`. Escopos mínimos: ler informações do usuário, ler informações do canal, inscrever-se em eventos.
3. Preencha `KICK_CLIENT_ID` e `KICK_CLIENT_SECRET` no `Server/.env`, reinicie e clique em **Conectar Kick**.
4. Instale o túnel uma vez: `winget install --id Cloudflare.cloudflared` (o `Iniciar-Lyzard-Streaming.bat` oferece instalar se faltar).
5. Ao iniciar, o Lyzard abre o túnel sozinho e mostra no painel (Conexões → Kick) o endereço do webhook. No app da Kick, ative **Webhooks**, cole esse endereço e clique em **Já colei** no painel. O servidor assina os eventos sozinho.

**Como funciona:** OAuth 2.1 com PKCE. A Kick **só entrega eventos por webhook HTTPS público**: não existe conexão de socket oficial para chat ou alertas. Cada webhook é verificado pela assinatura RSA-SHA256 (`Kick-Event-Signature`) com a chave pública oficial; timestamps com mais de 10 minutos e entregas repetidas são rejeitados.

Eventos: `chat.message.sent`, `channel.followed`, `channel.subscription.new`, `.renewal`, `.gifts`, `kicks.gifted`, `livestream.status.updated`, `livestream.metadata.updated` (categoria → "Jogando agora"), `moderation.banned`.

### Endereço público com Cloudflare Tunnel (grátis)

**Túnel rápido (padrão, sem conta e sem domínio):** com `TUNNEL=auto` e `PUBLIC_BASE_URL` vazio, o servidor roda `cloudflared tunnel --url http://127.0.0.1:3333`, lê o endereço `*.trycloudflare.com` e o usa enquanto estiver aberto. Se o cloudflared cair, ele reabre sozinho.

O endereço **muda toda vez que o servidor reinicia**. Quando muda, o painel avisa: copie o novo endereço, cole em Webhooks no app da Kick e clique em **Já colei**. Se a Kick entregar um evento no endereço novo, o painel confirma sozinho.

**Endereço fixo (opcional, exige domínio no Cloudflare):** crie um túnel nomeado (`cloudflared tunnel login`, `create`, `route dns`, `run`) e coloque `PUBLIC_BASE_URL=https://lyzard.seudominio.com.br` no `.env`. Com `PUBLIC_BASE_URL` preenchido o túnel rápido não é aberto. Para desligar o túnel de vez: `TUNNEL=off`.

**Segurança do túnel:** requisições que chegam pelo túnel só alcançam `/webhooks/kick`. O painel, a API e os overlays respondem 404 para quem vem de fora.

## "Jogando agora"

Prioridade: **Twitch → Kick**. Aparece só quando há live, atualiza quando você troca a categoria e some quando a live termina. Se uma consulta falhar, mantém o último estado conhecido (cache em `Server/data/now-playing-cache.json`, válido por 15 min) e o painel avisa. Novas plataformas entram chamando `nowPlaying.update('<plataforma>', { live, category })`.

## LivePix: doações

1. Em https://livepix.gg, abra **Configurações da conta → Aplicações** e crie um aplicativo com as permissões de **mensagens** e **webhooks**.
2. Coloque Client ID e Client Secret em `LIVEPIX_CLIENT_ID` e `LIVEPIX_CLIENT_SECRET` (pelo Assistente ou no `Server/.env`) e reinicie.
3. Com o túnel ativo, o Lyzard registra sozinho um webhook em `{endereço público}/webhooks/livepix/{código secreto}`. O LivePix envia só o ID da doação; o servidor busca valor, nome e mensagem na API oficial antes de mostrar o alerta.
4. Sem túnel, o servidor consulta as doações novas a cada 20 segundos. Doações feitas antes de o servidor ligar não viram alerta.

Alerta: **Alertas → LivePix** (`{user}`, `{amount}` em reais, `{message}`). Mensagens marcadas pelo LivePix como impróprias não são exibidas. Doações a partir do valor de **Apoios épicos** (padrão R$ 50) usam o alerta dourado.

