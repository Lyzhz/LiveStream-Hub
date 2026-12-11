# Testes

## Automatizados: `Testar-Sistema.bat` (ou `npm test` em `Server/`)
32 testes. As integrações rodam contra servidores falsos que imitam os protocolos oficiais, então não precisam das suas contas:

| Arquivo | O que prova |
|---|---|
| `twitch.integration` | OAuth; assinatura dos 13 eventos EventSub; follow/sub/gift/resub/bits/raid; descarte de entrega duplicada; chat com emote e moderação; "Jogando agora" online → troca de jogo → offline; renovação de token em 401; `session_reconnect` sem perder eventos; reconexão após queda com reassinatura |
| `kick.integration` | PKCE S256; webhooks com assinatura RSA real; rejeição de corpo adulterado, assinatura falsa e timestamp velho; anti-duplicata; todos os eventos; túnel só alcança `/webhooks` |
| `youtube.integration` | OAuth; detecção da live; streaming do chat ignorando o histórico; Super Chat, Sticker, membros e gifts; exclusão e banimento; novo inscrito; fallback para consulta periódica |
| `obs-setup` | Script de configuração contra um OBS simulado (obs-websocket v5 com senha): backup, perfil, encoder, 11 cenas, webcam reaproveitada, máscara, filtros do mic, monitoramento, atalhos, coleções antigas intactas |
| `security` | Bloqueio de CSRF, de origem externa no WebSocket e do painel via túnel |
| `unit` | Limites das configurações, filtros do chat, deduplicação, prioridade e cache do "Jogando agora", parser de streaming, mascaramento de segredos nos logs |

## Modo de demonstração
Painel → **Alertas** (botão *Testar* em cada evento), **Início** (teste rápido) ou **Chat** (mensagens de teste por plataforma). Os eventos de teste passam pelo mesmo caminho dos reais e aparecem marcados como **teste** no histórico.

## Checklist antes da primeira live
- [ ] Painel → Início: todos os passos verdes
- [ ] Cada cena (Ctrl+Alt+1…0): conferir a webcam e se nada cobre o HUD do jogo
- [ ] Testar um alerta em cada cena e ouvir no fone
- [ ] Mensagem de teste no chat (Just Chatting)
- [ ] Mudar a categoria na Twitch com a live ligada e ver o "Jogando agora" trocar (até 90 s, ou na hora via EventSub)
- [ ] OBS → painel → Desempenho: FPS 60, "Perdidos (encoder)" em 0%, CPU do OBS abaixo de 25%
- [ ] Desligar o Wi-Fi/cabo por 10 s e ver tudo reconectar (painel → Conexões)
