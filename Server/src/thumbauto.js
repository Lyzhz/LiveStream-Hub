'use strict';
/**
 * Thumbnails automáticas.
 *
 * Durante a live, a cada N minutos, tira uma foto da fonte de captura do jogo no OBS (não da cena: sem webcam e overlays),
 * dá uma nota (descarta tela preta, de carregamento e quase iguais) e guarda as melhores. Quando a live acaba, cria um
 * "projeto" de thumbnail com a melhor foto, o jogo, o próximo número de episódio e o título da live.
 * Também busca arte oficial do jogo: IGDB (usa o app da Twitch que já está no .env) ou, sem ele, a loja da Steam.
 *
 * Os projetos ficam em data/thumbs/thumbs.json e as imagens em data/thumbs/img. O desenho final é feito no painel
 * (canvas), que também é o editor: abrir, trocar texto/fundo e baixar.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const log = require('./logger').createLogger('thumbs');
const settings = require('./settings');
const bus = require('./bus');
const media = require('./media');
const TS = require('../public/thumb-styles.js');

const DIR = path.join(config.dataDir, 'thumbs');
const IMG = path.join(DIR, 'img');
const DB = path.join(DIR, 'thumbs.json');
const FILE_RE = /^[a-z0-9-]{1,80}\.(jpg|png|webp)$/;
const MAX_FRAMES = 8, MAX_PROJECTS = 600;
const gamesource = require('./gamesource');

fs.mkdirSync(IMG, { recursive: true });

let db = { projects: [], session: null, crops: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DB, 'utf8')) }; } catch { /* primeira vez */ }
const persist = () => { try { fs.writeFileSync(DB, JSON.stringify(db, null, 2)); } catch (e) { log.warn('Não consegui gravar as thumbnails', e.message); } };

const id = () => crypto.randomBytes(5).toString('hex');
const imgPath = (f) => path.join(IMG, f);
const cfg = () => settings.get().thumbs || {};

/* ---------------- Nota de cada foto ---------------- */

/** Lê um BMP (24/32 bits, de cima para baixo ou de baixo para cima) → { w, h, px: [r,g,b,...] } */
function parseBmp(buf) {
  if (buf.length < 54 || buf.toString('latin1', 0, 2) !== 'BM') throw new Error('BMP inválido');
  const off = buf.readUInt32LE(10), w = buf.readInt32LE(18), hRaw = buf.readInt32LE(22), bpp = buf.readUInt16LE(28);
  if (bpp !== 24 && bpp !== 32) throw new Error('BMP com ' + bpp + ' bits');
  const h = Math.abs(hRaw), bottomUp = hRaw > 0, bytes = bpp / 8, stride = Math.ceil((w * bytes) / 4) * 4;
  const px = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const row = off + (bottomUp ? h - 1 - y : y) * stride;
    for (let x = 0; x < w; x++) { const i = row + x * bytes, o = (y * w + x) * 3; px[o] = buf[i + 2]; px[o + 1] = buf[i + 1]; px[o + 2] = buf[i]; }
  }
  return { w, h, px };
}

/** Nota 0–100: contraste, cor e detalhe; penaliza tela escura/estourada e tela lisa (carregamento, menus vazios). */
function scoreImage({ w, h, px }) {
  const n = w * h; const L = new Float32Array(n); let sum = 0, rg = [], yb = [];
  for (let i = 0; i < n; i++) {
    const r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2];
    L[i] = 0.299 * r + 0.587 * g + 0.114 * b; sum += L[i];
    rg.push(r - g); yb.push(0.5 * (r + g) - b);
  }
  const mean = sum / n; let v = 0; for (let i = 0; i < n; i++) v += (L[i] - mean) ** 2; const std = Math.sqrt(v / n);
  const ms = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; const s = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); return [m, s]; };
  const [mrg, srg] = ms(rg), [myb, syb] = ms(yb);
  const colorful = Math.sqrt(srg ** 2 + syb ** 2) + 0.3 * Math.sqrt(mrg ** 2 + myb ** 2);
  let edge = 0; for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const i = y * w + x; edge += Math.abs(L[i] - L[i + 1]) + Math.abs(L[i] - L[i + w]); }
  edge /= (w - 1) * (h - 1);
  let s = Math.min(100, std * 0.9 + colorful * 0.55 + edge * 1.6);
  if (mean < 32 || mean > 228) s *= 0.2;
  if (std < 14) s *= 0.25;
  return { score: Math.round(s * 10) / 10, mean: Math.round(mean), std: Math.round(std), sig: signature({ w, h, px }) };
}
/** Miniatura 8×5 em tons de cinza: duas fotos quase iguais têm assinaturas próximas */
function signature({ w, h, px }) {
  const out = []; for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 8; gx++) {
    let s = 0, c = 0; for (let y = Math.floor(gy * h / 5); y < Math.floor((gy + 1) * h / 5); y++) for (let x = Math.floor(gx * w / 8); x < Math.floor((gx + 1) * w / 8); x++) { const i = (y * w + x) * 3; s += px[i] + px[i + 1] + px[i + 2]; c++; }
    out.push(Math.round(s / Math.max(1, c) / 3));
  } return out;
}
const sigDiff = (a, b) => (a && b ? a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length : 255);

