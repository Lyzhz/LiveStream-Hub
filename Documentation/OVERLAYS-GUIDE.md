# Overlays: uso e personalização

Todos os overlays são páginas servidas pelo servidor local (`http://localhost:3333/overlay/<nome>`). Foram desenhados em 1920×1080 e escalam sem perder nitidez; as Browser Sources usam 2560×1440. A lista de endereços com botão de copiar fica no painel → **Browser Sources**.

## As 4 cenas de gameplay

Cada posição da webcam é uma **cena independente** no OBS. A camada Lyzard de cada uma coloca a assinatura e o "Jogando agora" no canto **oposto** à webcam, e os alertas logo abaixo. O jogo é o protagonista: nada mais fica fixo na tela.

### Mover ou redimensionar a webcam
A webcam é a cena **"[Lyzard] Webcam"** (câmera + moldura + recorte chanfrado). Dentro de qualquer cena, clique nela e arraste ou redimensione livremente: moldura e câmera andam juntas. Para trocar de câmera ou resolução, edite a fonte "Webcam" dentro da cena "[Lyzard] Webcam".

A aba da moldura pode ficar à esquerda, à direita ou sumir: nas propriedades da fonte "Lyzard • Moldura Webcam", troque o fim do endereço para `?tab=right` ou `?tab=none`.

## Alertas
- Textos, sons, duração e liga/desliga por evento: painel → **Alertas** (prévia ao vivo ao lado).
- Os alertas entram em fila e nunca se sobrepõem. A mensagem do usuário (resub, Super Chat, bits) aparece em destaque, com no máximo 2 linhas.
- **Sons próprios:** coloque `.wav`, `.mp3` ou `.ogg` em `Overlays/Common/audio` e escolha no painel. Os sons incluídos são originais (sintetizados), sem direitos autorais.

### Apoios épicos
Apoios grandes ganham a versão épica: card dourado maior, escamas subindo por trás do texto, som próprio (`epic.wav`) e mais tempo na tela. Os limites ficam em **Painel → Alertas → Apoios épicos**: reinscrição ou marco de membro (meses), presentes, bits, raid (pessoas), Super Chat (valor na moeda do apoio) e Kicks. Follow, inscrição nova e novo membro sempre usam a versão normal.

## Mensagens rotativas
No rodapé das telas cheias (Começando, Volto já, Just Chatting, Intervalo, Encerramento e Offline), uma mensagem aparece de cada vez. Edite em **Painel → Cenas e textos → Mensagens rotativas**, uma por linha, no formato `Rótulo | texto`. Variáveis disponíveis: `{schedule}` `{game}` `{twitch}` `{youtube}` `{kick}` `{instagram}` `{discord}`. Uma mensagem com variável vazia é pulada (ex.: sem Discord cadastrado, a linha do Discord não aparece).

## Moldura da webcam: dia e noite
No modo automático, a moldura usa tons claros de dia e azulados com estrelas à noite, pelo relógio do PC (padrão: noite das 18h às 6h). Também dá para fixar "sempre dia" ou "sempre noite" em **Cenas e textos**.

## Chat
Configurável em painel → **Chat**: plataformas, quantidade de mensagens, transparência, tamanho, desaparecimento automático, comandos, palavras bloqueadas e bots. As plataformas são diferenciadas por uma barra fina colorida e um rótulo discreto. Emotes da Twitch aparecem como imagem (CDN oficial); os da Kick aparecem pelo nome.

Nas cenas de gameplay existe uma fonte "Lyzard • Chat" **oculta**: ative o olho no OBS se quiser chat durante o jogo.

## Jogando agora
Automático (Twitch, depois Kick). Posição, tamanho, estilo e texto: painel → **Jogando agora**. Ele some quando a live termina. A **Substituição manual** é opcional.

## Thumbnails por episódio
**Painel → Thumbnails** tem uma **galeria** com todas as thumbnails, salvas no servidor (`Server/data/thumbs`).

