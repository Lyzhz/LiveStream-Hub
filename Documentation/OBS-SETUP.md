# OBS Studio: configuração para Ryzen 5 5600G + RTX 4060 + 16 GB

## Configurar pelo painel (aba **Configurar OBS**)

Com o OBS aberto (WebSocket ligado) e fora do ar, abra o painel → **Configurar OBS**, escolha o que quer e clique em **Configurar agora**. O progresso aparece ao vivo. O `Configurar-OBS.bat` faz a mesma coisa pelo terminal, com as **mesmas escolhas** salvas no painel.

| Parte | O que dá para escolher |
|---|---|
| **Perfil e qualidade** | nome do perfil; tela do OBS (automática = resolução do monitor, ou 720p/1080p/1440p/4K); resolução da transmissão; 30 ou 60 fps; encoder (automático pela placa de vídeo: NVIDIA NVENC, AMD, Intel Quick Sync ou x264); bitrate; gravação (MKV com remux, MP4 híbrido ou MP4; qualidade para edição/alta/leve; pasta); replay buffer (30 s a 5 min, Ctrl+Alt+C) |
| **Cenas** | quais criar (4 gameplays com webcam em cada canto, *Gameplay • Sem Webcam*, Just Chatting, Be Right Back, Intervalo, Starting Soon, Encerramento, Offline); webcam (sim/não e qual aparelho); de onde vem o jogo: **jogo no próprio PC** (Captura de jogo) e/ou **console/outro PC pela placa de captura** (e qual placa); chat na tela de gameplay (oculto, visível ou sem) |
| **Áudio** | filtros do microfone (supressão de ruído, gate, compressor, limitador) com ajuste normal, voz baixa ou ambiente barulhento; ouvir os alertas no fone |
| **Extras** | transição Lyzard (escamas) como padrão; atalhos Ctrl+Alt+1…0; cena em que o OBS termina |

- Dá para rodar **só uma parte** (desmarque as outras no topo da aba).
- **Detectar webcam e placa de novo** lista os aparelhos de vídeo do PC (Elgato, AVerMedia, "USB Video"… são marcados como placa; Logitech, Razer Kiyo… como webcam).
- Com **jogo no PC + placa** marcados, a placa fica por baixo e a captura de jogo por cima: ela some sozinha quando não há jogo aberto no PC.
- O encoder automático usa a placa de vídeo do Windows: RTX 40/50 e RX 7000 gravam em AV1; as outras em HEVC; sem placa reconhecida, x264.
- **O que vai acontecer** mostra, em frases, tudo o que será feito antes de rodar.

**Segurança:** antes de mexer, faz **backup** de `%APPDATA%\obs-studio\basic` em `OBS\Backups\<data>`. Perfis, coleções e cenas que você já tem não são apagados (desmarcar uma cena não apaga a que já existe). O perfil novo copia `service.json` e `obs-multi-rtmp.json` do perfil atual, então as chaves de transmissão continuam só no OBS.

**Voltar atrás:** na aba, **Backups do OBS** lista os backups. Feche o OBS e clique em **Restaurar** (o estado atual também é guardado antes, então a restauração pode ser desfeita). Ou, sem restaurar: **Perfil** e **Coleção de cenas** no menu do OBS → escolha os antigos.

Os valores abaixo são os padrões (pensados para Ryzen 5 5600G + RTX 4060).

## Vídeo

| Item | Valor | Por quê |
|---|---|---|
| Resolução base | 2560×1440 | Igual ao seu monitor; overlays nítidos |
| Saída (Twitch) | 1920×1080 | Limite prático da Twitch (6 Mbps) |
| FPS | 60 | Jogos de ação; a 4060 aguenta |
| Filtro de redução | Lanczos | Mais nitidez de 1440p → 1080p |

> **Monitor LG 29WK600 (2560×1080, ultrawide):** um jogo em 2560×1080 (21:9) é encaixado no canvas 16:9 com faixas pretas em cima e embaixo. Para jogar em 21:9 sem faixas, rode o jogo em 1920×1080 ou 2560×1440 em janela sem bordas. A captura usa "Ajustar à tela" (bounds) e mantém a proporção.

## Saída (modo Avançado)

**Twitch (saída principal):** H.264 NVENC, **CBR 6000 kbps**, keyframe **2 s**, preset **P5** + Two-Pass (quarter res), perfil High, 2 B-frames, Psycho Visual Tuning ligado. 6000 kbps é o teto recomendado pela Twitch para H.264.

O *Enhanced Broadcasting* da Twitch fica **desligado** neste perfil. Ele codifica várias resoluções extras na GPU, o que somado ao AV1 1440p do YouTube sobrecarregaria o único chip NVENC da 4060. Se você transmitir só na Twitch, pode ativá-lo em Configurações → Transmissão.

**YouTube e Kick (plugin Multiple RTMP)**: rode `Ajustar-Multistream.bat` com o OBS **fechado**:

| Destino | Encoder | Resolução | Bitrate | Base |
|---|---|---|---|---|
| YouTube | AV1 NVENC P5 | 2560×1440 60 | CBR 18 Mbps | YouTube: 6–24 Mbps para 1440p60 AV1 |
| Kick | H.264 NVENC P5, perfil main | 1920×1080 60 | CBR 6 Mbps | Kick: CBR 1–8 Mbps, keyframe 2 s |