/* ---------------- OBS ---------------- */
const obs = () => require('./providers/obs');
const dataUrlBuf = (u) => Buffer.from(String(u).split(',')[1] || '', 'base64');

/** Fonte do jogo agora (PC ou placa de captura, nunca a webcam): veja gamesource.js */
async function gameSource() {
  const o = obs(); if (!o.connected) return null;
  const d = await gamesource.detect(o, { chosen: cfg().source || '' });
  return d.chosen ? d.candidates.find((c) => c.name === d.chosen) : null;
}
/** Fontes de captura com o tipo (jogo no PC, placa, webcam…), se estão no ar e a que seria usada agora */
async function listSources() {
  const o = obs(); if (!o.connected) return { auto: null, sources: [] };
  const d = await gamesource.detect(o, { chosen: '' });
  const pick = cfg().source ? await gamesource.detect(o, { chosen: cfg().source }) : d;
  return {
    auto: d.chosen, using: pick.chosen,
    sources: d.candidates.map((c) => ({ name: c.name, kind: c.kind, type: c.type, label: c.label, device: c.device || '', inProgram: c.inProgram, coverage: Math.round(c.coverage * 100), signal: c.signal, why: c.why })),
  };
}
const cropOf = (c) => (c && c.crop && (c.crop.l + c.crop.r > 0.004 || c.crop.t + c.crop.b > 0.004) && c.crop.l + c.crop.r < 0.9 && c.crop.t + c.crop.b < 0.9 ? c.crop : null);

/** Tira uma foto do jogo agora: { file, score } ou null se não houver captura ativa */
async function grab(tag = 'cap') {
  const o = obs(); const src = await gameSource(); if (!src) return null; const source = src.name;
  let sc = { score: 50, sig: null };
  try {
    const small = await o.obs.call('GetSourceScreenshot', { sourceName: source, imageFormat: 'bmp', imageWidth: 96, imageHeight: 54 });
    sc = scoreImage(parseBmp(dataUrlBuf(small.imageData)));
  } catch (e) { log.debug('Nota da foto indisponível: ' + e.message); }
  const big = await o.obs.call('GetSourceScreenshot', { sourceName: source, imageFormat: 'jpg', imageWidth: 1920, imageCompressionQuality: 90 });
  const buf = dataUrlBuf(big.imageData); if (media.sniff(buf) !== 'jpg') return null;
  const file = `${tag}-${id()}.jpg`; fs.writeFileSync(imgPath(file), buf);
  // o mesmo recorte que a fonte tem na cena (a foto da fonte vem inteira)
  const crop = cropOf(src); if (crop) { db.crops = db.crops || {}; db.crops[file] = crop; persist(); }
  return { file, score: sc.score, sig: sc.sig, mean: sc.mean, at: Date.now(), source, type: src.type, crop };
}

