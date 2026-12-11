/* Estrutura comum das cenas cheias: palco, fundo, cabeçalho, rodapé com redes/agenda. */
(function () {
  'use strict';
  const { stage, el, brandTag, connect } = window.Lyzard;
  // Ícone neutro (escama) — vale para qualquer jogo
  const SCALE = '<svg class="ico" viewBox="0 0 18 22"><path d="M9 0 C15 4 18 10 18 14 C18 19 14 22 9 22 C4 22 0 19 0 14 C0 10 3 4 9 0 Z" style="fill:var(--gold)"/><path d="M9 5 C12 8 13.5 11 13.5 14 C13.5 17 11.5 18.5 9 18.5" fill="none" style="stroke:var(--obs-1)" stroke-width="1.6" opacity=".45"/></svg>';

  function Scene({ sub = '', chat = false } = {}) {
    document.body.classList.add('lz-solid');
    const root = document.getElementById('stage');
    stage(root, 1920, 1080);
    const bd = el('div', 'lz-backdrop'); bd.append(el('div', 'scales'), el('div', 'glow'), el('div', 'grain'));
    root.prepend(bd);
    const head = el('div', 'sc-head'); head.appendChild(brandTag({ size: 40, sub })); const headRight = el('div', 'right'); head.appendChild(headRight); root.appendChild(head);
    root.appendChild(el('div', 'sc-rule'));
    const foot = el('div', 'sc-foot'); const socials = el('div', 'socials'); const sched = el('div', 'schedule ticker'); foot.append(socials, sched); root.appendChild(foot);
    let tickItems = [], tickIdx = 0, tickTimer = null, tickKey = '', game = '', lastSettings = null;

    const handlers = { settings: [], nowPlaying: [], hello: [] };
    let chatApi = null;
    function renderFoot(s) {
      socials.textContent = '';
      const map = [['twitch', 'twitch.tv/'], ['youtube', 'youtube.com/'], ['kick', 'kick.com/']];
      for (const [p, prefix] of map) {
        const v = s.channel[p]; if (!v) continue;
        const it = el('div', 'social'); it.appendChild(el('span', 'pf ' + p));
        const t = el('span'); t.append(document.createTextNode(prefix)); t.appendChild(el('b', null, v.replace(/^@?/, p === 'youtube' ? '@' : '')));
        it.appendChild(t); socials.appendChild(it);
      }
      renderTicker(s);
    }
    /* Mensagens rotativas: "Rótulo | texto"; pula as que têm variável vazia */
    function tickerItems(s) {
      const vars = { schedule: s.channel.schedule, twitch: s.channel.twitch, youtube: s.channel.youtube, kick: s.channel.kick, instagram: s.channel.instagram, discord: s.channel.discord, game };
      const t = s.ticker || {};
      const list = t.enabled ? (t.messages || []) : [];
      const out = [];
      for (const raw of list) {
        let empty = false;
        const filled = String(raw).replace(/\{(\w+)\}/g, (_, k) => { const v = (vars[k] ?? '').toString().trim(); if (!v) empty = true; return v; });
        if (empty || !filled.trim()) continue;
        const i = filled.indexOf('|');
        out.push(i > -1 ? { label: filled.slice(0, i).trim(), text: filled.slice(i + 1).trim() } : { label: '', text: filled.trim() });
      }
      if (!out.length && s.channel.schedule) out.push({ label: 'Lives', text: s.channel.schedule });
      return out;
    }
    function showTick(animate) {
      const it = tickItems[tickIdx % Math.max(1, tickItems.length)];
      const paint = () => {
        sched.textContent = '';
        if (!it) return;
        const item = el('div', 'tick-item'); item.insertAdjacentHTML('beforeend', SCALE);
        if (it.label) item.appendChild(el('span', 'lbl', it.label));
        item.appendChild(el('b', null, it.text)); sched.appendChild(item);
        sched.classList.remove('out'); sched.classList.add('in');
      };
      if (animate && sched.firstChild) { sched.classList.remove('in'); sched.classList.add('out'); setTimeout(paint, 420); } else paint();
    }
    function renderTicker(s) {
      lastSettings = s;
      tickItems = tickerItems(s);
      const key = JSON.stringify(tickItems) + (s.ticker?.intervalSec || 9);
      if (key === tickKey) return; tickKey = key;
      if (tickIdx >= tickItems.length) tickIdx = 0;
      showTick(false);
      clearInterval(tickTimer);
      if (tickItems.length > 1) tickTimer = setInterval(() => { tickIdx = (tickIdx + 1) % tickItems.length; showTick(true); }, (s.ticker?.intervalSec || 9) * 1000);
    }
    handlers.nowPlaying.push((p) => { const g = p ? (p.visible ? p.game : (p.upcoming || '')) : ''; if (g !== game) { game = g || ''; if (lastSettings) renderTicker(lastSettings); } });

    const api = {
      root, headRight,
      on(evt, fn) { handlers[evt].push(fn); return api; },
      mountChat(host) { chatApi = window.LyzardComponents.Chat(host); return chatApi; },
      start() {
        connect({
          settings: (s) => { renderFoot(s); chatApi && chatApi.setSettings(s); handlers.settings.forEach((f) => f(s)); },
          nowPlaying: (p) => handlers.nowPlaying.forEach((f) => f(p)),
          hello: (h) => { chatApi && chatApi.backlog(h.chat); handlers.hello.forEach((f) => f(h)); },
          chat: (m) => chatApi && chatApi.add(m),
          chatDelete: (d) => chatApi && chatApi.deleteMessage(d),
          chatClearUser: (d) => chatApi && chatApi.clearUser(d),
          chatClear: (d) => chatApi && chatApi.clearPlatform(d),
        });
        return api;
      },
    };
    return api;
  }
  function pad(n) { return String(Math.max(0, Math.floor(n))).padStart(2, '0'); }
  window.LyzardScene = { Scene, pad };
})();
