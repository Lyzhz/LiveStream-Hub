'use strict';
/**
 * Twitch — integração oficial:
 *  - OAuth Authorization Code (token de usuário, renovação automática, validação a cada hora)
 *  - EventSub via WebSocket (wss://eventsub.wss.twitch.tv/ws): follow, sub, resub, gift, cheer, raid,
 *    channel.update (categoria), stream.online/offline, chat (channel.chat.message) e moderação do chat.
 *  - Helix /streams e /channels para o estado inicial e como verificação periódica do "Jogando agora".
 */
const WebSocket = require('ws');
const config = require('../config');
const store = require('../secure-store');
const bus = require('../bus');
const nowPlaying = require('../nowplaying');
const { http, HttpError, backoff } = require('../oauth');
const log = require('../logger').createLogger('twitch');

const TIERS = { 1000: 'Tier 1', 2000: 'Tier 2', 3000: 'Tier 3', prime: 'Prime' };
const BADGE_MAP = { broadcaster: 'broadcaster', moderator: 'moderator', vip: 'vip', subscriber: 'subscriber', founder: 'subscriber' };

class TwitchProvider {
  constructor() {
    this.cfg = config.twitch;
    this.ws = null;
    this.sessionId = null;
    this.state = 'idle';
    this.lastError = null;
    this.subscriptionErrors = [];
    this.attempt = 0;
    this.keepaliveMs = 10000;
    this.stopped = false;
  }

  get redirectUri() { return `${config.localBaseUrl}/auth/twitch/callback`; }
  get tokens() { return store.get('twitch'); }
  get configured() { return !!(this.cfg.clientId && this.cfg.clientSecret); }

  status() {
    const t = this.tokens;
    return {
      configured: this.configured,
      authorized: !!t,
      login: t?.login || null,
      eventsub: this.state,
      lastError: this.lastError,
      subscriptionErrors: this.subscriptionErrors,
      lastEventAt: this.lastEventAt || null,
      missingScopes: t ? this.cfg.scopes.filter((s) => !(t.scopes || []).includes(s)) : [],
    };
  }

  authUrl(state) {
    const q = new URLSearchParams({ client_id: this.cfg.clientId, redirect_uri: this.redirectUri, response_type: 'code', scope: this.cfg.scopes.join(' '), state, force_verify: 'true' });
    return `${this.cfg.idBase}/oauth2/authorize?${q}`;
  }

  async handleCallback(code) {
    const res = await http(`${this.cfg.idBase}/oauth2/token`, { method: 'POST', form: { client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, code, grant_type: 'authorization_code', redirect_uri: this.redirectUri } });
    if (!res.ok) throw new HttpError('Troca de código Twitch', res);
    await this.saveTokens(res.data);
    log.info(`Conta Twitch conectada: ${this.tokens.login}`);
    this.restart();
  }

