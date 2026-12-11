'use strict';
/**
 * YouTube — APIs oficiais (YouTube Data API v3 / Live Streaming API), autenticação OAuth do Google:
 *  - liveBroadcasts.list(broadcastStatus=active) → liveChatId da live atual.
 *  - liveChatMessages.streamList (conexão de streaming, 5 unidades por conexão) para chat e eventos.
 *    Se o streaming falhar, cai para liveChatMessages.list respeitando pollingIntervalMillis
 *    e um intervalo mínimo que protege a cota diária (10.000 unidades por padrão).
 *  - subscriptions.list(myRecentSubscribers=true) a cada 60 s durante a live → alerta de novo inscrito
 *    (a API só expõe inscritos com inscrições públicas; não existe evento em tempo real oficial).
 */
const config = require('../config');
const store = require('../secure-store');
const bus = require('../bus');
const { http, HttpError, backoff } = require('../oauth');
const log = require('../logger').createLogger('youtube');

const MIN_POLL_MS = 10000;

class YouTubeProvider {
  constructor() {
    this.cfg = config.youtube;
    this.state = 'idle';
    this.liveChatId = null;
    this.pageToken = null;
    this.knownSubscribers = null;
    this.mode = null;
    this.quotaUsedEstimate = 0;
    this.attempt = 0;
  }

  get redirectUri() { return `http://127.0.0.1:${config.port}/auth/youtube/callback`; }
  get tokens() { return store.get('youtube'); }
  get configured() { return !!(this.cfg.clientId && this.cfg.clientSecret); }

  status() {
    return { configured: this.configured, authorized: !!this.tokens, login: this.tokens?.channelTitle || null, state: this.state, mode: this.mode, liveChatId: !!this.liveChatId, quotaUsedEstimate: this.quotaUsedEstimate, lastError: this.lastError || null, lastEventAt: this.lastEventAt || null };
  }

  authUrl(state, challenge) {
    const q = new URLSearchParams({ client_id: this.cfg.clientId, redirect_uri: this.redirectUri, response_type: 'code', scope: this.cfg.scopes.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state, code_challenge: challenge, code_challenge_method: 'S256' });
    return `${this.cfg.authBase}?${q}`;
  }

  async handleCallback(code, verifier) {
    const res = await http(this.cfg.tokenUrl, { method: 'POST', form: { code, client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, redirect_uri: this.redirectUri, grant_type: 'authorization_code', code_verifier: verifier } });
    if (!res.ok) throw new HttpError('Troca de código Google', res);
    store.set('youtube', { accessToken: res.data.access_token, refreshToken: res.data.refresh_token, expiresAt: Date.now() + (res.data.expires_in || 3600) * 1000 });
    const me = await this.api('/channels', { part: 'snippet', mine: 'true' });
    store.set('youtube', { ...this.tokens, channelId: me.items?.[0]?.id, channelTitle: me.items?.[0]?.snippet?.title });
    log.info(`Canal do YouTube conectado: ${this.tokens.channelTitle}`);
    this.restart();
  }

  async refresh() {
    const t = this.tokens;
    if (!t?.refreshToken) throw new Error('Sem refresh token do Google. Reconecte o YouTube.');
    const res = await http(this.cfg.tokenUrl, { method: 'POST', form: { client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, refresh_token: t.refreshToken, grant_type: 'refresh_token' } });
    if (!res.ok) {
      if (res.data?.error === 'invalid_grant') { store.remove('youtube'); this.lastError = 'Autorização do Google expirada/revogada. Reconecte o YouTube (veja a nota sobre "modo de teste" na documentação).'; }
      throw new HttpError('Renovação do token Google', res);
    }
    store.set('youtube', { ...t, accessToken: res.data.access_token, expiresAt: Date.now() + (res.data.expires_in || 3600) * 1000 });
  }

  async token() {
    const t = this.tokens; if (!t) throw new Error('YouTube não conectado');
    if (t.expiresAt - Date.now() < 5 * 60 * 1000) await this.refresh();
    return this.tokens.accessToken;
  }

