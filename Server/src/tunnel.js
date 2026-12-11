'use strict';
/**
 * Túnel rápido do Cloudflare (trycloudflare.com) — sem conta e sem domínio.
 *
 * Inicia `cloudflared tunnel --url http://127.0.0.1:PORT`, lê o endereço público que ele imprime
 * e o usa como PUBLIC_BASE_URL enquanto o servidor estiver aberto. O endereço MUDA a cada vez que
 * o túnel é iniciado; quando muda, o painel avisa para colar o novo endereço no app da Kick.
 *
 * Segurança: requisições vindas pelo túnel só alcançam /webhooks/* (ver http/security.js).
 */
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const log = require('./logger').createLogger('tunnel');

const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;
const STATE_FILE = path.join(config.dataDir, 'tunnel.json');

function candidates() {
  const list = [];
  if (config.tunnel.cloudflaredPath) list.push(config.tunnel.cloudflaredPath);
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    list.push(
      path.join(pf86, 'cloudflared', 'cloudflared.exe'),
      path.join(pf, 'cloudflared', 'cloudflared.exe'),
      local && path.join(local, 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
      path.join(config.rootDir, 'Tools', 'cloudflared.exe'),
    );
  }
  list.push('cloudflared'); // PATH
  return list.filter(Boolean);
}

function findCloudflared() {
  for (const c of candidates()) {
    if (c === 'cloudflared') return c; // deixa o spawn tentar pelo PATH
    try { if (fs.existsSync(c)) return c; } catch { /* ignore */ }
  }
  return 'cloudflared';
}

class Tunnel extends EventEmitter {
  constructor() {
    super();
    this.proc = null; this.url = null; this.state = 'off'; this.lastError = null;
    this.confirmedUrl = null; this.restarts = 0; this.stopping = false;
    try { this.confirmedUrl = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).confirmedUrl || null; } catch { /* primeiro uso */ }
  }

  get mode() {
    if (config.tunnel.mode === 'off') return 'off';
    if (config.tunnel.mode === 'quick') return 'quick';
    // auto: só quando não há endereço fixo configurado e a Kick está configurada
    return !config.tunnel.fixedUrl && (config.kick.clientId || config.livepix.clientId) ? 'quick' : 'off';
  }

  status() {
    const url = this.url || config.tunnel.fixedUrl || null;
    return { mode: this.mode, state: this.state, url, webhookUrl: url ? `${url}/webhooks/kick` : null, fixed: !!config.tunnel.fixedUrl, kickConfirmed: !!url && this.confirmedUrl === url, lastError: this.lastError };
  }

  start() {
    if (this.mode !== 'quick' || this.proc) return;
    this.stopping = false;
    const bin = findCloudflared();
    const target = `http://127.0.0.1:${config.port}`;
    this.state = 'starting'; this.lastError = null;
    log.info(`Abrindo túnel rápido do Cloudflare para ${target}…`);
    let proc;
    try {
      const args = ['tunnel', '--no-autoupdate', '--url', target];
      // um .js em CLOUDFLARED_PATH roda com o Node (usado pelos testes automatizados)
      proc = /\.js$/i.test(bin) ? spawn(process.execPath, [bin, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        : spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) { return this.fail(err); }
    this.proc = proc;
    const onData = (buf) => {
      const text = buf.toString();
      const m = text.match(URL_RE);
      if (m && m[0] !== this.url) this.ready(m[0]);
      if (/failed to (?:request|create) quick tunnel|error="[^"]*"/i.test(text) && !this.url) {
        const e = text.match(/error="([^"]+)"/i); if (e) this.lastError = e[1];
      }
    };
    proc.stdout.on('data', onData); proc.stderr.on('data', onData);
    proc.on('error', (err) => this.fail(err));
    proc.on('exit', (code) => {
      this.proc = null;
      if (this.stopping) return;
      const wasUp = !!this.url;
      this.url = null; config.publicBaseUrl = config.tunnel.fixedUrl || '';
      this.state = 'error'; this.lastError = this.lastError || `cloudflared encerrou (código ${code}).`;
      this.emit('change', this.status());
      const wait = Math.min(60, 5 * 2 ** Math.min(this.restarts++, 4));
      log.warn(`Túnel caiu${wasUp ? '' : ' antes de abrir'}. Nova tentativa em ${wait}s.`);
      this.retry = setTimeout(() => this.start(), wait * 1000);
    });
  }

  ready(url) {
    this.url = url; this.state = 'up'; this.lastError = null; this.restarts = 0;
    config.publicBaseUrl = url;
    log.info(`Túnel ativo: ${url}`);
    log.info(`Webhook da Kick: ${url}/webhooks/kick  (cole no app da Kick em kick.com/settings/developer)`);
    this.emit('change', this.status());
    this.emit('ready', url);
  }

  /** Marca o endereço atual como já colado no app da Kick (webhook recebido ou confirmação no painel). */
  confirm() {
    const url = this.url || config.tunnel.fixedUrl;
    if (!url || this.confirmedUrl === url) return;
    this.confirmedUrl = url;
    try { fs.writeFileSync(STATE_FILE, JSON.stringify({ confirmedUrl: url, at: Date.now() }), 'utf8'); } catch { /* ignore */ }
    this.emit('change', this.status());
  }

  fail(err) {
    this.proc = null; this.state = 'missing';
    this.lastError = err.code === 'ENOENT'
      ? 'cloudflared não está instalado. Rode no terminal: winget install --id Cloudflare.cloudflared  (depois reinicie o Lyzard).'
      : err.message;
    log.warn(this.lastError);
    this.emit('change', this.status());
  }

  stop() {
    this.stopping = true; clearTimeout(this.retry);
    if (this.proc) { try { this.proc.kill(); } catch { /* ignore */ } }
    this.proc = null;
  }
}

module.exports = new Tunnel();
