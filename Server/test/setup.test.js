'use strict';
const fs = require('fs');
const path = require('path');
const { isolate } = require('./helpers');
const dir = isolate();
const test = require('node:test');
const assert = require('node:assert/strict');

test('assistente: grava só chaves permitidas no .env e nunca devolve valores', async () => {
  fs.writeFileSync(path.join(dir, '.env'), '# comentário meu\nPORT=3333\nTWITCH_CLIENT_ID=antigo123\nOUTRA=valor\n');
  const { server } = require('../src/index');
  await new Promise((r) => (server.listening ? r() : server.on('listening', r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const H = { 'Content-Type': 'application/json', 'X-Lyzard': '1' };
  const post = (p, b, h = H) => fetch(base + p, { method: 'POST', headers: h, body: JSON.stringify(b) });

  assert.equal((await post('/api/setup/env', { values: { TWITCH_CLIENT_ID: 'x' } }, { 'Content-Type': 'application/json' })).status, 403, 'exige cabeçalho do painel');
  assert.equal((await post('/api/setup/env', { values: { PATH: 'C:/' } })).status, 400, 'chave fora da lista');
  assert.equal((await post('/api/setup/env', { values: { TWITCH_CLIENT_SECRET: 'a\nLYZARD_SECRET_KEY=hack' } })).status, 400, 'quebra de linha');
  assert.equal((await post('/api/setup/env', { values: { OBS_WS_URL: 'http://evil' } })).status, 400, 'URL do OBS inválida');

  const r = await (await post('/api/setup/env', { values: { TWITCH_CLIENT_ID: 'novo456', TWITCH_CLIENT_SECRET: 'segredo-super', YOUTUBE_CLIENT_ID: '', LIVEPIX_CLIENT_ID: 'lp1' } })).json();
  assert.deepEqual(r.saved.sort(), ['LIVEPIX_CLIENT_ID', 'TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET']);
  const env = fs.readFileSync(path.join(dir, '.env'), 'utf8');
  assert.match(env, /^# comentário meu$/m); assert.match(env, /^OUTRA=valor$/m);
  assert.match(env, /^TWITCH_CLIENT_ID=novo456$/m); assert.match(env, /^TWITCH_CLIENT_SECRET=segredo-super$/m); assert.match(env, /^LIVEPIX_CLIENT_ID=lp1$/m);
  assert.equal((env.match(/^TWITCH_CLIENT_ID=/gm) || []).length, 1, 'substitui em vez de duplicar');
  assert.ok(fs.readdirSync(path.join(dir, 'data', 'env-backups')).length >= 1, 'cópia de segurança');

  const st = await (await fetch(base + '/api/setup/env')).json();
  assert.equal(st.keys.TWITCH_CLIENT_SECRET.set, true);
  assert.equal(JSON.stringify(st).includes('segredo-super'), false, 'segredo nunca volta ao navegador');
  assert.equal(JSON.stringify(st).includes('novo456'), false, 'ID aparece só abreviado');
  server.close(); setTimeout(() => process.exit(0), 50);
});
