'use strict';
/** Kick: webhooks com assinatura RSA (como a Kick envia), replay, duplicata, eventos e PKCE. */
const http = require('http');
const crypto = require('crypto');
const { isolate, collector, until, wait } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = publicKey.export({ type: 'spki', format: 'pem' });
const fake = { tokenForms: [], subsPosted: null };
const api = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/public-key') return json({ data: { public_key: pem }, message: 'OK' });
  if (req.url === '/oauth/token') { fake.tokenForms.push(Object.fromEntries(new URLSearchParams(body))); return json({ access_token: 'k-at', refresh_token: 'k-rt', expires_in: 7200, scope: 'user:read channel:read events:subscribe' }); }
  if (req.url.startsWith('/users')) return json({ data: [{ user_id: 77, name: 'Lyzard' }] });
  if (req.url.startsWith('/channels')) return json({ data: [{ broadcaster_user_id: 77, slug: 'lyzardh', category: { name: 'Elden Ring' }, stream: { is_live: true } }] });
  if (req.url === '/events/subscriptions' && req.method === 'GET') return json({ data: [{ event: 'chat.message.sent' }] });
  if (req.url === '/events/subscriptions' && req.method === 'POST') { fake.subsPosted = JSON.parse(body); return json({ data: [] }); }
  json({}, 404);
});

test('Kick webhooks + OAuth PKCE', async (t) => {
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${api.address().port}`;
  isolate({ KICK_CLIENT_ID: 'kid', KICK_CLIENT_SECRET: 'ksec', KICK_ID_BASE: base, KICK_API_BASE: base, KICK_PUBLIC_KEY_URL: `${base}/public-key`, PUBLIC_BASE_URL: 'https://lyzard.exemplo.com' });
  const express = require('express');
  const bus = require('../src/bus');
  const nowPlaying = require('../src/nowplaying');
  const oauth = require('../src/oauth');
  const kick = require('../src/providers/kick');
  const { router } = require('../src/http/routes');
  const app = express(); app.use(require('../src/http/security').guard); app.use(router());
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const url = `http://127.0.0.1:${server.address().port}/webhooks/kick`;
  const c = collector(bus);

  const deliver = async (type, payload, { id = crypto.randomUUID(), ts = new Date().toISOString(), tamper = false, sign = true } = {}) => {
    const body = JSON.stringify(payload);
    const sig = crypto.createSign('RSA-SHA256').update(`${id}.${ts}.${body}`).sign(privateKey, 'base64');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Kick-Event-Message-Id': id, 'Kick-Event-Message-Timestamp': ts, 'Kick-Event-Type': type, 'Kick-Event-Version': '1', 'Kick-Event-Signature': sign ? sig : 'AAAA', 'cf-connecting-ip': '1.2.3.4' }, body: tamper ? body.replace('Fiel', 'Hacker') : body });
    return res.status;
  };

  await t.test('OAuth 2.1: PKCE S256 no authorize e code_verifier na troca', async () => {
    const { state, challenge, verifier } = oauth.begin('kick');
    const u = new URL(kick.authUrl(state, challenge));
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(crypto.createHash('sha256').update(verifier).digest('base64url'), u.searchParams.get('code_challenge'));
    await kick.handleCallback('kcode', verifier);
    assert.equal(fake.tokenForms[0].code_verifier, verifier);
    await until(() => fake.subsPosted);
    assert.ok(!fake.subsPosted.events.some((e) => e.name === 'chat.message.sent'), 'não duplica assinatura existente');
    assert.ok(fake.subsPosted.events.some((e) => e.name === 'channel.followed'));
    await until(() => nowPlaying.current().game === 'Elden Ring');
  });

  await t.test('assinatura válida é aceita (mesmo vindo pelo túnel)', async () => {
    assert.equal(await deliver('channel.followed', { follower: { username: 'Fiel' } }), 200);
    await until(() => c.of('alert').some((a) => a.vars.user === 'Fiel' && a.platform === 'kick'));
  });
  await t.test('corpo adulterado, assinatura falsa, timestamp velho → rejeitados', async () => {
    assert.equal(await deliver('channel.followed', { follower: { username: 'Fiel' } }, { tamper: true }), 401);
    assert.equal(await deliver('channel.followed', { follower: { username: 'X' } }, { sign: false }), 401);
    assert.equal(await deliver('channel.followed', { follower: { username: 'X' } }, { ts: new Date(Date.now() - 3600e3).toISOString() }), 400);
  });
  await t.test('reentrega com o mesmo ID não duplica', async () => {
    c.clear(); await deliver('channel.followed', { follower: { username: 'Uma' } }, { id: 'same' }); await deliver('channel.followed', { follower: { username: 'Uma' } }, { id: 'same' });
    await wait(150); assert.equal(c.of('alert').length, 1);
  });
  await t.test('eventos: sub, renovação, gifts, kicks, chat com emote, ban, metadata', async () => {
    c.clear();
    await deliver('channel.subscription.new', { subscriber: { username: 'Novo' }, duration: 1 });
    await deliver('channel.subscription.renewal', { subscriber: { username: 'Velho' }, duration: 3 });
    await deliver('channel.subscription.gifts', { gifter: { is_anonymous: true, username: null }, giftees: [{}, {}, {}] });
    await deliver('kicks.gifted', { sender: { username: 'Rico' }, gift: { amount: 100, message: 'gg' } });
    await deliver('chat.message.sent', { message_id: 'k1', sender: { user_id: 9, username: 'chatter', identity: { username_color: '#00FF00', badges: [{ type: 'subscriber' }] } }, content: 'oi [emote:37226:KEKW]' });
    await deliver('moderation.banned', { banned_user: { user_id: 9 } });
    await deliver('livestream.metadata.updated', { metadata: { category: { name: 'Hades II' } } });
    const a = await until(() => (c.of('alert').length >= 4 ? c.of('alert') : null));
    assert.deepEqual(a.map((x) => `${x.type}:${x.vars.user}`), ['sub:Novo', 'resub:Velho', 'giftsub:Anônimo', 'kicks:Rico']);
    assert.equal(a[2].vars.count, '3'); assert.equal(a[3].vars.amount, '100 Kicks');
    const m = await until(() => c.of('chat')[0]);
    assert.deepEqual(m.fragments.map((f) => f.type), ['text', 'emote']); assert.deepEqual(m.badges, ['subscriber']);
    await until(() => c.of('chat-clear-user').some((x) => x.userId === '9'));
    await until(() => nowPlaying.platforms.kick.category === 'Hades II');
  });
  await t.test('túnel público só alcança /webhooks', async () => {
    const r = await fetch(url.replace('/webhooks/kick', '/api/status'), { headers: { 'cf-connecting-ip': '1.2.3.4' } });
    assert.equal(r.status, 404);
  });
  clearInterval(kick.pollTimer); server.close(); api.close();
});
