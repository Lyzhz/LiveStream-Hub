'use strict';
const { isolate } = require('./helpers');
isolate({ TWITCH_CLIENT_ID: 'cid', TWITCH_CLIENT_SECRET: 'sec', TWITCH_ID_BASE: 'http://id.test', IGDB_API_BASE: 'http://igdb.test/v4/games' });
const test = require('node:test');
const assert = require('node:assert/strict');

/** BMP 24 bits de baixo para cima, com a cor de cada pixel vinda de fn(x, y) */
function bmp(w, h, fn) {
  const stride = Math.ceil((w * 3) / 4) * 4; const size = 54 + stride * h; const b = Buffer.alloc(size);
  b.write('BM', 0, 'latin1'); b.writeUInt32LE(size, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14);
  b.writeInt32LE(w, 18); b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, bl] = fn(x, y); const i = 54 + (h - 1 - y) * stride + x * 3; b[i] = bl; b[i + 1] = g; b[i + 2] = r; }
  return b;
}
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const dataUrl = (mime, buf) => `data:${mime};base64,${buf.toString('base64')}`;

test('nota das fotos: tela preta e tela lisa perdem para uma cena colorida e detalhada', () => {
  const t = require('../src/thumbauto');
  const black = t.scoreImage(t.parseBmp(bmp(96, 54, () => [3, 3, 3])));
  const flat = t.scoreImage(t.parseBmp(bmp(96, 54, () => [90, 110, 120])));
  const rich = t.scoreImage(t.parseBmp(bmp(96, 54, (x, y) => [(x * 37 + y * 11) % 256, (x * 7 + y * 53) % 256, ((x ^ y) * 29) % 256])));
  assert.ok(rich.score > 40, 'cena rica ' + rich.score);
  assert.ok(black.score < rich.score / 4 && flat.score < rich.score / 4, `preta ${black.score} lisa ${flat.score}`);
  const p = t.parseBmp(bmp(3, 2, (x, y) => [x * 10, y * 20, 7]));
  assert.deepEqual([...p.px.slice(0, 3)], [0, 0, 7], 'lê de baixo para cima corretamente');
  assert.deepEqual([...p.px.slice(15, 18)], [20, 20, 7]);
});

test('título da live vira título da thumbnail e número do episódio', () => {
  const t = require('../src/thumbauto');
  assert.deepEqual(t.parseTitle('Hollow Knight #7 - Caçando o Radiante | !discord !pix', 'Hollow Knight'), { title: 'Caçando o Radiante', ep: 7 });
  assert.deepEqual(t.parseTitle('[PT-BR] Zerando Celeste ep. 12 ao vivo', 'Celeste'), { title: 'Zerando', ep: 12 });
  assert.deepEqual(t.parseTitle('Só relaxando hoje', ''), { title: 'Só relaxando hoje', ep: null });
});

