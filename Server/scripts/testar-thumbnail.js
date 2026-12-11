'use strict';
/**
 * Teste das thumbnails automáticas (usado pelo Testar-Thumbnail.bat).
 *   node scripts/testar-thumbnail.js "Nome do jogo"
 * 1) busca imagens do jogo na IGDB (app da Twitch do .env) e na loja da Steam, mostrando o resultado de cada uma;
 * 2) baixa as imagens e cria uma thumbnail de teste na galeria (pelo servidor, se estiver ligado), com o seu layout
 *    padrão — ou uma de cada estilo, com --estilos;
 * 3) com o servidor e o OBS ligados, mostra qual fonte o painel acha que é o jogo (PC, placa de captura, webcam) e tira uma foto dela.
 */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
const config = require('../src/config');
const thumbs = require('../src/thumbauto');

const allStyles = process.argv.includes('--estilos');
const game = process.argv.slice(2).filter((a) => a !== '--estilos').join(' ').trim();
const TS = thumbs.TS;
const ok = (m) => console.log('   ✔ ' + m);
const no = (m) => console.log('   ✖ ' + m);
const info = (m) => console.log('     ' + m);
const base = `http://127.0.0.1:${config.port}`;
const why = (e) => (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(e.message + (e.cause?.code || '')) ? 'sem conexão (confira a internet ou o firewall)' : e.message);

async function server(pathname, opts = {}) {
  const r = await fetch(base + pathname, { ...opts, headers: { 'X-Lyzard': '1', 'Content-Type': 'application/json', ...(opts.headers || {}) }, signal: AbortSignal.timeout(opts.timeout || 60000) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`); return j;
}

(async () => {
  if (!game) { console.log('\n  Informe o nome do jogo. Ex.: node scripts/testar-thumbnail.js "Hollow Knight"\n'); process.exit(2); }
  console.log(`\n  Jogo: ${game}\n`);

  // 1) IGDB
  console.log(' 1) IGDB (arte oficial, usa o app da Twitch do .env)');
  let igdb = [];
  if (!config.twitch.clientId || !config.twitch.clientSecret) no('pulado: TWITCH_CLIENT_ID e/ou TWITCH_CLIENT_SECRET estão vazios no Server\\.env');
  else {
    try {
      igdb = await thumbs.igdbImages(game);
      if (igdb.length) { ok(`${igdb.length} imagens encontradas`); igdb.slice(0, 3).forEach((x) => info(x.url)); }
      else no('nenhuma imagem: o jogo não foi encontrado com esse nome (tente o nome em inglês, como aparece na Twitch)');
    } catch (e) { no('erro: ' + why(e)); }
  }

  // 2) Steam
  console.log('\n 2) Loja da Steam (sem chave)');
  let steam = [];
  try {
    steam = await thumbs.steamImages(game);
    if (steam.length) { ok(`${steam.length} imagens encontradas`); steam.slice(0, 3).forEach((x) => info(x.url)); }
    else no('nenhuma imagem: o jogo não está na Steam com esse nome');
  } catch (e) { no('erro: ' + why(e)); }

  const list = igdb.length ? igdb : steam;
  if (!list.length) {
    console.log('\n  Nenhuma imagem encontrada. Confira o nome do jogo e a conexão com a internet.\n');
    process.exit(1);
  }

  // Baixa
  console.log(`\n 3) Baixando imagens (${igdb.length ? 'IGDB' : 'Steam'})`);
  const files = await thumbs.downloadImages(list, 6);
  if (!files.length) { no('nenhuma imagem pôde ser baixada'); process.exit(1); }
  ok(`${files.length} imagens salvas em ${path.join(thumbs.IMG)}`);
  files.forEach((f) => info(f.file));

  // Cria a thumbnail de teste
  console.log('\n 4) Thumbnail de teste na galeria');
  let status = null;
  try { status = await server('/api/status', { timeout: 2500 }); } catch { /* servidor desligado */ }
  // Layout padrão da pessoa (o mesmo das thumbnails automáticas)
  let myLayout = TS.DEFAULT;
  try { myLayout = TS.clean(status ? (await server('/api/settings')).thumbs?.layout : require('../src/settings').get().thumbs?.layout); } catch { /* usa o padrão */ }
  const styleName = (id) => TS.STYLES.find((x) => x.id === id)?.name || id;
  const make = async (title, layout) => {
    const fields = { game, ep: '', title, sub: 'Thumbnail de teste', bg: files[0].file, candidates: files.map((f) => f.file), layout };
    return status ? server('/api/thumbs', { method: 'POST', body: JSON.stringify(fields) }) : thumbs.create(fields);
  };
  let project;
  if (allStyles) {
    for (const st of [...TS.STYLES].reverse()) project = await make(`Teste ${st.name}`, TS.clean({ ...myLayout, ...st.preset, style: st.id }));
    ok(`${TS.STYLES.length} thumbnails criadas, uma de cada estilo: ${TS.STYLES.map((x) => x.name).join(', ')}`);
  } else {
    project = await make('Teste de thumbnail', myLayout);
    ok(`criada com o seu layout padrão (estilo ${styleName(myLayout.style)})`);
  }
  info(status ? 'aparece na hora no painel' : 'o servidor está desligado: aparece quando você ligar o painel');

  // Foto do jogo pelo OBS
  console.log('\n 5) Fonte do jogo no OBS e foto');
  if (!status) no('pulado: o servidor do Lyzard está desligado');
  else if (!status.obs?.connected) no('pulado: o OBS não está conectado ao painel');
  else {
    // como o painel enxerga cada fonte de captura (jogo no PC, placa, webcam…)
    try {
      const d = await server('/api/thumbs/sources');
      if (!d.sources.length) no('nenhuma fonte de captura no OBS (captura de jogo, de janela, de tela ou dispositivo de vídeo)');
      for (const x of d.sources) {
        const mark = x.name === d.using ? '➜' : ' ';
        console.log(`   ${mark} ${x.name} — ${x.label}${x.device ? ` (${x.device})` : ''}`);
        if (x.why && x.why.length) console.log(`       ${x.why.join(' · ')}`);
      }
      if (d.using) ok(`fonte do jogo: “${d.using}”`); else no('nenhuma fonte do jogo com imagem agora: deixe a cena do jogo no ar no OBS');
    } catch (e) { no('não consegui listar as fontes: ' + e.message); }
    try {
      const shot = await server('/api/thumbs/capture', { method: 'POST' });
      ok(`foto tirada da fonte “${shot.source}” (nota ${shot.score} de 100${shot.crop ? ', com o recorte da cena' : ''})`);
      await server(`/api/thumbs/${project.id}`, { method: 'PUT', body: JSON.stringify({ candidates: [shot.file, ...files.map((f) => f.file)] }) });
      info('adicionada como opção de fundo na thumbnail de teste');
    } catch (e) { no(e.message); }
  }

  console.log(`\n  Pronto! Abra o painel → Thumbnails para ver, trocar o fundo, o estilo ou excluir ${allStyles ? 'as thumbnails' : 'a thumbnail'} de teste.`);
  if (status && process.platform === 'win32') require('child_process').spawn('cmd', ['/c', 'start', '', `${config.localBaseUrl}/dashboard#thumbs`], { detached: true, stdio: 'ignore' }).unref();
  console.log('');
})().catch((e) => { console.error('\n  Erro inesperado: ' + e.message + '\n'); process.exit(1); });
