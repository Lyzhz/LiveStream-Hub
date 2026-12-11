'use strict';
/**
 * Kick — API oficial (https://docs.kick.com / KickEngineering/KickDevDocs):
 *  - OAuth 2.1 com PKCE S256 em id.kick.com (refresh token rotativo).
 *  - Eventos chegam SOMENTE por webhook HTTPS público (a Kick não oferece socket oficial).
 *    O servidor verifica a assinatura RSA-SHA256 (Kick-Event-Signature sobre "id.timestamp.corpo")
 *    com a chave pública obtida em /public/v1/public-key, rejeita replays e entregas duplicadas.
 *  - GET /public/v1/channels para o estado da live e categoria ("Jogando agora").
 */
const crypto = require('crypto');
const config = require('../config');
const store = require('../secure-store');
const bus = require('../bus');
const nowPlaying = require('../nowplaying');
const { http, HttpError } = require('../oauth');
const tunnel = require('../tunnel');
const log = require('../logger').createLogger('kick');

const EVENTS = ['chat.message.sent', 'channel.followed', 'channel.subscription.new', 'channel.subscription.renewal', 'channel.subscription.gifts', 'livestream.status.updated', 'livestream.metadata.updated', 'kicks.gifted', 'moderation.banned'];
const BADGES = { broadcaster: 'broadcaster', moderator: 'moderator', vip: 'vip', subscriber: 'subscriber', founder: 'subscriber', og: 'vip', verified: 'verified' };
const MAX_SKEW_MS = 10 * 60 * 1000;

class KickProvider {
  constructor() {
    this.cfg = config.kick;
    this.publicKey = null; this.publicKeyAt = 0;
    this.lastWebhookAt = null; this.lastError = null; this.subscribed = [];
  }

  get redirectUri() { return `${config.localBaseUrl}/auth/kick/callback`; }
  get tokens() { return store.get('kick'); }
  get configured() { return !!(this.cfg.clientId && this.cfg.clientSecret); }

  status() {
    return {
      configured: this.configured,
      authorized: !!this.tokens,
      login: this.tokens?.slug || this.tokens?.name || null,
      webhookUrl: config.publicBaseUrl ? `${config.publicBaseUrl}/webhooks/kick` : null,
      webhookReady: !!config.publicBaseUrl && this.subscribed.length > 0,
      lastWebhookAt: this.lastWebhookAt,
      subscribed: this.subscribed,
      lastError: this.lastError,
    };
  }

  authUrl(state, challenge) {
    const q = new URLSearchParams({ client_id: this.cfg.clientId, response_type: 'code', redirect_uri: this.redirectUri, scope: this.cfg.scopes.join(' '), state, code_challenge: challenge, code_challenge_method: 'S256' });
    return `${this.cfg.idBase}/oauth/authorize?${q}`;
  }

  async handleCallback(code, verifier) {
    const res = await http(`${this.cfg.idBase}/oauth/token`, { method: 'POST', form: { grant_type: 'authorization_code', client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, redirect_uri: this.redirectUri, code_verifier: verifier, code } });
    if (!res.ok) throw new HttpError('Troca de código Kick', res);
    this.save(res.data);
    await this.loadIdentity();
    log.info(`Conta Kick conectada: ${this.tokens.slug || this.tokens.name}`);
    this.start();
  }

  save(data, extra = {}) {
    const prev = this.tokens || {};
    store.set('kick', { ...prev, ...extra, accessToken: data.access_token, refreshToken: data.refresh_token || prev.refreshToken, expiresAt: Date.now() + (data.expires_in || 3600) * 1000, scope: data.scope || prev.scope });
  }

