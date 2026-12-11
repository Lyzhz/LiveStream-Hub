# Lyzard Streaming 2.0

Ecossistema completo da live **Lyzard**: identidade visual de escamas, overlays para o OBS, alertas reais de Twitch/YouTube/Kick/LivePix, chat unificado, "Jogando agora" automático e painel de controle no navegador. Temas, marca e textos são trocáveis pelo painel, então o mesmo sistema serve para qualquer canal.

## Começo rápido (5 minutos)

1. Abra o Lyzard de um destes jeitos:
   - **`Lyzard-Setup.exe`** (instalador): instala em `%LOCALAPPDATA%\Programs\Lyzard Streaming` sem pedir administrador, já com o Node.js embutido, cria atalhos e pergunta se deve abrir junto com o Windows.
   - **`Lyzard.exe`** na pasta principal: abre o servidor sem janela preta e fica no ícone perto do relógio. Usa o Node.js de `runtime\` ou o instalado no PC (versão 20 ou superior).
   - **`Iniciar-Lyzard-Streaming.bat`**: o jeito antigo, com a janela do servidor aberta.
2. O painel abre em `http://localhost:3333/dashboard`. Na primeira vez, o **Assistente** pede nome do canal, logo, tema e as chaves de cada plataforma (gravadas no `Server/.env`, com cópia de segurança).
3. Com o OBS aberto, vá ao painel → **Configurar OBS**, escolha cenas, qualidade, webcam e de onde vem o jogo (PC ou placa de captura) e clique em **Configurar agora** (ou dê dois cliques em **`Configurar-OBS.bat`**, que usa as mesmas escolhas). Ele faz backup do seu OBS e cria o perfil e a coleção de cenas **Lyzard**. Nada existente é apagado.
4. No painel, abra **Conexões** e clique em **Conectar** em cada plataforma.
5. Na página **Início**, use o **Teste rápido** para ver um alerta no OBS.

> O servidor precisa estar rodando durante a live (ícone na bandeja ou janela do .bat). Se ele parar, os overlays mantêm o que já estava na tela e se reconectam sozinhos quando ele volta.

## Ícone na bandeja (Lyzard.exe)

| Ação | Resultado |
|---|---|
| Clique no ícone | Abre o painel |
| Botão direito → Reiniciar servidor | Encerra com calma e sobe de novo (o botão **Reiniciar servidor** do painel faz o mesmo) |
| Botão direito → Iniciar com o Windows | Liga/desliga a abertura automática (sem abrir o painel) |
| Botão direito → Criar atalho na área de trabalho | Cria o atalho `Lyzard Streaming` |
| Botão direito → Abrir registros | Pasta `Server/logs` (`console.log` guarda a saída do servidor) |
| Botão direito → Sair | Encerra o servidor e o túnel |

Se o servidor cair, o app religa sozinho; depois de 3 quedas em 2 minutos ele para e avisa. O `Lyzard.exe` e o instalador não têm assinatura digital, então o Windows SmartScreen pode mostrar "O Windows protegeu o computador" na primeira vez: **Mais informações → Executar assim mesmo**. Para desinstalar: **Configurações → Aplicativos instalados → Lyzard Streaming**. O código-fonte do app e do instalador está em `Launcher/` (Go, só biblioteca padrão; `Launcher/build.sh` gera os dois .exe).

## Aparência: tema, marca e perfis por jogo

Tudo em **painel → Aparência**, aplicado ao vivo em todos os overlays, no painel e nas thumbnails:

- **Temas prontos:** Lyzard, Neon, Minimal, Retrô, Pastel e Carmesim. Cada um define 5 cores, fonte dos títulos, fonte dos textos e textura (escamas, hexágonos, pontos, linhas ou liso). Tudo pode ser ajustado depois.
- **Marca:** nome do canal, frase curta e logo (PNG/WebP/JPG ou SVG simples, até 2 MB). Sem logo, aparece o símbolo padrão nas cores do tema.
- **Textos:** pacote **neutro** (sem o tema "toca do lagarto") ou o pacote Lyzard original.
- **Perfis por jogo:** quando o "Jogando agora" bate com o nome do perfil, valem as cores, o rótulo do "Jogando agora", o rótulo de episódio das thumbnails e mensagens extras no letreiro.

## O que tem em cada pasta

| Pasta | Conteúdo |
|---|---|
| `Server/` | Servidor local (Node.js): integrações, painel, alertas, chat, OBS |
| `Launcher/` | Código do `Lyzard.exe` (bandeja) e do `Lyzard-Setup.exe` |
| `runtime/` | Node.js embutido (só na versão instalada pelo `Lyzard-Setup.exe`) |
| `Overlays/` | Telas do OBS (Browser Sources): 4 gameplays, moldura da webcam, alertas, chat, Starting Soon, BRB, Just Chatting, Intervalo, Encerramento, Offline |
| `Branding/` | Símbolo, texturas de escamas, silhueta do lagarto e o gerador de artes |
| `Twitch/`, `YouTube/`, `Kick/` | Artes prontas em PNG, separadas por plataforma |
| `OBS/Backups/` | Backups automáticos feitos antes de qualquer alteração no OBS |
| `Documentation/` | Estes guias |