test('durante a live tira fotos do jogo; quando acaba cria a thumbnail sozinho', async () => {
  const t = require('../src/thumbauto');
  const obs = require('../src/providers/obs');
  const np = require('../src/nowplaying');
  const bus = require('../src/bus'); const sent = []; const orig = bus.broadcast.bind(bus); bus.broadcast = (ty, p) => { sent.push(ty); return orig(ty, p); };
  let shot = 0; const sizes = [];
  obs.connected = true; obs.streaming = true;
  obs.obs.call = async (req, d) => {
    if (req === 'GetInputList') return { inputs: [{ inputName: 'Webcam', inputKind: 'dshow_input', unversionedInputKind: 'dshow_input' }, { inputName: 'Jogo', inputKind: 'game_capture', unversionedInputKind: 'game_capture' }] };
    if (req === 'GetSourceActive') return { videoActive: d.sourceName === 'Jogo' };
    if (req === 'GetSourceScreenshot') {
      assert.equal(d.sourceName, 'Jogo', 'foto da captura do jogo, não da webcam'); sizes.push(d.imageWidth);
      if (d.imageFormat === 'bmp') { shot++; return { imageData: dataUrl('image/bmp', bmp(96, 54, (x, y) => [(x * (13 + shot) + y) % 256, (y * (31 + shot)) % 256, (x * y * shot) % 256])) }; }
      return { imageData: dataUrl('image/jpeg', JPG) };
    }
    return {};
  };
  np.update('twitch', { live: true, category: 'Hollow Knight', title: 'Hollow Knight #7 - Caçando o Radiante | !discord' });
  globalThis.fetch = async () => { throw new Error('sem internet no teste'); };

  await t.tick(); // começa a acompanhar
  const db = t._db(); assert.ok(db.session, 'sessão iniciada');
  db.session.startedAt -= 10 * 60000; // live já tem 10 min
  await t.tick(); assert.equal(db.session.frames.length, 1);
  db.session.lastGrab -= 4 * 60000; await t.tick(); assert.equal(db.session.frames.length, 2);
  assert.ok(sizes.includes(1920) && sizes.includes(96));

  obs.streaming = false; await t.tick(); // a live acabou
  assert.equal(db.session, null);
  const [p] = t.list();
  assert.equal(p.auto, true); assert.equal(p.origin, 'live');
  assert.equal(p.game, 'Hollow Knight'); assert.equal(p.ep, 7); assert.equal(p.title, 'Caçando o Radiante');
  assert.match(p.bg, /^live-.*\.jpg$/); assert.equal(p.candidates.length, 2);
  assert.ok(sent.includes('thumb-new'));
  assert.equal(t.nextEpisode('hollow knight'), 8, 'próximo episódio do mesmo jogo');
});