  async refresh() {
    const t = this.tokens;
    if (!t?.refreshToken) throw new Error('Sem refresh token da Kick.');
    const res = await http(`${this.cfg.idBase}/oauth/token`, { method: 'POST', form: { grant_type: 'refresh_token', client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, refresh_token: t.refreshToken } });
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) { store.remove('kick'); this.lastError = 'Autorização Kick expirada. Reconecte no painel.'; }
      throw new HttpError('Renovação do token Kick', res);
    }
    this.save(res.data);
  }

  async token() {
    const t = this.tokens; if (!t) throw new Error('Kick não conectada');
    if (t.expiresAt - Date.now() < 5 * 60 * 1000) await this.refresh();
    return this.tokens.accessToken;
  }

  async api(path, { method = 'GET', query, json } = {}, retried = false) {
    const url = `${this.cfg.apiBase}${path}${query ? `?${query}` : ''}`;
    const res = await http(url, { method, json, headers: { Authorization: `Bearer ${await this.token()}`, Accept: 'application/json' } });
    if (res.status === 401 && !retried) { await this.refresh(); return this.api(path, { method, query, json }, true); }
    if (!res.ok) throw new HttpError(`Kick ${method} ${path}`, res);
    return res.data;
  }

  async loadIdentity() {
    const u = await this.api('/users');
    const me = u.data?.[0] || {};
    const ch = await this.api('/channels');
    const c = ch.data?.[0] || {};
    store.set('kick', { ...this.tokens, userId: me.user_id || c.broadcaster_user_id, name: me.name, slug: c.slug });
  }

  start() {
    clearInterval(this.pollTimer);
    if (!this.configured) { log.info('KICK_CLIENT_ID/SECRET ausentes — integração em espera.'); return; }
    if (!this.tokens) { log.info('Conta Kick não conectada — abra o painel e clique em "Conectar Kick".'); return; }
    this.trySubscribe();
    this.pollChannel();
    this.pollTimer = setInterval(() => this.pollChannel(), 90 * 1000);
  }

  /** Assina os eventos assim que existir endereço público; tenta de novo a cada 2 min se a Kick recusar. */
  trySubscribe() {
    clearTimeout(this.subTimer);
    if (!this.configured || !this.tokens) return;
    if (!config.publicBaseUrl) { this.subscribed = []; log.info('Kick: aguardando o endereço público (túnel) para assinar os eventos.'); return; }
    this.syncSubscriptions().then(() => { this.lastError = null; }).catch((err) => {
      this.subscribed = [];
      this.lastError = err.status === 400
        ? 'A Kick recusou a assinatura de eventos. No app da Kick, ative "Webhooks" e cole o endereço do webhook mostrado abaixo; depois clique em "Já colei".'
        : err.message;
      log.warn('Falha ao assinar eventos Kick', err.message);
      this.subTimer = setTimeout(() => this.trySubscribe(), 2 * 60 * 1000);
    });
  }

  async syncSubscriptions() {
    const existing = await this.api('/events/subscriptions');
    const have = new Set((existing.data || []).map((s) => s.event));
    const missing = EVENTS.filter((e) => !have.has(e));
    if (missing.length) {
      const res = await this.api('/events/subscriptions', { method: 'POST', json: { method: 'webhook', events: missing.map((name) => ({ name, version: 1 })) } });
      const failed = (res.data || []).filter((r) => r.error);
      failed.forEach((f) => log.warn(`Assinatura Kick falhou: ${f.name}`, f.error));
    }
    this.subscribed = EVENTS;
    log.info(`Eventos Kick assinados (${EVENTS.length}).`);
  }

  async pollChannel() {
    try {
      const ch = await this.api('/channels');
      const c = ch.data?.[0];
      if (c) nowPlaying.update('kick', { live: !!c.stream?.is_live, category: c.category?.name || null, title: c.stream_title });
    } catch (err) { nowPlaying.markError('kick', err.message); log.warn('Falha ao consultar canal Kick', err.message); }
  }

  // ------------------------------------------------------------------ webhooks
  async getPublicKey(force = false) {
    if (this.publicKey && !force) return this.publicKey;
    if (force && Date.now() - this.publicKeyAt < 60 * 1000) return this.publicKey; // no máx. 1 refetch/min
    const res = await http(this.cfg.publicKeyUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new HttpError('Chave pública Kick', res);
    const pem = res.data?.data?.public_key || res.data?.public_key || res.data?.raw;
    if (!pem || !pem.includes('PUBLIC KEY')) throw new Error('Resposta inesperada ao obter a chave pública da Kick');
    this.publicKey = pem; this.publicKeyAt = Date.now();
    return pem;
  }

  verifySignature(pem, id, ts, rawBody, signatureB64) {
    try {
      const v = crypto.createVerify('RSA-SHA256');
      v.update(`${id}.${ts}.`); v.update(rawBody); v.end();
      return v.verify(pem, Buffer.from(signatureB64, 'base64'));
    } catch { return false; }
  }

  /** Express handler (body cru). Responde rápido; processa depois. */
  async webhook(req, res) {
    const id = req.get('Kick-Event-Message-Id');
    const ts = req.get('Kick-Event-Message-Timestamp');
    const sig = req.get('Kick-Event-Signature');
    const type = req.get('Kick-Event-Type');
    const raw = req.body;
    if (!id || !ts || !sig || !type || !Buffer.isBuffer(raw)) return res.status(400).end();
    const when = Date.parse(ts);
    if (!Number.isFinite(when) || Math.abs(Date.now() - when) > MAX_SKEW_MS) { log.warn('Webhook Kick rejeitado: timestamp fora da janela'); return res.status(400).end(); }
    let ok = false;
    try {
      ok = this.verifySignature(await this.getPublicKey(), id, ts, raw, sig);
      if (!ok) ok = this.verifySignature(await this.getPublicKey(true), id, ts, raw, sig); // chave pode ter sido rotacionada
    } catch (err) { log.error('Não foi possível validar webhook Kick', err.message); return res.status(503).end(); }
    if (!ok) { log.warn('Webhook Kick com assinatura inválida rejeitado.'); return res.status(401).end(); }
    res.status(200).end();
    if (bus.isDuplicate(`kick:${id}`)) return;
    this.lastWebhookAt = Date.now();
    tunnel.confirm();
    let body; try { body = JSON.parse(raw.toString('utf8')); } catch { return; }
    try { this.handle(type, body, id); } catch (err) { log.error(`Falha ao tratar ${type}`, err); }
  }

  handle(type, e, deliveryId) {
    switch (type) {
      case 'chat.message.sent': {
        const content = String(e.content || '');
        const fragments = [];
        const re = /\[emote:(\d+):([^\]]+)\]/g; let last = 0; let m;
        while ((m = re.exec(content))) {
          if (m.index > last) fragments.push({ type: 'text', text: content.slice(last, m.index) });
          fragments.push({ type: 'emote', text: m[2] });
          last = re.lastIndex;
        }
        if (last < content.length) fragments.push({ type: 'text', text: content.slice(last) });
        const s = e.sender || {};
        return bus.chat({ platform: 'kick', id: e.message_id, userId: s.user_id, user: s.username, color: s.identity?.username_color, badges: (s.identity?.badges || []).map((b) => BADGES[b.type]).filter(Boolean), text: content.replace(re, '$2'), fragments });
      }
      case 'channel.followed':
        return bus.alert({ id: deliveryId, type: 'follow', platform: 'kick', vars: { user: e.follower?.username } });
      case 'channel.subscription.new':
        return bus.alert({ id: deliveryId, type: 'sub', platform: 'kick', vars: { user: e.subscriber?.username, tier: '' } });
      case 'channel.subscription.renewal':
        return bus.alert({ id: deliveryId, type: 'resub', platform: 'kick', vars: { user: e.subscriber?.username, months: e.duration } });
      case 'channel.subscription.gifts':
        return bus.alert({ id: deliveryId, type: 'giftsub', platform: 'kick', vars: { user: e.gifter?.is_anonymous || !e.gifter?.username ? 'Anônimo' : e.gifter.username, count: (e.giftees || []).length } });
      case 'kicks.gifted':
        return bus.alert({ id: deliveryId, type: 'kicks', platform: 'kick', vars: { user: e.sender?.username, amount: `${e.gift?.amount ?? ''} Kicks`, message: e.gift?.message || '' } });
      case 'livestream.status.updated':
        nowPlaying.update('kick', { live: !!e.is_live, title: e.title });
        if (e.is_live) this.pollChannel();
        return undefined;
      case 'livestream.metadata.updated':
        return nowPlaying.update('kick', { category: e.metadata?.category?.name || null, title: e.metadata?.title });
      case 'moderation.banned':
        return bus.chatClearUser('kick', e.banned_user?.user_id);
      default: return undefined;
    }
  }

  async disconnect() {
    clearInterval(this.pollTimer); clearTimeout(this.subTimer);
    const t = this.tokens;
    if (t?.accessToken) { try { await http(`${this.cfg.idBase}/oauth/revoke`, { method: 'POST', form: { token: t.accessToken, token_hint_type: 'access_token' } }); } catch { /* ignore */ } }
    store.remove('kick');
    nowPlaying.update('kick', { live: false });
  }
}

module.exports = new KickProvider();