**Automáticas (fim da live)**
- Durante a live, o servidor tira uma foto a cada 3 minutos (ajustável) da **fonte do jogo** no OBS, sem webcam e sem overlays. A foto sai com o mesmo recorte que a fonte tem na cena.
- **Como ele acha o jogo** (jogo no próprio PC ou console por placa de captura):
  - olha as fontes de captura (de jogo, de janela, de tela, dispositivo de captura de vídeo, Blackmagic/AJA) que estão na cena no ar, inclusive dentro de cenas aninhadas e grupos, e quanto da tela cada uma ocupa;
  - separa placa de webcam pelo nome do aparelho (Elgato, AVerMedia, "USB Video"… × Logitech, Razer Kiyo, "Webcam", câmeras virtuais), pelo nome da fonte, pelos filtros (chroma key e remoção de fundo são de webcam) e pelo tamanho na tela;
  - descarta o que está sem imagem: captura de jogo que não pegou o jogo, placa sem sinal, tela preta. Também não usa janela de navegador, Discord ou do próprio OBS.
  - Em **Automático**, o painel mostra qual fonte está usando e, em **Como o painel decidiu**, o motivo para cada uma. Dá para fixar uma fonte; se ela ficar sem imagem, ele volta a escolher sozinho.
- Cada foto recebe uma nota de contraste, cor e detalhe. Telas pretas, estouradas, lisas (carregamento) e quase repetidas são descartadas, e as 8 melhores ficam guardadas.
- Quando a live acaba (se durou pelo menos 3 minutos), a thumbnail é criada com a melhor foto, o nome do jogo ("Jogando agora"), o número do episódio e o título da live, usando o **layout padrão** (veja *Estilo e layout*).
  - O episódio vem do título (`#7`, `ep. 7`, `parte 7`) ou é o próximo número daquele jogo na galeria.
  - O título vem sem o nome do jogo, os comandos (`!discord`) e as hashtags.
- Sem fotos (ou com **Só arte oficial do jogo**), o fundo vem da internet: arte e capturas oficiais do jogo pela **IGDB**, que usa o app da Twitch já configurado, ou pela **loja da Steam**.
- O painel avisa quando uma thumbnail automática fica pronta.