/* ---------------- Internet: IGDB (com o app da Twitch) ou Steam ---------------- */
let igdbToken = null;
async function igdbImages(game) {
  const { clientId, clientSecret, idBase } = config.twitch;
  if (!clientId || !clientSecret) return [];
  if (!igdbToken || igdbToken.exp < Date.now()) {
    const r = await fetch(`${idBase}/oauth2/token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}&grant_type=client_credentials`, { method: 'POST' });
    if (!r.ok) throw new Error('IGDB: não consegui o token da Twitch (' + r.status + ')');
    const j = await r.json(); igdbToken = { token: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000 };
  }
  const q = `search "${game.replace(/"/g, '')}"; fields name,artworks.image_id,screenshots.image_id; limit 5;`;
  const r = await fetch(process.env.IGDB_API_BASE || 'https://api.igdb.com/v4/games', { method: 'POST', headers: { 'Client-ID': clientId, Authorization: `Bearer ${igdbToken.token}`, 'Content-Type': 'text/plain' }, body: q });
  if (!r.ok) throw new Error('IGDB respondeu ' + r.status);
  const games = await r.json(); const g = (games || []).find((x) => (x.artworks || x.screenshots || []).length);
  if (!g) return [];
  const ids = [...(g.artworks || []), ...(g.screenshots || [])].map((x) => x.image_id).slice(0, 6);
  return ids.map((i) => ({ url: `https://images.igdb.com/igdb/image/upload/t_1080p/${i}.jpg`, from: 'IGDB' }));
}
async function steamImages(game) {
  const base = process.env.STEAM_STORE_BASE || 'https://store.steampowered.com';
  const r = await fetch(`${base}/api/storesearch/?term=${encodeURIComponent(game)}&l=portuguese&cc=BR`);
  if (!r.ok) return [];
  const item = ((await r.json()).items || [])[0]; if (!item) return [];
  const d = await fetch(`${base}/api/appdetails?appids=${item.id}&l=portuguese`); if (!d.ok) return [];
  const data = ((await d.json())[item.id] || {}).data || {};
  const shots = (data.screenshots || []).map((s) => s.path_full).filter(Boolean).slice(0, 6);
  return shots.map((url) => ({ url, from: 'Steam' }));
}
/** Baixa as imagens da lista → [{ file, from, url }] (pula as que falharem ou não forem imagem) */
async function downloadImages(list, max = 4) {
  const out = [];
  for (const it of list.slice(0, max)) {
    try {
      const r = await fetch(it.url); if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer()); const kind = media.sniff(buf);
      if (!['jpg', 'png', 'webp'].includes(kind) || buf.length > 12 * 1024 * 1024) continue;
      const file = `net-${id()}.${kind}`; fs.writeFileSync(imgPath(file), buf); out.push({ file, from: it.from, url: it.url });
    } catch { /* pula esta */ }
  }
  return out;
}
/** Busca (IGDB → Steam) e baixa até `max` imagens do jogo → [{ file, from }] */
async function internetImages(game, max = 4) {
  if (!game) return [];
  let list = [];
  try { list = await igdbImages(game); } catch (e) { log.warn('IGDB indisponível: ' + e.message); }
  if (!list.length) { try { list = await steamImages(game); } catch (e) { log.warn('Steam indisponível: ' + e.message); } }
  return downloadImages(list, max);
}

/* ---------------- Título e episódio ---------------- */
function parseTitle(raw, game) {
  let t = String(raw || '');
  let ep = null; const m = t.match(/#\s?(\d{1,4})\b|\b(?:ep(?:is[oó]dio)?|parte|part|dia|day)\.?\s?(\d{1,4})\b/i);
  if (m) ep = Number(m[1] || m[2]);
  t = t.replace(/https?:\/\/\S+/g, '')
    .split(/\s[|•]\s|\s\|\s?/)[0]                        // só a primeira parte (o resto costuma ser "!discord !pix")
    .replace(/![\wÀ-ú]+/g, '').replace(/#\s?\d{1,4}\b/g, '').replace(/#[\wÀ-ú]+/g, '')
    .replace(/\[(?:[^\]]{0,12})\]|\((?:pt-?br|ao vivo|live)\)/gi, '').replace(/\b(?:ao vivo|live on|live)\b/gi, '')
    .replace(/\b(?:ep(?:is[oó]dio)?|parte|part|dia|day)\.?\s?\d{1,4}\b/gi, '');
  if (game) { const g = game.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); t = t.replace(new RegExp(g, 'ig'), ''); }
  t = t.replace(/^[\s:–—\-|•,.]+|[\s:–—\-|•,]+$/g, '').replace(/\s{2,}/g, ' ').trim();
  return { title: t.slice(0, 70), ep };
}
const sameGame = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
function nextEpisode(game) {
  const eps = db.projects.filter((p) => sameGame(p.game, game) && p.ep !== '' && p.ep != null).map((p) => Number(p.ep)).filter(Number.isFinite);
  return eps.length ? Math.max(...eps) + 1 : 1;
}
function episodeLabel(game) {
  const prof = (settings.get().gameProfiles || []).find((p) => p.enabled !== false && p.game && String(game || '').toLowerCase().includes(p.game.trim().toLowerCase()));
  return (prof && prof.episodeLabel) || 'EP.';
}