  async saveTokens(data) {
    const v = await http(`${this.cfg.idBase}/oauth2/validate`, { headers: { Authorization: `OAuth ${data.access_token}` } });
    if (!v.ok) throw new HttpError('Validação do token Twitch', v);
    store.set('twitch', {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in || v.data.expires_in || 3600) * 1000,
      scopes: v.data.scopes || data.scope || [],
      userId: v.data.user_id,
      login: v.data.login,
    });
  }

  async refresh() {
    const t = this.tokens;
    if (!t?.refreshToken) throw new Error('Sem refresh token da Twitch. Reconecte a conta no painel.');
    const res = await http(`${this.cfg.idBase}/oauth2/token`, { method: 'POST', form: { client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, grant_type: 'refresh_token', refresh_token: t.refreshToken } });
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) { store.remove('twitch'); this.lastError = 'Autorização expirada/revogada. Reconecte a Twitch no painel.'; }
      throw new HttpError('Renovação do token Twitch', res);
    }
    await this.saveTokens(res.data);
    log.info('Token Twitch renovado.');
  }

  async token() {
    const t = this.tokens;
    if (!t) throw new Error('Twitch não conectada');
    if (t.expiresAt - Date.now() < 5 * 60 * 1000) await this.refresh();
    return this.tokens.accessToken;
  }

  async helix(path, { method = 'GET', query, json } = {}, retried = false) {
    const url = `${this.cfg.apiBase}${path}${query ? `?${new URLSearchParams(query)}` : ''}`;
    const res = await http(url, { method, json, headers: { 'Client-Id': this.cfg.clientId, Authorization: `Bearer ${await this.token()}` } });
    if (res.status === 401 && !retried) { await this.refresh(); return this.helix(path, { method, query, json }, true); }
    if (!res.ok) throw new HttpError(`Helix ${method} ${path}`, res);
    return res.data;
  }

  // ------------------------------------------------------------------ ciclo de vida
  start() {
    this.stopped = false;
    if (!this.configured) { this.state = 'not-configured'; log.info('TWITCH_CLIENT_ID/SECRET ausentes — integração em espera.'); return; }
    if (!this.tokens) { this.state = 'not-authorized'; log.info('Conta Twitch não conectada — abra o painel e clique em "Conectar Twitch".'); return; }
    this.connect(this.cfg.eventSubUrl);
    this.pollStream();
    clearInterval(this.pollTimer); this.pollTimer = setInterval(() => this.pollStream(), 90 * 1000);
    clearInterval(this.validateTimer); this.validateTimer = setInterval(() => this.validate(), 60 * 60 * 1000);
  }

  stop() {
    this.stopped = true;
    clearInterval(this.pollTimer); clearInterval(this.validateTimer); clearTimeout(this.reconnectTimer); clearTimeout(this.kaTimer);
    try { this.ws?.close(1000); } catch { /* ignore */ }
    this.ws = null; this.state = 'stopped';
  }

  restart() { this.stop(); this.start(); }

  async validate() {
    // Exigência da Twitch: validar tokens de usuário periodicamente.
    try {
      const res = await http(`${this.cfg.idBase}/oauth2/validate`, { headers: { Authorization: `OAuth ${await this.token()}` } });
      if (res.status === 401) await this.refresh();
    } catch (err) { log.warn('Validação periódica falhou', err.message); }
  }

  connect(url, isReconnect = false) {
    if (this.stopped) return;
    this.state = isReconnect ? 'reconnecting' : 'connecting';
    const ws = new WebSocket(url);
    const previous = this.ws;
    ws.on('message', (raw) => this.onMessage(ws, raw, isReconnect, previous));
    ws.on('error', (err) => { this.lastError = `EventSub: ${err.message}`; log.warn('Erro no EventSub', err.message); });
    ws.on('close', (code) => {
      if (ws !== this.ws || this.stopped) return; // conexão antiga substituída por reconnect_url
      this.state = 'disconnected';
      clearTimeout(this.kaTimer);
      const delay = backoff(this.attempt++);
      log.warn(`EventSub desconectado (código ${code}). Reconectando em ${Math.round(delay / 1000)}s.`);
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connect(this.cfg.eventSubUrl), delay);
    });
    if (!isReconnect) this.ws = ws; else this.pendingWs = ws;
  }

  armKeepalive(ws) {
    clearTimeout(this.kaTimer);
    this.kaTimer = setTimeout(() => {
      log.warn('Keepalive do EventSub expirou — forçando reconexão.');
      try { ws.terminate(); } catch { /* ignore */ }
    }, this.keepaliveMs + 5000);
  }

  async onMessage(ws, raw, isReconnect, previous) {
    let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
    const type = msg.metadata?.message_type;
    if (type === 'session_welcome') {
      this.sessionId = msg.payload.session.id;
      this.keepaliveMs = (msg.payload.session.keepalive_timeout_seconds || 10) * 1000;
      this.attempt = 0;
      this.lastError = null;
      if (isReconnect) {
        this.ws = ws; this.pendingWs = null;
        try { previous?.close(1000); } catch { /* ignore */ }
        this.state = 'connected';
        log.info('EventSub reconectado (assinaturas mantidas).');
      } else {
        this.state = 'subscribing';
        await this.subscribeAll();
        this.state = 'connected';
      }
      this.armKeepalive(this.ws);
      return;
    }
    if (ws !== this.ws && ws !== this.pendingWs) return;
    if (type === 'session_keepalive') return this.armKeepalive(ws);
    if (type === 'session_reconnect') {
      log.info('Twitch pediu reconexão do EventSub (manutenção).');
      return this.connect(msg.payload.session.reconnect_url, true);
    }
    if (type === 'revocation') {
      const st = msg.payload.subscription;
      this.lastError = `Assinatura ${st.type} revogada (${st.status}).`;
      log.warn(this.lastError);
      return;
    }
    if (type === 'notification') {
      this.armKeepalive(ws);
      if (bus.isDuplicate(`twitch:${msg.metadata.message_id}`)) return;
      this.lastEventAt = Date.now();
      try { this.handle(msg.payload.subscription.type, msg.payload.event); }
      catch (err) { log.error(`Falha ao tratar ${msg.payload.subscription.type}`, err); }
    }
  }

  subscriptionList() {
    const id = this.tokens.userId;
    return [
      ['channel.follow', '2', { broadcaster_user_id: id, moderator_user_id: id }],
      ['channel.subscribe', '1', { broadcaster_user_id: id }],
      ['channel.subscription.message', '1', { broadcaster_user_id: id }],
      ['channel.subscription.gift', '1', { broadcaster_user_id: id }],
      ['channel.cheer', '1', { broadcaster_user_id: id }],
      ['channel.raid', '1', { to_broadcaster_user_id: id }],
      ['channel.update', '2', { broadcaster_user_id: id }],
      ['stream.online', '1', { broadcaster_user_id: id }],
      ['stream.offline', '1', { broadcaster_user_id: id }],
      ['channel.chat.message', '1', { broadcaster_user_id: id, user_id: id }],
      ['channel.chat.message_delete', '1', { broadcaster_user_id: id, user_id: id }],
      ['channel.chat.clear', '1', { broadcaster_user_id: id, user_id: id }],
      ['channel.chat.clear_user_messages', '1', { broadcaster_user_id: id, user_id: id }],
    ];
  }

  async subscribeAll() {
    this.subscriptionErrors = [];
    // Precisa acontecer em até 10 s após o welcome: dispara em paralelo.
    await Promise.all(this.subscriptionList().map(async ([type, version, condition]) => {
      try {
        await this.helix('/eventsub/subscriptions', { method: 'POST', json: { type, version, condition, transport: { method: 'websocket', session_id: this.sessionId } } });
      } catch (err) {
        if (err.status === 409) return; // já existe
        this.subscriptionErrors.push({ type, error: err.message });
        log.warn(`Não foi possível assinar ${type}`, err.message);
      }
    }));
    log.info(`EventSub ativo (${this.subscriptionList().length - this.subscriptionErrors.length} assinaturas).`);
  }

  handle(type, e) {
    const user = (u) => u || 'Anônimo';
    switch (type) {
      case 'channel.follow':
        return bus.alert({ type: 'follow', platform: 'twitch', vars: { user: e.user_name } });
      case 'channel.subscribe':
        if (e.is_gift) return; // coberto por channel.subscription.gift
        return bus.alert({ type: 'sub', platform: 'twitch', vars: { user: e.user_name, tier: TIERS[e.tier] || '' } });
      case 'channel.subscription.message':
        return bus.alert({ type: 'resub', platform: 'twitch', vars: { user: e.user_name, months: e.cumulative_months, tier: TIERS[e.tier] || '', message: e.message?.text || '' } });
      case 'channel.subscription.gift':
        return bus.alert({ type: 'giftsub', platform: 'twitch', vars: { user: e.is_anonymous ? 'Anônimo' : user(e.user_name), count: e.total, tier: TIERS[e.tier] || '' } });
      case 'channel.cheer':
        return bus.alert({ type: 'cheer', platform: 'twitch', vars: { user: e.is_anonymous ? 'Anônimo' : user(e.user_name), amount: `${e.bits} bits`, message: (e.message || '').replace(/\b(cheer|Cheer)\d+\b/g, '').trim() } });
      case 'channel.raid':
        return bus.alert({ type: 'raid', platform: 'twitch', vars: { user: e.from_broadcaster_user_name, viewers: e.viewers } });
      case 'channel.update':
        return nowPlaying.update('twitch', { category: e.category_name || null, title: e.title });
      case 'stream.online':
        nowPlaying.update('twitch', { live: true });
        return this.pollStream();
      case 'stream.offline':
        return nowPlaying.update('twitch', { live: false });
      case 'channel.chat.message': {
        const fragments = (e.message?.fragments || []).map((f) => f.type === 'emote' && f.emote?.id
          ? { type: 'emote', text: f.text, url: `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(f.emote.id)}/default/dark/2.0` }
          : { type: 'text', text: f.text });
        return bus.chat({ platform: 'twitch', id: e.message_id, userId: e.chatter_user_id, user: e.chatter_user_name, color: e.color, badges: (e.badges || []).map((b) => BADGE_MAP[b.set_id]).filter(Boolean), text: e.message?.text, fragments });
      }
      case 'channel.chat.message_delete': return bus.chatDelete('twitch', e.message_id);
      case 'channel.chat.clear_user_messages': return bus.chatClearUser('twitch', e.target_user_id);
      case 'channel.chat.clear': return bus.chatClear('twitch');
      default: return undefined;
    }
  }

  /** Estado atual da live + categoria (Helix). Chamado no start, a cada 90 s e no stream.online. */
  async pollStream() {
    if (!this.tokens) return;
    try {
      const id = this.tokens.userId;
      const streams = await this.helix('/streams', { query: { user_id: id } });
      const s = streams.data?.[0];
      if (s) { nowPlaying.update('twitch', { live: true, category: s.game_name || null, title: s.title }); return; }
      const ch = await this.helix('/channels', { query: { broadcaster_id: id } });
      const c = ch.data?.[0];
      nowPlaying.update('twitch', { live: false, category: c?.game_name || null, title: c?.title });
    } catch (err) {
      log.warn('Falha ao consultar estado da live', err.message);
      nowPlaying.markError('twitch', err.message);
    }
  }

  async disconnect() {
    const t = this.tokens; this.stop();
    if (t?.accessToken) { try { await http(`${this.cfg.idBase}/oauth2/revoke`, { method: 'POST', form: { client_id: this.cfg.clientId, token: t.accessToken } }); } catch { /* ignore */ } }
    store.remove('twitch'); this.state = 'not-authorized'; nowPlaying.update('twitch', { live: false });
  }
}

module.exports = new TwitchProvider();
