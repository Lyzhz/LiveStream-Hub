'use strict';
/**
 * LivePix (doações via Pix) pela API oficial — https://docs.livepix.gg/api
 *
 *  - Autenticação: OAuth2 client credentials (o próprio app do streamer; não precisa de login no navegador).
 *  - Tempo real: webhook registrado pela API apontando para o túnel (/webhooks/livepix/<segredo>).
 *    O webhook da LivePix só manda o ID (sem nome/valor e sem assinatura), então o servidor sempre
 *    busca a mensagem na API — um ID falso simplesmente não existe lá.
 *  - Reserva: consulta periódica das últimas mensagens (funciona mesmo sem túnel).
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const bus = require('../bus');
const settings = require('../settings');
const { http, HttpError } = require('../oauth');
const log = require('../logger').createLogger('livepix');

const STATE_FILE = path.join(config.dataDir, 'livepix.json');

function money(cents, currency = 'BRL') {
  const v = Number(cents) / 100;
  try { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: currency || 'BRL' }).format(v); } catch { return `R$ ${v.toFixed(2).replace('.', ',')}`; }
}

class LivePix {
  constructor() {
    this.token = null; this.tokenExp = 0; this.scopeOk = true;
    this.seen = new Set(); this.baselineDone = false;
    this.webhookId = null; this.webhookUrl = null; this.lastError = null; this.lastEventAt = null; this.mode = null;
    let st = {}; try { st = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { /* primeiro uso */ }
    this.secret = st.secret || crypto.randomBytes(18).toString('hex');
    this.webhookId = st.webhookId || null;
    this.persist();
  }
  get configured() { return !!(config.livepix.clientId && config.livepix.clientSecret); }
  persist() { try { fs.writeFileSync(STATE_FILE, JSON.stringify({ secret: this.secret, webhookId: this.webhookId }), 'utf8'); } catch { /* ignore */ } }

  status() {
    return { configured: this.configured, authorized: !!this.token, mode: this.mode, webhook: !!this.webhookId && !!this.webhookUrl, lastError: this.lastError, lastEventAt: this.lastEventAt, enabled: settings.get().livepix.enabled };
  }

  async getToken() {
    if (this.token && Date.now() < this.tokenExp - 60000) return this.token;
    const form = { grant_type: 'client_credentials', client_id: config.livepix.clientId, client_secret: config.livepix.clientSecret };
    if (this.scopeOk && config.livepix.scope) form.scope = config.livepix.scope;
    let r = await http(`${config.livepix.oauthBase}/oauth2/token`, { method: 'POST', form });
    if (!r.ok && form.scope && (r.status === 400 || r.status === 401) && /scope/i.test(JSON.stringify(r.data || ''))) {
      // App criado com outras permissões: tenta sem pedir escopos (recebe os que o app tem)
      this.scopeOk = false; delete form.scope;
      r = await http(`${config.livepix.oauthBase}/oauth2/token`, { method: 'POST', form });
    }
    if (!r.ok) { this.token = null; throw new HttpError('LivePix token', r); }
    this.token = r.data.access_token; this.tokenExp = Date.now() + (Number(r.data.expires_in) || 3600) * 1000;
    return this.token;
  }
  async api(pathname, opts = {}) {
    const tok = await this.getToken();
    const r = await http(`${config.livepix.apiBase}${pathname}`, { ...opts, headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json', ...(opts.headers || {}) } });
    if (r.status === 401) { this.token = null; }
    if (!r.ok) throw new HttpError(`LivePix ${opts.method || 'GET'} ${pathname.split('?')[0]}`, r);
    return r.data;
  }

  start() {
    if (!this.configured) { log.info('LivePix não configurado (LIVEPIX_CLIENT_ID/SECRET vazios).'); return; }
    this.poll();
    this.pollTimer = setInterval(() => this.poll(), config.livepix.pollSec * 1000);
  }
  stop() { clearInterval(this.pollTimer); }

  /** Registra (ou troca) o webhook quando há endereço público. */
  async syncWebhook() {
    if (!this.configured || !config.publicBaseUrl) return;
    const url = `${config.publicBaseUrl}/webhooks/livepix/${this.secret}`;
    if (this.webhookUrl === url && this.webhookId) return;
    try {
      // remove webhooks antigos deste servidor (endereços de túnel que já mudaram)
      const list = await this.api('/v2/webhooks').catch(() => null);
      for (const w of (list && list.data) || []) {
        if (w.url && w.url.includes(`/webhooks/livepix/${this.secret}`) && w.url !== url) await this.api(`/v2/webhooks/${encodeURIComponent(w.id)}`, { method: 'DELETE' }).catch(() => {});
      }
      const existing = ((list && list.data) || []).find((w) => w.url === url);
      if (existing) this.webhookId = existing.id;
      else { const r = await this.api('/v2/webhooks', { method: 'POST', json: { url } }); this.webhookId = r && r.data && r.data.id; }
      this.webhookUrl = url; this.mode = 'webhook'; this.persist(); this.lastError = null;
      log.info('Webhook LivePix registrado no endereço do túnel.');
    } catch (err) {
      this.mode = 'polling';
      this.lastError = `Não foi possível registrar o webhook (seguindo por consulta a cada ${config.livepix.pollSec}s): ${err.message}`;
      log.warn(this.lastError);
    }
  }

  /** Consulta as últimas mensagens; a primeira rodada só marca as existentes (não toca alerta antigo). */
  async poll() {
    if (!settings.get().livepix.enabled) return;
    try {
      const r = await this.api('/v2/messages?page=1&limit=20');
      const items = (r && r.data) || [];
      if (!this.baselineDone) { items.forEach((m) => this.seen.add(m.id)); this.baselineDone = true; if (!this.mode) this.mode = 'polling'; this.lastError = null; return; }
      for (const m of items.slice().reverse()) if (!this.seen.has(m.id)) this.emit(m);
      if (this.mode !== 'webhook') this.lastError = null;
    } catch (err) {
      this.lastError = err.status === 401 || err.status === 403
        ? 'A LivePix recusou o acesso. Confira Client ID/Secret e se o app tem permissão para ler mensagens.'
        : err.message;
      log.warn('Falha ao consultar LivePix', err.message);
    }
  }

  emit(m) {
    if (!m || !m.id) return;
    this.seen.add(m.id); if (this.seen.size > 2000) this.seen = new Set([...this.seen].slice(-1000));
    this.lastEventAt = Date.now();
    const lp = settings.get().livepix;
    bus.alert({
      id: m.id, type: 'livepix', platform: 'livepix',
      vars: { user: m.username || 'Anônimo', amount: money(m.amount, m.currency), message: lp.showMessage && !m.flagged ? (m.message || '') : '' },
    });
  }

  /** POST /webhooks/livepix/:secret — responde 200 já e busca a mensagem na API. */
  async webhook(req, res) {
    const given = Buffer.from(String(req.params.secret || ''));
    const want = Buffer.from(this.secret);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return res.status(404).end();
    res.status(200).json({ ok: true });
    const b = req.body || {};
    const resource = b.resource || {};
    if (!settings.get().livepix.enabled || b.event !== 'new' || resource.type !== 'message' || !resource.id) return;
    if (this.seen.has(resource.id)) return;
    try { const r = await this.api(`/v2/messages/${encodeURIComponent(resource.id)}`); this.emit(r && r.data); }
    catch (err) { log.warn('Webhook LivePix: não consegui buscar a mensagem', err.message); }
  }
}

module.exports = new LivePix();
module.exports.money = money;
