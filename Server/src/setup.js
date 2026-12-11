'use strict';
/**
 * Assistente de primeira configuração: grava chaves no Server/.env pelo painel.
 *  - Só aceita uma lista fixa de chaves (nada de variáveis arbitrárias).
 *  - Valores nunca voltam para o navegador: a API só informa se cada chave está preenchida.
 *  - Campo vazio = mantém o valor atual. Quebras de linha são recusadas.
 *  - Antes de gravar, guarda uma cópia em Server/data/env-backups/.
 */
const fs = require('fs');
const path = require('path');
const config = require('./config');

const KEYS = [
  'OBS_WS_URL', 'OBS_WS_PASSWORD',
  'TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET',
  'YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET',
  'KICK_CLIENT_ID', 'KICK_CLIENT_SECRET',
  'LIVEPIX_CLIENT_ID', 'LIVEPIX_CLIENT_SECRET',
];
const SECRET = /SECRET|PASSWORD/;

function readEnv() { try { return fs.readFileSync(config.envFile, 'utf8'); } catch { return ''; } }
function parse(content) {
  const out = {};
  for (const line of content.split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line); if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
  return out;
}

/** Quais chaves estão preenchidas (sem revelar valores; IDs públicos aparecem só no começo). */
function envStatus() {
  const cur = parse(readEnv());
  const keys = {};
  for (const k of KEYS) {
    const v = cur[k] || process.env[k] || '';
    keys[k] = { set: !!v, hint: v && !SECRET.test(k) && k !== 'OBS_WS_URL' ? v.slice(0, 4) + '…' : (k === 'OBS_WS_URL' ? v : '') };
  }
  return { keys, file: config.envFile };
}

/** Grava as chaves permitidas no .env, preservando o resto do arquivo. */
function writeEnv(values) {
  const changes = {};
  for (const [k, v] of Object.entries(values || {})) {
    if (!KEYS.includes(k)) throw new Error(`Chave não permitida: ${k}`);
    const val = String(v ?? '').trim();
    if (!val) continue;
    if (/[\r\n]/.test(val) || val.length > 300) throw new Error(`Valor inválido em ${k}`);
    if (k === 'OBS_WS_URL' && !/^wss?:\/\/[\w.-]+(:\d+)?\/?$/.test(val)) throw new Error('Endereço do OBS inválido (ex.: ws://127.0.0.1:4455)');
    changes[k] = val;
  }
  if (!Object.keys(changes).length) return [];
  let content = readEnv();
  if (content) {
    const dir = path.join(config.dataDir, 'env-backups'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `.env-${new Date().toISOString().replace(/[:.]/g, '-')}`), content, { mode: 0o600 });
    const files = fs.readdirSync(dir).sort(); while (files.length > 10) fs.unlinkSync(path.join(dir, files.shift()));
  }
  const nl = content.includes('\r\n') ? '\r\n' : '\n';
  for (const [k, v] of Object.entries(changes)) {
    const re = new RegExp(`^\\s*${k}\\s*=.*$`, 'm');
    if (re.test(content)) content = content.replace(re, `${k}=${v}`);
    else content += (content && !content.endsWith('\n') ? nl : '') + `${k}=${v}${nl}`;
  }
  fs.writeFileSync(config.envFile, content, { encoding: 'utf8', mode: 0o600 });
  return Object.keys(changes);
}

/** Testa a conexão com o OBS sem mexer na conexão principal. */
async function testObs(url, password) {
  const { OBSWebSocket } = require('obs-websocket-js');
  const o = new OBSWebSocket();
  try {
    const info = await Promise.race([o.connect(url || config.obs.url, password || config.obs.password || undefined), new Promise((_, rej) => setTimeout(() => rej(new Error('tempo esgotado')), 5000))]);
    return { ok: true, version: info.obsWebSocketVersion };
  } catch (err) {
    return { ok: false, error: /auth/i.test(err.message) ? 'Senha incorreta.' : `Não conectou: ${err.message}. Confira se o OBS está aberto e o WebSocket ativado.` };
  } finally { try { await o.disconnect(); } catch { /* ignore */ } }
}

module.exports = { KEYS, envStatus, writeEnv, testObs, parse };