/* ---------------- Projetos ---------------- */
const PROJECT_DEFAULTS = { game: '', ep: '', epLabel: 'EP.', title: '', sub: '', side: 'left', dim: 0.55, accent: 'tema', bg: '', face: '', candidates: [], bgAdj: null, group: null, variant: null, pick: false };
function cleanProject(p, base = {}) {
  const s = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
  const file = (f) => (f && FILE_RE.test(f) && fs.existsSync(imgPath(f)) ? f : '');
  const out = { ...PROJECT_DEFAULTS, ...base };
  if ('game' in p) out.game = s(p.game, 80);
  if ('ep' in p) out.ep = p.ep === '' || p.ep == null ? '' : Math.max(0, Math.min(9999, Math.round(Number(p.ep) || 0)));
  if ('epLabel' in p) out.epLabel = s(p.epLabel, 16);
  if ('title' in p) out.title = s(p.title, 120);
  if ('sub' in p) out.sub = s(p.sub, 120);
  if ('side' in p) out.side = p.side === 'right' ? 'right' : 'left';
  if ('dim' in p) out.dim = Math.max(0, Math.min(1, Number(p.dim) || 0));
  if ('accent' in p) out.accent = /^(tema|jade|gold|sky|coral|violet|white)$/.test(p.accent) ? p.accent : 'tema';
  if ('bg' in p) out.bg = file(p.bg);
  if ('face' in p) out.face = file(p.face);
  // ajuste manual do enquadramento do fundo (arrastar/zoom no editor): volta ao automático quando o fundo muda
  if ('bgAdj' in p) { const a = p.bgAdj; const n = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d); out.bgAdj = a && typeof a === 'object' ? { x: n(a.x, -1, 1, 0), y: n(a.y, -1, 1, 0), z: n(a.z, 0.5, 3, 1) } : null; }
  else if ('bg' in p && p.bg !== base.bg) out.bgAdj = null;
  // versões para teste A/B: mesmo grupo, letra A–C, e qual foi a escolhida
  if ('group' in p) out.group = typeof p.group === 'string' && /^g[a-z0-9]{4,24}$/.test(p.group) ? p.group : null;
  if ('variant' in p) out.variant = typeof p.variant === 'string' && /^[A-C]$/.test(p.variant) ? p.variant : null;
  if ('pick' in p) out.pick = p.pick === true;
  if (!out.group) { out.variant = null; out.pick = false; }
  if ('candidates' in p && Array.isArray(p.candidates)) out.candidates = [...new Set(p.candidates.map(file).filter(Boolean))].slice(0, 16);
  out.layout = 'layout' in p ? TS.clean(p.layout) : (base.layout ? TS.clean(base.layout) : TS.fromProject(out));
  if (out.bg && !out.candidates.includes(out.bg)) out.candidates.unshift(out.bg);
  return out;
}
function list() { return db.projects; }
function get(pid) { return db.projects.find((p) => p.id === pid) || null; }
function create(fields, meta = {}) {
  const p = { id: id(), createdAt: Date.now(), updatedAt: Date.now(), auto: !!meta.auto, origin: meta.origin || 'manual', ...cleanProject(fields) };
  db.projects.unshift(p);
  for (const old of db.projects.splice(MAX_PROJECTS)) removeImagesOf(old);
  persist(); return p;
}
function update(pid, fields) {
  const i = db.projects.findIndex((p) => p.id === pid); if (i < 0) return null;
  db.projects[i] = { ...db.projects[i], ...cleanProject(fields, db.projects[i]), updatedAt: Date.now() };
  const p = db.projects[i];
  // só uma versão escolhida por grupo
  if (fields.pick === true && p.group) for (const o of db.projects) if (o !== p && o.group === p.group && o.pick) { o.pick = false; o.updatedAt = Date.now(); }
  persist(); return p;
}

