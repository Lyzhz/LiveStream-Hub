'use strict';
const { isolate, collector } = require('./helpers');
isolate();
const test = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../src/settings');
const bus = require('../src/bus');
const nowPlaying = require('../src/nowplaying');
const { extractJsonObjects } = require('../src/providers/youtube');
const { redact } = require('../src/logger');

test('configurações: limites, tipos e chaves desconhecidas', () => {
  const s = settings.update({ chat: { maxMessages: 999, backgroundOpacity: -3, blockedWords: [' spoiler ', 42, ''] }, alerts: { types: { follow: { durationMs: 10 } } }, hacker: true });
  assert.equal(s.chat.maxMessages, 50);
  assert.equal(s.chat.backgroundOpacity, 0);
  assert.deepEqual(s.chat.blockedWords, ['spoiler']);
  assert.equal(s.alerts.types.follow.durationMs, 2000);
  assert.equal(s.hacker, undefined);
  settings.reset();
});

test('chat: filtros de comando, bots, palavras e plataforma desativada', () => {
  const c = collector(bus);
  settings.update({ chat: { blockedWords: ['spoiler'], platforms: { kick: false } } });
  bus.chat({ platform: 'twitch', user: 'a', text: '!comando' });
  bus.chat({ platform: 'twitch', user: 'Nightbot', text: 'oi' });
  bus.chat({ platform: 'twitch', user: 'b', text: 'olha o SPOILER' });
  bus.chat({ platform: 'kick', user: 'c', text: 'oi kick' });
  bus.chat({ platform: 'youtube', id: 'm1', user: 'd', text: 'oi yt' });
  bus.chat({ platform: 'youtube', id: 'm1', user: 'd', text: 'oi yt' }); // duplicada
  assert.deepEqual(c.of('chat').map((m) => m.user), ['d']);
  settings.reset();
});

test('chat: não repassa HTML nem URLs de emote inseguras', () => {
  const c = collector(bus);
  bus.chat({ platform: 'twitch', user: '<img src=x onerror=alert(1)>', text: 'x', color: 'red;background:url(x)', fragments: [{ type: 'emote', text: 'Kappa', url: 'javascript:alert(1)' }] });
  const m = c.of('chat').pop();
  assert.equal(m.color, undefined);
  assert.equal(m.fragments[0].url, undefined);
  assert.equal(m.user, '<img src=x onerror=alert(1)>'.slice(0, 40)); // é texto puro; o overlay usa textContent
});

test('moderação: excluir mensagem, limpar usuário e limpar plataforma', () => {
  const c = collector(bus);
  bus.chat({ platform: 'twitch', id: 'x1', userId: 'u1', user: 'u', text: 'a' });
  bus.chatDelete('twitch', 'x1'); bus.chatClearUser('twitch', 'u1'); bus.chatClear('twitch');
  assert.deepEqual(c.of('chat-delete'), [{ platform: 'twitch', id: 'x1' }]);
  assert.deepEqual(c.of('chat-clear-user'), [{ platform: 'twitch', userId: 'u1' }]);
  assert.equal(bus.chatBacklog.filter((m) => m.platform === 'twitch').length, 0);
});

test('alertas: respeitam ativação por tipo e deduplicam por ID', () => {
  const c = collector(bus);
  bus.alert({ id: 'a1', type: 'follow', platform: 'twitch', vars: { user: 'x' } });
  bus.alert({ id: 'a1', type: 'follow', platform: 'twitch', vars: { user: 'x' } });
  settings.update({ alerts: { types: { raid: { enabled: false } } } });
  bus.alert({ type: 'raid', platform: 'twitch', vars: { user: 'y', viewers: 3 } });
  assert.equal(c.of('alert').length, 1);
  settings.reset();
});

test('jogando agora: prioridade Twitch, oculta offline, override manual', () => {
  nowPlaying.update('kick', { live: true, category: 'Jogo Kick' });
  assert.equal(nowPlaying.current().game, 'Jogo Kick');
  nowPlaying.update('twitch', { live: true, category: 'The Legend of Zelda: Breath of the Wild' });
  assert.equal(nowPlaying.current().game, 'The Legend of Zelda: Breath of the Wild');
  nowPlaying.update('twitch', { live: false }); nowPlaying.update('kick', { live: false });
  assert.equal(nowPlaying.current().visible, false);
  assert.equal(nowPlaying.current().upcoming, 'The Legend of Zelda: Breath of the Wild');
  settings.update({ nowPlaying: { override: 'Manual' } });
  assert.equal(nowPlaying.current().game, 'Manual');
  settings.reset();
});

test('jogando agora: falha de consulta mantém último estado (cache)', () => {
  nowPlaying.update('twitch', { live: true, category: 'Hades II' });
  nowPlaying.markError('twitch', 'HTTP 503');
  const cur = nowPlaying.current();
  assert.equal(cur.game, 'Hades II'); assert.equal(cur.stale, true);
});

test('YouTube streaming: objetos JSON quebrados entre pedaços', () => {
   const chunks = ['[{"items":[{"id":"1","s":"a}b"}]}', ',{"items":[{"id":"2"}],"nextPage', 'Token":"t"}', ']'];
  let buf = ''; const out = [];
  for (const ch of chunks) { buf += ch; const r = extractJsonObjects(buf); buf = r.rest; out.push(...r.objects); }
  assert.equal(out.length, 2); assert.equal(out[1].nextPageToken, 't'); assert.equal(out[0].items[0].s, 'a}b');
});

test('logs: segredos são mascarados', () => {
  const s = redact('refresh_token=abc123 Authorization: Bearer xyz.987 password":"hunter2"');
  assert.ok(!s.includes('abc123') && !s.includes('xyz.987') && !s.includes('hunter2'), s);
});

test('alertas épicos: valores em vários formatos e limites do painel', () => {
  const { parseAmount, isEpic } = require('../src/bus');
  const settings = require('../src/settings');
  assert.equal(parseAmount('R$ 1.234,56'), 1234.56);
  assert.equal(parseAmount('US$5.00'), 5);
  assert.equal(parseAmount('€1,000.50'), 1000.5);
  assert.equal(parseAmount('5000 bits'), 5000);
  const e = settings.DEFAULTS.alerts.epic;
  assert.equal(isEpic('giftsub', { count: '5' }, e), true);
  assert.equal(isEpic('giftsub', { count: '3' }, e), false);
  assert.equal(isEpic('resub', { months: '12' }, e), true);
  assert.equal(isEpic('superchat', { amount: 'R$ 49,90' }, e), false);
  assert.equal(isEpic('superchat', { amount: 'R$ 50,00' }, e), true);
  assert.equal(isEpic('raid', { viewers: '180' }, e), true);
  assert.equal(isEpic('follow', { user: 'x' }, e), false, 'follow nunca é épico');
  assert.equal(isEpic('raid', { viewers: '180' }, { ...e, enabled: false }), false);
});
