/* Componentes reutilizáveis: Alertas, Chat e "Jogando agora". Dependem de lyzard.js. */
(function () {
  'use strict';
  const { el, fillTemplate, markSVG, sound, PLATFORM_NAMES } = window.Lyzard;

  const TIER = { sub: 'gold', resub: 'gold', giftsub: 'gold', membership: 'gold', member_milestone: 'gold', member_gift: 'gold', cheer: 'gold', superchat: 'gold', supersticker: 'gold', kicks: 'gold', livepix: 'gold', raid: 'sky' };
  /** Imagem/GIF ou vídeo enviado pelo painel (vídeo sem som: o som do alerta é o configurado). */
  function mediaEl(file, cls) {
    const src = '/media/' + encodeURIComponent(file);
    if (/\.(webm|mp4)$/i.test(file)) { const v = el('video', cls); v.src = src; v.autoplay = true; v.muted = true; v.loop = true; v.playsInline = true; return v; }
    const i = el('img', cls); i.src = src; i.alt = ''; return i;
  }

  /* ---------------- Alertas (fila sequencial, uma única fonte toca som) ---------------- */
  function Alerts(root, { playSound = true } = {}) {
    const queue = []; let busy = false; let settings = null;
    root.classList.add('lz-alerts');

    function build(a) {
      const base = settings.alerts.types[a.type]; if (!base) return null;
      const ep = settings.alerts.epic || {};
      const epic = !!(a.epic && ep.enabled);
      const def = epic ? { ...base, durationMs: base.durationMs + (ep.extraMs || 0), sound: ep.sound || base.sound } : base;
      const card = el('div', `alert tier-${epic ? 'gold' : (TIER[a.type] || 'jade')}${epic ? ' epic' : ''}`);
      if (epic) {
        const burst = el('div', 'burst');
        for (let i = 0; i < 26; i++) {
          const sh = el('i'); const r1 = Math.sin(i * 12.9898) * 43758.5453, rnd = r1 - Math.floor(r1);
          sh.style.left = (4 + (i / 26) * 92 + rnd * 3) + '%';
          sh.style.setProperty('--dx', Math.round((rnd - 0.5) * 120) + 'px');
          sh.style.setProperty('--dy', -Math.round(110 + rnd * 190) + 'px');
          sh.style.setProperty('--r', Math.round((rnd - 0.5) * 300) + 'deg');
          sh.style.setProperty('--s', (0.55 + rnd * 0.7).toFixed(2));
          sh.style.animationDelay = (0.6 + rnd * 0.9) + 's';
          burst.appendChild(sh);
        }
        card.appendChild(burst);
        card.appendChild(el('div', 'halo'));
      }
      const bg = el('div', 'bg plate'); bg.appendChild(el('div', 'tex')); bg.appendChild(el('div', 'sweep')); card.appendChild(bg);
      const badge = el('div', 'badge'); badge.appendChild(el('div', 'ring'));
      if (def.media && def.mediaPos !== 'above') badge.appendChild(mediaEl(def.media, 'badge-media'));
      else badge.insertAdjacentHTML('beforeend', markSVG({ size: 96, blink: false }));
      card.appendChild(badge);
      const body = el('div', 'body');
      const top = el('div', 'top');
      top.appendChild(el('span', `pf ${a.platform}`));
      if (epic) top.appendChild(el('span', 'ribbon', ep.label || 'Apoio épico'));
      top.appendChild(el('span', 'eyebrow', def.label));
      top.appendChild(el('span', 'platform', '· ' + (PLATFORM_NAMES[a.platform] || a.platform)));
      body.appendChild(top);
      const h = el('div', 'headline'); fillTemplate(h, def.headline, a.vars); body.appendChild(h);
      const d = el('div', 'detail'); if (fillTemplate(d, def.detail, a.vars) && d.textContent.trim()) body.appendChild(d);
      const msgText = (a.vars.message || '').trim();
      if (def.showMessage && msgText && !String(def.detail).includes('{message}')) body.appendChild(el('div', 'message', msgText));
      card.appendChild(body);
      const p = el('div', 'progress'); const bar = el('i'); bar.style.animation = `shrink ${def.durationMs}ms linear forwards`; p.appendChild(bar); card.appendChild(p);
      if (def.media && def.mediaPos === 'above') {
        const wrap = el('div', 'alert-wrap'); wrap.appendChild(mediaEl(def.media, 'above-media')); wrap.appendChild(card);
        return { card, node: wrap, def };
      }
      return { card, node: card, def };
    }

    function next() {
      if (busy || !queue.length || !settings) return;
      const a = queue.shift(); const built = build(a); if (!built) return next();
      busy = true;
      root.appendChild(built.node);
      requestAnimationFrame(() => { built.card.classList.add('in'); built.node.classList.add('in'); });
      if (playSound) sound.play(built.def.sound, settings.alerts.volume);
      setTimeout(() => {
        built.card.classList.remove('in'); built.card.classList.add('out'); built.node.classList.add('out');
        setTimeout(() => { built.node.remove(); busy = false; setTimeout(next, settings.alerts.gapMs); }, 400);
      }, built.def.durationMs);
    }

    return {
      setSettings(s) { settings = s; next(); },
      push(a) { if (queue.length > 50) queue.shift(); queue.push(a); next(); },
    };
  }

  /* ---------------- Chat ---------------- */
  const BADGE_LABEL = { broadcaster: 'Dono', moderator: 'Mod', vip: 'VIP', subscriber: 'Sub', member: 'Membro', verified: '✓' };
  function readableColor(hex) {
    if (!hex) return null;
    const n = parseInt(hex.slice(1), 16); let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (lum < 0.45) { const k = 0.45 / Math.max(lum, 0.05); r = Math.min(255, r * k + 40); g = Math.min(255, g * k + 40); b = Math.min(255, b * k + 40); }
    return `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
  }

  function Chat(root) {
    let cfg = { maxMessages: 12, backgroundOpacity: .82, fontSize: 20, fadeAfterSec: 0, showPlatformTag: true, showBadges: true };
    root.classList.add('lz-chat');
    function apply() {
      root.style.setProperty('--chat-bg', cfg.backgroundOpacity);
      root.style.setProperty('--chat-fs', cfg.fontSize + 'px');
      trim();
    }
    function trim() {
      const live = [...root.children].filter((c) => !c.classList.contains('leaving'));
      while (live.length > cfg.maxMessages) { const old = live.shift(); remove(old); }
    }
    function remove(node) { if (!node || node.classList.contains('leaving')) return; node.classList.add('leaving'); setTimeout(() => node.remove(), 400); }
    function add(m) {
      const row = el('div', `msg ${m.platform}`);
      row.dataset.id = m.id; row.dataset.platform = m.platform; if (m.userId) row.dataset.user = m.userId;
      const meta = el('div', 'meta');
      const who = el('span', 'who', m.user);
      const c = readableColor(m.color); if (c) who.style.setProperty('--uc', c);
      meta.appendChild(who);
      if (cfg.showBadges) (m.badges || []).slice(0, 2).forEach((b) => meta.appendChild(el('span', `bdg ${b}`, BADGE_LABEL[b] || b)));
      if (cfg.showPlatformTag) meta.appendChild(el('span', 'tag', PLATFORM_NAMES[m.platform]));
      row.appendChild(meta);
      const txt = el('div', 'txt');
      for (const f of m.fragments || []) {
        if (f.type === 'emote' && f.url) { const img = el('img', 'emote'); img.src = f.url; img.alt = f.text; img.referrerPolicy = 'no-referrer'; txt.appendChild(img); }
        else if (f.type === 'emote') txt.appendChild(el('span', 'emote-name', f.text));
        else txt.appendChild(document.createTextNode(f.text));
      }
      row.appendChild(txt);
      root.appendChild(row);
      trim();
      if (cfg.fadeAfterSec > 0) setTimeout(() => remove(row), cfg.fadeAfterSec * 1000);
    }
    return {
      setSettings(s) { cfg = { ...cfg, ...s.chat }; apply(); },
      add,
      backlog(list) { root.textContent = ''; (list || []).forEach(add); },
      deleteMessage({ platform, id }) { root.querySelectorAll(`.msg[data-platform="${platform}"]`).forEach((n) => { if (n.dataset.id === id) remove(n); }); },
      clearUser({ platform, userId }) { root.querySelectorAll(`.msg[data-platform="${platform}"]`).forEach((n) => { if (n.dataset.user === userId) remove(n); }); },
      clearPlatform({ platform }) { root.querySelectorAll(`.msg[data-platform="${platform}"]`).forEach(remove); },
    };
  }

  /* ---------------- Jogando agora ---------------- */
  function NowPlaying(root, { force = {} } = {}) {
    const wrap = el('div', 'lz-np-wrap off');
    const box = el('div', 'lz-np plate');
    const icon = el('div', 'np-icon'); icon.innerHTML = markSVG({ size: 28 });
    const text = el('div', 'np-text');
    const eb = el('div', 'eyebrow'); const dot = el('span', 'live'); const lab = el('span', null, 'JOGANDO AGORA'); eb.append(dot, lab);
    const game = el('div', 'game');
    text.append(eb, game); box.append(icon, text); wrap.appendChild(box); root.appendChild(wrap);
    let s = null, cur = null;
    function render() {
      if (!s) return;
      const np = s.nowPlaying;
      box.className = `lz-np size-${force.size || np.size} style-${force.style || np.style}` + ((force.style || np.style) === 'plate' ? ' plate' : '');
      lab.textContent = np.label || 'JOGANDO AGORA';
      const visible = !!(cur && cur.visible && np.enabled);
      if (visible) game.textContent = cur.game;
      wrap.classList.toggle('off', !visible);
    }
    return { setSettings(x) { s = x; render(); }, set(np) { cur = np; render(); }, el: wrap };
  }

  window.LyzardComponents = { Alerts, Chat, NowPlaying };
})();