/* ---------------- Versões para teste A/B (até 3, como o "Testar e comparar" do YouTube) ---------------- */
const VARY_STYLES = ['impacto', 'dividido', 'faixa', 'neon', 'cinema', 'moldura', 'classico', 'minimal'];
const VARY_ACCENTS = ['gold', 'sky', 'coral', 'violet', 'jade', 'white'];
/**
 * Cria versões da thumbnail pid, cada uma com outro estilo, outro fundo (das imagens dela) e/ou outra cor de destaque.
 * A original vira a versão A; todas ficam no mesmo grupo (subpasta na galeria).
 */
function makeVariants(pid, { count = 2, style = true, bg = true, accent = false } = {}) {
  const base = get(pid); if (!base) return null;
  if (!base.group) { base.group = 'g' + id() + id().slice(0, 3); base.variant = 'A'; base.updatedAt = Date.now(); }
  const members = db.projects.filter((p) => p.group === base.group);
  if (!base.variant) base.variant = 'ABC'.split('').find((l) => !members.some((m) => m !== base && m.variant === l)) || 'A';
  const n = Math.min(Math.max(1, Math.round(Number(count) || 1)), 3 - members.length);
  if (n <= 0) throw Object.assign(new Error('Essa thumbnail já tem 3 versões (o máximo do teste do YouTube).'), { status: 409 });
  const usedStyles = new Set(members.map((m) => (m.layout || TS.DEFAULT).style)), usedBgs = new Set(members.map((m) => m.bg)), usedAcc = new Set(members.map((m) => (m.layout || TS.DEFAULT).accent));
  const made = [];
  for (let i = 0; i < n; i++) {
    const letter = 'ABC'.split('').find((l) => !db.projects.some((m) => m.group === base.group && m.variant === l));
    let layout = { ...(base.layout || TS.DEFAULT) };
    if (style) { const st = VARY_STYLES.find((x) => !usedStyles.has(x)) || layout.style; usedStyles.add(st); const pre = TS.STYLES.find((x) => x.id === st)?.preset || {}; layout = TS.clean({ ...layout, ...pre, style: st }); }
    if (accent) { const a = VARY_ACCENTS.find((x) => !usedAcc.has(x)); if (a) { usedAcc.add(a); layout.accent = a; } }
    let bgf = base.bg, bgAdj = base.bgAdj || null;
    if (bg) { const c = (base.candidates || []).find((f) => !usedBgs.has(f)); if (c) { usedBgs.add(c); bgf = c; bgAdj = null; } }
    const p = create({ game: base.game, ep: base.ep, epLabel: base.epLabel, title: base.title, sub: base.sub, face: base.face, candidates: base.candidates, bg: bgf, bgAdj, layout, group: base.group, variant: letter }, { auto: base.auto, origin: base.origin });
    made.push(p);
  }
  persist(); return { group: base.group, base, made };
}

