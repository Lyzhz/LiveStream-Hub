/* =====================================================================
   LYZARD — biblioteca comum dos overlays (sem dependências)
   - Conexão WebSocket com o servidor local (reconexão automática)
   - Palco escalável (desenho em px fixos → qualquer resolução)
   - Montagem segura de textos de templates (nunca usa innerHTML com dados externos)
   - Sons dos alertas (arquivos em Common/audio, com fallback sintetizado)
   ===================================================================== */
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const PLATFORM_NAMES = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', livepix: 'LivePix', manual: 'Manual' };

  /** Escala um elemento desenhado em designW×designH para caber na janela (Browser Source). */
  function stage(el, designW, designH, mode = 'contain') {
    el.classList.add('lz-stage');
    el.style.width = designW + 'px';
    el.style.height = designH + 'px';
    const fit = () => {
      const sx = innerWidth / designW, sy = innerHeight / designH;
      const s = mode === 'width' ? sx : Math.min(sx, sy);
      const ox = mode === 'width' ? 0 : (innerWidth - designW * s) / 2;
      const oy = mode === 'width' ? 0 : (innerHeight - designH * s) / 2;
      el.style.transform = `translate(${ox}px, ${oy}px) scale(${s})`;
    };
    addEventListener('resize', fit);
    fit();
    return fit;
  }

  /* ---------------- Tema e marca ---------------- */
  const DEFAULT_THEME = { primary: '#34E39B', accent: '#F2C14E', cool: '#6FD3E4', surface: '#08110D', text: '#EEF7F2', fontDisplay: 'Chakra Petch', fontBody: 'Barlow SC', texture: 'scales' };
  const brandState = { name: 'LYZARD', tagline: '', logo: '', v: 0 };
  const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const n = parseInt(m ? m[1] : '000000', 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbHex = (c) => '#' + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const A = hexRgb(a), B = hexRgb(b); return rgbHex(A.map((x, i) => x + (B[i] - x) * t)); };
  const lum = (h) => { const [r, g, b] = hexRgb(h).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

  /** Paleta completa derivada das 5 cores do tema (também usada pelo painel em canvas). */
  function palette(t0) {
    const t = { ...DEFAULT_THEME, ...(t0 || {}) };
    const P = t.primary, A = t.accent, C = t.cool, S = t.surface, T = t.text;
    return {
      jade: P, 'jade-2': mix(P, '#000000', 0.15), 'jade-d': mix(P, '#000000', 0.3), moss: mix(P, S, 0.72),
      gold: A, 'gold-d': mix(A, '#000000', 0.3), 'gold-l': mix(A, '#FFFFFF', 0.5),
      sky: C,
      'obs-0': mix(S, '#000000', 0.42), 'obs-1': S, 'obs-2': mix(mix(S, P, 0.05), '#FFFFFF', 0.02), 'obs-3': mix(S, P, 0.12),
      line: mix(S, P, 0.22), 'line-2': mix(S, P, 0.38),
      text: T, 'text-2': mix(T, S, 0.25), muted: mix(T, S, 0.5),
      'on-primary': lum(P) > 0.35 ? mix(S, '#000000', 0.5) : '#FFFFFF',
      'on-accent': lum(A) > 0.35 ? mix(A, '#000000', 0.85) : '#FFFFFF',
    };
  }

  /** Texturas de fundo geradas a partir do tema (escamas, hexágonos, pontos, linhas ou nenhuma). */
  const SCALE_PATH = 'M50 0 C78 0 100 18 100 44 C100 74 74 100 50 120 C26 100 0 74 0 44 C0 18 22 0 50 0 Z';
  function textureSVG(kind, variant, pal) {
    const tinted = variant === 'jade';
    const base = tinted ? mix(pal.jade, '#000000', 0.78) : mix(pal['obs-1'], pal.jade, 0.03);
    const top = tinted ? mix(pal.jade, '#000000', 0.58) : mix(pal['obs-1'], pal.jade, 0.14);
    const edge = tinted ? mix(pal.jade, '#000000', 0.9) : pal['obs-0'];
    const ridge = tinted ? mix(pal.jade, '#FFFFFF', 0.25) : mix(pal['obs-1'], pal.jade, 0.38);
    const arc = mix(pal['obs-1'], pal.jade, 0.55);
    let w, h, body;
    if (kind === 'hex') {
      w = 52; h = 90;
      const hx = (cx, cy) => { const r = 26, pts = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; pts.push((cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2)); } return `<polygon points="${pts.join(' ')}" fill="url(#g)" stroke="${edge}" stroke-width="3"/>`; };
      body = [hx(0, 0), hx(52, 0), hx(26, 45), hx(0, 90), hx(52, 90)].join('') + `<path d="M26 22 V68" stroke="${ridge}" stroke-opacity=".35" stroke-width="1.5"/>`;
    } else if (kind === 'dots') {
      w = 26; h = 26;
      body = `<rect width="26" height="26" fill="url(#g)"/><circle cx="13" cy="13" r="2.4" fill="${ridge}" fill-opacity=".5"/><circle cx="0" cy="0" r="1.4" fill="${ridge}" fill-opacity=".3"/><circle cx="26" cy="0" r="1.4" fill="${ridge}" fill-opacity=".3"/><circle cx="0" cy="26" r="1.4" fill="${ridge}" fill-opacity=".3"/><circle cx="26" cy="26" r="1.4" fill="${ridge}" fill-opacity=".3"/>`;
    } else if (kind === 'lines') {
      w = 18; h = 18;
      body = `<rect width="18" height="18" fill="url(#g)"/><path d="M-4 22 L22 -4 M-4 4 L4 -4 M14 22 L22 14" stroke="${ridge}" stroke-opacity=".35" stroke-width="2"/>`;
    } else if (kind === 'none') {
      w = 8; h = 8; body = `<rect width="8" height="8" fill="url(#g)"/>`;
    } else {
      w = 44; h = 58.24; const g = [];
      for (let r = 0; r < 7; r++) {
        const y = 90.48 - r * 29.12; const xs = r % 2 ? [-44, 0, 44, 88] : [-66, -22, 22, 66];
        for (const x of xs) g.push(`<g transform="translate(${x} ${y.toFixed(2)}) scale(0.44 0.4333)"><path d="${SCALE_PATH}" fill="url(#g)" stroke="${edge}" stroke-width="5"/><path d="M50 14 V70" stroke="${ridge}" stroke-width="2.7" stroke-linecap="round" opacity=".45"/><path d="M22 22 C34 10 66 10 78 22" fill="none" stroke="${arc}" stroke-opacity=".35" stroke-width="2.7"/></g>`);
      }
      body = g.join('');
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${base}"/></linearGradient></defs><rect width="100%" height="100%" fill="${base}"/>${body}</svg>`;
    return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
  }

  const FONT_STACK = (f) => `'${f}', 'Barlow SC', system-ui, sans-serif`;
  let lastThemeKey = '';
  /** Aplica o tema nas variáveis CSS da página (todas as cores, fontes e texturas dos overlays). */
  function applyTheme(t0) {
    const t = { ...DEFAULT_THEME, ...(t0 || {}) };
    const key = JSON.stringify(t); if (key === lastThemeKey) return; lastThemeKey = key;
    const pal = palette(t); const r = document.documentElement.style;
    for (const [k, v] of Object.entries(pal)) r.setProperty('--' + k, v);
    r.setProperty('--jade-rgb', hexRgb(pal.jade).join(', ')); r.setProperty('--gold-rgb', hexRgb(pal.gold).join(', ')); r.setProperty('--sky-rgb', hexRgb(pal.sky).join(', '));
    r.setProperty('--obs-rgb', hexRgb(pal['obs-0']).join(', ')); r.setProperty('--obs2-rgb', hexRgb(pal['obs-2']).join(', ')); r.setProperty('--text-rgb', hexRgb(pal.text).join(', '));
    r.setProperty('--f-display', FONT_STACK(t.fontDisplay)); r.setProperty('--f-body', FONT_STACK(t.fontBody));
    r.setProperty('--tex-scales', textureSVG(t.texture, 'dark', pal));
    r.setProperty('--tex-scales-jade', textureSVG(t.texture, 'jade', pal));
    r.setProperty('--tex-scales-fine', textureSVG(t.texture, 'dark', pal));
    document.documentElement.dataset.texture = t.texture;
  }

  /** Perfil por jogo que combina com o jogo atual (ou null). */
  function matchProfile(settings, nowPlaying) {
    const c = nowPlaying && nowPlaying.current; const game = c ? (c.visible ? c.game : (c.upcoming || '')) : '';
    if (!game || !settings || !Array.isArray(settings.gameProfiles)) return null;
    const g = game.toLowerCase();
    return settings.gameProfiles.find((p) => p.enabled !== false && p.game && g.includes(p.game.trim().toLowerCase())) || null;
  }
  /** Tema efetivo = tema + ajustes do perfil do jogo atual. */
  function effectiveTheme(settings, nowPlaying) {
    const t = { ...DEFAULT_THEME, ...((settings && settings.theme) || {}) };
    const p = matchProfile(settings, nowPlaying);
    if (p) { if (/^#[0-9a-f]{6}$/i.test(p.primary)) t.primary = p.primary; if (/^#[0-9a-f]{6}$/i.test(p.accent)) t.accent = p.accent; }
    return t;
  }

  function logoUrl() { return brandState.logo ? `/brand/${encodeURIComponent(brandState.logo)}?v=${brandState.v}` : ''; }
  /** Atualiza nome e logo em todos os lugares da página. */
  function applyBrand(b) {
    const name = (b && b.name) || 'LYZARD'; const logo = (b && b.logo) || ''; const v = (b && b.logoVersion) || 0;
    const changedLogo = logo !== brandState.logo || v !== brandState.v;
    brandState.name = name; brandState.tagline = (b && b.tagline) || ''; brandState.logo = logo; brandState.v = v;
    document.querySelectorAll('[data-brand-name]').forEach((n) => { n.textContent = name; });
    document.querySelectorAll('[data-brand-tagline]').forEach((n) => { n.textContent = brandState.tagline; n.hidden = !brandState.tagline; });
    if (changedLogo) document.querySelectorAll('.lz-markslot').forEach((n) => { n.innerHTML = markInner(+n.dataset.size, n.dataset.blink === '1', n.dataset.id); });
  }

  /** Símbolo padrão (escama com olho). As cores vêm do tema por variáveis CSS. */
  function defaultMark(size, blink, id) {
    return `<svg class="lz-mark${blink ? '' : ' no-blink'}" width="${size}" height="${size * 132 / 112}" viewBox="-6 -6 112 132" aria-hidden="true">
      <defs>
        <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--obs-3)"/><stop offset="1" style="stop-color:var(--obs-0)"/></linearGradient>
        <linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--jade)"/><stop offset="1" style="stop-color:var(--jade-d)"/></linearGradient>
        <radialGradient id="${id}i" cx="50%" cy="50%" r="50%"><stop offset="0" style="stop-color:var(--gold-l)"/><stop offset=".45" style="stop-color:var(--gold)"/><stop offset="1" style="stop-color:var(--jade-d)"/></radialGradient>
        <clipPath id="${id}c"><path d="M14 52 C30 31 70 31 86 52 C70 73 30 73 14 52 Z"/></clipPath>
      </defs>
      <path d="${SCALE_PATH}" fill="url(#${id}s)" stroke="url(#${id}r)" stroke-width="6" stroke-linejoin="round"/>
      <path d="M50 9 V27 M50 78 V104" style="stroke:var(--jade)" stroke-opacity=".55" stroke-width="3.2" stroke-linecap="round"/>
      <g class="eye-lid">
        <g clip-path="url(#${id}c)">
          <rect x="0" y="0" width="100" height="120" style="fill:var(--obs-2)"/>
          <circle cx="50" cy="52" r="19" fill="url(#${id}i)"/>
          <path class="pupil" d="M50 35 C55.5 43 55.5 61 50 69 C44.5 61 44.5 43 50 35 Z" style="fill:var(--obs-0)"/>
          <circle cx="56.5" cy="45" r="2.6" fill="#fff" fill-opacity=".85"/>
        </g>
        <path d="M14 52 C30 31 70 31 86 52 C70 73 30 73 14 52 Z" fill="none" style="stroke:var(--jade)" stroke-width="2.4"/>
      </g>
    </svg>`;
  }
  function markInner(size, blink, id) {
    const u = logoUrl();
    return u ? `<img class="lz-mark lz-logo" src="${u}" alt="" style="width:${size}px;height:auto;aspect-ratio:112/132;object-fit:contain">` : defaultMark(size, blink, id);
  }
  /** Símbolo da marca: logo enviada no painel ou o símbolo padrão. Atualiza sozinho se a logo mudar. */
  function markSVG({ size = 48, blink = true, id = 'm' + Math.random().toString(36).slice(2, 7) } = {}) {
    return `<span class="lz-markslot" data-size="${size}" data-blink="${blink ? 1 : 0}" data-id="${id}">${markInner(size, blink, id)}</span>`;
  }
  /** SVG do símbolo padrão com cores fixas (para canvas/imagens, onde variáveis CSS não existem). */
  function markSVGStatic(theme, { size = 112 } = {}) {
    const pal = palette(theme); let svg = defaultMark(size, false, 'x');
    svg = svg.replace(/style="(stop-color|stroke|fill):var\(--([a-z0-9-]+)\)"/g, (_, prop, v) => `${prop}="${pal[v] || '#000'}"`);
    return svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
  }

  /** Cria elemento com classes/texto. Conteúdo vindo de usuários SEMPRE via textContent. */
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  /**
   * Preenche `target` com o template, destacando variáveis.
   * Ex.: "{user} começou a seguir" → <span class="v-user">fulano</span> começou a seguir
   * Retorna false se o template ficar vazio (ex.: "{message}" sem mensagem).
   */
  function fillTemplate(target, template, vars) {
    target.textContent = '';
    let any = false;
    String(template || '').split(/(\{[a-z_]+\})/g).forEach((part) => {
      const m = part.match(/^\{([a-z_]+)\}$/);
      if (m) {
        const v = vars[m[1]];
        if (v === undefined || v === '' || v === null) return;
        target.appendChild(el('span', 'v-' + m[1], v)); any = true;
      } else if (part) {
        target.appendChild(document.createTextNode(part));
        if (part.trim()) any = any || false;
      }
    });
    // Remove separadores pendurados (ex.: "R$ 20 — " quando não há mensagem)
    const last = target.lastChild;
    if (last && last.nodeType === 3) last.textContent = last.textContent.replace(/[\s—–\-:•]+$/, '');
    const first = target.firstChild;
    if (first && first.nodeType === 3) first.textContent = first.textContent.replace(/^[\s—–\-:•]+/, '');
    return any || target.textContent.trim().length > 0;
  }

  /* ---------------- Som ---------------- */
  const sound = {
    ctx: null,
    play(file, volume = 0.6) {
      if (!file || volume <= 0) return;
      const a = new Audio(/^custom\//.test(file) ? '/media/sounds/' + encodeURIComponent(file.slice(7)) : '/Overlays/Common/audio/' + encodeURIComponent(file));
      a.volume = Math.max(0, Math.min(1, volume));
      a.play().catch(() => this.synth(volume));
    },
    synth(volume) {
      try {
        this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
        const t = this.ctx.currentTime;
        [523.25, 783.99].forEach((f, i) => {
          const o = this.ctx.createOscillator(), g = this.ctx.createGain();
          o.type = 'triangle'; o.frequency.value = f; o.connect(g); g.connect(this.ctx.destination);
          g.gain.setValueAtTime(0.0001, t + i * 0.09);
          g.gain.exponentialRampToValueAtTime(0.25 * volume, t + i * 0.09 + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.45);
          o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.5);
        });
      } catch (e) { /* sem áudio */ }
    },
  };

  /* ---------------- Conexão ---------------- */
  function connect(handlers = {}) {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost:3333') + '/ws' + (params.get('preview') ? '?preview=1' : '');
    let ws, attempt = 0, timer;
    const state = { settings: null, nowPlaying: null, connected: false };
    // tema (com perfil do jogo atual) e marca são aplicados antes de qualquer overlay desenhar
    const restyle = () => {
      if (!state.settings) return false;
      applyTheme(effectiveTheme(state.settings, state.nowPlaying)); applyBrand(state.settings.brand);
      const prof = matchProfile(state.settings, state.nowPlaying); const changed = prof !== state.profile; state.profile = prof; return changed;
    };
    // Configurações efetivas: mensagens extras do perfil do jogo entram no começo do rodapé
    const eff = () => { const s = state.settings, p = state.profile; if (!s || !p || !(p.tickerExtra || []).length) return s; return { ...s, ticker: { ...s.ticker, messages: [...p.tickerExtra, ...s.ticker.messages] } }; };
    const call = (name, payload) => { try { handlers[name] && handlers[name](payload, state); } catch (e) { console.error('[lyzard]', name, e); } };

    function open() {
      ws = new WebSocket(url);
      ws.onopen = () => { attempt = 0; state.connected = true; document.documentElement.dataset.connected = '1'; call('open'); };
      ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        const p = msg.payload;
        if (msg.type === 'hello') { state.settings = p.settings; state.nowPlaying = p.nowPlaying; restyle(); call('settings', eff()); call('nowPlaying', p.nowPlaying); call('hello', p); return; }
        if (msg.type === 'settings') { state.settings = p; restyle(); return call('settings', eff()); }
        if (msg.type === 'now-playing') { state.nowPlaying = p; if (restyle()) call('settings', eff()); return call('nowPlaying', p); }
        call(msg.type.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), p);
      };
      ws.onclose = () => {
        state.connected = false; document.documentElement.dataset.connected = '0'; call('close');
        clearTimeout(timer);
        const delay = Math.min(15000, 800 * 2 ** Math.min(attempt++, 5));
        timer = setTimeout(open, delay);
      };
      ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
    }
    open();
    return state;
  }

  /** Bloco de marca reutilizável: símbolo + LYZARD. */
  function brandTag({ size = 30, sub } = {}) {
    const wrap = el('div', 'lz-brand');
    wrap.innerHTML = markSVG({ size });
    const t = el('div', 'lz-brand-text');
    const nm = el('div', 'lz-brand-name', brandState.name); nm.dataset.brandName = ''; t.appendChild(nm);
    if (sub === '@tagline') { const tg = el('div', 'lz-brand-sub', brandState.tagline); tg.dataset.brandTagline = ''; t.appendChild(tg); }
    else if (sub) t.appendChild(el('div', 'lz-brand-sub', sub));
    wrap.appendChild(t);
    return wrap;
  }

  window.Lyzard = { params, stage, markSVG, markSVGStatic, el, fillTemplate, sound, connect, brandTag, PLATFORM_NAMES, palette, applyTheme, applyBrand, effectiveTheme, matchProfile, textureSVG, brand: brandState, DEFAULT_THEME };
})();