**Na galeria:**
- **Pastas por jogo** (padrão): uma pasta para cada jogo, pelo campo **Jogo** de cada thumbnail. "Elden Ring" e "elden ring" caem na mesma pasta; as sem jogo ficam em **Sem jogo**, no fim. Dentro da pasta: **+ Nova neste jogo** (já com o próximo episódio) e **Baixar pasta (.zip)**. **Todas** mostra tudo junto.
- **Procurar** (ou tecla **/**): pelo jogo, uma palavra do título ou da linha extra, o episódio ("ep 7"), a data ("23/11") ou "automática"/"manual". Sem diferença de acento e maiúscula. **Esc** limpa.
- **Ordenar:** mais recentes, por episódio ou por nome.
- **Baixar tudo (.zip, com pastas)** gera um .zip com uma pasta por jogo, pronto para guardar no PC.
- Clique numa thumbnail para abrir no editor. Tudo o que você muda é salvo sozinho. Os botões de cada card baixam o JPG ou excluem.
- A galeria guarda até 600 thumbnails; o topo mostra quanto espaço as imagens ocupam.

**Versões para teste A/B** (card *Versões para teste A/B*, ao lado do editor):
- **Criar versões** faz mais 1 ou 2 cópias da thumbnail aberta (no máximo 3, como o "Testar e comparar" do YouTube). Cada uma muda o que estiver marcado: o estilo, o fundo (usa as outras imagens da thumbnail) e/ou a cor de destaque. A original vira a versão **A**.
- As versões ficam juntas numa **subpasta** dentro da pasta do jogo (ex.: *Hollow Knight › EP. 7 · Caçando o Radiante*), com **Baixar versões (.zip)**. No .zip de tudo elas vão para *Hollow Knight/EP 7 - versões/*, com a letra no fim do nome do arquivo.
- Clique numa versão para editar. Depois do teste, **★ Escolher esta como final** marca a que ganhou. **Tirar das versões** separa uma delas.

**Layout padrão por jogo:** em *Estilo e layout*, **Padrão de <jogo>** guarda o visual da thumbnail aberta para aquele jogo. Ele vale para as automáticas desse jogo e para **+ Nova neste jogo**; os outros jogos continuam com o layout das automáticas. Os padrões aparecem como chips 🎮 (**Usar** aplica, **×** volta ao geral), e a pasta do jogo mostra o estilo dele.

**Espaço e limpeza:** thumbnails mais velhas que o prazo escolhido (padrão: 6 meses; dá para desligar) ficam só com o fundo escolhido: as outras fotos e artes que sobraram como opção são apagadas. Imagens que não pertencem a nenhuma thumbnail há mais de um dia também. A limpeza roda sozinha uma vez por dia (nunca durante a live); **Ver quanto libera** mostra o tamanho antes e **Limpar agora** pede confirmação. As thumbnails em si nunca são apagadas.

**No editor:**
- **Imagem de fundo** mostra as opções daquela thumbnail (fotos do jogo, internet, enviadas). Dá para acrescentar com **Foto do jogo agora**, **Buscar na internet** ou **Enviar imagem…**. A aba **Biblioteca do jogo** junta todas as imagens das outras thumbnails do mesmo jogo (e as fotos da live em andamento, se for o mesmo jogo).
- **Sua foto/arte** (PNG com fundo transparente) aparece do lado oposto ao texto. **Usar nas automáticas** coloca essa foto em todas as próximas.
- **Baixar JPG** gera 1280×720 abaixo de 2 MB, como o YouTube exige.

**Estilo e layout** (vale para a thumbnail aberta):
- **8 estilos**, cada um com prévia usando a thumbnail aberta:

  | Estilo | Visual |
  |---|---|
  | Clássico | Texto ao lado, faixa de cor e textura na borda |
  | Faixa | Título numa faixa inclinada de cor |
  | Impacto | Letras enormes com contorno, estilo YouTube |
  | Cinema | Barras pretas e título elegante |
  | Dividido | Painel de cor de um lado, imagem do outro |
  | Moldura | Borda com cantos e título numa caixa |
  | Neon | Contorno aceso sobre fundo escuro |
  | Minimal | Só o texto, sem enfeites |

  Trocar de estilo aplica as posições e efeitos sugeridos por ele; **Restaurar o padrão do estilo** volta a eles depois de mexer.
- **Posição do texto:** grade 3×3 (em cima, no meio ou embaixo × esquerda, centro ou direita).
- **Logo:** em um dos quatro cantos ou **Sem logo**; completo (símbolo + nome) ou só o símbolo.
- **Elementos:** selo do episódio, nome do jogo, faixa de cor na borda, letras maiúsculas e **Textura** (a do tema, escamas, outras texturas ou nenhuma).
- **Texto e cor:** fonte (a do tema ou outra da lista), tamanho, cor de destaque (a do tema, cores prontas ou qualquer cor) e cor do texto.
- **Fundo:** enquadramento, escurecer, desfocar, saturação e vinheta.
  - **Automático** (padrão): tira bordas pretas (jogo 4:3 numa captura 16:9, letterbox), acha a parte da imagem com mais detalhe e cor e a coloca no espaço livre do estilo — longe do texto, do painel do Dividido, das barras do Cinema e da sua foto —, com até 35% de zoom se precisar. Se a imagem for em pé ou panorâmica demais, ou se o assunto não couber no espaço livre, mostra a imagem inteira sobre uma versão desfocada dela.
  - **Preencher tudo** sempre ocupa a tela (pode cortar). **Imagem inteira** sempre mostra a imagem toda.
  - No editor, **arraste a imagem** para enquadrar à mão, use a **roda do mouse** para zoom e **duplo clique** (ou **Voltar ao automático**) para desfazer. O ajuste é de cada thumbnail e volta ao automático quando você troca o fundo.
- **Meus layouts:** dê um nome e clique em **Salvar layout** para reutilizar em outras thumbnails (**Usar**). **★** ou **Usar nas automáticas** define o layout das próximas thumbnails automáticas.

**Criar automática agora** faz uma na hora: melhor imagem disponível, foto do jogo agora ou arte da internet.

As imagens da internet são material oficial de divulgação dos jogos. As fotos da sua gameplay são sempre a opção mais segura para usar no YouTube.

## Sons, GIFs e vídeos próprios nos alertas
Em **Alertas**, abra um tipo de alerta: **Enviar som…** aceita MP3, WAV e OGG (até 5 MB) e **Enviar GIF, imagem ou vídeo…** aceita GIF, PNG, WebP, JPG, WebM e MP4 (até 25 MB). A mídia aparece no selo (no lugar do símbolo) ou grande, acima do alerta. Os arquivos ficam em `Server/data/media` e são conferidos pelo conteúdo, não só pela extensão.

## Alterar as artes
- **Cores, fontes, textura, nome e logo:** painel → **Aparência** (veja o README). O tema vale para todos os overlays sem editar arquivos.
- **Textos das telas** (Starting Soon, BRB etc.), **redes** e **agenda:** painel → **Cenas e textos**. Mudam ao vivo, sem recarregar o OBS.
- **Símbolo, escamas e silhueta:** `Branding/` (SVG). Para regenerá-los com outras cores, use `build/brand.py` (Python).
- Depois de editar CSS/JS, clique em **Recarregar todas as Browser Sources** no painel → OBS.
