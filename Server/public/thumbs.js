/* Thumbnails por episódio — galeria salva no servidor + editor em <canvas> (1280×720).
   As automáticas são criadas pelo servidor no fim de cada live (fotos do jogo ou arte do jogo na internet);
   aqui elas aparecem na galeria e podem ser abertas, editadas (salva sozinho), baixadas ou excluídas. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const cv = $('#thumbCanvas'); if (!cv) return;
  const W = 1280, H = 720, M = 64;
  const D = () => window.LyzardDash;
  const CFG = () => (D() && D().S) || null;
  const theme = () => ({ ...Lyzard.DEFAULT_THEME, ...((CFG() && CFG().theme) || {}) });
  const brandName = () => ((CFG() && CFG().brand && CFG().brand.name) || 'LYZARD');
  const FD = () => `'${theme().fontDisplay}'`, FB = () => `'${theme().fontBody}'`;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const api = (p, o) => D().api(p, o);
  const toast = (m, e) => D() && D().toast(m, e);

  const BLANK = { game: '', ep: '', epLabel: 'EP.', title: '', sub: '', bg: '', bgAdj: null, face: '', candidates: [], layout: null };
  let st = { ...BLANK }; let currentId = null; let projects = []; let session = { active: false }; let usage = '';
  let markImg = null, texImg = null;

  /* ---------- imagens (cache) ---------- */
  const imgCache = new Map();
  const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const fileUrl = (f) => `/thumbs/img/${encodeURIComponent(f)}`;
  const img = (f) => { if (!f) return Promise.resolve(null); if (!imgCache.has(f)) imgCache.set(f, loadImg(fileUrl(f)).catch(() => null)); return imgCache.get(f); };

  /* ---------- desenho (o mesmo para o editor, a galeria, as prévias de estilo e o download) ---------- */
  const TS = window.LyzardThumbStyles;
  const hexRgb = (h) => (/^#[0-9a-f]{6}$/i.test(h) ? h : '#000000').slice(1).match(/../g).map((x) => parseInt(x, 16));
  const lum = (h) => { const [r, g, b] = hexRgb(h).map((v) => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const onColor = (h) => (lum(h) > 0.5 ? '#0B100E' : '#FFFFFF');
  const rgba = (h, a) => `rgba(${hexRgb(h).join(',')},${a})`;
  const accentOf = (Lay) => (!Lay.accent || Lay.accent === 'tema' ? theme().primary : TS.ACCENTS[Lay.accent] || Lay.accent);
  const texCache = new Map();
  function texImgFor(kind) {
    if (!kind || kind === 'none') return Promise.resolve(null);
    const t = theme(); const k = kind === 'tema' ? t.texture : kind; if (k === 'none') return Promise.resolve(null);
    const key = k + '|' + t.primary + '|' + t.surface;
    if (!texCache.has(key)) {
      const css = Lyzard.textureSVG(k, 'dark', Lyzard.palette(t)); const uri = css.slice(css.indexOf('"') + 1, css.lastIndexOf('"'));
      texCache.set(key, loadImg(uri).catch(() => null));
    }
    return texCache.get(key);
  }

  /* ---------- enquadramento do fundo ----------
     Cada imagem é analisada uma vez: tira bordas pretas (letterbox/pillarbox, jogo 4:3 numa captura 16:9) e acha onde
     está o "assunto" (onde há mais detalhe e cor). Cada estilo diz onde a imagem aparece (F) e onde o assunto deve ficar
     (R, longe do texto, do painel e da sua foto). A imagem é posicionada para o assunto cair em R — com um pouco de zoom
     se precisar — ou, se preencher cortaria demais (imagem em pé, panorâmica), aparece inteira sobre um fundo desfocado. */
  let crops = {};
  const anaCache = new WeakMap();
  function analyze(im, crop) {
    const key = crop ? [crop.l, crop.t, crop.r, crop.b].join() : '-';
    let per = anaCache.get(im); if (!per) anaCache.set(im, (per = new Map())); if (per.has(key)) return per.get(key);
    const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
    const cb = crop ? { x: iw * crop.l, y: ih * crop.t, w: iw * (1 - crop.l - crop.r), h: ih * (1 - crop.t - crop.b) } : { x: 0, y: 0, w: iw, h: ih };
    const sw = 128, sh = Math.max(8, Math.min(320, Math.round(sw * cb.h / cb.w)));
    const res = { box: cb, fx: cb.x + cb.w / 2, fy: cb.y + cb.h / 2, ebox: cb };
    try {
      const c = document.createElement('canvas'); c.width = sw; c.height = sh; const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(im, cb.x, cb.y, cb.w, cb.h, 0, 0, sw, sh); const d = g.getImageData(0, 0, sw, sh).data;
      const L = new Float32Array(sw * sh);
      for (let i = 0; i < sw * sh; i++) L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      // diferença de cor entre vizinhos (R+G+B): bordas de luz e de cor; degradês suaves e ruído de JPEG ficam abaixo do piso
      const cd = (i, j) => Math.abs(d[i * 4] - d[j * 4]) + Math.abs(d[i * 4 + 1] - d[j * 4 + 1]) + Math.abs(d[i * 4 + 2] - d[j * 4 + 2]);
      const lineBar = (get, n) => { let m = 0, q = 0; for (let k = 0; k < n; k++) { const v = get(k); m += v; q += v * v; } m /= n; return m < 20 && Math.sqrt(Math.max(0, q / n - m * m)) < 8; };
      let t = 0, b = sh - 1, l = 0, r = sw - 1;
      while (t < sh * 0.3 && lineBar((k) => L[t * sw + k], sw)) t++;
      while (b > sh * 0.7 && lineBar((k) => L[b * sw + k], sw)) b--;
      while (l < sw * 0.3 && lineBar((k) => L[(t + k) * sw + l], b - t + 1)) l++;
      while (r > sw * 0.7 && lineBar((k) => L[(t + k) * sw + r], b - t + 1)) r--;
      if (t < 2) t = 0; if (sh - 1 - b < 2) b = sh - 1; if (l < 2) l = 0; if (sw - 1 - r < 2) r = sw - 1;
      // energia: detalhe (bordas) + cor, com leve preferência pelo centro
      const ex = new Float64Array(sw), ey = new Float64Array(sh); let tot = 0, sx = 0, sy = 0;
      const cxm = (l + r) / 2, cym = (t + b) / 2, rx = (r - l) / 2 || 1, ry = (b - t) / 2 || 1;
      for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
        const i = y * sw + x; let e = Math.max(0, cd(i, i + 1) + cd(i, i + sw) - 36);
        e *= 1.15 - 0.45 * Math.min(1, Math.hypot((x - cxm) / rx, (y - cym) / ry));
        ex[x] += e; ey[y] += e; tot += e; sx += e * x; sy += e * y;
      }
      // região rica: corta 15% da energia de cada lado (em cima só 5%: o topo do personagem costuma ter menos detalhe)
      const span = (arr, a0, a1, qa, qb) => { let acc = 0, lo = a0, hi = a1; for (let k = a0; k <= a1; k++) { acc += arr[k]; if (acc >= tot * qa) { lo = k; break; } } acc = 0; for (let k = a1; k >= a0; k--) { acc += arr[k]; if (acc >= tot * qb) { hi = k; break; } } return [lo, Math.max(lo + 1, hi)]; };
      const kx = cb.w / sw, ky = cb.h / sh;
      res.box = { x: cb.x + l * kx, y: cb.y + t * ky, w: (r - l + 1) * kx, h: (b - t + 1) * ky };
      if (tot > 0) {
        const [x0, x1] = span(ex, l, r, 0.15, 0.15), [y0, y1] = span(ey, t, b, 0.05, 0.15);
        res.ebox = { x: cb.x + x0 * kx, y: cb.y + y0 * ky, w: (x1 - x0) * kx, h: (y1 - y0) * ky };
        // foco: meio-termo entre o centro de massa e o centro da região mais rica
        res.fx = cb.x + (0.5 * (sx / tot) + 0.25 * (x0 + x1)) * kx; res.fy = cb.y + (0.5 * (sy / tot) + 0.25 * (y0 + y1)) * ky;
      } else res.ebox = res.box;
    } catch { /* imagem de outra origem: sem análise */ }
    per.set(key, res); return res;
  }
  /** Onde a imagem aparece (F) e onde o assunto deve ficar (R) em cada estilo */
  function bgRegions(style, X, Y, faceSide, faceW) {
    let F = { x: 0, y: 0, w: W, h: H };
    if (style === 'dividido') F = X === 'left' ? { x: W * 0.4, y: 0, w: W * 0.6, h: H } : X === 'right' ? { x: 0, y: 0, w: W * 0.6, h: H } : { x: 0, y: 0, w: W, h: H * 0.58 };
    let R;
    if (style === 'dividido') R = X === 'left' ? { x: W * 0.5, y: 0, w: W * 0.5, h: H } : X === 'right' ? { x: 0, y: 0, w: W * 0.5, h: H } : { x: 0, y: 0, w: W, h: H * 0.5 };
    else if (X === 'left') R = { x: W * 0.48, y: 0, w: W * 0.52, h: H };
    else if (X === 'right') R = { x: 0, y: 0, w: W * 0.52, h: H };
    else R = Y === 'top' ? { x: 0, y: H * 0.42, w: W, h: H * 0.58 } : Y === 'bottom' ? { x: 0, y: 0, w: W, h: H * 0.6 } : { x: 0, y: 0, w: W, h: H };
    if (style === 'cinema') { const b = H * 0.11; const y0 = Math.max(R.y, b), y1 = Math.min(R.y + R.h, H - b); R = { ...R, y: y0, h: y1 - y0 }; }
    if (style === 'moldura') R = { x: R.x + 40, y: R.y + 40, w: R.w - 80, h: R.h - 80 };
    if (faceSide && faceW) { // a sua foto cobre um lado: o assunto vai para o espaço que sobra
      const fx0 = faceSide === 'right' ? W - faceW * 0.8 : faceW * 0.8;
      if (faceSide === 'right' && R.x + R.w > fx0 && fx0 - R.x > W * 0.22) R = { ...R, w: fx0 - R.x };
      if (faceSide === 'left' && R.x < fx0 && R.x + R.w - fx0 > W * 0.22) R = { ...R, w: R.x + R.w - fx0, x: fx0 };
    }
    return { F, R };
  }
  /** Calcula o enquadramento: { mode, src:{x,y,w,h}, dst:{x,y,w,h}, pan:{x0,x1,y0,y1} (limites do arrastar) } */
  function frameBg(A, F, R, fit, adj, X) {
    const C = A.box; const z = adj ? adj.z || 1 : 1; const px = adj ? adj.x || 0 : 0, py = adj ? adj.y || 0 : 0;
    const s0 = Math.max(F.w / C.w, F.h / C.h); const vis = (F.w * F.h) / (C.w * C.h * s0 * s0);
    if (fit === 'contain' || (fit !== 'cover' && vis < 0.5)) {
      const T = X === 'center' ? F : R; const k = Math.min(T.w / C.w, T.h / C.h) * 0.92 * z;
      const w = C.w * k, h = C.h * k; const gap = Math.max(0, (T.w - w) / 2 - 28);
      // encostada no lado oposto ao texto (sobra mais espaço para o título)
      const x = T.x + (T.w - w) / 2 + (X === 'left' ? gap : X === 'right' ? -gap : 0);
      return { mode: 'contain', src: C, dst: { x: x + px * F.w, y: T.y + (T.h - h) / 2 + py * F.h, w, h }, pan: { x0: -1, x1: 1, y0: -1, y1: 1 } };
    }
    const fx = Math.min(C.w - 1, Math.max(1, A.fx - C.x)), fy = Math.min(C.h - 1, Math.max(1, A.fy - C.y));
    const rcx = R.x + R.w / 2, rcy = R.y + R.h / 2;
    // menor escala que deixa o foco cair no meio de R sem abrir buraco em F (no máximo 35% de zoom)
    const need = Math.max(s0, (F.x + F.w - rcx) / (C.w - fx), (rcx - F.x) / fx);
    let s = Math.min(need, s0 * 1.35);
    // não amplia se o assunto já é grande demais para R
    const eb = A.ebox; if (eb.w * s > R.w * 1.1 || eb.h * s > R.h * 1.1) s = Math.max(s0, Math.min(s, Math.max(R.w * 1.1 / eb.w, R.h * 1.1 / eb.h)));
    // vertical: a região rica centralizada em R; se ela for mais alta que R, alinha o topo dela (não corta cabeças)
    const oyFor = (sc) => (eb.h * sc <= R.h * 0.95 ? rcy - (eb.y - C.y + eb.h / 2) * sc : R.y + R.h * 0.08 - (eb.y - C.y) * sc);
    const place = (sc, ax = px, ay = py) => { const w = C.w * sc, h = C.h * sc; const xMin = F.x + F.w - w, yMin = F.y + F.h - h; const ox0 = rcx - fx * sc, oy0 = oyFor(sc); return { w, h, xMin, xMax: F.x, yMin, yMax: F.y, ox0, oy0, ox: Math.min(F.x, Math.max(xMin, ox0 + ax * F.w)), oy: Math.min(F.y, Math.max(yMin, oy0 + ay * F.h)) }; };
    // no automático: se nem com zoom o assunto chega à área livre (fica embaixo do texto/painel), mostra a imagem inteira
    if (fit === 'auto') {
      const q = place(s, 0, 0); const bx0 = q.ox + (eb.x - C.x) * s, by0 = q.oy + (eb.y - C.y) * s, bw = eb.w * s, bh = eb.h * s;
      const ov = (Math.max(0, Math.min(bx0 + bw, R.x + R.w) - Math.max(bx0, R.x)) * Math.max(0, Math.min(by0 + bh, R.y + R.h) - Math.max(by0, R.y))) / Math.max(1, bw * bh);
      if (ov < 0.45) return frameBg(A, F, R, 'contain', adj, X);
    }
    s *= Math.max(1, z);
    const { w, h, xMin, xMax, yMin, yMax, ox0, oy0, ox, oy } = place(s);
    return { mode: 'cover', src: C, dst: { x: ox, y: oy, w, h }, pan: { x0: (xMin - ox0) / F.w, x1: (xMax - ox0) / F.w, y0: (yMin - oy0) / F.h, y1: (yMax - oy0) / F.h } };
  }

  function render(cx, s, I) {
    const Lay = TS.fromProject(s); const th = theme(); const pal = Lyzard.palette(th);
    const accent = accentOf(Lay); const txt = Lay.textColor || '#F2F7F4'; const style = Lay.style;
    const fd = Lay.font === 'tema' ? th.fontDisplay : Lay.font, fb = Lay.font === 'tema' ? th.fontBody : Lay.font;
    const X = style === 'dividido' && Lay.textX === 'center' ? 'center' : Lay.textX, Y = Lay.textY;
    const cover = (im, x, y, w, h) => { const r = Math.max(w / im.width, h / im.height); const iw = im.width * r, ih = im.height * r; cx.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); };
    const chamfer = (x, y, w, h, c) => { cx.beginPath(); cx.moveTo(x + c, y); cx.lineTo(x + w, y); cx.lineTo(x + w, y + h - c); cx.lineTo(x + w - c, y + h); cx.lineTo(x, y + h); cx.lineTo(x, y + c); cx.closePath(); };
    const tile = (im, x, y, w, h, size, alpha) => { if (!im) return; cx.save(); cx.beginPath(); cx.rect(x, y, w, h); cx.clip(); cx.globalAlpha = alpha; const tw = size, tH = tw * im.height / im.width; for (let yy = y; yy < y + h; yy += tH) for (let xx = x; xx < x + w; xx += tw) cx.drawImage(im, xx, yy, tw, tH); cx.restore(); };
    cx.save(); cx.clearRect(0, 0, W, H); cx.letterSpacing = '0px'; cx.textBaseline = 'alphabetic'; cx.textAlign = 'left';

    // Sua foto/arte: lado e largura (o fundo se ajusta a ela)
    let faceSide = null, faceW = 0;
    if (I.face) { faceSide = Lay.facePos === 'left' || Lay.facePos === 'right' ? Lay.facePos : (X === 'right' ? 'left' : 'right'); faceW = I.face.width * (H * (style === 'cinema' ? 0.86 : 0.94)) / I.face.height; }

    // 1) Fundo enquadrado (com desfoque/saturação) ou fundo do tema
    let meta = { frame: null, F: null };
    if (I.bg) {
      cx.fillStyle = pal['obs-0']; cx.fillRect(0, 0, W, H);
      const A = analyze(I.bg, I.bgCrop); const { F, R } = bgRegions(style, X, Y, faceSide, faceW);
      const fr = frameBg(A, F, R, Lay.fit, s.bgAdj, X); meta = { frame: fr, F };
      const f = []; if (Lay.blur > 0) f.push(`blur(${Lay.blur}px)`); if (Lay.sat !== 1) f.push(`saturate(${Lay.sat})`);
      const pad = Lay.blur * 2.5;
      if (fr.mode === 'contain') {
        // fundo: a mesma imagem ampliada, desfocada e escura; por cima, a imagem inteira
        cx.save(); cx.beginPath(); cx.rect(F.x, F.y, F.w, F.h); cx.clip(); cx.filter = `blur(26px) brightness(.5) saturate(${Lay.sat * 1.1})`;
        const C = fr.src, k = Math.max((F.w + 80) / C.w, (F.h + 80) / C.h); cx.drawImage(I.bg, C.x, C.y, C.w, C.h, F.x + (F.w - C.w * k) / 2, F.y + (F.h - C.h * k) / 2, C.w * k, C.h * k); cx.restore();
        cx.save(); cx.filter = f.join(' ') || 'none'; cx.shadowColor = 'rgba(0,0,0,.6)'; cx.shadowBlur = 36; cx.shadowOffsetY = 10;
        const d = fr.dst; cx.beginPath(); cx.roundRect ? cx.roundRect(d.x, d.y, d.w, d.h, 14) : cx.rect(d.x, d.y, d.w, d.h); cx.fillStyle = '#000'; cx.fill(); cx.shadowColor = 'transparent'; cx.clip();
        cx.drawImage(I.bg, C.x, C.y, C.w, C.h, d.x, d.y, d.w, d.h); cx.restore();
      } else {
        cx.save(); cx.beginPath(); cx.rect(F.x, F.y, F.w, F.h); cx.clip(); cx.filter = f.join(' ') || 'none';
        const C = fr.src, d = fr.dst, py = pad * (d.h / d.w); // com desfoque, amplia um pouco para as bordas não clarearem
        cx.drawImage(I.bg, C.x, C.y, C.w, C.h, d.x - pad, d.y - py, d.w + pad * 2, d.h + py * 2); cx.restore();
      }
    } else {
      const g = cx.createRadialGradient(W * (X === 'right' ? 0.25 : 0.75), H * 0.45, 40, W * 0.5, H * 0.5, W * 0.8);
      g.addColorStop(0, pal['obs-3']); g.addColorStop(0.55, pal['obs-1']); g.addColorStop(1, pal['obs-0']);
      cx.fillStyle = g; cx.fillRect(0, 0, W, H); tile(I.tex, 0, 0, W, H, 56, 0.55);
    }
    // 2) Escurecer (geral + na direção do texto) e vinheta
    if (Lay.dim > 0) {
      cx.fillStyle = `rgba(4,7,6,${Lay.dim * 0.42})`; cx.fillRect(0, 0, W, H);
      let g;
      if (X === 'left') g = cx.createLinearGradient(0, 0, W * 0.75, 0); else if (X === 'right') g = cx.createLinearGradient(W, 0, W * 0.25, 0);
      else if (Y === 'top') g = cx.createLinearGradient(0, 0, 0, H * 0.7); else if (Y === 'bottom') g = cx.createLinearGradient(0, H, 0, H * 0.3);
      else g = cx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.55);
      g.addColorStop(0, `rgba(4,7,6,${0.35 + Lay.dim * 0.5})`); g.addColorStop(0.6, `rgba(4,7,6,${Lay.dim * 0.25})`); g.addColorStop(1, 'rgba(4,7,6,0)');
      cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    }
    if (Lay.vignette > 0) { const v = cx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.72); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${Lay.vignette * 0.85})`); cx.fillStyle = v; cx.fillRect(0, 0, W, H); }

    // 3) Elementos de fundo do estilo
    const BAR = H * 0.11;
    if (style === 'cinema') { cx.fillStyle = '#000'; cx.fillRect(0, 0, W, BAR); cx.fillRect(0, H - BAR, W, BAR); }
    if (style === 'dividido') {
      cx.save(); cx.beginPath();
      if (X === 'left') { cx.moveTo(0, 0); cx.lineTo(W * 0.5, 0); cx.lineTo(W * 0.42, H); cx.lineTo(0, H); }
      else if (X === 'right') { cx.moveTo(W, 0); cx.lineTo(W * 0.5, 0); cx.lineTo(W * 0.58, H); cx.lineTo(W, H); }
      else { cx.moveTo(0, H * 0.56); cx.lineTo(W, H * 0.46); cx.lineTo(W, H); cx.lineTo(0, H); }
      cx.closePath(); cx.shadowColor = 'rgba(0,0,0,.55)'; cx.shadowBlur = 40; cx.fillStyle = pal['obs-1']; cx.fill(); cx.shadowBlur = 0; cx.clip();
      tile(I.tex, 0, 0, W, H, 48, 0.6); cx.restore();
      cx.save(); cx.strokeStyle = accent; cx.lineWidth = 8; cx.beginPath();
      if (X === 'left') { cx.moveTo(W * 0.5, 0); cx.lineTo(W * 0.42, H); } else if (X === 'right') { cx.moveTo(W * 0.5, 0); cx.lineTo(W * 0.58, H); } else { cx.moveTo(0, H * 0.56); cx.lineTo(W, H * 0.46); }
      cx.stroke(); cx.restore();
    }

    // 4) Sua foto/arte
    if (I.face) {
      const h = H * (style === 'cinema' ? 0.86 : 0.94), w = faceW;
      const x = faceSide === 'right' ? W - w + w * 0.06 : -w * 0.06; const y = H - h - (style === 'cinema' ? BAR : 0);
      cx.save(); cx.shadowColor = accent; cx.shadowBlur = style === 'neon' ? 50 : 28; cx.drawImage(I.face, x, y, w, h); cx.restore();
      cx.save(); cx.shadowColor = 'rgba(0,0,0,.6)'; cx.shadowBlur = 40; cx.drawImage(I.face, x, y, w, h); cx.restore();
    }

    // 5) Faixa de cor e textura na borda do lado do texto
    if (style === 'classico' && I.tex) {
      if (X === 'center') { const off = document.createElement('canvas'); off.width = W; off.height = 110; const o = off.getContext('2d'); const tw = 40, tH = tw * I.tex.height / I.tex.width; for (let yy = 0; yy < 110; yy += tH) for (let xx = 0; xx < W; xx += tw) o.drawImage(I.tex, xx, yy, tw, tH); o.globalCompositeOperation = 'destination-in'; const m = o.createLinearGradient(0, 110, 0, 0); m.addColorStop(0, '#000'); m.addColorStop(1, 'rgba(0,0,0,0)'); o.fillStyle = m; o.fillRect(0, 0, W, 110); cx.drawImage(off, 0, H - 110); }
      else { const left = X === 'left'; const off = document.createElement('canvas'); off.width = 120; off.height = H; const o = off.getContext('2d'); const tw = 40, tH = tw * I.tex.height / I.tex.width; for (let yy = 0; yy < H; yy += tH) for (let xx = 0; xx < 120; xx += tw) o.drawImage(I.tex, xx, yy, tw, tH); o.globalCompositeOperation = 'destination-in'; const m = o.createLinearGradient(left ? 0 : 120, 0, left ? 120 : 0, 0); m.addColorStop(0, '#000'); m.addColorStop(1, 'rgba(0,0,0,0)'); o.fillStyle = m; o.fillRect(0, 0, 120, H); cx.drawImage(off, left ? 0 : W - 120, 0); }
    } else if (I.tex && !['dividido'].includes(style) && I.bg) {
      // nos outros estilos a textura aparece de leve no canto do texto
      const g = cx.createRadialGradient(X === 'right' ? W : X === 'left' ? 0 : W / 2, Y === 'top' ? 0 : Y === 'bottom' ? H : H / 2, 0, X === 'right' ? W : X === 'left' ? 0 : W / 2, Y === 'top' ? 0 : Y === 'bottom' ? H : H / 2, W * 0.45);
      const off = document.createElement('canvas'); off.width = W; off.height = H; const o = off.getContext('2d'); const tw = 44, tH = tw * I.tex.height / I.tex.width;
      for (let yy = 0; yy < H; yy += tH) for (let xx = 0; xx < W; xx += tw) o.drawImage(I.tex, xx, yy, tw, tH);
      o.globalCompositeOperation = 'destination-in'; g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); o.fillStyle = g; o.fillRect(0, 0, W, H); cx.drawImage(off, 0, 0);
    }
    if (Lay.stripe && style !== 'dividido') { cx.fillStyle = accent; if (X === 'left') cx.fillRect(0, 0, 6, H); else if (X === 'right') cx.fillRect(W - 6, 0, 6, H); else cx.fillRect(0, H - 6 - (style === 'cinema' ? BAR : 0), W, 6); }

    // 6) Área do texto
    let x0 = M, x1 = W - M;
    if (I.face) { if (faceSide === 'right') x1 = Math.max(W * 0.58, W - faceW * 0.78); else x0 = Math.min(W * 0.42, faceW * 0.78); }
    if (style === 'dividido') { if (X === 'left') { x0 = M; x1 = W * 0.4; } else if (X === 'right') { x0 = W * 0.6; x1 = W - M; } }
    if (style === 'moldura') { x0 = Math.max(x0, 92); x1 = Math.min(x1, W - 92); }
    const maxW = Math.min(x1 - x0, X === 'center' ? W * 0.82 : W * 0.64);
    const anchor = X === 'left' ? x0 : X === 'right' ? x1 : (x0 + x1) / 2;
    const alignX = (w) => (X === 'left' ? anchor : X === 'right' ? anchor - w : anchor - w / 2);
    let top0 = M, bottom0 = H - M;
    if (style === 'cinema') { top0 = BAR + 36; bottom0 = H - BAR - 36; }
    if (style === 'moldura') { top0 = 92; bottom0 = H - 92; }
    if (style === 'dividido' && X === 'center') top0 = H * 0.56;
    const logoBottomSameSide = Lay.logo !== 'none' && ((X === 'left' && Lay.logo === 'bl') || (X === 'right' && Lay.logo === 'br') || (X === 'center' && Lay.logo[0] === 'b'));
    const logoTopSameSide = Lay.logo !== 'none' && ((X === 'left' && Lay.logo === 'tl') || (X === 'right' && Lay.logo === 'tr') || (X === 'center' && Lay.logo[0] === 't'));
    if (logoBottomSameSide && style !== 'cinema') bottom0 -= 74;
    if (logoTopSameSide && style !== 'cinema') top0 += 74;

    const plainBadge = style === 'cinema' || style === 'minimal';
    const epText = Lay.badge && s.ep !== '' && s.ep != null ? `${(s.epLabel || '').trim()} ${s.ep}`.trim() : '';
    const game = Lay.showGame ? (s.game || '').trim().toUpperCase() : '';
    const hasBadge = !!(epText || game);
    const badgeH = hasBadge ? (plainBadge ? 34 + 18 : 70 + 30) : 0;
    const barH = style === 'classico' ? 34 : 0;
    const sub = (s.sub || '').trim(); const subH = sub ? 62 : 0;
    const raw = (s.title || 'Título do episódio'); const words = (Lay.upper ? raw.toUpperCase() : raw).split(/\s+/).filter(Boolean);
    const weight = style === 'cinema' ? 600 : 700; const spacing = style === 'cinema' ? 6 : 0;
    const lhK = style === 'cinema' ? 1.12 : 0.98;
    const baseFs = (style === 'impacto' ? 140 : style === 'cinema' ? 92 : style === 'minimal' ? 104 : 124) * Lay.scale;
    const avail = (bottom0 - top0) - badgeH - barH - subH;
    const wrap = (font) => { cx.font = font; cx.letterSpacing = spacing + 'px'; const lines = []; let cur = []; for (const w of words) { const t = [...cur, w].join(' '); if (cx.measureText(t).width > maxW && cur.length) { lines.push(cur); cur = [w]; } else cur.push(w); } if (cur.length) lines.push(cur); return lines; };
    let fs = baseFs, lines;
    for (; fs >= 36; fs -= 4) {
      lines = wrap(`${weight} ${fs}px '${fd}'`);
      const widow = lines.length > 1 && lines.some((l) => l.length === 1 && l[0].length <= 3) && fs > baseFs * 0.62; // evita palavra curta sozinha numa linha
      if (!widow && lines.length <= 3 && lines.every((l) => cx.measureText(l.join(' ')).width <= maxW) && lines.length * fs * lhK <= avail * (Y === 'middle' ? 0.95 : 0.85)) break;
    }
    const lh = fs * lhK; const titleH = lines.length * lh;
    const total = badgeH + barH + titleH + subH;
    let y = Y === 'top' ? top0 : Y === 'bottom' ? bottom0 - total : (top0 + bottom0) / 2 - total / 2;
    const titleTop = y + badgeH + barH; const titleBottom = titleTop + titleH;
    cx.font = `${weight} ${fs}px '${fd}'`; cx.letterSpacing = spacing + 'px';
    const lineWs = lines.map((l) => cx.measureText(l.join(' ')).width); const maxLineW = Math.max(...lineWs, 200);

    // Fundos do bloco de texto
    if (style === 'moldura') {
      const pad = 30; const bw = Math.max(maxLineW, 380) + pad * 2; const bx = alignX(Math.max(maxLineW, 380)) - pad;
      cx.save(); cx.fillStyle = 'rgba(6,10,8,.82)'; cx.beginPath(); cx.roundRect(bx, y - pad, bw, total + pad * 2 - 10, 14); cx.fill();
      cx.fillStyle = accent; if (X === 'center') cx.fillRect(bx, y - pad, bw, 7); else cx.fillRect(X === 'left' ? bx : bx + bw - 8, y - pad, 8, total + pad * 2 - 10); cx.restore();
      cx.save(); cx.strokeStyle = rgba(accent, 0.85); cx.lineWidth = 3; cx.strokeRect(28, 28, W - 56, H - 56);
      cx.lineWidth = 9; cx.strokeStyle = accent; const L = 70, i = 28;
      for (const [cxp, cyp, dx, dy] of [[i, i, 1, 1], [W - i, i, -1, 1], [i, H - i, 1, -1], [W - i, H - i, -1, -1]]) { cx.beginPath(); cx.moveTo(cxp + dx * L, cyp); cx.lineTo(cxp, cyp); cx.lineTo(cxp, cyp + dy * L); cx.stroke(); }
      cx.restore();
    }
    if (style === 'faixa') {
      const pad = 34, sk = 46; const bx = alignX(maxLineW) - pad; const bw = maxLineW + pad * 2; const by = titleTop - fs * 0.12, bh = titleH + fs * 0.12;
      cx.save(); cx.beginPath(); cx.moveTo(bx + sk, by); cx.lineTo(bx + bw + sk, by); cx.lineTo(bx + bw - sk * 0.2, by + bh); cx.lineTo(bx - sk * 0.2, by + bh); cx.closePath();
      cx.shadowColor = 'rgba(0,0,0,.5)'; cx.shadowBlur = 30; cx.shadowOffsetY = 10; cx.fillStyle = accent; cx.fill(); cx.shadowColor = 'transparent'; cx.clip(); tile(I.tex, bx - sk, by, bw + sk * 2, bh, 40, 0.16); cx.restore();
    }

    // Selo do episódio + jogo
    if (hasBadge) {
      if (plainBadge) {
        const t2 = [epText, game].filter(Boolean).join('  ·  ');
        cx.save(); cx.font = `700 26px '${fd}'`; cx.letterSpacing = '6px'; const w = cx.measureText(t2).width;
        cx.fillStyle = style === 'cinema' ? accent : rgba(txt, 0.85); cx.shadowColor = 'rgba(0,0,0,.8)'; cx.shadowBlur = 10; cx.textBaseline = 'middle'; cx.fillText(t2, alignX(w), y + 17); cx.restore();
      } else {
        cx.save(); cx.font = `700 46px '${fd}'`; cx.letterSpacing = '2px'; const epW = epText ? cx.measureText(epText).width + 44 : 0;
        cx.font = `600 24px '${fd}'`; cx.letterSpacing = '5px'; let gameW = game ? cx.measureText(game).width : 0; gameW = Math.min(gameW, maxW - epW - 24);
        let rx = alignX(epW + (epText && game ? 22 : 0) + gameW);
        if (epText) {
          chamfer(rx, y, epW, 70, 14);
          if (style === 'faixa' || style === 'impacto') { cx.fillStyle = accent; cx.fill(); }
          else { cx.fillStyle = 'rgba(8,17,13,.9)'; cx.fill(); if (style === 'neon') { cx.shadowColor = accent; cx.shadowBlur = 18; } cx.lineWidth = 3; cx.strokeStyle = accent; cx.stroke(); cx.shadowBlur = 0; }
          cx.font = `700 46px '${fd}'`; cx.letterSpacing = '2px'; cx.textBaseline = 'middle';
          cx.fillStyle = style === 'faixa' || style === 'impacto' ? onColor(accent) : accent; if (style === 'neon') { cx.shadowColor = accent; cx.shadowBlur = 16; }
          cx.fillText(epText, rx + 22, y + 37); cx.shadowBlur = 0; rx += epW + 22;
        }
        if (game) {
          cx.font = `600 24px '${fd}'`; cx.letterSpacing = '5px'; cx.textBaseline = 'middle';
          cx.save(); cx.beginPath(); cx.rect(rx, y, gameW + 6, 70); cx.clip(); cx.shadowColor = 'rgba(0,0,0,.85)'; cx.shadowBlur = 10;
          if (style === 'impacto') { cx.lineWidth = 5; cx.strokeStyle = '#000'; cx.lineJoin = 'round'; cx.strokeText(game, rx, y + 36); }
          cx.fillStyle = txt; cx.fillText(game, rx, y + 36); cx.restore();
        }
        cx.restore();
      }
      y += badgeH;
    }
    if (style === 'classico') { cx.fillStyle = accent; cx.fillRect(alignX(200), y, 200, 7); y += barH; }

    // Título (última palavra em destaque)
    cx.save();
    if (style === 'impacto') { const cxm = alignX(maxLineW) + maxLineW / 2, cym = titleTop + titleH / 2; cx.translate(cxm, cym); cx.rotate(-0.04); cx.translate(-cxm, -cym); }
    cx.font = `${weight} ${fs}px '${fd}'`; cx.letterSpacing = spacing + 'px'; cx.lineJoin = 'round';
    let ty = titleTop + fs * 0.82, wi = 0;
    lines.forEach((line, li) => {
      let x = alignX(lineWs[li]);
      for (const w of line) {
        wi++; const last = wi === words.length && words.length > 1; const ww = cx.measureText(w).width;
        const fill = style === 'faixa' ? onColor(accent) : last ? accent : txt;
        if (style === 'impacto') {
          cx.save(); cx.shadowColor = 'rgba(0,0,0,.7)'; cx.shadowOffsetY = 10; cx.shadowBlur = 12; cx.lineWidth = fs * 0.17; cx.strokeStyle = '#000'; cx.strokeText(w, x, ty); cx.restore();
          cx.fillStyle = fill; cx.fillText(w, x, ty);
        } else if (style === 'neon') {
          cx.save(); cx.shadowColor = last ? '#FFFFFF' : accent; cx.shadowBlur = fs * 0.32; cx.fillStyle = last ? accent : '#FFFFFF';
          cx.fillText(w, x, ty); cx.shadowBlur = fs * 0.12; cx.fillText(w, x, ty); cx.restore();
        } else if (style === 'faixa') { cx.fillStyle = fill; cx.fillText(w, x, ty); }
        else { cx.save(); cx.shadowColor = 'rgba(0,0,0,.75)'; cx.shadowBlur = style === 'minimal' ? 18 : 26; cx.shadowOffsetY = 6; cx.fillStyle = fill; cx.fillText(w, x, ty); cx.restore(); }
        x += ww + cx.measureText(' ').width + spacing;
      }
      ty += lh;
    });
    cx.restore();
    if (style === 'cinema') { cx.fillStyle = accent; cx.fillRect(alignX(140), titleBottom - lh * 0.08, 140, 4); }
    if (style === 'neon') { cx.save(); cx.shadowColor = accent; cx.shadowBlur = 20; cx.fillStyle = accent; cx.fillRect(alignX(Math.min(maxLineW, 360)), titleBottom + 6, Math.min(maxLineW, 360), 4); cx.restore(); }

    // Linha extra
    if (sub) {
      let sy = titleBottom + 44 + (style === 'faixa' ? 14 : 0);
      cx.save(); cx.font = `600 34px '${fb}'`; cx.letterSpacing = '1px';
      let sw2 = cx.measureText(sub).width; const maxS = maxW - 34; let s2 = sub;
      while (sw2 > maxS && s2.length > 4) { s2 = s2.slice(0, -2); sw2 = cx.measureText(s2 + '…').width; } if (s2 !== sub) s2 += '…';
      const bx = alignX(sw2 + 34);
      cx.save(); cx.translate(bx + 9, sy - 12 + 4); cx.rotate(Math.PI / 4); cx.fillStyle = accent; cx.fillRect(-7, -7, 14, 14); cx.restore();
      cx.shadowColor = 'rgba(0,0,0,.85)'; cx.shadowBlur = 14; if (style === 'impacto') { cx.lineWidth = 6; cx.strokeStyle = '#000'; cx.lineJoin = 'round'; cx.strokeText(s2, bx + 34, sy); }
      cx.fillStyle = Lay.textColor ? rgba(txt, 0.9) : '#D6E6DD'; cx.fillText(s2, bx + 34, sy); cx.restore();
    }

    // 7) Logo no canto
    if (markImg && Lay.logo !== 'none') {
      const full = Lay.logoMode !== 'simbolo'; const mw = full ? 44 : 64, mh = full ? 52 : 76;
      cx.save(); cx.font = `700 30px '${fd}'`; cx.letterSpacing = '9px'; const bnm = brandName().toUpperCase(); const nw = full ? cx.measureText(bnm).width + 14 : 0;
      const bw = mw + nw; const right = Lay.logo[1] === 'r', topL = Lay.logo[0] === 't';
      const pad = style === 'moldura' ? 58 : M - 8;
      let bx = right ? W - pad - bw : pad;
      let by = topL ? pad : H - pad - mh;
      if (style === 'cinema') by = topL ? (BAR - mh) / 2 : H - BAR + (BAR - mh) / 2;
      cx.shadowColor = 'rgba(0,0,0,.7)'; cx.shadowBlur = 14; cx.drawImage(markImg, bx, by, mw, mh);
      if (full) { cx.fillStyle = '#EEF7F2'; cx.textBaseline = 'middle'; cx.fillText(bnm, bx + mw + 14, by + mh / 2 + 1); }
      cx.restore();
    }
    cx.restore();
    return meta;
  }
  async function imagesOf(s) { const [bg, face, tex] = await Promise.all([img(s.bg), img(s.face), texImgFor(TS.fromProject(s).texture)]); return { bg, face, tex, bgCrop: crops[s.bg] || null }; }
  let drawSeq = 0, lastMeta = null;
  async function draw() { const seq = ++drawSeq; const I = await imagesOf(st); if (seq === drawSeq) lastMeta = render(cv.getContext('2d'), st, I); }

  /* ---------- formulário ---------- */
  const F = { game: $('#tGame'), ep: $('#tEp'), epLabel: $('#tEpLabel'), title: $('#tTitle'), sub: $('#tSub') };
  const nextEp = (game) => { const g = String(game || '').trim().toLowerCase(); const eps = projects.filter((p) => p.id !== currentId && String(p.game || '').trim().toLowerCase() === g && p.ep !== '').map((p) => Number(p.ep)); return eps.length ? Math.max(...eps) + 1 : ''; };
  function fillForm() { for (const [k, inp] of Object.entries(F)) inp.value = st[k] ?? ''; paintSw(); renderCands(); paintAdj(); }
  for (const [k, inp] of Object.entries(F)) {
    inp.addEventListener('input', () => {
      st[k] = inp.value;
      if (k === 'game' && !F.ep.value) { const n = nextEp(st.game); if (n !== '') F.ep.value = st.ep = n; }
      if (k === 'game') { renderCands(); renderMine(); }
      if (k === 'game' && CFG()) { const prof = Lyzard.matchProfile(CFG(), { current: { visible: true, game: st.game } }); if (prof && prof.episodeLabel) F.epLabel.value = st.epLabel = prof.episodeLabel; }
      changed();
    });
  }
  const sw = $('#tAccent');
  for (const [name, color] of Object.entries(TS.ACCENTS)) {
    const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', color || '#34E39B'); b.title = name === 'tema' ? 'Cor do tema' : name; b.dataset.k = name;
    b.onclick = () => setLayout({ accent: name });
    sw.appendChild(b);
  }
  function paintSw() { const a = st.layout?.accent; [...sw.children].forEach((b) => b.classList.toggle('on', b.dataset.k === a)); }

  /* ---------- salvar (sozinho, logo após cada mudança) ---------- */
  let saveTimer = 0, saving = null;
  const fields = () => ({ game: st.game, ep: st.ep, epLabel: st.epLabel, title: st.title, sub: st.sub, bg: st.bg, bgAdj: st.bgAdj || null, face: st.face, candidates: st.candidates, layout: st.layout });
  function changed() { draw(); previewStyles(); $('#tSaved').textContent = 'Salvando…'; clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 600); }
  async function saveNow() {
    clearTimeout(saveTimer);
    const run = async () => {
      try {
        const p = currentId ? await api(`/api/thumbs/${currentId}`, { method: 'PUT', body: JSON.stringify(fields()) }) : await api('/api/thumbs', { method: 'POST', body: JSON.stringify(fields()) });
        currentId = p.id; const i = projects.findIndex((x) => x.id === p.id); if (i >= 0) projects[i] = p; else projects.unshift(p);
        $('#tSaved').textContent = 'Salvo na galeria ✓'; renderHeader(); renderGallery();
      } catch (e) { $('#tSaved').textContent = 'Não salvou: ' + e.message; }
    };
    saving = (saving || Promise.resolve()).then(run); return saving;
  }
  function renderHeader() {
    const p = projects.find((x) => x.id === currentId);
    $('#tEditing').textContent = p ? `Editando: ${[p.game, p.ep !== '' ? `${p.epLabel || 'EP.'} ${p.ep}` : ''].filter(Boolean).join(' · ') || 'thumbnail sem nome'}` : 'Nova thumbnail';
  }
  function open(p) {
    currentId = p ? p.id : null; st = { ...BLANK, ...(p ? JSON.parse(JSON.stringify(p)) : {}) };
    if (!p && CFG()?.thumbs?.face) st.face = CFG().thumbs.face;
    st.layout = p ? TS.fromProject(p) : TS.clean(CFG()?.thumbs?.layout || TS.DEFAULT);
    fillForm(); renderLayoutUI(); previewStyles(); renderHeader(); $('#tSaved').textContent = p ? 'Salvo na galeria ✓' : 'Ainda não salva (salva ao editar)'; draw(); renderGallery();
  }

  /* ---------- imagens de fundo: candidatas, foto do jogo, internet, envio ---------- */
  function addCand(file, use = true) { st.candidates = [file, ...(st.candidates || []).filter((f) => f !== file)].slice(0, 16); if (use && st.bg !== file) { st.bg = file; st.bgAdj = null; } renderCands(); paintAdj(); changed(); }
  let candTab = 'esta';
  const kindOfImg = (f) => (/^net-/.test(f) ? ['Arte do jogo (internet)', 'Internet'] : /^up-/.test(f) ? ['Imagem enviada', 'Enviada'] : ['Foto do jogo', 'Jogo']);
  /** Todas as imagens já usadas em thumbnails do mesmo jogo (e as fotos da live em andamento, se for o mesmo jogo) */
  function gameLibrary() {
    const k = folderKey(st.game); if (k === '~') return [];
    const seen = new Set(); const out = [];
    const add = (f, from) => { if (f && !seen.has(f)) { seen.add(f); out.push({ f, from }); } };
    if (session.active && folderKey(session.game) === k) session.frames.forEach((x) => add(x.file, 'Live de agora'));
    for (const p of projects.slice().sort((a, b) => b.createdAt - a.createdAt)) if (folderKey(p.game) === k) [p.bg, ...(p.candidates || [])].forEach((f) => add(f, epText(p) || fmtDay(p.createdAt)));
    return out;
  }
  function renderCands() {
    const box = $('#tCands'); const list = st.candidates || [];
    const lib = gameLibrary();
    $$('#tCandTab button').forEach((b) => { b.classList.toggle('on', b.dataset.t === candTab); if (b.dataset.t === 'jogo') b.textContent = `Biblioteca do jogo${lib.length ? ` (${lib.length})` : ''}`; });
    if (candTab === 'jogo') {
      box.innerHTML = !folderKey(st.game) || folderKey(st.game) === '~' ? '<div class="tr-empty">Preencha o jogo para ver as imagens das outras thumbnails dele.</div>'
        : lib.length ? lib.map(({ f, from }) => { const [t, short] = kindOfImg(f); const has = list.includes(f); return `<button class="tg-cand${f === st.bg ? ' on' : ''}${has ? ' has' : ''}" data-f="${esc(f)}" title="${t} · ${esc(from)}"><img src="${fileUrl(f)}" alt="" loading="lazy"><span>${short} · ${esc(from)}</span></button>`; }).join('')
          : `<div class="tr-empty">Ainda não há imagens de “${esc(st.game)}” em outras thumbnails.</div>`;
      $$('.tg-cand', box).forEach((b) => (b.onclick = () => { addCand(b.dataset.f); toast('Imagem da biblioteca usada como fundo ✓'); }));
      return;
    }
    box.innerHTML = list.length ? list.map((f) => { const [t, short] = kindOfImg(f); return `<button class="tg-cand${f === st.bg ? ' on' : ''}" data-f="${esc(f)}" title="${t}"><img src="${fileUrl(f)}" alt="" loading="lazy"><span>${short}</span></button>`; }).join('') + `<button class="tg-cand none${!st.bg ? ' on' : ''}" data-f=""><span>Sem imagem</span></button>`
      : '<div class="tr-empty">Nenhuma imagem ainda. Tire uma foto do jogo, busque na internet, envie uma imagem ou veja a biblioteca do jogo.</div>';
    $$('.tg-cand', box).forEach((b) => (b.onclick = () => { if (st.bg !== b.dataset.f) { st.bg = b.dataset.f; st.bgAdj = null; } renderCands(); paintAdj(); changed(); }));
  }
  $$('#tCandTab button').forEach((b) => (b.onclick = () => { candTab = b.dataset.t; renderCands(); }));
  const busyBtn = async (b, fn) => { b.disabled = true; b.classList.add('busy'); try { await fn(); } catch (e) { toast(e.message, true); } b.disabled = false; b.classList.remove('busy'); };
  $('#tCapture').onclick = (e) => busyBtn(e.currentTarget, async () => { const r = await api('/api/thumbs/capture', { method: 'POST' }); if (r.crop) crops[r.file] = r.crop; addCand(r.file); toast(`Foto do jogo adicionada ✓ (${r.source})`); });
  $('#tNet').onclick = (e) => busyBtn(e.currentTarget, async () => {
    const game = (st.game || '').trim(); if (!game) throw new Error('Preencha o nome do jogo primeiro.');
    const r = await api('/api/thumbs/internet', { method: 'POST', body: JSON.stringify({ game }) });
    r.files.slice().reverse().forEach((f, i) => addCand(f.file, i === r.files.length - 1)); toast(`${r.files.length} imagens de “${game}” (${r.files[0].from})`);
  });
  const upload = async (file) => {
    const r = await fetch('/api/thumbs/upload', { method: 'POST', headers: { 'X-Lyzard': '1', 'Content-Type': 'application/octet-stream' }, body: file });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j.file;
  };
  $('#tBg').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { addCand(await upload(f)); } catch (err) { toast(err.message, true); } };
  $('#tFace').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { st.face = await upload(f); changed(); } catch (err) { toast(err.message, true); } };
  $('#tFaceOff').onclick = () => { st.face = ''; changed(); };
  $('#tFaceDefault').onclick = async () => { await D().save('thumbs.face', st.face || '', true); toast(st.face ? 'Esta foto vai nas thumbnails automáticas ✓' : 'Thumbnails automáticas sem foto'); };
  $('#tUseNow').onclick = async () => {
    try {
      const s = await api('/api/status'); const c = s.nowPlaying?.current || {};
      const g = c.visible ? c.game : (c.upcoming || '');
      if (!g) return toast('Nenhum jogo detectado na live agora.', true);
      F.game.value = g; F.ep.value = ''; st.ep = ''; F.game.dispatchEvent(new Event('input'));
    } catch { /* servidor indisponível */ }
  };

  /* ---------- estilo e layout ---------- */
  const sameLayout = (a, b) => JSON.stringify(TS.clean(a)) === JSON.stringify(TS.clean(b));
  function setLayout(patch) { st.layout = TS.clean({ ...st.layout, ...patch }); renderLayoutUI(); changed(); }
  const POS = [['top', 'left'], ['top', 'center'], ['top', 'right'], ['middle', 'left'], ['middle', 'center'], ['middle', 'right'], ['bottom', 'left'], ['bottom', 'center'], ['bottom', 'right']];
  const posName = { top: 'em cima', middle: 'no meio', bottom: 'embaixo', left: 'à esquerda', center: 'no centro', right: 'à direita' };
  const flex = { left: 'flex-start', center: 'center', right: 'flex-end', top: 'flex-start', middle: 'center', bottom: 'flex-end' };
  $('#tlPos').innerHTML = POS.map(([y, x]) => `<button data-x="${x}" data-y="${y}" style="justify-content:${flex[x]};align-items:${flex[y]}" title="Texto ${posName[y]} ${posName[x]}" aria-label="Texto ${posName[y]} ${posName[x]}"><i></i></button>`).join('');
  $$('#tlPos button').forEach((b) => (b.onclick = () => setLayout({ textX: b.dataset.x, textY: b.dataset.y })));
  $('#tlLogo').innerHTML = [['tl', 'em cima à esquerda'], ['tr', 'em cima à direita'], ['bl', 'embaixo à esquerda'], ['br', 'embaixo à direita']].map(([k, n]) => `<button data-logo="${k}" style="justify-content:${k[1] === 'l' ? 'flex-start' : 'flex-end'};align-items:${k[0] === 't' ? 'flex-start' : 'flex-end'}" title="Logo ${n}" aria-label="Logo ${n}"><i></i></button>`).join('') + '<button class="none" data-logo="none">Sem logo</button>';
  $$('#tlLogo button').forEach((b) => (b.onclick = () => setLayout({ logo: b.dataset.logo })));
  $('#tlLogoMode').onchange = (e) => setLayout({ logoMode: e.target.value });
  $('#tlFont').innerHTML = '<option value="tema">A do tema</option>' + TS.FONTS.map((f) => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('');
  $$('[data-lay]').forEach((inp) => {
    const k = inp.dataset.lay; const ev = inp.type === 'range' ? 'input' : 'change';
    inp.addEventListener(ev, () => setLayout({ [k]: inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? Number(inp.value) : inp.value }));
  });
  $('#tlAccentCustom').oninput = (e) => setLayout({ accent: e.target.value });
  $('#tlTextColor').oninput = (e) => setLayout({ textColor: e.target.value });
  $('#tlTextAuto').onclick = () => setLayout({ textColor: '' });
  $('#tlResetStyle').onclick = () => { const sd = TS.STYLES.find((x) => x.id === st.layout.style); setLayout({ ...sd.preset }); };
  $('#tGoLayout').onclick = (e) => { e.preventDefault(); $('#tgLayoutCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const fmt = { scale: (v) => Math.round(v * 100) + '%', dim: (v) => Math.round(v * 100) + '%', blur: (v) => v + ' px', sat: (v) => Math.round(v * 100) + '%', vignette: (v) => Math.round(v * 100) + '%' };
  function renderLayoutUI() {
    const L = st.layout || TS.DEFAULT;
    $$('#tlPos button').forEach((b) => b.classList.toggle('on', b.dataset.x === L.textX && b.dataset.y === L.textY));
    $$('#tlLogo button').forEach((b) => b.classList.toggle('on', b.dataset.logo === L.logo));
    $('#tlLogoMode').value = L.logoMode; $('#tlLogoMode').disabled = L.logo === 'none';
    $$('[data-lay]').forEach((inp) => { const v = L[inp.dataset.lay]; if (inp.type === 'checkbox') inp.checked = !!v; else if (document.activeElement !== inp) inp.value = v; });
    $$('[data-out]').forEach((o) => (o.textContent = fmt[o.dataset.out](L[o.dataset.out])));
    $('#tlTextColor').value = L.textColor || '#F2F7F4';
    $('#tlAccentCustom').value = /^#/.test(L.accent) ? L.accent : (TS.ACCENTS[L.accent] || theme().primary);
    $('#tlAccentCustom').classList.toggle('on', /^#/.test(L.accent));
    $$('.tl-style').forEach((b) => b.classList.toggle('on', b.dataset.style === L.style));
    paintSw(); renderMine();
  }
  // Galeria de estilos: a thumbnail aberta desenhada em cada estilo
  $('#tlStyles').innerHTML = TS.STYLES.map((x) => `<button class="tl-style" data-style="${x.id}"><canvas width="320" height="180"></canvas><b>${x.name}</b><small>${x.desc}</small></button>`).join('');
  $$('.tl-style').forEach((b) => (b.onclick = () => { const sd = TS.STYLES.find((x) => x.id === b.dataset.style); setLayout({ ...sd.preset, style: sd.id }); }));
  let prevTimer = 0;
  function previewStyles() {
    clearTimeout(prevTimer);
    prevTimer = setTimeout(async () => {
      for (const b of $$('.tl-style')) {
        const sd = TS.STYLES.find((x) => x.id === b.dataset.style);
        const s2 = { ...st, layout: TS.clean({ ...st.layout, ...sd.preset, style: sd.id }) };
        const k = b.querySelector('canvas').getContext('2d'); k.setTransform(320 / W, 0, 0, 180 / H, 0, 0); render(k, s2, await imagesOf(s2));
      }
    }, 350);
  }
  // Meus layouts (salvos com nome) e o layout das automáticas
  const myLayouts = () => CFG()?.thumbs?.layouts || [];
  const slug = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'layout';
  function renderMine() {
    const def = CFG()?.thumbs?.layout; const list = myLayouts();
    const box = $('#tlMine');
    const defIsSaved = list.some((l) => sameLayout(l, def));
    box.innerHTML = (list.length ? list.map((l) => `<span class="tl-chip${sameLayout(l, def) ? ' def' : ''}" data-id="${l.id}"><b>${esc(l.name)}</b>&nbsp;<small class="muted">${esc(styleName(l.style))}</small>${sameLayout(l, def) ? '<span class="tl-def">automáticas</span>' : ''}<button data-a="use">Usar</button><button data-a="def" title="Usar nas thumbnails automáticas">★</button><button data-a="del" title="Excluir" aria-label="Excluir ${esc(l.name)}">×</button></span>`).join('') : '<span class="tr-empty">Nenhum layout salvo. Monte o visual e clique em “Salvar layout”.</span>')
      + (def && !defIsSaved ? `<span class="muted small" style="align-self:center">Automáticas: ${esc(styleName(def.style))} (sem nome)</span>` : '')
      + gameLayouts().map((g) => `<span class="tl-chip tl-game${g.key === TS.gameKey(st.game) ? ' def' : ''}" data-k="${esc(g.key)}" title="Padrão do jogo: vale para as automáticas e “Nova neste jogo”">🎮&nbsp;<b>${esc(g.name)}</b>&nbsp;<small class="muted">${esc(styleName(g.layout.style))}</small><button data-a="use">Usar</button><button data-a="del" title="Voltar ao layout geral" aria-label="Remover o padrão de ${esc(g.name)}">×</button></span>`).join('');
    $$('.tl-game', box).forEach((c) => {
      const g = gameLayouts().find((x) => x.key === c.dataset.k);
      c.querySelector('[data-a=use]').onclick = () => { setLayout({ ...g.layout }); toast(`Layout de “${g.name}” aplicado`); };
      c.querySelector('[data-a=del]').onclick = async () => { await D().save('thumbs.gameLayouts', gameLayouts().filter((x) => x.key !== g.key), true); renderMine(); renderGallery(); toast(`“${g.name}” volta a usar o layout geral`); };
    });
    const gb = $('#tlGame'); const gname = (st.game || '').trim(); gb.disabled = !gname; gb.textContent = gname ? `Padrão de ${gname.length > 22 ? gname.slice(0, 21) + '…' : gname}` : 'Padrão deste jogo';
    $$('.tl-chip:not(.tl-game)', box).forEach((c) => {
      const l = list.find((x) => x.id === c.dataset.id);
      c.querySelector('[data-a=use]').onclick = () => { const { id, name, ...lay } = l; setLayout(lay); toast(`Layout “${l.name}” aplicado`); };
      c.querySelector('[data-a=def]').onclick = async () => { const { id, name, ...lay } = l; await D().save('thumbs.layout', lay, true); renderMine(); toast(`“${l.name}” vai nas próximas thumbnails automáticas ✓`); };
      c.querySelector('[data-a=del]').onclick = async () => { await D().save('thumbs.layouts', myLayouts().filter((x) => x.id !== l.id), true); renderMine(); };
    });
  }
  $('#tlSave').onclick = async () => {
    const name = ($('#tlName').value.trim() || `${TS.STYLES.find((x) => x.id === st.layout.style)?.name} ${myLayouts().length + 1}`).slice(0, 40);
    const id = slug(name); const list = myLayouts().filter((x) => x.id !== id); list.push({ id, name, ...st.layout });
    await D().save('thumbs.layouts', list.slice(-30), true); $('#tlName').value = ''; renderMine(); toast(`Layout “${name}” salvo ✓`);
  };
  const gameLayouts = () => CFG()?.thumbs?.gameLayouts || [];
  const gameLayoutFor = (g) => TS.gameLayoutOf(gameLayouts(), g);
  $('#tlGame').onclick = async () => {
    const g = (st.game || '').trim(); if (!g) { toast('Preencha o jogo da thumbnail primeiro.', true); return; }
    const k = TS.gameKey(g); const list = gameLayouts().filter((x) => x.key !== k); list.push({ name: g, layout: st.layout });
    await D().save('thumbs.gameLayouts', list, true); renderMine(); renderGallery(); toast(`Padrão de “${g}” salvo ✓ — vale para as automáticas e para “Nova neste jogo”`);
  };
  $('#tlDefault').onclick = async () => { await D().save('thumbs.layout', st.layout, true); renderMine(); toast('Este layout vai nas próximas thumbnails automáticas ✓'); };

  /* ---------- galeria ---------- */
  const fmtDate = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const fmtDay = (t) => new Date(t).toLocaleDateString('pt-BR');

  /* ---------- galeria: pastas por jogo, procura e ordenação ---------- */
  const norm = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const folderKey = (game) => norm(game) || '~';
  const UI = (() => { try { return JSON.parse(localStorage.getItem('lyzard.thumbsUI') || '{}'); } catch { return {}; } })();
  let sub = UI.sub || null; // subpasta de versões (grupo) aberta dentro da pasta do jogo
  let view = UI.view === 'todas' ? 'todas' : 'pastas', folder = UI.folder || null, sortBy = ['recentes', 'episodio', 'nome'].includes(UI.sort) ? UI.sort : 'recentes';
  const saveUI = () => { try { localStorage.setItem('lyzard.thumbsUI', JSON.stringify({ view, folder, sub, sort: sortBy })); } catch { /* sem armazenamento */ } };
  const epNum = (p) => (p.ep === '' || p.ep == null ? -1 : Number(p.ep));
  const epText = (p) => (p.ep !== '' && p.ep != null ? `${p.epLabel || 'EP.'} ${p.ep}` : '');
  function folders() {
    const m = new Map();
    for (const p of projects) { const k = folderKey(p.game); let f = m.get(k); if (!f) m.set(k, (f = { key: k, name: '', items: [], last: 0 })); f.items.push(p); f.last = Math.max(f.last, p.createdAt); }
    const list = [...m.values()];
    list.forEach((f) => {
      // nome da pasta: a grafia mais usada (no empate, a com maiúsculas: "Elden Ring" ganha de "elden ring")
      const cnt = new Map(); f.items.forEach((p) => { const g = (p.game || '').trim(); if (g) cnt.set(g, (cnt.get(g) || 0) + 1); });
      f.name = [...cnt.entries()].sort((a, b) => b[1] - a[1] || (/[A-Z]/.test(b[0]) - /[A-Z]/.test(a[0])))[0]?.[0] || 'Sem jogo';
      f.items = sorted(f.items, true);
    });
    return list.sort((a, b) => (a.key === '~') - (b.key === '~') || (sortBy === 'nome' ? a.name.localeCompare(b.name, 'pt-BR') : b.last - a.last));
  }
  function sorted(list, sameGame = false) {
    const by = { recentes: (a, b) => b.createdAt - a.createdAt, episodio: (a, b) => (sameGame ? 0 : norm(a.game).localeCompare(norm(b.game))) || epNum(b) - epNum(a) || b.createdAt - a.createdAt, nome: (a, b) => norm(a.game).localeCompare(norm(b.game)) || norm(a.title).localeCompare(norm(b.title)) || epNum(b) - epNum(a) };
    return list.slice().sort(by[sortBy]);
  }
  function matches(p, q) {
    const hay = norm([p.game, p.title, p.sub, epText(p), `ep ${p.ep} episodio ${p.ep}`, fmtDay(p.createdAt), p.auto ? 'automatica auto' : 'manual'].join(' '));
    const words = new Set(hay.split(' '));
    return norm(q).split(' ').filter(Boolean).every((t) => (/^\d+$/.test(t) ? words.has(t) : hay.includes(t)));
  }
  // miniaturas: desenhadas uma vez por versão e reaproveitadas (pasta, card, resultado da procura)
  const mini = new Map();
  function miniOf(p) {
    const v = String(p.updatedAt); let m = mini.get(p.id);
    if (!m || m.v !== v) {
      const off = document.createElement('canvas'); off.width = 320; off.height = 180; const k = off.getContext('2d'); k.scale(320 / W, 180 / H);
      m = { v, ready: imagesOf(p).then((I) => { render(k, p, I); return off; }) }; mini.set(p.id, m);
    }
    return m.ready;
  }
  function miniCanvas(p) { const c = document.createElement('canvas'); c.width = 320; c.height = 180; miniOf(p).then((off) => c.getContext('2d').drawImage(off, 0, 0)); return c; }
  // destaca na miniatura o que foi procurado (comparando sem acento e sem maiúscula)
  const fold = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function hl(text, q) {
    const raw = String(text ?? '').normalize('NFC'); const f = fold(raw); const ws = norm(q).split(' ').filter((w) => w.length > 1 && !/^\d+$/.test(w));
    if (!ws.length || f.length !== raw.length) return esc(raw);
    const marks = []; for (const w of ws) { let j = f.indexOf(w); while (j >= 0) { marks.push([j, j + w.length]); j = f.indexOf(w, j + 1); } }
    marks.sort((a, b) => a[0] - b[0]); let out = '', i = 0;
    for (const [a, b] of marks) { if (a < i) continue; out += esc(raw.slice(i, a)) + '<mark>' + esc(raw.slice(a, b)) + '</mark>'; i = b; }
    return out + esc(raw.slice(i));
  }

  const styleName = (id) => TS.STYLES.find((x) => x.id === id)?.name || id;
  const groupOf = (p) => (p && p.group ? projects.filter((x) => x.group === p.group).sort((a, b) => String(a.variant || '').localeCompare(String(b.variant || ''))) : []);
  const isVer = (p) => !!(p.group && p.variant && groupOf(p).length >= 2);
  function card(p, { inFolder = false, q = '', inGroup = false } = {}) {
    const c = document.createElement('div'); c.className = 'tg-card'; c.dataset.id = p.id; c.tabIndex = 0;
    const head = inGroup ? `Versão ${p.variant} · ${styleName(TS.fromProject(p).style)}` : inFolder ? [epText(p), p.title].filter(Boolean).join(' · ') || 'Sem título' : [p.game || 'Sem jogo', epText(p)].filter(Boolean).join(' · ');
    const sub = inFolder ? `${p.auto ? (p.origin === 'live' ? 'Automática · fim da live' : 'Automática') : 'Manual'} · ${fmtDate(p.createdAt)}` : `${p.title ? p.title + ' · ' : ''}${fmtDate(p.createdAt)}`;
    c.innerHTML = `<div class="tg-cv"></div><div class="tg-meta"><b title="${esc(head)}">${hl(head, q)}</b><small title="${esc(sub)}">${hl(sub, q)}</small></div>
      <div class="tg-actions"><button class="ghost" data-a="dl" title="Baixar JPG" aria-label="Baixar JPG"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button><button class="ghost" data-a="del" title="Excluir" aria-label="Excluir"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg></button></div>
      ${p.auto && !inGroup ? '<span class="tg-badge">Auto</span>' : ''}${isVer(p) ? `<span class="tg-ver${p.pick ? ' pick' : ''}" title="${p.pick ? 'Versão escolhida' : 'Versão para teste A/B'}">${p.pick ? '★ ' : ''}${esc(p.variant)}</span>` : ''}`;
    c.querySelector('.tg-cv').appendChild(miniCanvas(p));
    c.classList.toggle('on', p.id === currentId);
    c.onclick = (e) => {
      const a = e.target.closest('[data-a]');
      if (a && a.dataset.a === 'dl') { e.stopPropagation(); download('image/jpeg', p); return; }
      if (a && a.dataset.a === 'del') { e.stopPropagation(); remove(p); return; }
      open(p); $('#tgEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    c.onkeydown = (e) => { if (e.key === 'Enter') c.click(); };
    return c;
  }
  function folderCard(f) {
    const c = document.createElement('div'); c.className = 'tg-folder'; c.tabIndex = 0; c.dataset.k = f.key;
    const eps = f.items.map(epNum).filter((n) => n >= 0); const maxEp = eps.length ? Math.max(...eps) : null;
    const lbl = f.items.find((p) => p.ep !== '')?.epLabel || 'EP.';
    c.innerHTML = `<div class="tg-stack"><i></i><i></i><div class="tg-cv"></div><span class="tg-count">${f.items.length}</span></div>
      <div class="tg-meta"><b title="${esc(f.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H10l2 2h7.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>${esc(f.name)}</b>
      <small>${f.items.length} thumbnail${f.items.length > 1 ? 's' : ''}${maxEp != null ? ` · até ${esc(lbl)} ${maxEp}` : ''} · ${fmtDay(f.last)}</small></div>`;
    c.querySelector('.tg-cv').appendChild(miniCanvas(f.items.slice().sort((a, b) => b.createdAt - a.createdAt)[0]));
    c.onclick = () => { folder = f.key; sub = null; saveUI(); renderGallery(); };
    c.onkeydown = (e) => { if (e.key === 'Enter') c.click(); };
    return c;
  }
  function groupCard(g) {
    const c = document.createElement('div'); c.className = 'tg-folder tg-sub'; c.tabIndex = 0;
    const first = g.items.find((x) => x.pick) || g.items[0];
    const head = [epText(first), first.title].filter(Boolean).join(' · ') || 'Sem título';
    const pick = g.items.find((x) => x.pick);
    c.innerHTML = `<div class="tg-stack"><i></i><i></i><div class="tg-cv"></div><span class="tg-count">${g.items.map((x) => esc(x.variant)).join(' · ')}</span></div>
      <div class="tg-meta"><b title="${esc(head)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H10l2 2h7.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>${esc(head)}</b>
      <small>${g.items.length} versões para teste A/B${pick ? ` · ★ ${esc(pick.variant)} escolhida` : ''}</small></div>`;
    c.querySelector('.tg-cv').appendChild(miniCanvas(first));
    c.onclick = () => { sub = g.id; saveUI(); renderGallery(); };
    c.onkeydown = (e) => { if (e.key === 'Enter') c.click(); };
    return c;
  }
  /** Itens de uma pasta com as versões A/B juntas: [{ type: 'p', p } | { type: 'g', id, items }] */
  function withGroups(items) {
    const out = []; const done = new Set();
    for (const p of items) {
      if (p.group) { const g = items.filter((x) => x.group === p.group); if (g.length >= 2) { if (!done.has(p.group)) { done.add(p.group); out.push({ type: 'g', id: p.group, items: g.sort((a, b) => String(a.variant).localeCompare(String(b.variant))) }); } continue; } }
      out.push({ type: 'p', p });
    }
    return out;
  }
  /* ---------- versões A/B no editor ---------- */
  function renderVersions() {
    const cur = projects.find((x) => x.id === currentId); const mem = groupOf(cur); const grouped = mem.length >= 2;
    const chips = $('#tVerChips'); chips.innerHTML = '';
    if (grouped) for (const m of mem) {
      const b = document.createElement('button'); b.className = 'tv-chip' + (m.id === currentId ? ' on' : '') + (m.pick ? ' pick' : '');
      b.innerHTML = `<div class="tg-cv"></div><span><b>${m.pick ? '★ ' : ''}${esc(m.variant)}</b> ${esc(styleName(TS.fromProject(m).style))}</span>`;
      b.querySelector('.tg-cv').appendChild(miniCanvas(m)); b.onclick = () => { if (m.id !== currentId) open(m); }; chips.appendChild(b);
    }
    const room = 3 - (grouped ? mem.length : 1);
    $('#tVerOpts').hidden = room <= 0;
    $('#tVerCount').innerHTML = grouped ? `<option value="1">Criar mais 1 versão (fica ${mem.map((m) => m.variant).join(', ')} e ${'ABC'.split('').find((l) => !mem.some((m) => m.variant === l))})</option>`
      : '<option value="2">Criar 2 versões (fica A, B e C)</option><option value="1">Criar 1 versão (fica A e B)</option>';
    $('#tVerActions').hidden = !grouped;
    if (grouped) $('#tVerPick').textContent = cur.pick ? '★ Escolhida — desmarcar' : '★ Escolher esta como final';
    const pick = mem.find((m) => m.pick);
    $('#tVerLead').textContent = grouped ? `Editando a versão ${cur.variant} de ${mem.length}. ${pick ? `A escolhida é a ${pick.variant}.` : 'Depois do teste no YouTube, marque a que ganhou.'} Clique numa versão para abrir.`
      : 'Até 3 versões da mesma thumbnail para o “Testar e comparar” do YouTube. Elas ficam juntas numa subpasta do jogo.';
  }
  $('#tVerMake').onclick = (e) => busyBtn(e.currentTarget, async () => {
    await saveNow(); if (!currentId) throw new Error('Preencha a thumbnail primeiro (ela é salva ao editar).');
    const r = await api(`/api/thumbs/${currentId}/variants`, { method: 'POST', body: JSON.stringify({ count: Number($('#tVerCount').value), style: $('#tVerStyle').checked, bg: $('#tVerBg').checked, accent: $('#tVerAcc').checked }) });
    await load(false); const base = projects.find((x) => x.id === currentId); if (base) open(base);
    toast(`Versão${r.made.length > 1 ? 'ões' : ''} ${r.made.map((m) => m.variant).join(' e ')} criada${r.made.length > 1 ? 's' : ''} ✓ — ficam juntas na subpasta do jogo`);
  });
  $('#tVerPick').onclick = (e) => busyBtn(e.currentTarget, async () => {
    const cur = projects.find((x) => x.id === currentId); if (!cur) return;
    await api(`/api/thumbs/${currentId}`, { method: 'PUT', body: JSON.stringify({ pick: !cur.pick }) }); await load(false);
    toast(cur.pick ? 'Desmarcada' : `Versão ${cur.variant} marcada como a escolhida ★`);
  });
  $('#tVerSplit').onclick = (e) => busyBtn(e.currentTarget, async () => {
    const cur = projects.find((x) => x.id === currentId); if (!cur) return; const left = groupOf(cur).filter((m) => m.id !== cur.id);
    await api(`/api/thumbs/${currentId}`, { method: 'PUT', body: JSON.stringify({ group: null }) });
    if (left.length === 1) await api(`/api/thumbs/${left[0].id}`, { method: 'PUT', body: JSON.stringify({ group: null }) });
    await load(false); toast('Agora é uma thumbnail separada');
  });

  async function renderGallery() {
    renderVersions();
    const box = $('#tgGrid'), crumb = $('#tgCrumb'); const q = $('#tgSearch').value.trim();
    const fl = folders();
    const lead = session.active ? `Live no ar: ${session.frames.length} foto${session.frames.length === 1 ? '' : 's'} do jogo guardada${session.frames.length === 1 ? '' : 's'} até agora${session.game ? ` (${session.game})` : ''}. A thumbnail sai quando a live acabar.`
      : projects.length ? `${projects.length} thumbnail${projects.length > 1 ? 's' : ''} em ${fl.length} jogo${fl.length > 1 ? 's' : ''}${usage ? ` · ${usage}` : ''}. Clique numa para editar.` : 'Nenhuma ainda. A primeira automática aparece no fim da próxima live — ou crie uma agora.';
    $('#tgLead').textContent = lead;
    $$('#tgView button').forEach((b) => b.classList.toggle('on', b.dataset.v === view)); $('#tgSort').value = sortBy;
    box.innerHTML = ''; crumb.hidden = true; crumb.innerHTML = '';
    box.classList.remove('folders');
    if (!projects.length) return;
    const zipBtn = (label, id) => `<button class="ghost small" id="${id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>${label}</button>`;
    if (q) {
      const list = sorted(projects.filter((p) => matches(p, q)));
      crumb.hidden = false;
      crumb.innerHTML = `<span><b>${list.length}</b> resultado${list.length === 1 ? '' : 's'} para “${esc(q)}”</span><span class="row">${list.length ? zipBtn('Baixar resultados (.zip)', 'tgZipQ') : ''}<button class="ghost small" id="tgClear">Limpar procura</button></span>`;
      $('#tgClear').onclick = () => { $('#tgSearch').value = ''; renderGallery(); $('#tgSearch').focus(); };
      if ($('#tgZipQ')) $('#tgZipQ').onclick = (e) => zipDownload(e.currentTarget, list, `Thumbnails - ${q}`, true);
      if (!list.length) { box.innerHTML = `<div class="tr-empty">Nada encontrado. Procure pelo nome do jogo, uma palavra do título, o episódio (“ep 7”) ou a data (“23/11”).</div>`; return; }
      list.forEach((p) => box.appendChild(card(p, { q })));
      return;
    }
    if (view === 'pastas' && folder) {
      const f = fl.find((x) => x.key === folder);
      if (!f) { folder = null; sub = null; saveUI(); return renderGallery(); }
      const entries = withGroups(f.items);
      const g = sub ? entries.find((e) => e.type === 'g' && e.id === sub) : null;
      crumb.hidden = false;
      if (g) {
        const first = g.items[0];
        crumb.innerHTML = `<span class="tg-path"><button class="ghost small" id="tgUp">‹ ${esc(f.name)}</button><b>${esc([epText(first), first.title].filter(Boolean).join(' · ') || 'Versões')}</b><span class="muted">${g.items.length} versões para teste A/B</span></span>
          <span class="row">${zipBtn('Baixar versões (.zip)', 'tgZipG')}</span>`;
        $('#tgUp').onclick = () => { sub = null; saveUI(); renderGallery(); };
        $('#tgZipG').onclick = (e) => zipDownload(e.currentTarget, g.items, `${f.name} - ${epText(first) || first.title || 'versões'} - versões`, false, true);
        g.items.forEach((p) => box.appendChild(card(p, { inGroup: true })));
        return;
      }
      if (sub) { sub = null; saveUI(); }
      const gl = f.key !== '~' ? gameLayoutFor(f.name) : null;
      crumb.innerHTML = `<span class="tg-path"><button class="ghost small" id="tgUp">‹ Jogos</button><b>${esc(f.name)}</b><span class="muted">${f.items.length} thumbnail${f.items.length > 1 ? 's' : ''}</span>${f.key !== '~' ? `<span class="tg-pill${gl ? ' on' : ''}" title="Padrão deste jogo: vale para as automáticas e “Nova neste jogo”. Troque em Estilo e layout → Padrão deste jogo.">${gl ? `Estilo do jogo: ${esc(styleName(gl.style))}` : 'Estilo: o geral'}</span>` : ''}</span>
        <span class="row"><button class="ghost small" id="tgNewHere">+ Nova neste jogo</button>${zipBtn('Baixar pasta (.zip)', 'tgZipF')}</span>`;
      $('#tgUp').onclick = () => { folder = null; saveUI(); renderGallery(); };
      $('#tgNewHere').onclick = () => newIn(f.key === '~' ? '' : f.name);
      $('#tgZipF').onclick = (e) => zipDownload(e.currentTarget, f.items, f.name, false);
      entries.forEach((e) => box.appendChild(e.type === 'g' ? groupCard(e) : card(e.p, { inFolder: f.key !== '~' })));
      return;
    }
    if (view === 'pastas') {
      box.classList.add('folders'); crumb.hidden = false;
      crumb.innerHTML = `<span class="muted">${fl.length} pasta${fl.length > 1 ? 's' : ''} — uma por jogo (pelo campo “Jogo” de cada thumbnail)</span><span class="row">${zipBtn('Baixar tudo (.zip, com pastas)', 'tgZipAll')}</span>`;
      $('#tgZipAll').onclick = (e) => zipDownload(e.currentTarget, projects, 'Thumbnails', true);
      fl.forEach((f) => box.appendChild(folderCard(f)));
      return;
    }
    crumb.hidden = false;
    crumb.innerHTML = `<span class="muted">Todas as thumbnails</span><span class="row">${zipBtn('Baixar tudo (.zip, com pastas)', 'tgZipAll')}</span>`;
    $('#tgZipAll').onclick = (e) => zipDownload(e.currentTarget, projects, 'Thumbnails', true);
    sorted(projects).forEach((p) => box.appendChild(card(p)));
  }
  function newIn(game) {
    open(null); st.game = game; st.ep = game ? nextEp(game) : '';
    const gl = gameLayoutFor(game); if (gl) st.layout = gl;
    fillForm(); renderLayoutUI(); renderMine(); draw(); previewStyles();
    $('#tgEditor').scrollIntoView({ behavior: 'smooth', block: 'start' }); toast(game ? `Nova thumbnail de ${game}${st.ep !== '' ? ' · ep. ' + st.ep : ''} — salva ao editar` : 'Nova thumbnail — salva ao editar');
  }
  $$('#tgView button').forEach((b) => (b.onclick = () => { view = b.dataset.v; if (view === 'todas') folder = null; saveUI(); renderGallery(); }));
  $('#tgSort').onchange = (e) => { sortBy = e.target.value; saveUI(); renderGallery(); };
  let searchT = 0; $('#tgSearch').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(renderGallery, 120); });
  $('#tgSearch').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; renderGallery(); } });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || !$('#p-thumbs').classList.contains('active')) return;
    const t = e.target; if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
    e.preventDefault(); $('#tgSearch').focus();
  });

  /* ---------- espaço e limpeza ---------- */
  const fmtBytes = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
  let cleanPlan = null;
  const cleanMonths = () => Number($('#tgCleanMonths').value) || 0;
  $('#tgCleanCheck').onclick = (e) => busyBtn(e.currentTarget, async () => {
    // "Nunca" também pode limpar à mão: usa 6 meses para a prévia
    const m = cleanMonths() || 6; cleanPlan = await api(`/api/thumbs/cleanup?months=${m}`);
    const run = $('#tgCleanRun'); run.classList.remove('danger'); run.dataset.armed = '';
    if (!cleanPlan.files) { $('#tgCleanInfo').textContent = 'Nada para limpar agora ✓'; run.hidden = true; return; }
    $('#tgCleanInfo').textContent = `Libera ${fmtBytes(cleanPlan.bytes)}: ${cleanPlan.files} imagem${cleanPlan.files > 1 ? 'ns' : ''}${cleanPlan.projects ? ` (${cleanPlan.projects} thumbnail${cleanPlan.projects > 1 ? 's' : ''} com mais de ${m} meses ficam só com o fundo)` : ''}.`;
    run.hidden = false; run.textContent = 'Limpar agora';
  });
  $('#tgCleanRun').onclick = (e) => {
    const b = e.currentTarget; if (!cleanPlan) return;
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.classList.add('danger'); b.textContent = `Confirmar: apagar ${cleanPlan.files} imagem${cleanPlan.files > 1 ? 'ns' : ''}`; setTimeout(() => { if (b.dataset.armed) { b.dataset.armed = ''; b.classList.remove('danger'); b.textContent = 'Limpar agora'; } }, 6000); return; }
    b.dataset.armed = ''; b.classList.remove('danger');
    busyBtn(b, async () => {
      const r = await api('/api/thumbs/cleanup', { method: 'POST', body: JSON.stringify({ months: cleanMonths() || 6 }) });
      b.hidden = true; cleanPlan = null; $('#tgCleanInfo').textContent = `Pronto: ${r.files} imagem${r.files === 1 ? '' : 'ns'} apagada${r.files === 1 ? '' : 's'}, ${fmtBytes(r.bytes)} liberados ✓`;
      mini.clear(); await load(false);
    });
  };

  /* ---------- .zip (sem compressão: JPG já é comprimido) ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function makeZip(files) {
    const enc = new TextEncoder(); const parts = [], central = []; let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name); const d = f.date || new Date();
      const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
      const crc = crc32(f.data), n = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, n, 4], [22, n, 4], [26, name.length, 2], [28, 0, 2]].forEach(([o, v, z]) => (z === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true)));
      const c = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, n, 4], [24, n, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]].forEach(([o, v, z]) => (z === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true)));
      parts.push(h, name, f.data); central.push(c, name); off += 30 + name.length + n;
    }
    const size = central.reduce((a, x) => a + x.byteLength, 0); const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, e], { type: 'application/zip' });
  }
  const cleanName = (t) => String(t || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, ' ').trim();
  const fileNameOf = (s, ext) => [cleanName(brandName()), cleanName(s.game), s.ep !== '' && s.ep != null ? `EP ${s.ep}` : cleanName(s.title).slice(0, 40)].filter(Boolean).join(' - ') + '.' + ext;
  async function zipDownload(btn, list, name, withFolders, flatVersions = false) {
    const label = btn.innerHTML; btn.disabled = true; const files = []; const used = new Set();
    const dirName = new Map(folders().map((f) => [f.key, cleanName(f.name) || 'Sem jogo']));
    try {
      let i = 0;
      const ordered = flatVersions ? list.slice().sort((x, y) => String(x.variant).localeCompare(String(y.variant))) : sorted(list);
      for (const p of ordered) {
        btn.textContent = `Gerando ${++i}/${list.length}…`;
        const blob = await renderBlob(p, 'image/jpeg');
        const dir = dirName.get(folderKey(p.game)); let base = fileNameOf(dir && folderKey(p.game) !== '~' ? { ...p, game: dir } : p, 'jpg'); if (!p.ep && p.ep !== 0) base = base.replace(/\.jpg$/, '') + ` - ${fmtDay(p.createdAt).replace(/\//g, '-')}.jpg`;
        // versões A/B: subpasta "EP 7 - versões" com o arquivo terminando na letra
        let verDir = '';
        if (isVer(p)) { base = base.replace(/\.jpg$/, ` - ${p.variant}${p.pick ? ' (escolhida)' : ''}.jpg`); if (!flatVersions) verDir = `${cleanName(p.ep !== '' && p.ep != null ? `EP ${p.ep}` : p.title || 'Sem título').slice(0, 40)} - versões/`; }
        let nm = (withFolders ? `${dir || 'Sem jogo'}/` : '') + verDir + base; let k = 2;
        while (used.has(nm.toLowerCase())) nm = nm.replace(/( \(\d+\))?\.jpg$/, ` (${k++}).jpg`);
        used.add(nm.toLowerCase()); files.push({ name: nm, data: new Uint8Array(await blob.arrayBuffer()), date: new Date(p.updatedAt || p.createdAt) });
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(makeZip(files)); a.download = cleanName(name) + '.zip'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 8000); toast(`${files.length} thumbnail${files.length > 1 ? 's' : ''} no .zip ✓`);
    } catch (e) { toast('Não consegui gerar o .zip: ' + e.message, true); }
    btn.disabled = false; btn.innerHTML = label;
  }
  async function remove(p) {
    try {
      await api(`/api/thumbs/${p.id}`, { method: 'DELETE' }); projects = projects.filter((x) => x.id !== p.id);
      if (currentId === p.id) open(projects[0] || null); else renderGallery();
      toast('Thumbnail excluída');
    } catch (e) { toast(e.message, true); }
  }
  async function load(quiet) {
    try {
      const r = await api('/api/thumbs'); const known = new Set(projects.map((p) => p.id));
      const fresh = quiet ? r.projects.filter((p) => p.auto && !known.has(p.id)) : [];
      projects = r.projects; session = r.session || { active: false }; crops = r.crops || {}; usage = r.usage ? (r.usage.bytes > 1e9 ? (r.usage.bytes / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(r.usage.bytes / 1e6)) + ' MB') + ' de imagens' : '';
      if (fresh.length) toast(`Thumbnail automática pronta: ${fresh[0].game || 'sem jogo'}${fresh[0].ep !== '' ? ' ' + fresh[0].ep : ''} ✓`);
      renderGallery();
    } catch { /* servidor indisponível */ }
  }
  $('#tgNew').onclick = () => { open(null); $('#tgEditor').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('#tgAuto').onclick = (e) => busyBtn(e.currentTarget, async () => {
    const p = await api('/api/thumbs/auto', { method: 'POST', body: JSON.stringify({ mode: $('#tgMode').value }) });
    projects.unshift(p); open(p); toast('Thumbnail criada ✓ — ajuste o que quiser ao lado');
  });

  /* ---------- enquadrar o fundo à mão: arrastar, zoom e voltar ao automático ---------- */
  const adjOf = () => ({ x: 0, y: 0, z: 1, ...(st.bgAdj || {}) });
  const paintAdj = () => { const a = st.bgAdj; const on = !!(a && (a.x || a.y || a.z !== 1)); $('#tgAdjReset').hidden = !on; $('#tgAdj').classList.toggle('off', !st.bg); };
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    if (!st.bg || !lastMeta || !lastMeta.frame) return;
    drag = { x: e.clientX, y: e.clientY, a: adjOf(), k: W / cv.getBoundingClientRect().width }; cv.setPointerCapture(e.pointerId); cv.classList.add('dragging');
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || !lastMeta || !lastMeta.frame) return;
    const F = lastMeta.F, p = lastMeta.frame.pan; const cl = (v, a, b) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));
    const x = cl(drag.a.x + ((e.clientX - drag.x) * drag.k) / F.w, Math.max(-1, p.x0), Math.min(1, p.x1));
    const y = cl(drag.a.y + ((e.clientY - drag.y) * drag.k) / F.h, Math.max(-1, p.y0), Math.min(1, p.y1));
    st.bgAdj = { ...drag.a, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 }; draw(); paintAdj();
  });
  const endDrag = () => { if (!drag) return; drag = null; cv.classList.remove('dragging'); changed(); };
  cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('wheel', (e) => {
    if (!st.bg) return; e.preventDefault(); const a = adjOf();
    const min = lastMeta && lastMeta.frame && lastMeta.frame.mode === 'contain' ? 0.5 : 1;
    st.bgAdj = { ...a, z: Math.round(Math.min(3, Math.max(min, a.z * Math.pow(1.0015, -e.deltaY))) * 1000) / 1000 };
    draw(); paintAdj(); clearTimeout(cv._wt); cv._wt = setTimeout(changed, 250);
  }, { passive: false });
  const resetAdj = () => { st.bgAdj = null; paintAdj(); changed(); };
  cv.addEventListener('dblclick', resetAdj); $('#tgAdjReset').onclick = resetAdj;

  /* ---------- automático: fonte de captura ---------- */
  const SRC_ICON = { jogo: '🎮', janela: '🪟', tela: '🖥️', placa: '📺', webcam: '📷', dispositivo: '🔌' };
  async function loadSources() {
    const sel = $('#tgSource'); const cur = CFG()?.thumbs?.source || ''; const info = $('#tgSrcInfo');
    let r = null; try { r = await api('/api/thumbs/sources'); } catch { /* OBS desconectado */ }
    const list = (r && r.sources) || [];
    const names = [...new Set([...(cur ? [cur] : []), ...list.map((x) => x.name)])];
    const byName = Object.fromEntries(list.map((x) => [x.name, x]));
    sel.innerHTML = `<option value="">Automática — ${r && r.auto ? 'agora: ' + esc(r.auto) : 'acha o jogo no PC ou a placa de captura'}</option>` +
      names.map((n) => { const x = byName[n]; return `<option value="${esc(n)}">${esc(n)}${x ? ' · ' + esc(x.label) + (x.inProgram ? ' · no ar' : '') : ' · não encontrada'}</option>`; }).join('');
    sel.value = cur;
    $('#tgNetHint').textContent = r ? '' : 'Conecte o OBS para ver as fontes. A arte da internet usa o app da Twitch (IGDB) ou a loja da Steam.';
    if (!r) { info.innerHTML = ''; return; }
    const using = r.using ? byName[r.using] : null;
    const head = using
      ? `<div class="tg-src-now ok"><b>Fotos agora de:</b> ${SRC_ICON[using.type] || ''} ${esc(using.name)} <span>${esc(using.label)}${using.inProgram ? ` · no ar, ${using.coverage}% da tela` : ''}${using.device ? ' · ' + esc(using.device) : ''}</span></div>`
      : `<div class="tg-src-now warn"><b>Nenhuma fonte do jogo com imagem agora.</b> <span>${cur ? `A fonte escolhida (“${esc(cur)}”) está sem imagem ou fora do ar. ` : ''}Deixe a cena do jogo no ar no OBS. Webcams nunca são usadas.</span></div>`;
    const rows = list.map((x) => `<li class="${x.name === r.using ? 'on' : ''}"><span class="ic">${SRC_ICON[x.type] || '•'}</span><b>${esc(x.name)}</b><span class="k">${esc(x.label)}${x.device ? ' · ' + esc(x.device) : ''}</span><span class="why">${esc((x.why || []).join(' · ') || (x.inProgram ? 'no ar' : 'fora do ar'))}</span></li>`).join('');
    info.innerHTML = head + (list.length ? `<details><summary>Como o painel decidiu (${list.length} fonte${list.length > 1 ? 's' : ''} de captura)</summary><ul>${rows}</ul><button class="ghost small" id="tgSrcAgain">Detectar de novo</button></details>` : '');
    const again = $('#tgSrcAgain'); if (again) again.onclick = (e) => { e.preventDefault(); const d = info.querySelector('details'); loadSources().then(() => { const d2 = info.querySelector('details'); if (d && d.open && d2) d2.open = true; }); };
  }
  $('#tgSource').onchange = async (e) => { await D().save('thumbs.source', e.target.value, true); loadSources(); };

  /* ---------- exportação ---------- */
  async function renderBlob(s, type) {
    const off = document.createElement('canvas'); off.width = W; off.height = H; render(off.getContext('2d'), s, await imagesOf(s));
    // JPG abaixo de 2 MB (limite do YouTube): baixa a qualidade se precisar
    for (const qual of type === 'image/png' ? [1] : [0.92, 0.85, 0.75, 0.65]) {
      const blob = await new Promise((res) => off.toBlob(res, type, qual));
      if (type === 'image/png' || blob.size < 2 * 1024 * 1024 || qual === 0.65) return blob;
    }
  }
  async function download(type, p = null) {
    const s = p || st; const blob = await renderBlob(s, type);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileNameOf(s, type === 'image/png' ? 'png' : 'jpg'); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  $('#thumbPng').onclick = () => download('image/png');
  $('#thumbJpg').onclick = () => download('image/jpeg');

  /* ---------- tema, carregamento ---------- */
  function loadMark() {
    const b = CFG() && CFG().brand;
    const src = b && b.logo ? `/brand/${encodeURIComponent(b.logo)}?v=${b.logoVersion}` : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(Lyzard.markSVGStatic(theme(), { size: 88 }));
    return loadImg(src).then((i) => (markImg = i)).catch(() => {});
  }
  let lastThemeKey = '';
  async function restyle() {
    const t = theme(); const key = JSON.stringify([t, CFG()?.brand]); if (key === lastThemeKey) return; lastThemeKey = key;
    const b = sw.querySelector('[data-k=tema]'); if (b) b.style.setProperty('--c', t.primary);
    await Promise.all([loadMark(), document.fonts.load(`700 64px '${t.fontDisplay}'`), document.fonts.load(`600 34px '${t.fontBody}'`)]).catch(() => {});
    draw(); previewStyles(); mini.clear(); renderGallery(); renderCands();
  }
  document.addEventListener('lyzard:settings', restyle);
  const visible = () => $('#p-thumbs').classList.contains('active');
  let started = false;
  async function start() {
    if (started) return; started = true;
    await Promise.all([loadMark(), loadImg('/Branding/Textures/scales-dark.svg').then((i) => (texImg = i)).catch(() => {}),
      document.fonts.load(`700 64px '${theme().fontDisplay}'`).catch(() => {}), document.fonts.load(`600 34px '${theme().fontBody}'`).catch(() => {})]);
    lastThemeKey = JSON.stringify([theme(), CFG()?.brand]);
    await load(false); open(projects[0] || null); loadSources();
    // fica de olho: avisa quando uma automática fica pronta (fim da live) e atualiza a contagem de fotos
    setInterval(() => load(true), visible() ? 15000 : 30000);
  }
  document.addEventListener('lyzard:ready', start);
  new MutationObserver(() => { if (visible()) { if (started) { load(false); loadSources(); } } }).observe($('#p-thumbs'), { attributes: true, attributeFilter: ['class'] });
  window.LyzardThumbs = { draw, render, imagesOf, get state() { return st; }, open, load };
})();
