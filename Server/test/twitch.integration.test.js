'use strict';
/** Twitch ponta a ponta contra servidores falsos que seguem o protocolo oficial (OAuth, Helix, EventSub WebSocket). */
const http = require('http');
const { WebSocketServer } = require('ws');
const { isolate, collector, until, wait } = require('./helpers');

const state = { subs: [], tokenCalls: [], helix401Once: false, stream: null, channel: { game_name: 'Hollow Knight', title: 'teste' }, sockets: [] };
const srv = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const url = new URL(req.url, 'http://x');
  const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (url.pathname === '/oauth2/token') { state.tokenCalls.push(new URLSearchParams(body).get('grant_type')); return json(200, { access_token: 'AT-' + state.tokenCalls.length, refresh_token: 'RT', expires_in: 14000 }); }
  if (url.pathname === '/oauth2/validate') return json(200, { user_id: '1001', login: 'lyzardh', scopes: ['moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'user:read:chat'], expires_in: 14000 });
  if (req.headers['client-id'] !== 'cid') return json(401, { message: 'client id' });
  if (state.helix401Once) { state.helix401Once = false; return json(401, { message: 'expired' }); }
  if (url.pathname === '/helix/eventsub/subscriptions') { state.subs.push(JSON.parse(body)); return json(202, { data: [] }); }
  if (url.pathname === '/helix/streams') return json(200, { data: state.stream ? [state.stream] : [] });
  if (url.pathname === '/helix/channels') return json(200, { data: [state.channel] });
  json(404, {});
});
const wss = new WebSocketServer({ noServer: true });
srv.on('upgrade', (req, sock, head) => wss.handleUpgrade(req, sock, head, (ws) => {
  ws.path = req.url; state.sockets.push(ws);
  ws.send(JSON.stringify({ metadata: { message_type: 'session_welcome' }, payload: { session: { id: 'sess-' + state.sockets.length, keepalive_timeout_seconds: 10 } } }));
}));

const test = require('node:test');
const assert = require('node:assert/strict');

test('Twitch EventSub + Helix', async (t) => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  isolate({ TWITCH_CLIENT_ID: 'cid', TWITCH_CLIENT_SECRET: 'sec', TWITCH_ID_BASE: base, TWITCH_API_BASE: `${base}/helix`, TWITCH_EVENTSUB_URL: `${base.replace('http', 'ws')}/ws` });
  const bus = require('../src/bus');
  const nowPlaying = require('../src/nowplaying');
  const twitch = require('../src/providers/twitch');
  const c = collector(bus);
  const send = (type, event, id = Math.random().toString(36)) => state.sockets.at(-1).send(JSON.stringify({ metadata: { message_type: 'notification', message_id: id }, payload: { subscription: { type }, event } }));

  await t.test('OAuth: troca de código, validação e início automático', async () => {
    await twitch.handleCallback('code123');
    assert.deepEqual(state.tokenCalls, ['authorization_code']);
    assert.equal(twitch.status().login, 'lyzardh');
    await until(() => twitch.state === 'connected');
  });

  await t.test('assina os 13 eventos oficiais com a sessão do welcome', async () => {
    await until(() => state.subs.length >= 13);
    const types = state.subs.map((s) => `${s.type}@${s.version}`).sort();
    assert.ok(types.includes('channel.follow@2') && types.includes('channel.update@2') && types.includes('channel.chat.message@1'));
    assert.ok(state.subs.every((s) => s.transport.method === 'websocket' && s.transport.session_id === 'sess-1'));
    assert.deepEqual(state.subs.find((s) => s.type === 'channel.raid').condition, { to_broadcaster_user_id: '1001' });
  });

  await t.test('alertas: follow, sub (gift ignorado), gift, resub, cheer, raid', async () => {
    send('channel.follow', { user_name: 'Fã1' });
    send('channel.subscribe', { user_name: 'Presenteado', tier: '1000', is_gift: true });
    send('channel.subscribe', { user_name: 'Sub1', tier: '2000', is_gift: false });
    send('channel.subscription.gift', { user_name: null, is_anonymous: true, total: 5, tier: '1000' });
    send('channel.subscription.message', { user_name: 'Veterano', cumulative_months: 12, tier: '1000', message: { text: 'um ano!' } });
    send('channel.cheer', { user_name: 'Bitzeiro', is_anonymous: false, bits: 500, message: 'Cheer100 vai lagarto' });
    send('channel.raid', { from_broadcaster_user_name: 'Amigo', viewers: 42 });
    const alerts = await until(() => (c.of('alert').length >= 6 ? c.of('alert') : null));
    assert.deepEqual(alerts.map((a) => `${a.type}:${a.vars.user}`), ['follow:Fã1', 'sub:Sub1', 'giftsub:Anônimo', 'resub:Veterano', 'cheer:Bitzeiro', 'raid:Amigo']);
    assert.equal(alerts[1].vars.tier, 'Tier 2'); assert.equal(alerts[3].vars.months, '12'); assert.equal(alerts[4].vars.message, 'vai lagarto'); assert.equal(alerts[5].vars.viewers, '42');
  });

  await t.test('entrega duplicada (mesmo message_id) é ignorada', async () => {
    c.clear(); send('channel.follow', { user_name: 'Dup' }, 'same'); send('channel.follow', { user_name: 'Dup' }, 'same');
    await wait(200); assert.equal(c.of('alert').length, 1);
  });

  await t.test('chat com emote, exclusão e limpeza por moderação', async () => {
    c.clear();
    send('channel.chat.message', { message_id: 'm1', chatter_user_id: '55', chatter_user_name: 'Viewer', color: '#FF0000', badges: [{ set_id: 'moderator' }], message: { text: 'oi Kappa', fragments: [{ type: 'text', text: 'oi ' }, { type: 'emote', text: 'Kappa', emote: { id: '25' } }] } });
    const m = (await until(() => c.of('chat')[0]));
    assert.equal(m.fragments[1].url, 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0');
    assert.deepEqual(m.badges, ['moderator']);
    send('channel.chat.message_delete', { message_id: 'm1', target_user_id: '55' });
    send('channel.chat.clear_user_messages', { target_user_id: '55' });
    await until(() => c.of('chat-delete').length && c.of('chat-clear-user').length);
  });

  await t.test('jogando agora: online → categoria via Helix; troca de jogo; offline oculta', async () => {
    state.stream = { game_name: 'The Legend of Zelda: Breath of the Wild', title: 'zerando' };
    send('stream.online', {});
    await until(() => nowPlaying.current().game === 'The Legend of Zelda: Breath of the Wild');
    send('channel.update', { category_name: 'Celeste', title: 'outro' });
    await until(() => nowPlaying.current().game === 'Celeste');
    send('stream.offline', {});
    await until(() => nowPlaying.current().visible === false);
  });

  await t.test('token expirado (401) → renova e repete a chamada', async () => {
    state.helix401Once = true; const before = state.tokenCalls.length;
    await twitch.pollStream();
    assert.equal(state.tokenCalls.length, before + 1); assert.equal(state.tokenCalls.at(-1), 'refresh_token');
  });

  await t.test('session_reconnect: migra sem reassinar', async () => {
    const subsBefore = state.subs.length; const old = state.sockets.at(-1);
    old.send(JSON.stringify({ metadata: { message_type: 'session_reconnect' }, payload: { session: { reconnect_url: `ws://127.0.0.1:${srv.address().port}/ws?reconnect=1` } } }));
    await until(() => state.sockets.length === 2 && twitch.state === 'connected' && old.readyState >= 2);
    assert.equal(state.subs.length, subsBefore);
    c.clear(); send('channel.follow', { user_name: 'PósReconnect' });
    await until(() => c.of('alert').some((a) => a.vars.user === 'PósReconnect'));
  });

  await t.test('queda de conexão: reconecta sozinho e reassina tudo', async () => {
    const subsBefore = state.subs.length;
    state.sockets.at(-1).terminate();
    await until(() => state.sockets.length === 3 && state.subs.length >= subsBefore + 13, 8000);
    c.clear(); send('channel.raid', { from_broadcaster_user_name: 'DepoisDaQueda', viewers: 7 });
    await until(() => c.of('alert').some((a) => a.vars.user === 'DepoisDaQueda'));
  });

  twitch.stop(); srv.close(); wss.close();
});
