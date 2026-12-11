'use strict';
/** LivePix: token client credentials (com fallback de escopo), consulta periódica, webhook com segredo e busca na API. */
const http = require('http');
const { isolate, collector, until, wait } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

const fake = { tokenForms: [], messages: [], hooks: [], rejectScope: true };
const api = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/oauth2/token') {
    const f = Object.fromEntries(new URLSearchParams(body)); fake.tokenForms.push(f);
    if (f.client_secret !== 'lp-secret') return json({ error: 'invalid_client' }, 401);
    if (f.scope && fake.rejectScope) return json({ error: 'invalid_scope', error_description: 'requested scope is invalid' }, 400);
    return json({ access_token: 'lp-at', expires_in: 3600, token_type: 'bearer' });
  }
  if (req.headers.authorization !== 'Bearer lp-at') return json({ error: 'unauthorized' }, 401);
  if (req.url.startsWith('/v2/messages/')) { const m = fake.messages.find((x) => x.id === decodeURIComponent(req.url.split('/').pop())); return m ? json({ data: m }) : json({ message: 'not found' }, 404); }
  if (req.url.startsWith('/v2/messages')) return json({ data: fake.messages.slice().reverse().slice(0, 20) });
  if (req.url === '/v2/webhooks' && req.method === 'GET') return json({ data: fake.hooks });
  if (req.url === '/v2/webhooks' && req.method === 'POST') { const b = JSON.parse(body); const h = { id: 'wh' + (fake.hooks.length + 1), url: b.url }; fake.hooks.push(h); return json({ data: { id: h.id } }, 201); }
  if (req.url.startsWith('/v2/webhooks/') && req.method === 'DELETE') { fake.hooks = fake.hooks.filter((h) => h.id !== req.url.split('/').pop()); return json({}, 200); }
  json({}, 404);
});

test('LivePix: alertas por consulta e por webhook', async (t) => {
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${api.address().port}`;
  isolate({ LIVEPIX_CLIENT_ID: 'lp-id', LIVEPIX_CLIENT_SECRET: 'lp-secret', LIVEPIX_OAUTH_BASE: base, LIVEPIX_API_BASE: base, LIVEPIX_POLL_SEC: '3600', PUBLIC_BASE_URL: 'https://teste.trycloudflare.com' });
  fake.messages.push({ id: 'old1', username: 'Antigo', message: 'msg velha', amount: 500, currency: 'BRL', flagged: false });
  const { server } = require('../src/index');
  const bus = require('../src/bus');
  const lp = require('../src/providers/livepix');
  const config = require('../src/config');
  t.after(() => { server.close(); api.close(); setTimeout(() => process.exit(0), 50); });
  const col = collector(bus);

  // 1ª consulta só marca as mensagens que já existiam (nada de alerta atrasado)
  await until(() => lp.baselineDone);
  assert.equal(col.of('alert').length, 0);
  assert.ok(fake.tokenForms.some((f) => f.scope) && fake.tokenForms.some((f) => !f.scope), 'tentou com escopo e caiu para sem escopo');

  // nova doação pela consulta
  fake.messages.push({ id: 'm2', username: 'Iguana', message: 'Bora!', amount: 1050, currency: 'BRL', flagged: false });
  await lp.poll();
  const a = col.of('alert').find((x) => x.id === 'm2');
  assert.ok(a, 'alerta da consulta');
  assert.equal(a.type, 'livepix'); assert.equal(a.platform, 'livepix'); assert.equal(a.vars.user, 'Iguana');
  assert.match(a.vars.amount, /R\$\s?10,50/); assert.equal(a.vars.message, 'Bora!');

  // webhook: registra no túnel e entrega pelo ID (buscando na API)
  await lp.syncWebhook();
  assert.equal(fake.hooks.length, 1); assert.match(fake.hooks[0].url, new RegExp(`^https://teste\\.trycloudflare\\.com/webhooks/livepix/${lp.secret}$`));
  const port = server.address().port;
  const post = (secret, payload) => fetch(`http://127.0.0.1:${port}/webhooks/livepix/${secret}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '1.2.3.4' }, body: JSON.stringify(payload) });
  assert.equal((await post('errado', { event: 'new', resource: { id: 'x', type: 'message' } })).status, 404, 'segredo errado');
  fake.messages.push({ id: 'm3', username: 'Teiu', message: 'conteúdo bloqueado', amount: 20000, currency: 'BRL', flagged: true });
  assert.equal((await post(lp.secret, { userId: 'u', clientId: 'c', event: 'new', resource: { id: 'm3', reference: 'r', type: 'message' } })).status, 200);
  const b = await until(() => col.of('alert').find((x) => x.id === 'm3'));
  assert.equal(b.vars.message, '', 'mensagem sinalizada não aparece'); assert.equal(b.epic, true, 'R$ 200 é épico');
  // ID inexistente não gera alerta; mesmo ID não repete
  await post(lp.secret, { event: 'new', resource: { id: 'falso', type: 'message' } });
  await post(lp.secret, { event: 'new', resource: { id: 'm3', type: 'message' } });
  await wait(300);
  assert.equal(col.of('alert').filter((x) => x.id === 'm3').length, 1);
  assert.ok(!col.of('alert').some((x) => x.id === 'falso'));

  // túnel mudou de endereço: troca o webhook e apaga o antigo
  config.publicBaseUrl = 'https://outro.trycloudflare.com';
  await lp.syncWebhook();
  assert.equal(fake.hooks.length, 1); assert.match(fake.hooks[0].url, /outro\.trycloudflare/);
  assert.equal((await (await fetch(`http://127.0.0.1:${port}/api/status`)).json()).livepix.webhook, true);
});
