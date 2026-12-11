'use strict';
const { isolate } = require('./helpers');
isolate();
const test = require('node:test');
const assert = require('node:assert/strict');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c90000000049454e44ae426082', 'hex');
function wav() { const b = Buffer.alloc(44 + 100); b.write('RIFF', 0); b.writeUInt32LE(136, 4); b.write('WAVE', 8); b.write('fmt ', 12); return b; }

test('logo e mídias: tipo real conferido, SVG perigoso recusado, CSP ao servir', async () => {
  const { server } = require('../src/index');
  await new Promise((r) => (server.listening ? r() : server.on('listening', r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const up = (p, body, h = {}) => fetch(base + p, { method: 'POST', headers: { 'X-Lyzard': '1', 'Content-Type': 'application/octet-stream', ...h }, body });

  assert.equal((await up('/api/brand/logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).status, 400);
  assert.equal((await up('/api/brand/logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil/x.png"/></svg>'))).status, 400);
  assert.equal((await up('/api/brand/logo', Buffer.from('não é imagem nenhuma'))).status, 400);
  const ok = await (await up('/api/brand/logo', PNG)).json();
  assert.equal(ok.logo, 'logo.png'); assert.ok(ok.logoVersion > 0);
  const g = await fetch(`${base}/brand/logo.png`);
  assert.equal(g.status, 200); assert.equal(g.headers.get('content-type'), 'image/png'); assert.match(g.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal((await fetch(`${base}/brand/..%2F..%2F.env`)).status, 404);

  const svgOk = await up('/api/brand/logo', Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#0f0"/></svg>'));
  assert.equal(svgOk.status, 200); assert.equal((await svgOk.json()).logo, 'logo.svg');

  // som: precisa ser áudio de verdade, mesmo com extensão .mp3
  assert.equal((await up('/api/media?kind=sound', PNG, { 'X-Filename': 'falso.mp3' })).status, 400);
  const s = await (await up('/api/media?kind=sound', wav(), { 'X-Filename': encodeURIComponent('Meu Som Épico!.wav') })).json();
  assert.match(s.file, /^custom\/meu-som-epico-[0-9a-f]{6}\.wav$/);
  assert.ok((await (await fetch(base + '/api/sounds')).json()).includes(s.file));
  assert.equal((await fetch(`${base}/media/sounds/${s.file.slice(7)}`)).status, 200);
  const v = await (await up('/api/media?kind=visual', PNG, { 'X-Filename': 'gato.png' })).json();
  assert.match(v.file, /^gato-[0-9a-f]{6}\.png$/);
  // configuração só aceita nomes de mídia válidos
  const S = await (await fetch(base + '/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Lyzard': '1' }, body: JSON.stringify({ alerts: { types: { follow: { media: '../../segredo.png', sound: s.file } } } }) })).json();
  assert.equal(S.alerts.types.follow.media, ''); assert.equal(S.alerts.types.follow.sound, s.file);
  server.close(); setTimeout(() => process.exit(0), 50);
});
