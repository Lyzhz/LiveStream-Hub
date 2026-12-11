'use strict';
/**
 * Arquivos enviados pelo painel: logo da marca, sons e imagens/vídeos dos alertas.
 *  - Ficam em Server/data/brand e Server/data/media (fora das pastas versionadas).
 *  - O tipo é conferido pelos primeiros bytes (não só pela extensão).
 *  - SVG passa por uma checagem de conteúdo e é servido com CSP que bloqueia scripts.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const BRAND_DIR = path.join(config.dataDir, 'brand');
const MEDIA_DIR = path.join(config.dataDir, 'media');
const SOUND_DIR = path.join(MEDIA_DIR, 'sounds');
for (const d of [BRAND_DIR, MEDIA_DIR, SOUND_DIR]) fs.mkdirSync(d, { recursive: true });

const LIMITS = { logo: 2 * 1024 * 1024, sound: 5 * 1024 * 1024, visual: 25 * 1024 * 1024 };

/** Descobre o tipo real pelos bytes iniciais. */
function sniff(buf) {
  const b = (i) => buf[i];
  const ascii = (i, n) => buf.slice(i, i + n).toString('latin1');
  if (buf.length < 12) return null;
  if (b(0) === 0x89 && ascii(1, 3) === 'PNG') return 'png';
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'jpg';
  if (ascii(0, 4) === 'GIF8') return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return 'wav';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(0, 3) === 'ID3' || (b(0) === 0xff && (b(1) & 0xe0) === 0xe0)) return 'mp3';
  if (b(0) === 0x1a && b(1) === 0x45 && b(2) === 0xdf && b(3) === 0xa3) return 'webm';
  if (ascii(4, 4) === 'ftyp') return 'mp4';
  const head = buf.slice(0, 2048).toString('utf8').replace(/^﻿/, '').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

/** SVG só com desenho: recusa scripts, eventos, links externos e objetos embutidos. */
function safeSvg(buf) {
  const s = buf.toString('utf8');
  if (/<script|<foreignObject|<iframe|<embed|<object|\son[a-z]+\s*=|javascript:|data:text\/html|<!ENTITY/i.test(s)) return false;
  if (/(?:href|src)\s*=\s*["']\s*(?!#|data:image\/)/i.test(s)) return false;
  return true;
}

const slug = (name) => String(name || 'arquivo').replace(/\.[^.]+$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'arquivo';

function saveLogo(buf) {
  if (buf.length > LIMITS.logo) throw new Error('A logo pode ter no máximo 2 MB.');
  const kind = sniff(buf);
  if (!['png', 'webp', 'jpg', 'svg'].includes(kind)) throw new Error('Envie a logo em PNG, WebP, JPG ou SVG.');
  if (kind === 'svg' && !safeSvg(buf)) throw new Error('Este SVG tem scripts ou links externos. Exporte como SVG simples ou PNG.');
  for (const f of fs.readdirSync(BRAND_DIR)) if (/^logo\./.test(f)) fs.unlinkSync(path.join(BRAND_DIR, f));
  const file = `logo.${kind}`;
  fs.writeFileSync(path.join(BRAND_DIR, file), buf);
  return file;
}
function removeLogo() { for (const f of fs.readdirSync(BRAND_DIR)) if (/^logo\./.test(f)) fs.unlinkSync(path.join(BRAND_DIR, f)); }

function saveMedia(buf, originalName, kindWanted) {
  const kind = sniff(buf);
  const sound = ['wav', 'mp3', 'ogg'].includes(kind);
  const visual = ['png', 'gif', 'webp', 'jpg', 'webm', 'mp4'].includes(kind);
  if (kindWanted === 'sound' && !sound) throw new Error('Envie o som em MP3, WAV ou OGG.');
  if (kindWanted === 'visual' && !visual) throw new Error('Envie imagem (PNG, GIF, WebP, JPG) ou vídeo (WebM, MP4).');
  if (buf.length > LIMITS[kindWanted]) throw new Error(`Arquivo grande demais (máx. ${LIMITS[kindWanted] / 1024 / 1024} MB).`);
  const name = `${slug(originalName)}-${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 6)}.${kind}`;
  fs.writeFileSync(path.join(sound ? SOUND_DIR : MEDIA_DIR, name), buf);
  return sound ? `custom/${name}` : name;
}

function listMedia() {
  const vis = fs.readdirSync(MEDIA_DIR).filter((f) => /\.(png|gif|webp|jpg|webm|mp4)$/i.test(f));
  const snd = fs.readdirSync(SOUND_DIR).filter((f) => /\.(wav|mp3|ogg)$/i.test(f)).map((f) => `custom/${f}`);
  return { visual: vis, sounds: snd };
}
function removeMedia(name) {
  const n = String(name || '');
  const m = /^(custom\/)?([a-z0-9-]{1,60}\.(wav|mp3|ogg|png|gif|webp|jpg|webm|mp4))$/i.exec(n);
  if (!m) throw new Error('Nome inválido');
  const p = path.join(m[1] ? SOUND_DIR : MEDIA_DIR, m[2]);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', webm: 'video/webm', mp4: 'video/mp4' };
/** Envia um arquivo da pasta com cabeçalhos seguros (CSP bloqueia qualquer script, inclusive em SVG). */
function serve(dir, re) {
  return (req, res) => {
    const name = String(req.params.file || '');
    if (!re.test(name)) return res.status(404).end();
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) return res.status(404).end();
    const ext = name.split('.').pop().toLowerCase();
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(p);
  };
}

module.exports = { BRAND_DIR, MEDIA_DIR, SOUND_DIR, sniff, safeSvg, saveLogo, removeLogo, saveMedia, listMedia, removeMedia, serve };
