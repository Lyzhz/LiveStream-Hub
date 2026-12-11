# Segurança

## Faça agora: troque as chaves expostas
A versão anterior deste projeto tinha **as chaves de transmissão do YouTube e da Kick escritas dentro de `Server/sync-multi-rtmp.js`** (e de novo em `OBS/Profiles/.../obs-multi-rtmp.json`), **a chave da Twitch numa cópia do `service.json`** e a senha do OBS WebSocket dentro de três arquivos `.js`, tudo numa pasta sincronizada com o OneDrive. Esses arquivos foram substituídos e as chaves não aparecem mais no código. Mesmo assim, elas podem estar no histórico de versões do OneDrive:

1. **Twitch → Painel do criador → Configurações → Transmissão → Chave primária → Redefinir.** Se o OBS está conectado à sua conta Twitch, ele pega a chave nova sozinho.
2. **YouTube Studio → Transmitir ao vivo → Chave de transmissão → Redefinir.**
3. **Kick → Configurações → Stream Key → Regenerar.**
4. Atualize as chaves novas **só no OBS** (dock *Multiple output* do plugin).
5. Opcional: troque a senha do OBS WebSocket (OBS → Ferramentas → Configurações do Servidor WebSocket → Gerar senha) e atualize `OBS_WS_PASSWORD` no `Server/.env`.

## Como as credenciais ficam guardadas agora
- **Client ID/Secret e senha do OBS:** somente em `Server/.env`. Nenhum arquivo `.js` contém segredos.
- **Tokens OAuth** (Twitch, YouTube, Kick): `Server/data/tokens.enc`, criptografados com AES-256-GCM. A chave fica em `LYZARD_SECRET_KEY` no `.env` e é gerada automaticamente.
- **Overlays e painel** nunca recebem tokens.
- **Renovação automática** dos tokens. "Desconectar" no painel **revoga** o token na plataforma e o apaga do PC.
- **Logs** (`Server/logs`) mascaram tokens, segredos e senhas.
- **Chaves de transmissão** ficam apenas no OBS; os scripts não leem nem exibem essas chaves.

## Rede
- O servidor escuta apenas em `127.0.0.1`: ninguém da sua rede ou da internet acessa o painel.
- Alterações pela API exigem origem local e um cabeçalho próprio, o que bloqueia sites maliciosos abertos no seu navegador.
- Pelo túnel público (Kick), só `/webhooks/kick` responde, e cada webhook tem a assinatura RSA validada.

## OneDrive
`Server/.env` e `Server/data/` contêm segredos. O ideal é tirar a pasta do projeto do OneDrive (por exemplo, `C:\Lyzard-Streaming`), ou pelo menos marcar `Server\data` com "Liberar espaço" e não compartilhar a pasta.
