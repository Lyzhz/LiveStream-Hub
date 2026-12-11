'use strict';
/**
 * Barramento de eventos em tempo real entre integrações e overlays (WebSocket /ws).
 * - Alertas: estruturados (sem HTML); o overlay monta o texto com textContent.
 * - Chat: filtrado aqui (comandos, palavras bloqueadas, bots, plataformas desativadas).
 * - Moderação: exclusão de mensagem, limpeza por usuário e limpeza total.
 */
const WebSocket = require('ws');
const crypto = require('crypto');
const settings = require('./settings');
const log = require('./logger').createLogger('bus');

const PLATFORMS = new Set(['twitch', 'youtube', 'kick']);

/** Converte "R$ 1.234,56", "US$5.00", "1000 bits", "500 Kicks" ou 12 em número. */
function parseAmount(v) {
  if (typeof v === 'number') return v;
  let t = String(v ?? '').replace(/[^\d.,]/g, '');
  if (!t) return NaN;
  const lastComma = t.lastIndexOf(','); const lastDot = t.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) t = lastComma > lastDot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (lastComma > -1) t = /,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '');
  else if (/\.\d{3}$/.test(t) && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, '');
  return parseFloat(t);
}

/** Decide se o alerta usa a versão épica, pelos limites configurados no painel. */
function isEpic(type, vars, e) {
  if (!e?.enabled) return false;
  const n = (k) => parseAmount(vars[k]);
  switch (type) {
    case 'resub': case 'member_milestone': return n('months') >= e.resubMonths;
    case 'giftsub': case 'member_gift': return n('count') >= e.giftCount;
    case 'cheer': return n('amount') >= e.bits;
    case 'raid': return n('viewers') >= e.raidViewers;
    case 'superchat': case 'supersticker': return n('amount') >= e.superchat;
    case 'kicks': return n('amount') >= e.kicks;
    case 'livepix': return n('amount') >= (e.livepix || 50);
    default: return false;
  }
}

class Bus {
  constructor() {
    this.clients = new Set();
    this.seen = new Map();            // dedupe de IDs (entregas repetidas de webhooks/EventSub)
    this.chatBacklog = [];            // últimas mensagens (para overlays que recarregam)
    this.history = [];                // últimos eventos (painel)
    this.stateProvider = () => ({});  // injetado pelo index (nowPlaying etc.)
  }

  attach(ws, req) {
    this.clients.add(ws);
    ws.isPreview = /[?&]preview=1/.test(req?.url || '');
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('close', () => this.clients.delete(ws));
    ws.on('error', () => this.clients.delete(ws));
    this.sendTo(ws, 'hello', { settings: settings.get(), chat: this.chatBacklog.slice(-settings.get().chat.maxMessages), ...this.stateProvider() });
    log.debug(`Overlay conectado (${req?.url || ''}). Total: ${this.clients.size}`);
  }

  startHeartbeat() {
    this.hb = setInterval(() => {
      for (const ws of this.clients) {
        if (!ws.isAlive) { ws.terminate(); this.clients.delete(ws); continue; }
        ws.isAlive = false; try { ws.ping(); } catch { /* ignore */ }
      }
    }, 20000);
    this.hb.unref?.();
  }

  get overlayCount() { let n = 0; for (const c of this.clients) if (!c.isPreview) n++; return n; }