/* ---------------- Limpeza: imagens não usadas de thumbnails antigas ---------------- */
const DAY = 86400000;
/** O que a limpeza faria: thumbnails antigas ficam só com o fundo escolhido; imagens sem dono há mais de 1 dia somem. */
function cleanupPlan(months = Number(cfg().cleanupMonths ?? 6)) {
  const cutoff = months > 0 ? Date.now() - months * 30.44 * DAY : null;
  const keep = new Set(); const trim = [];
  for (const p of db.projects) {
    const old = cutoff && (p.updatedAt || p.createdAt) < cutoff;
    [p.bg, p.face].forEach((f) => f && keep.add(f));
    if (!old) (p.candidates || []).forEach((f) => keep.add(f));
    else if ((p.candidates || []).some((f) => f && f !== p.bg)) trim.push(p);
  }
  (db.session?.frames || []).forEach((f) => keep.add(f.file)); if (cfg().face) keep.add(cfg().face);
  let files = [], bytes = 0;
  try {
    for (const f of fs.readdirSync(IMG)) {
      if (keep.has(f) || !FILE_RE.test(f)) continue;
      try { const st = fs.statSync(imgPath(f)); if (Date.now() - st.mtimeMs < DAY) continue; files.push(f); bytes += st.size; } catch { /* sumiu */ }
    }
  } catch { /* sem pasta */ }
  return { months, keep, trim, files, bytes };
}
function cleanupPreview(months) { const p = cleanupPlan(months); return { months: p.months, files: p.files.length, bytes: p.bytes, projects: p.trim.length }; }
function cleanup(months) {
  const p = cleanupPlan(months);
  for (const pr of p.trim) pr.candidates = (pr.candidates || []).filter((f) => p.keep.has(f));
  for (const f of p.files) dropImage(f);
  usageCache.at = 0; persist();
  if (p.files.length) log.info(`Limpeza das thumbnails: ${p.files.length} imagens (${Math.round(p.bytes / 1e6)} MB) de ${p.trim.length} thumbnails antigas`);
  return { months: p.months, files: p.files.length, bytes: p.bytes, projects: p.trim.length };
}
function referenced() { const s = new Set(); for (const p of db.projects) { if (p.bg) s.add(p.bg); if (p.face) s.add(p.face); (p.candidates || []).forEach((f) => s.add(f)); } (db.session?.frames || []).forEach((f) => s.add(f.file)); if (cfg().face) s.add(cfg().face); return s; }
function dropImage(f) { try { fs.unlinkSync(imgPath(f)); } catch { /* já foi */ } if (db.crops && db.crops[f]) delete db.crops[f]; }
function removeImagesOf(p) { const keep = referenced(); for (const f of new Set([p.bg, p.face, ...(p.candidates || [])])) if (f && !keep.has(f)) dropImage(f); }
let usageCache = { at: 0, bytes: 0, files: 0 };
/** Espaço usado pelas imagens (calculado no máximo a cada 30 s) */
function usage() {
  if (Date.now() - usageCache.at < 30000) return usageCache;
  let bytes = 0, files = 0; try { for (const f of fs.readdirSync(IMG)) { try { bytes += fs.statSync(imgPath(f)).size; files++; } catch { /* sumiu */ } } } catch { /* sem pasta */ }
  return (usageCache = { at: Date.now(), bytes, files });
}
function crops() { const out = {}; const keep = referenced(); for (const [f, c] of Object.entries(db.crops || {})) if (keep.has(f)) out[f] = c; return out; }
function remove(pid) {
  const i = db.projects.findIndex((p) => p.id === pid); if (i < 0) return false;
  const [p] = db.projects.splice(i, 1); removeImagesOf(p);
  // grupo de versões que ficou com uma só: volta a ser uma thumbnail normal
  if (p.group) { const rest = db.projects.filter((o) => o.group === p.group); if (rest.length === 1) Object.assign(rest[0], { group: null, variant: null, pick: false }); }
  persist(); return true;
}
function saveUpload(buf, prefix = 'up') {
  const kind = media.sniff(buf);
  if (!['jpg', 'png', 'webp'].includes(kind)) throw new Error('Envie uma imagem PNG, JPG ou WebP.');
  if (buf.length > 15 * 1024 * 1024) throw new Error('Imagem grande demais (máx. 15 MB).');
  const file = `${prefix}-${id()}.${kind}`; fs.writeFileSync(imgPath(file), buf); return file;
}

/**
 * Cria uma thumbnail automática.
 * mode: 'melhor' (fotos da live → foto agora → internet) · 'captura' (só fotos do jogo) · 'internet' (só arte oficial)
 */
async function autoCreate({ mode = cfg().mode || 'melhor', frames = null, game = null, rawTitle = null, origin = 'manual' } = {}) {
  const np = require('./nowplaying');
  const cur = np.current();
  game = game || db.session?.game || (cur.visible ? cur.game : cur.upcoming) || '';
  const title = rawTitle ?? db.session?.title ?? (np.platforms?.twitch?.title || np.platforms?.youtube?.title || '');
  let cands = [];
  if (mode !== 'internet') {
    const fr = (frames || db.session?.frames || []).slice().sort((a, b) => b.score - a.score);
    cands = fr.map((f) => f.file);
    if (!cands.length) { try { const g = await grab('cap'); if (g) cands.push(g.file); } catch (e) { log.warn('Foto do jogo indisponível: ' + e.message); } }
  }
  let net = [];
  if (mode !== 'captura') { net = await internetImages(game, mode === 'internet' ? 6 : 3); }
  const all = mode === 'internet' ? net.map((n) => n.file) : [...cands, ...net.map((n) => n.file)];
  if (!all.length && mode === 'captura') throw new Error('Não achei uma captura de jogo ativa no OBS. Deixe a cena do jogo no ar ou escolha a fonte em Thumbnails → Automático.');
  const parsed = parseTitle(title, game);
  const p = create({
    game, ep: parsed.ep ?? nextEpisode(game), epLabel: episodeLabel(game), title: parsed.title, sub: '', side: 'left', dim: 0.55, accent: 'tema',
    bg: all[0] || '', face: cfg().face || '', candidates: all, layout: TS.gameLayoutOf(cfg().gameLayouts, game) || cfg().layout || TS.DEFAULT,
  }, { auto: true, origin });
  log.info(`Thumbnail automática criada: ${game || 'sem jogo'} ${p.ep} (${all.length} imagens)`);
  bus.broadcast('thumb-new', { id: p.id, game: p.game, ep: p.ep });
  return p;
}

