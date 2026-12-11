'use strict';
/**
 * "Jogando agora": agrega o estado de cada plataforma (ao vivo + categoria),
 * aplica prioridade (Twitch primeiro), mantém cache em disco e oculta quando nada está ao vivo.
 * Arquitetura preparada para novas plataformas: basta chamar update('<plataforma>', {...}).
 */
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const config = require('./config');
const settings = require('./settings');
const log = require('./logger').createLogger('now-playing');

const FILE = path.join(config.dataDir, 'now-playing-cache.json');
const CACHE_MAX_AGE_MS = 15 * 60 * 1000;

class NowPlaying extends EventEmitter {
  constructor() {
    super();
    this.platforms = {};
    try {
      const cached = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      for (const [p, st] of Object.entries(cached.platforms || {})) {
        // Cache só é confiável por pouco tempo (ex.: reinício do servidor no meio da live).
        if (Date.now() - (st.updatedAt || 0) < CACHE_MAX_AGE_MS) this.platforms[p] = { ...st, fromCache: true };
        else this.platforms[p] = { ...st, live: false, fromCache: true };
      }
    } catch { /* sem cache */ }
    this.last = JSON.stringify(this.current());
  }

  update(platform, patch) {
    const prev = this.platforms[platform] || {};
    const next = { ...prev, ...patch, updatedAt: Date.now(), fromCache: false };
    if (patch.error === undefined) delete next.error;
    this.platforms[platform] = next;
    this.flush();
  }

  markError(platform, message) {
    const prev = this.platforms[platform] || { live: false };
    this.platforms[platform] = { ...prev, error: message, errorAt: Date.now() };
    // Falha de consulta não derruba o overlay: mantém o último estado conhecido (cache).
    this.flush();
  }

  current() {
    const c = this.currentRaw();
    // Perfil por jogo pode trocar o rótulo ("JOGANDO AGORA" → "ZERANDO", por exemplo)
    const game = (c.visible ? c.game : c.upcoming) || '';
    const prof = (settings.get().gameProfiles || []).find((p) => p.enabled !== false && p.game && game.toLowerCase().includes(p.game.trim().toLowerCase()));
    if (prof && prof.nowPlayingLabel) c.label = prof.nowPlayingLabel;
    if (prof) c.profile = prof.game;
    return c;
  }

  currentRaw() {
    const s = settings.get().nowPlaying;
    if (!s.enabled) return { visible: false, reason: 'disabled' };
    if (s.override) return { visible: true, game: s.override, platform: 'manual', label: s.label };
    const order = [...s.priority, ...Object.keys(this.platforms).filter((p) => !s.priority.includes(p))];
    for (const p of order) {
      const st = this.platforms[p];
      if (st && st.live && st.category) return { visible: true, game: st.category, platform: p, label: s.label, stale: !!st.error };
    }
    // Fora do ar: expõe a categoria configurada (útil para "Hoje: <jogo>" na tela Starting Soon)
    const next = order.map((p) => this.platforms[p]).find((st) => st && st.category);
    return { visible: false, reason: 'offline', upcoming: next ? next.category : null, label: s.label };
  }

  snapshot() { return { current: this.current(), platforms: this.platforms }; }

  flush() {
    const cur = this.current();
    const key = JSON.stringify(cur);
    try { fs.writeFileSync(FILE, JSON.stringify({ platforms: this.platforms }, null, 2)); } catch (err) { log.warn('Falha ao gravar cache', err.message); }
    if (key !== this.last) {
      this.last = key;
      log.info(cur.visible ? `Exibindo: ${cur.game} (${cur.platform})` : `Oculto (${cur.reason})`);
      this.emit('change', cur);
    }
  }
}

module.exports = new NowPlaying();
settings.on('change', () => module.exports.flush());