  sendTo(ws, type, payload) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, payload, ts: Date.now() }));
  }

  broadcast(type, payload) {
    const msg = JSON.stringify({ type, payload, ts: Date.now() });
    let n = 0;
    for (const ws of this.clients) if (ws.readyState === WebSocket.OPEN) { ws.send(msg); n++; }
    return n;
  }

  isDuplicate(id) {
    if (!id) return false;
    const now = Date.now();
    if (this.seen.has(id)) return true;
    this.seen.set(id, now);
    if (this.seen.size > 5000) {
      for (const [k, t] of this.seen) { if (now - t > 30 * 60 * 1000 || this.seen.size > 4000) this.seen.delete(k); else break; }
    }
    return false;
  }

  record(kind, data) {
    this.history.push({ kind, at: Date.now(), ...data });
    if (this.history.length > 200) this.history.shift();
  }

  /** Alerta. `vars` contém apenas texto puro (user, amount, months, count, viewers, message, tier, level). */
  alert({ id, type, platform, vars = {}, test = false, epic }) {
    if (this.isDuplicate(id && `alert:${platform}:${id}`)) return 0;
    const s = settings.get().alerts;
    const def = s.types[type];
    if (!def) { log.warn(`Tipo de alerta desconhecido: ${type}`); return 0; }
    if (!s.enabled || !def.enabled) { this.record('alert-skipped', { type, platform, vars, test }); return 0; }
    const clean = {};
    for (const [k, v] of Object.entries(vars)) if (v !== undefined && v !== null) clean[k] = String(v).slice(0, 300);
    const payload = { id: id || crypto.randomUUID(), type, platform, vars: clean, test, epic: typeof epic === 'boolean' ? epic : isEpic(type, clean, s.epic) };
    this.record('alert', payload);
    log.info(`${test ? '[TESTE] ' : ''}Alerta ${payload.epic ? 'ÉPICO ' : ''}${type} (${platform}) ${clean.user || ''}`);
    return this.broadcast('alert', payload);
  }

  /** Mensagem de chat normalizada. fragments: [{type:'text',text}|{type:'emote',text,url?}] */
  chat(msg) {
    if (!PLATFORMS.has(msg.platform)) return 0;
    if (this.isDuplicate(msg.id && `chat:${msg.platform}:${msg.id}`)) return 0;
    const c = settings.get().chat;
    if (!c.platforms[msg.platform]) return 0;
    const text = String(msg.text || '').trim();
    const userLower = String(msg.user || '').toLowerCase();
    if (!text) return 0;
    if (c.hideCommands && text.startsWith('!')) return 0;
    if (c.ignoredUsers.some((u) => u.toLowerCase() === userLower)) return 0;
    const lowered = text.toLowerCase();
    if (c.blockedWords.some((w) => w && lowered.includes(w.toLowerCase()))) return 0;
    const fragments = (msg.fragments && msg.fragments.length ? msg.fragments : [{ type: 'text', text }])
      .map((f) => ({ type: f.type === 'emote' ? 'emote' : 'text', text: String(f.text || '').slice(0, c.maxLength), url: f.type === 'emote' && typeof f.url === 'string' && /^https:\/\//.test(f.url) ? f.url : undefined }));
    const payload = {
      id: msg.id || crypto.randomUUID(),
      platform: msg.platform,
      userId: msg.userId ? String(msg.userId) : undefined,
      user: String(msg.user || 'anônimo').slice(0, 40),
      color: /^#[0-9a-f]{6}$/i.test(msg.color || '') ? msg.color : undefined,
      badges: (msg.badges || []).filter((b) => ['broadcaster', 'moderator', 'vip', 'subscriber', 'member', 'verified'].includes(b)),
      fragments,
      test: !!msg.test,
      at: Date.now(),
    };
    this.chatBacklog.push(payload);
    if (this.chatBacklog.length > 60) this.chatBacklog.shift();
    return this.broadcast('chat', payload);
  }

  chatDelete(platform, messageId) {
    this.chatBacklog = this.chatBacklog.filter((m) => !(m.platform === platform && m.id === messageId));
    return this.broadcast('chat-delete', { platform, id: messageId });
  }
  chatClearUser(platform, userId) {
    this.chatBacklog = this.chatBacklog.filter((m) => !(m.platform === platform && m.userId === String(userId)));
    return this.broadcast('chat-clear-user', { platform, userId: String(userId) });
  }
  chatClear(platform) {
    this.chatBacklog = this.chatBacklog.filter((m) => m.platform !== platform);
    return this.broadcast('chat-clear', { platform });
  }
}

module.exports = new Bus();
module.exports.parseAmount = parseAmount;
module.exports.isEpic = isEpic;
