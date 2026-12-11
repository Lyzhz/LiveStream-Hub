'use strict';
/** YouTube: live ativa → streaming do chat (histórico ignorado), eventos pagos, moderação, inscritos e fallback. */
const http = require('http');
const { isolate, collector, until } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

const old = new Date(Date.now() - 600e3).toISOString();
const now = () => new Date().toISOString();
const st = { streamMode: 'ok', polls: 0, subsCall: 0 };
const item = (id, type, extra = {}, author = 'Fulano', when = now()) => ({ id, snippet: { type, publishedAt: when, ...extra }, authorDetails: { channelId: 'UC' + author, displayName: author, isChatModerator: false } });
const api = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/token') return json({ access_token: 'g-at', refresh_token: 'g-rt', expires_in: 3600 });
  if (req.headers.authorization !== 'Bearer g-at') return json({ error: { message: 'unauth' } }, 401);
  if (u.pathname === '/channels') return json({ items: [{ id: 'UCme', snippet: { title: 'Lyzard' } }] });
  if (u.pathname === '/liveBroadcasts') return json({ items: [{ snippet: { title: 'Live', liveChatId: 'CHAT1' } }] });
  if (u.pathname === '/subscriptions') { st.subsCall++; const base = [{ subscriberSnippet: { channelId: 'A', title: 'Antigo' } }]; return json({ items: st.subsCall > 1 ? [{ subscriberSnippet: { channelId: 'B', title: 'Novato' } }, ...base] : base }); }
  if (u.pathname === '/liveChat/messages/stream') {
    if (st.streamMode === 'forbidden') return json({ error: { message: 'forbidden' } }, 403);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('[' + JSON.stringify({ nextPageToken: 'p1', items: [item('h1', 'textMessageEvent', { textMessageDetails: { messageText: 'histórico' } }, 'Velho', old), item('h2', 'superChatEvent', { superChatDetails: { amountDisplayString: 'R$ 1,00' } }, 'Velho', old)] }));
    setTimeout(() => res.write(',' + JSON.stringify({ nextPageToken: 'p2', items: [
      item('t1', 'textMessageEvent', { textMessageDetails: { messageText: 'olá live' } }),
      item('s1', 'superChatEvent', { superChatDetails: { amountDisplayString: 'R$ 20,00', userComment: 'vai!' } }, 'Doador'),
      item('st1', 'superStickerEvent', { superStickerDetails: { amountDisplayString: 'R$ 5,00', superStickerMetadata: { altText: 'lagarto dançando' } } }, 'Sticker'),
      item('n1', 'newSponsorEvent', { newSponsorDetails: { memberLevelName: 'Toca' } }, 'Membro'),
      item('g1', 'membershipGiftingEvent', { membershipGiftingDetails: { giftMembershipsCount: 5 } }, 'Generoso'),
      item('t1', 'tombstone'),
      item('b1', 'userBannedEvent', { userBannedDetails: { bannedUserDetails: { channelId: 'UCTroll' } } }),
    ] }) + ']'), 150);
    setTimeout(() => res.end(), 300);
    return;
  }
  if (u.pathname === '/liveChat/messages') { st.polls++; return json({ nextPageToken: 'pp', pollingIntervalMillis: 2000, items: [item('poll1', 'textMessageEvent', { textMessageDetails: { messageText: 'via consulta' } })] }); }
  json({}, 404);
});

test('YouTube chat + eventos', async (t) => {
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${api.address().port}`;
  isolate({ YOUTUBE_CLIENT_ID: 'gid', YOUTUBE_CLIENT_SECRET: 'gsec', GOOGLE_TOKEN_URL: `${base}/token`, YOUTUBE_API_BASE: base });
  const bus = require('../src/bus');
  const yt = require('../src/providers/youtube');
  const c = collector(bus);

  await t.test('OAuth + live ativa + streaming: ignora histórico, recebe novos eventos', async () => {
    await yt.handleCallback('gcode', 'verifier');
    assert.equal(yt.status().login, 'Lyzard');
    const alerts = await until(() => (c.of('alert').length >= 4 ? c.of('alert') : null));
    assert.deepEqual(alerts.map((a) => `${a.type}:${a.vars.user}`), ['superchat:Doador', 'supersticker:Sticker', 'membership:Membro', 'member_gift:Generoso']);
    assert.equal(alerts[0].vars.amount, 'R$ 20,00'); assert.equal(alerts[0].vars.message, 'vai!');
    assert.deepEqual(c.of('chat').map((m) => m.fragments[0].text), ['olá live']);
    await until(() => c.of('chat-delete').some((d) => d.id === 't1') && c.of('chat-clear-user').some((d) => d.userId === 'UCTroll'));
    assert.equal(yt.pageToken, 'p2');
  });
  await t.test('novo inscrito (segunda leitura) gera alerta; primeira só memoriza', async () => {
    await yt.checkSubscribers();
    const s = await until(() => c.of('alert').find((a) => a.type === 'yt_subscriber'));
    assert.equal(s.vars.user, 'Novato');
  });
  await t.test('streamList indisponível → fallback para consulta periódica', async () => {
    st.streamMode = 'forbidden'; yt.stop(); c.clear(); yt.start();
    await until(() => yt.mode === 'poll' && c.of('chat').some((m) => m.fragments[0].text === 'via consulta'), 6000);
  });
  yt.stop(); api.close();
});
