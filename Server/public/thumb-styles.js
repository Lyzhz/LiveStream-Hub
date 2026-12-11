/* Estilos e opções de layout das thumbnails — usado pelo painel (navegador) e pelo servidor (Node). */
(function (root) {
  'use strict';
  const FONTS = ['Chakra Petch', 'Barlow SC', 'Orbitron', 'Rajdhani', 'Inter', 'Pixelify Sans', 'Fredoka'];
  /** Layout padrão (vale para projetos antigos e para o que não foi escolhido) */
  const DEFAULT = {
    style: 'classico',
    textX: 'left', textY: 'middle',   // posição do bloco de texto
    logo: 'bl', logoMode: 'completo', // canto do logo (tl tr bl br none) · completo = símbolo + nome, simbolo = só o símbolo
    badge: true, showGame: true,      // selo do episódio e nome do jogo
    texture: 'tema', stripe: true,    // textura (tema, scales, hex, dots, lines, none) e faixa de cor na borda
    font: 'tema', textColor: '', upper: true, scale: 1,
    accent: 'tema',                   // tema, nome de cor pronta ou #hex
    dim: 0.55, blur: 0, sat: 1, vignette: 0.25,
    facePos: 'auto',                  // auto (lado oposto ao texto), left, right
    fit: 'auto',                      // enquadramento do fundo: auto (corta com foco ou mostra inteira se cortaria demais), cover (preenche), contain (inteira)
  };
  const STYLES = [
    { id: 'classico', name: 'Clássico', desc: 'Texto ao lado, faixa de cor e textura na borda', preset: { textX: 'left', textY: 'middle', logo: 'bl', stripe: true, texture: 'tema', dim: 0.55, blur: 0, sat: 1, vignette: 0.25, scale: 1, upper: true } },
    { id: 'faixa', name: 'Faixa', desc: 'Título numa faixa inclinada de cor', preset: { textX: 'left', textY: 'bottom', logo: 'tr', stripe: false, texture: 'none', dim: 0.3, blur: 0, sat: 1.05, vignette: 0.3, scale: 1, upper: true } },
    { id: 'impacto', name: 'Impacto', desc: 'Letras enormes com contorno, estilo YouTube', preset: { textX: 'center', textY: 'bottom', logo: 'tl', stripe: false, texture: 'none', dim: 0.12, blur: 0, sat: 1.25, vignette: 0.5, scale: 1.1, upper: true } },
    { id: 'cinema', name: 'Cinema', desc: 'Barras pretas e título elegante', preset: { textX: 'center', textY: 'bottom', logo: 'tr', stripe: false, texture: 'none', dim: 0.2, blur: 0, sat: 0.95, vignette: 0.35, scale: 0.9, upper: true } },
    { id: 'dividido', name: 'Dividido', desc: 'Painel de cor de um lado, imagem do outro', preset: { textX: 'left', textY: 'middle', logo: 'bl', stripe: false, texture: 'tema', dim: 0, blur: 0, sat: 1, vignette: 0, scale: 0.95, upper: true } },
    { id: 'moldura', name: 'Moldura', desc: 'Borda com cantos e título numa caixa', preset: { textX: 'left', textY: 'bottom', logo: 'tr', stripe: false, texture: 'none', dim: 0.2, blur: 0, sat: 1, vignette: 0.25, scale: 0.9, upper: true } },
    { id: 'neon', name: 'Neon', desc: 'Contorno aceso sobre fundo escuro', preset: { textX: 'center', textY: 'middle', logo: 'br', stripe: false, texture: 'none', dim: 0.55, blur: 3, sat: 0.6, vignette: 0.55, scale: 1, upper: true } },
    { id: 'minimal', name: 'Minimal', desc: 'Só o texto, sem enfeites', preset: { textX: 'left', textY: 'bottom', logo: 'br', stripe: false, texture: 'none', dim: 0.3, blur: 0, sat: 1, vignette: 0.2, scale: 0.85, upper: false } },
  ];
  const ACCENTS = { tema: '', jade: '#34E39B', gold: '#F2C14E', sky: '#6FD3E4', coral: '#FF6B5B', violet: '#B58CFF', white: '#EEF7F2' };
  const ENUMS = {
    style: STYLES.map((s) => s.id), textX: ['left', 'center', 'right'], textY: ['top', 'middle', 'bottom'],
    logo: ['tl', 'tr', 'bl', 'br', 'none'], logoMode: ['completo', 'simbolo'],
    texture: ['tema', 'scales', 'hex', 'dots', 'lines', 'none'], font: ['tema', ...FONTS], facePos: ['auto', 'left', 'right'], fit: ['auto', 'cover', 'contain'],
  };
  const RANGES = { scale: [0.6, 1.5], dim: [0, 1], blur: [0, 20], sat: [0, 2], vignette: [0, 1] };
  const HEX = /^#[0-9a-f]{6}$/i;

  /** Valida um layout vindo de fora: o que não for válido volta ao padrão */
  function clean(l, base = DEFAULT) {
    const out = { ...DEFAULT, ...base };
    if (!l || typeof l !== 'object') return out;
    for (const [k, list] of Object.entries(ENUMS)) if (list.includes(l[k])) out[k] = l[k];
    for (const [k, [a, b]] of Object.entries(RANGES)) if (l[k] !== undefined && Number.isFinite(Number(l[k]))) out[k] = Math.min(b, Math.max(a, Number(l[k])));
    for (const k of ['badge', 'showGame', 'stripe', 'upper']) if (typeof l[k] === 'boolean') out[k] = l[k];
    if (l.textColor === '' || HEX.test(l.textColor || '')) out.textColor = l.textColor;
    if (l.accent in ACCENTS || HEX.test(l.accent || '')) out.accent = l.accent;
    return out;
  }
  /** Projetos antigos (antes dos estilos) guardavam lado, escurecimento e destaque soltos */
  function fromProject(p) {
    if (p && p.layout) return clean(p.layout);
    return clean({ textX: p && p.side === 'right' ? 'right' : 'left', dim: p && p.dim != null ? p.dim : DEFAULT.dim, accent: (p && p.accent) || 'tema' });
  }
  /** Chave da pasta do jogo: sem acento, sem maiúscula e sem pontuação ("Elden Ring" = "elden ring") */
  const gameKey = (g) => String(g == null ? '' : g).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  /** Layout padrão de um jogo (lista thumbs.gameLayouts) ou null */
  const gameLayoutOf = (list, game) => { const k = gameKey(game); if (!k) return null; const g = (list || []).find((x) => x && x.key === k); return g ? clean(g.layout) : null; };
  const api = { FONTS, DEFAULT, STYLES, ACCENTS, ENUMS, RANGES, clean, fromProject, gameKey, gameLayoutOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LyzardThumbStyles = api;
})(this);