  async api(path, query, cost = 1, retried = false) {
    const res = await http(`${this.cfg.apiBase}${path}?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${await this.token()}`, Accept: 'application/json' } });
    this.quotaUsedEstimate += cost;
    if (res.status === 401 && !retried) { await this.refresh(); return this.api(path, query, cost, true); }
    if (!res.ok) throw new HttpError(`YouTube ${path}`, res);
    return res.data;
  }

  start() {
    this.stopped = false;
    if (!this.configured) { this.state = 'not-configured'; log.info('YOUTUBE_CLIENT_ID/SECRET ausentes — integração em espera.'); return; }
    if (!this.tokens) { this.state = 'not-authorized'; log.info('YouTube não conectado — abra o painel e clique em "Conectar YouTube".'); return; }
    this.lookForBroadcast();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.findTimer); clearTimeout(this.pollTimer); clearInterval(this.subTimer);
    this.streamAbort?.abort();
    this.liveChatId = null; this.state = 'stopped';
  }

  restart() { this.stop(); this.start(); }

  async lookForBroadcast() {
    if (this.stopped) return;
    this.state = 'waiting-live';
    try {
      const data = await this.api('/liveBroadcasts', { part: 'snippet', broadcastStatus: 'active', broadcastType: 'all', maxResults: '5' });
      const live = (data.items || []).find((b) => b.snippet?.liveChatId);
      if (live) {
        this.liveChatId = live.snippet.liveChatId;
        this.connectedAt = Date.now();
        this.pageToken = null;
        log.info(`Live do YouTube detectada: "${live.snippet.title}"`);
        this.startSubscriberWatch();
        return this.openStream();
      }
      this.lastError = null;
    } catch (err) { this.lastError = err.message; log.warn('Falha ao procurar live ativa', err.message); }
    this.findTimer = setTimeout(() => this.lookForBroadcast(), 60 * 1000);
  }

  liveEnded(reason) {
    log.info(`Chat do YouTube encerrado (${reason}).`);
    this.liveChatId = null; this.streamAbort?.abort(); clearInterval(this.subTimer);
    this.findTimer = setTimeout(() => this.lookForBroadcast(), 30 * 1000);
  }

  /** liveChatMessages.streamList — resposta em streaming com objetos JSON concatenados (array). */
  async openStream() {
    if (this.stopped || !this.liveChatId) return;
    this.state = 'connecting'; this.mode = 'stream';
    this.streamAbort = new AbortController();
    const q = new URLSearchParams({ liveChatId: this.liveChatId, part: 'snippet,authorDetails', maxResults: '500', hl: 'pt-BR' });
    if (this.pageToken) q.set('pageToken', this.pageToken);
    try {
      const res = await fetch(`${this.cfg.apiBase}/liveChat/messages/stream?${q}`, { headers: { Authorization: `Bearer ${await this.token()}`, Accept: 'application/json' }, signal: this.streamAbort.signal });
      this.quotaUsedEstimate += 5;
      if (res.status === 401) { await this.refresh(); return this.openStream(); }
      if (res.status === 403 || res.status === 404) {
        const body = await res.text();
        if (/liveChatEnded|liveChatNotFound|forbidden/i.test(body) && res.status === 404) return this.liveEnded('chat não encontrado');
        log.warn(`streamList indisponível (HTTP ${res.status}); usando consulta periódica.`);
        return this.poll();
      }
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      this.state = 'connected'; this.attempt = 0; this.lastError = null;
      const decoder = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body) {
        buf += decoder.decode(chunk, { stream: true });
        const { objects, rest } = extractJsonObjects(buf);
        buf = rest;
        for (const obj of objects) if (this.consume(obj) === 'ended') return this.liveEnded('live encerrada');
      }
      // conexão terminou normalmente: reabre a partir do último token
      setTimeout(() => this.openStream(), 1000);
    } catch (err) {
      if (this.stopped || err.name === 'AbortError') return;
      this.lastError = `Streaming do chat: ${err.message}`;
      const delay = backoff(this.attempt++, 2000, 60000);
      log.warn(`Streaming do chat do YouTube caiu; reconectando em ${Math.round(delay / 1000)}s`, err.message);
      this.state = 'reconnecting';
      this.pollTimer = setTimeout(() => this.openStream(), delay);
    }
  }

  /** Fallback: liveChatMessages.list (5 unidades por chamada). */
  async poll() {
    if (this.stopped || !this.liveChatId) return;
    this.mode = 'poll'; this.state = 'connected';
    let wait = MIN_POLL_MS;
    try {
      const q = { liveChatId: this.liveChatId, part: 'snippet,authorDetails', maxResults: '500', hl: 'pt-BR' };
      if (this.pageToken) q.pageToken = this.pageToken;
      const data = await this.api('/liveChat/messages', q, 5);
      if (this.consume(data) === 'ended') return this.liveEnded('live encerrada');
      wait = Math.max(MIN_POLL_MS, data.pollingIntervalMillis || 0);
      this.attempt = 0;
    } catch (err) {
      if (err.status === 403 && /liveChatEnded|ended/i.test(JSON.stringify(err.body || ''))) return this.liveEnded('live encerrada');
      if (err.status === 404) return this.liveEnded('chat não encontrado');
      this.lastError = err.message; wait = backoff(this.attempt++, 5000, 120000);
    }
    this.pollTimer = setTimeout(() => this.poll(), wait);
  }

  consume(resp) {
    if (!resp) return null;
    if (resp.nextPageToken) this.pageToken = resp.nextPageToken;
    for (const item of resp.items || []) this.handleItem(item);
    if (resp.offlineAt) return 'ended';
    return null;
  }

  handleItem(item) {
    const sn = item.snippet || {}; const a = item.authorDetails || {};
    const published = Date.parse(sn.publishedAt || '') || Date.now();
    const isHistory = published < (this.connectedAt || 0) - 5000; // a 1ª resposta traz histórico recente
    this.lastEventAt = Date.now();
    const badges = [a.isChatOwner && 'broadcaster', a.isChatModerator && 'moderator', a.isChatSponsor && 'member', a.isVerified && 'verified'].filter(Boolean);
    switch (sn.type) {
      case 'textMessageEvent':
        if (isHistory) return;
        return bus.chat({ platform: 'youtube', id: item.id, userId: a.channelId, user: a.displayName, badges, text: sn.textMessageDetails?.messageText || sn.displayMessage });
      case 'superChatEvent':
        if (isHistory) return;
        return bus.alert({ id: item.id, type: 'superchat', platform: 'youtube', vars: { user: a.displayName, amount: sn.superChatDetails?.amountDisplayString, message: sn.superChatDetails?.userComment || '' } });
      case 'superStickerEvent':
        if (isHistory) return;
        return bus.alert({ id: item.id, type: 'supersticker', platform: 'youtube', vars: { user: a.displayName, amount: sn.superStickerDetails?.amountDisplayString, message: sn.superStickerDetails?.superStickerMetadata?.altText || '' } });
      case 'newSponsorEvent':
        if (isHistory) return;
        return bus.alert({ id: item.id, type: 'membership', platform: 'youtube', vars: { user: a.displayName, level: sn.newSponsorDetails?.memberLevelName || 'Membro' } });
      case 'memberMilestoneChatEvent':
        if (isHistory) return;
        return bus.alert({ id: item.id, type: 'member_milestone', platform: 'youtube', vars: { user: a.displayName, months: sn.memberMilestoneChatDetails?.memberMonth, message: sn.memberMilestoneChatDetails?.userComment || '' } });
      case 'membershipGiftingEvent':
        if (isHistory) return;
        return bus.alert({ id: item.id, type: 'member_gift', platform: 'youtube', vars: { user: a.displayName, count: sn.membershipGiftingDetails?.giftMembershipsCount } });
      case 'userBannedEvent':
        return bus.chatClearUser('youtube', sn.userBannedDetails?.bannedUserDetails?.channelId);
      case 'tombstone':
        return bus.chatDelete('youtube', item.id);
      case 'chatEndedEvent':
        return this.liveEnded('chat encerrado');
      default: return undefined;
    }
  }

  async checkSubscribers() {
    try {
      const data = await this.api('/subscriptions', { part: 'subscriberSnippet', myRecentSubscribers: 'true', maxResults: '50' });
      const subs = (data.items || []).map((i) => ({ id: i.subscriberSnippet?.channelId || i.id, name: i.subscriberSnippet?.title }));
      if (this.knownSubscribers === null) { this.knownSubscribers = new Set(subs.map((i) => i.id)); return; } // 1ª leitura: só memoriza
      for (const s of subs.reverse()) {
        if (s.id && !this.knownSubscribers.has(s.id)) { this.knownSubscribers.add(s.id); bus.alert({ id: `ytsub:${s.id}`, type: 'yt_subscriber', platform: 'youtube', vars: { user: s.name || 'Alguém' } }); }
      }
    } catch (err) { log.warn('Falha ao consultar inscritos recentes', err.message); }
  }

  startSubscriberWatch() {
    clearInterval(this.subTimer);
    this.checkSubscribers();
    this.subTimer = setInterval(() => this.checkSubscribers(), 60 * 1000);
  }

  async disconnect() {
    this.stop();
    const t = this.tokens;
    if (t?.refreshToken) { try { await http(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t.refreshToken)}`, { method: 'POST' }); } catch { /* ignore */ } }
    store.remove('youtube'); this.state = 'not-authorized';
  }
}

/** Extrai objetos JSON completos de um buffer de streaming ("[{...},{...}" ou objetos concatenados). */
function extractJsonObjects(buf) {
  const objects = []; let depth = 0; let start = -1; let inStr = false; let esc = false; let consumed = 0;
  for (let i = 0; i < buf.length; i++) {
    const ch = buf[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}') { depth--; if (depth === 0 && start >= 0) { try { objects.push(JSON.parse(buf.slice(start, i + 1))); } catch { /* ignora fragmento inválido */ } consumed = i + 1; start = -1; } }
  }
  return { objects, rest: depth > 0 && start >= 0 ? buf.slice(start) : buf.slice(consumed).replace(/^[\s,\[\]]+/, '') };
}

module.exports = new YouTubeProvider();
module.exports.extractJsonObjects = extractJsonObjects;
