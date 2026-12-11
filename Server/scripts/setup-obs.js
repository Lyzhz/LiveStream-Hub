'use strict';
/**
 * Configura o OBS Studio para o Lyzard (Windows) — versão de linha de comando do painel → "Configurar OBS".
 * Usa as escolhas salvas no painel (resolução, encoder, cenas, webcam, placa de captura, áudio…); sem escolhas, usa o padrão.
 * Faz backup antes e não apaga nada do que você já tem.
 * Uso: com o OBS aberto e o WebSocket ativo →  Configurar-OBS.bat   (ou npm run setup-obs; --yes pula a pergunta)
 */
const readline = require('readline');
const { OBSWebSocket } = require('obs-websocket-js');
const config = require('../src/config');
const settings = require('../src/settings');
const setup = require('../src/obssetup');

const obs = new OBSWebSocket();
const call = async (req, data) => (await obs.call(req, data)) || {};

function ask(q) {
  if (process.argv.includes('--yes')) return Promise.resolve('s');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((r) => rl.question(q, (a) => { rl.close(); r(a.trim().toLowerCase()); }));
}

(async () => {
  console.log('\n🦎 Configuração do OBS — Lyzard Streaming');
  try { await obs.connect(config.obs.url, config.obs.password || undefined); }
  catch (e) {
    console.error(`\n✖ Não consegui conectar ao OBS em ${config.obs.url}: ${e.message}\n  Abra o OBS, ative Ferramentas → Configurações do Servidor WebSocket e confira a senha no painel (Conexões → OBS).`);
    process.exit(1);
  }
  const opts = setup.clean(settings.get().obsSetup || {});
  const info = await setup.detect(call);
  if (info.busy) { console.error('\n✖ Pare a transmissão/gravação antes de configurar.'); process.exit(1); }
  console.log(`\nOBS ${info.obsVersion || '?'} · placa de vídeo: ${info.gpu.name || 'não identificada'}`);
  console.log('As escolhas vêm do painel → Configurar OBS (lá dá para mudar cenas, resolução, encoder, webcam, placa…).');
  console.log('\nO que será feito:');
  for (const sec of setup.plan(opts, info)) { console.log(`  ${sec.sec}`); for (const it of sec.items) console.log(`   • ${it}`); }
  const ok = await ask('\nContinuar? (s/n) ');
  if (!['s', 'sim', 'y', 'yes'].includes(ok)) { console.log('Cancelado.'); process.exit(0); }

  const io = { step: (t) => console.log(`\n▶ ${t}`), log: (t) => console.log('   ' + t), warn: (t) => console.log('   ⚠ ' + t) };
  await setup.run(call, opts, io);
  console.log('\n✅ OBS configurado. Próximos passos:');
  if (opts.webcam) console.log('   • Confira a webcam na cena "[Lyzard] Webcam" (dispositivo/resolução).');
  if (opts.gameCard && !opts.cardDevice) console.log('   • Escolha o aparelho da placa nas propriedades da fonte "Placa de Captura".');
  console.log('   • Ajuste os filtros do microfone com a sua voz (Documentação/OBS-SETUP.md › Áudio).');
  console.log('   • Para transmitir no YouTube/Kick juntos: Ajustar-Multistream.bat (com o OBS fechado).');
  await obs.disconnect();
  process.exit(0);
})().catch((e) => { console.error('\n✖ Erro:', e.message); process.exit(1); });
