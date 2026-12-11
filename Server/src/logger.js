'use strict';
/** Logger simples com níveis, saída em console e arquivo diário em Server/logs. Nunca registra segredos. */
const fs = require('fs');
const path = require('path');
const config = require('./config');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[config.logLevel] || LEVELS.info;
const recent = []; // últimas linhas para o painel
const SECRET_PATTERNS = [
  /(access_token|refresh_token|client_secret|password|Authorization)(["'=:\s]+)([^"'\s&,}]+)/gi,
  /(Bearer\s+)[A-Za-z0-9._\-]+/g,
];

function redact(text) {
  return String(text)
    .replace(SECRET_PATTERNS[1], '$1***')
    .replace(SECRET_PATTERNS[0], (m, key, sep) => `${key}${sep}***`);
}

function write(level, scope, msg, extra) {
  if (LEVELS[level] < threshold) return;
  const ts = new Date().toISOString();
  let line = `${ts} [${level.toUpperCase()}] [${scope}] ${msg}`;
  if (extra !== undefined) {
    const detail = extra instanceof Error ? (extra.stack || extra.message) : (typeof extra === 'string' ? extra : JSON.stringify(extra));
    line += ` | ${detail}`;
  }
  line = redact(line);
  recent.push({ ts, level, scope, msg: redact(msg) });
  if (recent.length > 300) recent.shift();
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
  try {
    const file = path.join(config.logDir, `lyzard-${ts.slice(0, 10)}.log`);
    fs.appendFileSync(file, line + '\n', 'utf8');
  } catch { /* disco cheio ou sem permissão: ignora */ }
}

function createLogger(scope) {
  return {
    debug: (m, e) => write('debug', scope, m, e),
    info: (m, e) => write('info', scope, m, e),
    warn: (m, e) => write('warn', scope, m, e),
    error: (m, e) => write('error', scope, m, e),
  };
}

module.exports = { createLogger, recent, redact };