test('arte do jogo pela IGDB (app da Twitch) e edição/remoção do projeto', async () => {
  const t = require('../src/thumbauto');
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push(String(url));
    if (String(url).startsWith('http://id.test/oauth2/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
    if (String(url) === 'http://igdb.test/v4/games') { assert.match(opts.body, /search "Celeste"/); assert.equal(opts.headers['Client-ID'], 'cid'); return new Response(JSON.stringify([{ name: 'Celeste', artworks: [{ image_id: 'art1' }], screenshots: [{ image_id: 'sc1' }] }])); }
    if (String(url).includes('images.igdb.com')) return new Response(JPG);
    return new Response('', { status: 404 });
  };
  const files = await t.internetImages('Celeste', 4);
  assert.equal(files.length, 2); assert.ok(calls.some((u) => u.includes('t_1080p/art1.jpg')));
  const p = t.create({ game: 'Celeste', title: 'Teste', bg: files[0].file, candidates: files.map((f) => f.file), ep: 3 });
  const u = t.update(p.id, { title: 'Novo título', side: 'right', bg: 'inexistente.jpg', accent: 'xx' });
  assert.equal(u.title, 'Novo título'); assert.equal(u.side, 'right'); assert.equal(u.bg, '', 'arquivo que não existe é ignorado'); assert.equal(u.accent, 'tema');
  const n = t.update(p.id, { layout: { style: 'neon', blur: 99, textX: 'right', accent: '#zzzzzz', font: 'Comic Sans' } });
  assert.equal(n.layout.style, 'neon'); assert.equal(n.layout.blur, 20, 'limita os valores'); assert.equal(n.layout.textX, 'right');
  assert.equal(n.layout.accent, 'tema'); assert.equal(n.layout.font, 'tema', 'fonte fora da lista volta para a do tema');
  const old = t.create({ game: 'Antigo', title: 'x', side: 'right', dim: 0.3 }); assert.equal(old.layout.style, 'classico');
  const adj = t.update(p.id, { bgAdj: { x: 5, y: -0.2, z: 9 } }); assert.deepEqual(adj.bgAdj, { x: 1, y: -0.2, z: 3 }, 'ajuste manual limitado');
  assert.equal(t.update(p.id, { layout: { fit: 'contain' } }).layout.fit, 'contain');
  assert.equal(t.remove(p.id), true); assert.equal(t.get(p.id), null);
});

test('versões A/B: até 3 no mesmo grupo, cada uma com outro estilo e outro fundo; só uma escolhida', () => {
  const t = require('../src/thumbauto'); const fs = require('fs'); const path = require('path');
  const imgs = ['a', 'b', 'c'].map((n) => { const f = `up-ver${n}.jpg`; fs.writeFileSync(path.join(t.IMG, f), JPG); return f; });
  const p = t.create({ game: 'Hollow Knight', ep: 7, title: 'Radiante', bg: imgs[0], candidates: imgs, layout: { style: 'classico' } });
  const r = t.makeVariants(p.id, { count: 2 });
  assert.equal(r.made.length, 2); const all = [t.get(p.id), ...r.made];
  assert.deepEqual(all.map((x) => x.variant), ['A', 'B', 'C']);
  assert.ok(all.every((x) => x.group === r.group));
  assert.equal(new Set(all.map((x) => x.layout.style)).size, 3, 'estilos diferentes');
  assert.equal(new Set(all.map((x) => x.bg)).size, 3, 'fundos diferentes');
  assert.throws(() => t.makeVariants(p.id, { count: 1 }), /3 versões/);
  t.update(r.made[0].id, { pick: true }); t.update(r.made[1].id, { pick: true });
  assert.deepEqual(all.map((x) => t.get(x.id).pick), [false, false, true], 'só uma escolhida');
  t.remove(r.made[0].id); t.remove(r.made[1].id);
  assert.equal(t.get(p.id).group, null, 'sobrou uma: volta a ser normal');
});

test('limpeza: thumbnail antiga fica só com o fundo escolhido; imagem sem dono some; as recentes não mudam', () => {
  const t = require('../src/thumbauto'); const fs = require('fs'); const path = require('path');
  const mk = (n, ageDays = 3) => { const f = `up-cl${n}.jpg`; const fp = path.join(t.IMG, f); fs.writeFileSync(fp, JPG); const tm = new Date(Date.now() - ageDays * 86400000); fs.utimesSync(fp, tm, tm); return f; };
  const [a, b, c, d, orphan, fresh] = ['a', 'b', 'c', 'd', 'o', 'f'].map((n) => mk(n));
  fs.utimesSync(path.join(t.IMG, fresh), new Date(), new Date());
  const old = t.create({ game: 'Celeste', title: 'velha', bg: a, candidates: [a, b] }); old.updatedAt = Date.now() - 400 * 86400000;
  const recent = t.create({ game: 'Celeste', title: 'nova', bg: c, candidates: [c, d] });
  const prev = t.cleanupPreview(6);
  assert.equal(prev.projects, 1);
  const res = t.cleanup(6);
  const exists = (f) => fs.existsSync(path.join(t.IMG, f));
  assert.ok(exists(a) && !exists(b), 'velha: fica o fundo, sai a alternativa');
  assert.ok(exists(c) && exists(d), 'recente intacta');
  assert.ok(!exists(orphan), 'sem dono há dias: some'); assert.ok(exists(fresh), 'sem dono mas recém-enviada: fica');
  assert.deepEqual(t.get(old.id).candidates, [a]); assert.equal(t.get(recent.id).candidates.length, 2);
  assert.ok(res.files >= 2);
});

test('layout padrão do jogo vale para a automática daquele jogo', async () => {
  const t = require('../src/thumbauto'); const settings = require('../src/settings');
  settings.update({ thumbs: { gameLayouts: [{ name: 'Elden Ring', layout: { style: 'cinema', accent: 'gold' } }] } });
  assert.equal(settings.get().thumbs.gameLayouts[0].key, 'elden ring');
  globalThis.fetch = async () => { throw new Error('sem internet no teste'); };
  const p = await t.autoCreate({ mode: 'internet', game: 'ELDEN RING', rawTitle: 'Malenia #12' });
  assert.equal(p.layout.style, 'cinema'); assert.equal(p.layout.accent, 'gold');
  const q = await t.autoCreate({ mode: 'internet', game: 'Celeste', rawTitle: 'x' });
  assert.equal(q.layout.style, settings.get().thumbs.layout.style, 'outro jogo: layout geral');
});
