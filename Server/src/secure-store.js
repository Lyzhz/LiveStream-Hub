'use strict';
/**
 * Armazenamento criptografado (AES-256-GCM) dos tokens OAuth em Server/data/tokens.enc.
 * A chave vem de LYZARD_SECRET_KEY (.env). Tokens nunca são enviados ao frontend.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const log = require('./logger').createLogger('store');

const FILE = path.join(config.dataDir, 'tokens.enc');
const KEY = Buffer.from(config.secretKey, 'hex');
let cache = null;

function load() {
  if (cache) return cache;
  cache = {};
  if (!fs.existsSync(FILE)) return cache;
  try {
    const raw = fs.readFileSync(FILE);
    const iv = raw.subarray(0, 12), tag = raw.subarray(12, 28), data = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
    decipher.setAuthTag(tag);
    cache = JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'));
  } catch (err) {
    log.error('Não foi possível ler tokens.enc (chave diferente ou arquivo corrompido). Reconecte as contas no painel.', err.message);
    cache = {};
  }
  return cache;
}

function persist() {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(cache), 'utf8'), cipher.final()]);
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, Buffer.concat([iv, cipher.getAuthTag(), data]), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

module.exports = {
  get(name) { return load()[name] || null; },
  set(name, value) { load()[name] = value; persist(); },
  remove(name) { load(); delete cache[name]; persist(); },
};