**Upload necessário com os três juntos:** ~31 Mbps (6 + 18 + 6 + áudio). Meça seu upload; se ficar abaixo de ~40 Mbps estáveis, baixe o YouTube para 1920×1080 a 10–12 Mbps.

**Gravação local:** AV1 NVENC CQP 23 em **MKV** (não corrompe se o PC travar) com **remux automático para MP4** ao parar. Pasta: `Vídeos\Lyzard`.

**Carga da GPU:** a 4060 tem um único NVENC. Twitch + Kick + YouTube AV1 1440p + gravação são quatro codificações simultâneas. Se o painel (OBS → Desempenho) mostrar **"Perdidos (encoder)" acima de 0,5%**, nesta ordem: (1) pare a gravação local e use o VOD; (2) YouTube em 1080p; (3) presets P4.

## Clipes (replay buffer)
O script liga o replay buffer no perfil Lyzard: o OBS guarda sempre os **últimos 60 segundos**. Para salvar, use **Ctrl+Alt+C** no OBS, o botão **Salvar clipe** no topo do painel ou **Painel → OBS → Clipes**. Os arquivos vão para `Vídeos\Lyzard` com o nome `Clipe <data>.mkv`. Com a opção ligada no painel, o buffer começa sozinho quando a live entra no ar.

O replay buffer usa o encoder de gravação (AV1). Se estiver gravando ao mesmo tempo, os dois compartilham o mesmo encoder. Se a página **OBS → Desempenho** mostrar frames perdidos no encoder durante a live com multistream, desligue o início automático.

## Transição "Lyzard • Escamas"
O script define a transição stinger `Branding/Transitions/lyzard-stinger.webm` (1,1 s, vídeo com transparência e som curto) como padrão da coleção Lyzard. A troca de cena acontece aos 530 ms, com a tela 100% coberta. Para voltar ao Fade, escolha outra transição no painel de transições do OBS. Para refazer o vídeo: `python build/render_stinger.py` (exige Python + Playwright + ffmpeg).

## Áudio: o que o script já deixa pronto

No **Mic/Aux**, nesta ordem:
1. **Supressão de ruído**: RNNoise (pega ventoinha e teclado sem robotizar a voz).
2. **Noise gate**: abre em −38 dB, fecha em −45 dB.
3. **Compressor**: 4:1, limiar −20 dB, ataque 6 ms, liberação 60 ms, ganho +2 dB.
4. **Limitador**: −2 dB (nunca estoura).

Os alertas tocam no stream **e** no seu fone (monitorar e enviar).

> Na sua coleção antiga o **Áudio do desktop estava mutado**. Na coleção Lyzard ele começa ativo; confira o volume.

### Calibrar com a sua voz (5 minutos, uma vez)

1. Fale no volume normal de live olhando o mixer: os picos devem ficar entre **−12 e −6 dB** (amarelo). Ajuste o ganho no Windows/placa, não no OBS.
2. **Noise gate**: fique em silêncio e veja o nível do ruído de fundo. Coloque o *fechar* uns 3 dB acima dele e o *abrir* uns 7 dB acima. Se cortar o início das palavras, baixe o *abrir*.
3. **Compressor**: se a voz alta ainda estoura, baixe o limiar para −24 dB; se ficar "achatada", suba para −16 dB.
4. **Sincronia**: grave 10 s batendo palmas na frente da câmera. Se o som vier antes da imagem, em Propriedades avançadas de áudio aumente o *Deslocamento de sincronização* do mic em passos de 20 ms até casar (webcams USB costumam pedir 100–200 ms).

## Cenas, fontes e organização

| Cena | Atalho | Conteúdo |
|---|---|---|
| Gameplay • Cam Sup. Esquerda | Ctrl+Alt+1 | Jogo, webcam, camada Lyzard, alertas (lado oposto), chat oculto |
| Gameplay • Cam Sup. Direita | Ctrl+Alt+2 | idem |
| Gameplay • Cam Inf. Esquerda | Ctrl+Alt+3 | idem |
| Gameplay • Cam Inf. Direita | Ctrl+Alt+4 | idem |
| Just Chatting | Ctrl+Alt+5 | Webcam grande + chat |
| Be Right Back | Ctrl+Alt+6 | Tempo de pausa + chat |
| Intervalo | Ctrl+Alt+7 | "A seguir" + chat |
| Starting Soon | Ctrl+Alt+8 | Contagem regressiva (reinicia ao entrar na cena) |
| Encerramento | Ctrl+Alt+9 | Agradecimento + agenda |
| Offline | Ctrl+Alt+0 | Tela de fora do ar |
| [Lyzard] Webcam | (não é para ir ao ar) | Câmera + moldura + máscara; reutilizada nas outras |

- **Fontes compartilhadas, sem duplicação:** uma única "Captura de Jogo" e uma única "[Lyzard] Webcam", reaproveitadas em todas as cenas.
- **Alertas sem som duplicado:** três fontes (esq./dir./centro) com "Desligar quando não visível"; só a da cena no ar toca.
- **Transição:** Esmaecer, 300 ms.
- **Atalhos extras sugeridos** (Configurações → Atalhos): *Mutar/desmutar Mic/Aux*, *Iniciar/parar transmissão*.
