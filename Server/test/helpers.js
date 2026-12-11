'use strict';
/** Ambiente isolado para cada arquivo de teste (rodam em processos separados). */
const fs = require('fs');
const os = require('os');
const path = require('path');

function isolate(extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyzard-test-'));
  fs.writeFileSync(path.join(dir, '.env'), '');
  Object.assign(process.env, {
    LYZARD_ENV_FILE: path.join(dir, '.env'), LYZARD_DATA_DIR: path.join(dir, 'data'), LYZARD_LOG_DIR: path.join(dir, 'logs'),
    LOG_LEVEL: 'error', OBS_AUTO_CONNECT: 'false', TUNNEL: 'off', PUBLIC_BASE_URL: '', PORT: String(40000 + Math.floor(Math.random() * 20000)),
  }, extraEnv);
  return dir;
}

/** Cliente WS que coleta mensagens do barramento. */
function collector(bus) {
  const got = [];
  const fake = { readyState: 1, send: (m) => got.push(JSON.parse(m)), on() {}, ping() {} };
  bus.clients.add(fake);
  return { got, of: (type) => got.filter((m) => m.type === type).map((m) => m.payload), clear: () => (got.length = 0) };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000, step = 25) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await wait(step); }
  throw new Error('condição não atingida a tempo');
}

module.exports = { isolate, collector, wait, until };
