'use strict';
/** Ponto de entrada do servidor Lyzard. */
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const config = require('./config');
const log = require('./logger').createLogger('server');
const settings = require('./settings');
const bus = require('./bus');
const nowPlaying = require('./nowplaying');
const { guard, allowWs } = require('./http/security');
const { router, OVERLAYS } = require('./http/routes');
const twitch = require('./providers/twitch');
const youtube = require('./providers/youtube');
const kick = require('./providers/kick');
const obs = require('./providers/obs');
const livepix = require('./providers/livepix');
const tunnel = require('./tunnel');

const app = express();
app.disable('x-powered-by');
app.use(guard);
app.use(router());

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/ws') || !allowWs(req)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => bus.attach(ws, req));
});

bus.stateProvider = () => ({ nowPlaying: nowPlaying.current() });
nowPlaying.on('change', (cur) => bus.broadcast('now-playing', cur));
settings.on('change', (s) => bus.broadcast('settings', s));
bus.startHeartbeat();

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') log.error(`A porta ${config.port} já está em uso. Feche a outra instância do servidor Lyzard (ou mude PORT no .env).`);
  else log.error('Erro no servidor HTTP', err);
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  const base = config.localBaseUrl;
  log.info(`Lyzard Streaming 2.0 ouvindo em ${base}`);
  console.log(`\n  Painel de controle: ${base}/dashboard`);
  for (const name of Object.keys(OVERLAYS)) console.log(`  Overlay ${name.padEnd(14)} ${base}/overlay/${name}`);
  console.log('');
  twitch.start(); youtube.start(); kick.start(); obs.start();
  tunnel.on('ready', () => { kick.trySubscribe(); livepix.syncWebhook(); });
  livepix.start();
  require('./thumbauto').start();
  tunnel.start();
});

// code 75 = pedido de reinício: o Iniciar-Lyzard-Streaming.bat sobe o servidor de novo na mesma janela
const RESTART_CODE = 75;
function shutdown(code = 0) {
  if (typeof code !== 'number') code = 0;
  log.info(code === RESTART_CODE ? 'Reiniciando…' : 'Encerrando…');
  tunnel.stop(); twitch.stop(); youtube.stop(); livepix.stop(); require('./thumbauto').stop();
  server.close(() => process.exit(code)); setTimeout(() => process.exit(code), 1500).unref();
}
process.on('lyzard-restart', () => shutdown(RESTART_CODE));
// Aberto pelo Lyzard.exe (ícone na bandeja): quando o app fecha o canal stdin, o servidor encerra com calma (fecha túnel e conexões)
if (process.env.LYZARD_LAUNCHER === '1' && !process.stdin.isTTY) {
  process.stdin.on('end', () => shutdown(0)); process.stdin.on('error', () => shutdown(0)); process.stdin.resume();
}
process.on('exit', () => tunnel.stop());
process.on('SIGINT', () => shutdown(0)); process.on('SIGTERM', () => shutdown(0));
process.on('unhandledRejection', (err) => log.error('Promise rejeitada sem tratamento', err));
process.on('uncaughtException', (err) => log.error('Exceção não tratada', err));

module.exports = { app, server };