/* ---------------- Acompanhamento da live ---------------- */
async function addFrame(f) {
  const s = db.session; if (!f || !s) return;
  const dup = s.frames.find((x) => sigDiff(x.sig, f.sig) < 6);
  if (dup) { if (f.score > dup.score) { dropImage(dup.file); Object.assign(dup, f); } else { dropImage(f.file); } }
  else s.frames.push(f);
  s.frames.sort((a, b) => b.score - a.score);
  for (const x of s.frames.splice(MAX_FRAMES)) dropImage(x.file);
  persist();
}
let busy = false;
async function tick() {
  if (busy) return; busy = true;
  try {
    const o = obs(); const c = cfg(); const np = require('./nowplaying');
    const live = !!(o.connected && o.streaming);
    if (live && !db.session) { db.session = { id: id(), startedAt: Date.now(), lastGrab: 0, frames: [], game: '', title: '' }; persist(); log.info('Live começou: acompanhando o jogo para a thumbnail'); }
    if (live && db.session) {
      const cur = np.current(); if (cur.visible && cur.game) db.session.game = cur.game;
      const t = np.platforms?.twitch?.title || np.platforms?.youtube?.title; if (t) db.session.title = t;
      const every = Math.max(1, Number(c.everyMin) || 3) * 60000;
      const due = db.session.lastGrab ? Date.now() - db.session.lastGrab >= every : Date.now() - db.session.startedAt >= 90000;
      if (c.auto !== false && due) { db.session.lastGrab = Date.now(); try { await addFrame(await grab(`live-${db.session.id}`)); } catch (e) { log.warn('Foto do jogo falhou: ' + e.message); } }
    }
    if (!live && db.session && (o.connected || Date.now() - db.session.startedAt > 6 * 3600000)) {
      const s = db.session; db.session = null; persist();
      const minutes = (Date.now() - s.startedAt) / 60000;
      if (c.auto !== false && c.onLiveEnd !== false && minutes >= 3) {
        try { await autoCreate({ mode: c.mode || 'melhor', frames: s.frames, game: s.game, rawTitle: s.title, origin: 'live' }); }
        catch (e) { log.warn('Thumbnail automática falhou: ' + e.message); }
      }
    }
  } finally { busy = false; }
}
let timer = null;
let cleanTimer = null;
function start() {
  if (!timer) timer = setInterval(() => tick().catch(() => {}), 30000);
  // limpeza automática: 2 min depois de ligar e depois uma vez por dia (se estiver ligada)
  const auto = () => { try { if (Number(cfg().cleanupMonths) > 0 && !db.session) cleanup(); } catch (e) { log.warn('Limpeza das thumbnails falhou: ' + e.message); } };
  if (!cleanTimer) { cleanTimer = setTimeout(function again() { auto(); cleanTimer = setTimeout(again, DAY); }, 120000); cleanTimer.unref?.(); }
}
function stop() { clearInterval(timer); timer = null; clearTimeout(cleanTimer); cleanTimer = null; }
function sessionInfo() { const s = db.session; return s ? { active: true, startedAt: s.startedAt, game: s.game, frames: s.frames.map((f) => ({ file: f.file, score: f.score })) } : { active: false }; }

module.exports = { TS, IMG, FILE_RE, crops, usage, makeVariants, cleanupPreview, cleanup, gameSource, parseBmp, scoreImage, parseTitle, nextEpisode, list, get, create, update, remove, saveUpload, grab, internetImages, igdbImages, steamImages, downloadImages, autoCreate, listSources, sessionInfo, tick, start, stop, _db: () => db };
