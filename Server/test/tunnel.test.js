'use strict';
const path = require('path');
const fs = require('fs');
const { isolate, until } = require('./helpers');
const dir = isolate({ TUNNEL: 'quick', CLOUDFLARED_PATH: path.join(__dirname, 'fixtures', 'fake-cloudflared.js') });
const test = require('node:test');
const assert = require('node:assert/strict');

test('túnel rápido: lê o endereço do cloudflared, expõe só o webhook e guarda a confirmação', async () => {
  const { server } = require('../src/index');
  const config = require('../src/config');
  const tunnel = require('../src/tunnel');
  await new Promise((r) => (server.listening ? r() : server.on('listening', r)));
  const base = `http://127.0.0.1:${server.address().port}`;

  await until(() => tunnel.status().state === 'up');
  assert.equal(config.publicBaseUrl, 'https://verde-lagarto-teste.trycloudflare.com');
  const st = await (await fetch(`${base}/api/status`)).json();
  assert.equal(st.tunnel.webhookUrl, 'https://verde-lagarto-teste.trycloudflare.com/webhooks/kick');
  assert.equal(st.tunnel.kickConfirmed, false);
  assert.equal(st.server.publicBaseUrl, 'https://verde-lagarto-teste.trycloudflare.com');

  // Pelo túnel (cabeçalhos do Cloudflare) só /webhooks/* responde
  assert.equal((await fetch(`${base}/api/status`, { headers: { 'cf-connecting-ip': '1.1.1.1' } })).status, 404);

  assert.equal((await fetch(`${base}/api/tunnel/confirm`, { method: 'POST' })).status, 403, 'exige cabeçalho do painel');
  assert.equal((await fetch(`${base}/api/tunnel/confirm`, { method: 'POST', headers: { 'X-Lyzard': '1', Origin: base } })).status, 200);
  assert.equal(tunnel.status().kickConfirmed, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'data', 'tunnel.json'), 'utf8')).confirmedUrl, 'https://verde-lagarto-teste.trycloudflare.com');

  tunnel.fail(Object.assign(new Error('spawn cloudflared ENOENT'), { code: 'ENOENT' }));
  assert.match(tunnel.status().lastError, /winget install --id Cloudflare\.cloudflared/);

  tunnel.stop(); server.close(); setTimeout(() => process.exit(0), 100);
});