## Guias

- [INTEGRATIONS.md](INTEGRATIONS.md): conectar Twitch, YouTube e Kick, com as limitações oficiais de cada uma
- [OBS-SETUP.md](OBS-SETUP.md): vídeo, saída, áudio (calibração do microfone), cenas, atalhos e desempenho
- [OVERLAYS-GUIDE.md](OVERLAYS-GUIDE.md): usar as 4 cenas de gameplay, mover a webcam, alertas, chat, "Jogando agora" e trocar artes/sons
- [PLATFORM-ASSETS.md](PLATFORM-ASSETS.md): onde subir cada arte e as dimensões usadas
- [SEGURANCA.md](SEGURANCA.md): chaves, tokens e o que fazer com o OneDrive
- [TESTES.md](TESTES.md): testes automatizados, modo de demonstração e checklist antes da live

## Transições (painel → Transições)

A transição é a combinação de três escolhas, todas com prévia ao vivo:

- **Animação** (como se move): 78 opções em 22 famílias. A **TV antiga** tem 4: liga e desliga, chiado, imagem rolando e linhas entrelaçadas. As outras 21 têm 3 ou 4 variações de direção, forma e movimento cada: Varredura, Diagonal, Vai e volta, Portas, Íris, Círculo, Losango, Colmeia, Estrela, Seta, Persianas, Escada, Blocos, Xadrez, Radar, Espiral, Onda, Turbilhão, Chuva, Três camadas e Glitch.
- **Estilo** (do que é feita), 10 opções: **Escamas** (textura do tema), **Sólido** (formas lisas com borda na cor de destaque), **Pixels** (blocos retrô), **Neon** (colmeia com contorno aceso), **Cristal** (losangos facetados), **Bolhas** (esferas brilhantes), **Tijolos** (parede de blocos), **Low poly** (triângulos facetados), **Tinta** (mancha com borda orgânica) e **Papel** (recortes em camadas com sombra). Qualquer animação funciona em qualquer estilo.
- **Personalização**: cores do tema ou quatro cores próprias (principal, destaque, fundo, ícone e texto); ícone no meio (logo do canal, uma imagem enviada nesta página, nenhum ou 9 ícones prontos) com tamanho ajustável; texto no meio (liga/desliga; vazio = nome do canal); duração de 0,6 a 3 s (a troca de cena acompanha, na metade); som de whoosh liga/desliga.

Na grade, passar o mouse anima a miniatura e clicar mostra a transição grande. A prévia grande pode usar **cenas de exemplo** ou **as suas cenas do OBS** (fotos tiradas na hora; escolha a cena "de" e "para" e use o botão de atualizar para tirar fotos novas).

**Onde usar no OBS**
- **Todas as cenas:** vira a transição padrão do OBS ("Lyzard • Escamas").
- **Só nas cenas escolhidas:** marque as cenas e dê um nome. Ela vira a transição própria dessas cenas ("Lyzard • *nome*") e tem prioridade sobre a padrão. A lista mostra o que cada cena usa, e **Remover** faz a cena voltar a usar a padrão.
- Criar uma transição nova faz o OBS trocar de coleção por ~3 s, então não pode ser feito durante a live nem a gravação. **Atualizar** uma que já existe (mesmo nome) só troca o vídeo e funciona até ao vivo.

**Combinações salvas** guardam animação, estilo, cores, ícone, texto e duração com um nome. Clique numa para carregá-la. Instalar em cenas escolhidas salva a combinação automaticamente.

**Refazer quando o tema mudar** (ligado por padrão): ao trocar o tema ou a marca na página Aparência, as transições instaladas são gravadas de novo com as cores novas e atualizadas no OBS. A gravação acontece no navegador, então o painel precisa estar aberto. Durante a live, espera a live acabar.

- **Baixar .webm** salva o arquivo para usar em outro lugar (OBS → transição Stinger, ponto de transição mostrado na página).
- Os vídeos ficam em `Branding/Transitions/personalizadas/`.

## Atalhos (arquivos .bat na pasta principal)

| Arquivo | Para quê |
|---|---|
| `Lyzard.exe` | Liga o servidor sem janela e fica no ícone perto do relógio |
| `Iniciar-Lyzard-Streaming.bat` | Liga o servidor numa janela e abre o painel |
| `Configurar-OBS.bat` | Cria/atualiza perfil e cenas Lyzard no OBS (com backup), com as escolhas da aba Configurar OBS do painel |
| `Ajustar-Multistream.bat` | Ajusta os encoders de YouTube e Kick no plugin Multiple RTMP (feche o OBS antes) |
| `Testar-Thumbnail.bat` | Pede o nome de um jogo, busca imagens na IGDB e na Steam (mostrando o resultado de cada uma), baixa e cria uma thumbnail de teste na galeria com o seu layout padrão (ou uma de cada estilo, para comparar). Com o OBS conectado, mostra qual fonte é o jogo (PC, placa de captura ou webcam, com o motivo) e tira uma foto dela |
| `Testar-Sistema.bat` | Roda os 55 testes automatizados |
| `Limpar-Arquivos-Antigos.bat` | Move os arquivos da versão anterior para `_antigos` (reversível) |
