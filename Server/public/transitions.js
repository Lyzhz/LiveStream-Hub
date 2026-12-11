/* Página "Transições": biblioteca de transições para o OBS (stinger em WebM com transparência).
   Três escolhas independentes:
   - ANIMAÇÃO (como se move): a ordem em que as peças entram e saem, o movimento de cada peça, ou a TV antiga;
   - ESTILO (do que é feita): escamas do tema, formas sólidas, pixels, colmeia neon ou cristais;
   - PERSONALIZAÇÃO: cores (do tema ou próprias), ícone no meio e texto.
   A prévia e o vídeo gravado usam exatamente o mesmo desenho. */
(() => {
  'use strict';
  const L = window.Lyzard;
  const D = () => window.LyzardDash;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------------- Linha do tempo ----------------
     0,04–0,56 s: peças entram · 0,56–0,64 s: tela toda coberta (o OBS troca de cena aos 580 ms) · 0,64–1,15 s: saem */
  const W = 1920, H = 1080, A = W / H;
  const TOTAL = 1.15, CUT = 0.58, DUR = 0.16, SDUR = 0.003, IN0 = 0.04, OUT0 = 0.64;
  // Duração escolhida: o desenho usa sempre a linha do tempo acima, esticada ou encolhida no tempo real
  const durOf = (T) => Math.min(3, Math.max(0.6, Number(T && T.duration) || TOTAL));
  const cutMsOf = (T) => Math.round(CUT * durOf(T) / TOTAL * 1000);

  /* ---------------- Estilos (do que a transição é feita) ---------------- */
  const STYLES = [
    { id: 'escamas', name: 'Escamas', desc: 'Textura do tema' },
    { id: 'solido', name: 'Sólido', desc: 'Formas lisas de cor' },
    { id: 'pixels', name: 'Pixels', desc: 'Blocos estilo retrô' },
    { id: 'neon', name: 'Neon', desc: 'Colmeia com contorno aceso' },
    { id: 'cristal', name: 'Cristal', desc: 'Losangos facetados' },
    { id: 'bolhas', name: 'Bolhas', desc: 'Esferas brilhantes' },
    { id: 'tijolos', name: 'Tijolos', desc: 'Parede de blocos' },
    { id: 'triangulos', name: 'Low poly', desc: 'Triângulos facetados' },
    { id: 'tinta', name: 'Tinta', desc: 'Mancha com borda orgânica' },
    { id: 'papel', name: 'Papel', desc: 'Recortes em camadas com sombra' },
  ];
  // Estilos feitos por máscara (formas contínuas) em vez de peças: borda, granulado e sombra de cada um
  const MASK_STYLES = {
    solido: { amp: 0, grain: 0, shadow: false, rim: 'accent' },
    tinta: { amp: 0.07, freq: [5, 26], grain: 0.16, shadow: false, rim: 'ink' },
    papel: { amp: 0.018, freq: [9, 34], grain: 0.1, shadow: true, rim: null },
  };
  const isMask = (st) => !!MASK_STYLES[st];
  // Grade de peças de cada estilo: espaçamento (dx, dy), fileiras deslocadas, tamanho desenhado (cw×ch) e caixa do desenho (bw×bh)
  const GEOM = {
    escamas: { dx: 100, dy: 74, offset: true, cw: 128, ch: 154, bw: 100, bh: 120 },
    pixels: { dx: 64, dy: 64, offset: false, cw: 67, ch: 67, bw: 100, bh: 100 },
    neon: { dx: 100, dy: 86.6, offset: true, cw: 105, ch: 121, bw: 100, bh: 115.5 },
    cristal: { dx: 100, dy: 50, offset: true, cw: 110, ch: 110, bw: 100, bh: 100 },
    bolhas: { dx: 90, dy: 78, offset: true, cw: 118, ch: 118, bw: 100, bh: 100 },
    tijolos: { dx: 160, dy: 80, offset: true, cw: 163, ch: 83, bw: 100, bh: 50 },
    triangulos: { dx: 60, dy: 103.92, offset: false, cw: 127, ch: 111, bw: 100, bh: 86.6, tri: true },
  };
  const MASK = { mw: 400, mh: 225 }; // estilos de máscara: 400×225 ampliada com suavização

  const hash = (a, b = 0) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };
  function cellOf(cx, cy) {
    const u = cx / W, v = cy / H;
    return { cx, cy, u, v, px: (u - 0.5) * A, py: v - 0.5, row: Math.floor(cy / 74), col: Math.floor(cx / 100), rnd: hash(cx * 0.013, cy * 0.017), tone: hash(cx * 0.031, cy * 0.007) };
  }
  // Ruído suave (borda orgânica dos estilos Tinta e Papel)
  function vnoise(u, v, f, seed) {
    const x = u * f * A, y = v * f; const i = Math.floor(x), j = Math.floor(y); const fx = x - i, fy = y - j;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const h = (a, b) => hash(a + seed * 17.1, b + seed * 5.3);
    return (h(i, j) * (1 - sx) + h(i + 1, j) * sx) * (1 - sy) + (h(i, j + 1) * (1 - sx) + h(i + 1, j + 1) * sx) * sy;
  }
  const CELLS = {};
  for (const [id, g] of Object.entries(GEOM)) {
    const list = [];
    for (let r = -1, row = 0; r * g.dy < H + g.ch; r++, row++) for (let c = g.tri ? -2 : -1; c * g.dx < W + g.cw; c++) {
      let cx, cy;
      if (g.tri) { cx = c * g.dx + g.dx; cy = r * g.dy + g.dy / 2; } // triângulos alternados: em pé / de cabeça para baixo
      else { cx = c * g.dx + (g.offset && row % 2 ? g.dx / 2 : 0) + (id === 'escamas' ? g.cw / 2 : 0); cy = r * g.dy + (id === 'escamas' ? g.ch / 2 : 0); }
      const cell = cellOf(cx, cy); cell.row = row; cell.col = c + 2; if (g.tri) cell.flip = ((c + r) % 2 + 2) % 2 === 1; list.push(cell);
    }
    CELLS[id] = list;
  }
  CELLS.solido = [];
  for (let j = 0; j < MASK.mh; j++) for (let i = 0; i < MASK.mw; i++) CELLS.solido.push(cellOf((i + 0.5) * W / MASK.mw, (j + 0.5) * H / MASK.mh));

  /* ---------------- Campos (ordem de entrada) ---------------- */
  const dist = (t, cx, cy) => Math.hypot(t.px - (cx - 0.5) * A, t.py - (cy - 0.5));
  const manh = (t, cx, cy) => Math.abs(t.px - (cx - 0.5) * A) + Math.abs(t.py - (cy - 0.5));
  const rect = (t) => Math.max(Math.abs(t.px) / (A / 2), Math.abs(t.py) / 0.5);
  const crossD = (t) => Math.min(Math.abs(t.px) / (A / 2), Math.abs(t.py) / 0.5);
  const hexd = (t, cx = 0.5, cy = 0.5) => { const x = t.px - (cx - 0.5) * A, y = t.py - (cy - 0.5); return Math.max(Math.abs(y), Math.abs(x * 0.866 + y * 0.5), Math.abs(x * 0.866 - y * 0.5)); };
  const turn = (t, cx = 0.5, cy = 0.5) => { const a = Math.atan2(t.px - (cx - 0.5) * A, -(t.py - (cy - 0.5))); return ((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2); }; // 0 em cima, sentido horário
  const frac = (x) => x - Math.floor(x);
  const band = (x, n) => Math.min(n - 1, Math.max(0, Math.floor(x * n)));

  /* ---------------- Biblioteca de animações ----------------
     style (movimento de cada peça): pop (cresce girando), grow (cresce), flip (vira como carta), spin (gira forte), drop (cai), fly (voa)
     out: same (continua no mesmo sentido), rev (volta), rand (some aleatório) · layers: 3 = três cores em sequência */
  const FAMILIES = [
    { id: 'varredura', name: 'Varredura', desc: 'As escamas atravessam a tela num sentido só.', items: [
      ['dir', 'Para a direita', (t) => t.u, 'pop'], ['esq', 'Para a esquerda', (t) => -t.u, 'pop'],
      ['cima', 'Para cima', (t) => -t.v, 'pop'], ['baixo', 'Para baixo', (t) => t.v, 'pop']] },
    { id: 'diagonal', name: 'Diagonal', desc: 'Varredura saindo de um canto.', items: [
      ['se', 'Do canto superior esquerdo', (t) => t.px + t.py, 'grow'], ['so', 'Do canto superior direito', (t) => -t.px + t.py, 'grow'],
      ['ne', 'Do canto inferior esquerdo', (t) => t.px - t.py, 'grow'], ['no', 'Do canto inferior direito', (t) => -t.px - t.py, 'grow']] },
    { id: 'vaievolta', name: 'Vai e volta', desc: 'Entram girando e voltam pelo mesmo caminho.', items: [
      ['h', 'Horizontal', (t) => t.u, 'spin', 'rev'], ['v', 'Vertical', (t) => t.v, 'spin', 'rev'], ['d', 'Diagonal', (t) => t.px + t.py, 'spin', 'rev']] },
    { id: 'portas', name: 'Portas', desc: 'Fecham das bordas para o meio e abrem do meio.', items: [
      ['h', 'Horizontais', (t) => -Math.abs(t.px), 'flip', 'rev'], ['v', 'Verticais', (t) => -Math.abs(t.py), 'flip', 'rev'],
      ['quatro', 'Quatro bordas', (t) => -rect(t), 'flip', 'rev'], ['cruz', 'Em cruz', (t) => -crossD(t), 'flip', 'rev']] },
    { id: 'iris', name: 'Íris', desc: 'Abre do centro para fora e sai pelo centro.', items: [
      ['ret', 'Retangular', (t) => rect(t), 'grow'], ['h', 'Horizontal', (t) => Math.abs(t.px), 'grow'],
      ['v', 'Vertical', (t) => Math.abs(t.py), 'grow'], ['cruz', 'Cruz', (t) => crossD(t), 'grow']] },
    { id: 'circulo', name: 'Círculo', desc: 'Onda redonda de escamas.', items: [
      ['centro', 'Do centro', (t) => dist(t, 0.5, 0.5), 'pop'], ['canto', 'Do canto', (t) => dist(t, 0, 0), 'pop'],
      ['base', 'De baixo', (t) => dist(t, 0.5, 1.1), 'pop'], ['fora', 'De fora para dentro', (t) => -dist(t, 0.5, 0.5), 'pop', 'rev']] },
    { id: 'losango', name: 'Losango', desc: 'Forma de diamante crescendo.', items: [
      ['centro', 'Do centro', (t) => manh(t, 0.5, 0.5), 'spin'], ['fora', 'De fora para dentro', (t) => -manh(t, 0.5, 0.5), 'spin', 'rev'],
      ['duplo', 'Dois losangos', (t) => Math.min(manh(t, 0.27, 0.5), manh(t, 0.73, 0.5)), 'spin']] },
    { id: 'colmeia', name: 'Colmeia', desc: 'Hexágono que cresce como favo.', items: [
      ['centro', 'Do centro', (t) => hexd(t), 'grow'], ['fora', 'De fora para dentro', (t) => -hexd(t), 'grow', 'rev'],
      ['tripla', 'Três colmeias', (t) => Math.min(hexd(t, 0.22, 0.3), hexd(t, 0.78, 0.3), hexd(t, 0.5, 0.8)), 'grow']] },
    { id: 'estrela', name: 'Estrela', desc: 'Pontas abrindo a partir do centro.', items: [
      ['5', 'Cinco pontas', (t) => { const a = turn(t) * Math.PI * 2; return dist(t, 0.5, 0.5) / (1 + 0.38 * Math.cos(5 * a)); }, 'pop'],
      ['8', 'Oito pontas', (t) => { const a = turn(t) * Math.PI * 2; return dist(t, 0.5, 0.5) / (1 + 0.3 * Math.cos(8 * a)); }, 'pop'],
      ['giro', 'Estrela girando', (t) => { const r = dist(t, 0.5, 0.5); const a = turn(t) * Math.PI * 2 + r * 4; return r / (1 + 0.38 * Math.cos(5 * a)); }, 'spin']] },
    { id: 'seta', name: 'Seta', desc: 'Ponta de flecha que voa na direção escolhida.', items: [
      ['dir', 'Para a direita', (t) => t.px + Math.abs(t.py) * 1.3, 'fly', 'same', 1, [1, 0]], ['esq', 'Para a esquerda', (t) => -t.px + Math.abs(t.py) * 1.3, 'fly', 'same', 1, [-1, 0]],
      ['cima', 'Para cima', (t) => -t.py + Math.abs(t.px) * 0.6, 'fly', 'same', 1, [0, -1]], ['baixo', 'Para baixo', (t) => t.py + Math.abs(t.px) * 0.6, 'fly', 'same', 1, [0, 1]]] },
    { id: 'persianas', name: 'Persianas', desc: 'Faixas que fecham uma depois da outra.', items: [
      ['v', 'Verticais', (t) => band(t.u, 5) * 0.14 + t.v, 'flip'], ['h', 'Horizontais', (t) => band(t.v, 6) * 0.14 + t.u * 0.6, 'flip'],
      ['alt', 'Alternadas', (t) => { const b = band(t.u, 6); return b * 0.05 + (b % 2 ? 1 - t.v : t.v); }, 'flip']] },
    { id: 'escada', name: 'Escada', desc: 'Colunas em degraus.', items: [
      ['sobe', 'Subindo', (t) => band(t.u, 6) * 0.12 + (1 - t.v), 'fly', 'same', 1, [0, -1]], ['desce', 'Descendo', (t) => band(t.u, 6) * 0.12 + t.v, 'fly', 'same', 1, [0, 1]],
      ['centro', 'Do centro para fora', (t) => Math.abs(band(t.u, 6) - 2.5) * 0.14 + (1 - t.v), 'fly', 'same', 1, [0, -1]],
      ['fora', 'De fora para o centro', (t) => (2.5 - Math.abs(band(t.u, 6) - 2.5)) * 0.14 + (1 - t.v), 'fly', 'same', 1, [0, -1]]] },
    { id: 'grade', name: 'Blocos', desc: 'A tela dividida em blocos que fecham em sequência.', items: [
      ['3', 'Blocos 3×3 aleatórios', (t) => hash(band(t.u, 3) + 1, band(t.v, 3) + 7) + t.rnd * 0.12, 'grow', 'rand'],
      ['5', 'Blocos 5×5 aleatórios', (t) => hash(band(t.u, 5) + 3, band(t.v, 5) + 11) + t.rnd * 0.1, 'grow', 'rand'],
      ['onda', 'Onda diagonal', (t) => band(t.u, 6) + band(t.v, 4), 'pop'],
      ['centro', 'Do bloco central', (t) => Math.abs(band(t.u, 5) - 2) + Math.abs(band(t.v, 3) - 1), 'pop']] },
    { id: 'xadrez', name: 'Xadrez', desc: 'Casas alternadas: primeiro uma cor de casa, depois a outra.', items: [
      ['blocos', 'Tabuleiro', (t) => ((band(t.u, 8) + band(t.v, 4.5)) % 2) + t.u * 0.6, 'flip'],
      ['escamas', 'Escama sim, escama não', (t) => ((t.row + t.col) % 2) + t.u * 0.5, 'flip'],
      ['diagonal', 'Tabuleiro diagonal', (t) => ((band(t.u, 8) + band(t.v, 4.5)) % 2) + (t.px + t.py) * 0.35, 'pop']] },
    { id: 'radar', name: 'Radar', desc: 'Ponteiro girando em volta de um ponto.', items: [
      ['horario', 'Horário', (t) => turn(t), 'pop'], ['anti', 'Anti-horário', (t) => -turn(t), 'pop'],
      ['canto', 'A partir do canto', (t) => Math.atan2(1 - t.v, t.u * A), 'pop'], ['leque', 'Leque duplo', (t) => Math.abs(turn(t) - 0.5), 'pop', 'rev']] },
    { id: 'espiral', name: 'Espiral', desc: 'Gira e cresce ao mesmo tempo.', items: [
      ['simples', 'Simples', (t) => turn(t) * 0.55 + dist(t, 0.5, 0.5) * 0.9, 'spin'],
      ['dupla', 'Dupla', (t) => frac(turn(t) * 2) * 0.5 + dist(t, 0.5, 0.5) * 0.9, 'spin'],
      ['dentro', 'Para dentro', (t) => -(turn(t) * 0.55 + dist(t, 0.5, 0.5) * 0.9), 'spin', 'rev']] },
    { id: 'onda', name: 'Onda', desc: 'Frente ondulada, como uma cauda balançando.', items: [
      ['h', 'Horizontal', (t) => t.u + 0.07 * Math.sin(t.v * Math.PI * 4), 'pop'],
      ['v', 'Vertical', (t) => t.v + 0.09 * Math.sin(t.u * Math.PI * 4), 'pop'],
      ['dupla', 'Do meio para os lados', (t) => Math.abs(t.u - 0.5) + 0.06 * Math.sin(t.v * Math.PI * 6), 'pop']] },
    { id: 'turbilhao', name: 'Turbilhão', desc: 'Fileiras correndo em sentidos opostos.', items: [
      ['linhas', 'Fileiras', (t) => (t.row % 2 ? t.u : 1 - t.u), 'fly', 'same', 1, (t) => [t.row % 2 ? 1 : -1, 0]],
      ['faixas', 'Faixas largas', (t) => (Math.floor(t.row / 3) % 2 ? t.u : 1 - t.u), 'fly', 'same', 1, (t) => [Math.floor(t.row / 3) % 2 ? 1 : -1, 0]],
      ['colunas', 'Colunas', (t) => (band(t.u, 8) % 2 ? t.v : 1 - t.v), 'fly', 'same', 1, (t) => [0, band(t.u, 8) % 2 ? 1 : -1]]] },
    { id: 'chuva', name: 'Chuva de escamas', desc: 'Cada escama no seu tempo.', items: [
      ['cair', 'Caindo', (t) => t.rnd, 'drop', 'rand'], ['cintilar', 'Cintilando', (t) => t.rnd, 'flip', 'rand'],
      ['redemoinho', 'Redemoinho', (t) => t.rnd, 'spin', 'rand'], ['diagonal', 'Chuva diagonal', (t) => t.rnd * 0.5 + (t.px + t.py) * 0.3, 'drop', 'same']] },
    { id: 'camadas', name: 'Três camadas', desc: 'Três cores do tema passam uma atrás da outra.', items: [
      ['dir', 'Varredura', (t) => t.u, 'pop', 'same', 3], ['circulo', 'Círculo', (t) => dist(t, 0.5, 0.5), 'grow', 'same', 3],
      ['losango', 'Losango', (t) => manh(t, 0.5, 0.5), 'spin', 'same', 3], ['seta', 'Seta', (t) => t.px + Math.abs(t.py) * 1.3, 'fly', 'same', 3, [1, 0]]] },
    { id: 'glitch', name: 'Glitch', desc: 'Faixas que pulam fora de ordem, estilo sinal digital.', items: [
      ['h', 'Faixas horizontais', (t) => hash(Math.floor(t.row / 2) + 5) * 0.7 + t.u * 0.3, 'fly', 'rand', 1, (t) => [hash(Math.floor(t.row / 2) + 9) > 0.5 ? 1 : -1, 0]],
      ['v', 'Faixas verticais', (t) => hash(band(t.u, 10) + 2) * 0.7 + t.v * 0.3, 'fly', 'rand', 1, (t) => [0, hash(band(t.u, 10) + 4) > 0.5 ? 1 : -1]],
      ['blocos', 'Blocos', (t) => hash(band(t.u, 8) + 13, band(t.v, 5) + 3) * 0.8 + t.rnd * 0.2, 'grow', 'rand']] },
  ];
  const TV = [
    ['classica', 'Liga e desliga', 'A imagem abre a partir de uma linha e some num ponto, como TV de tubo.'],
    ['chiado', 'Chiado', 'Entra pelo chiado de TV fora do ar e desliga em linha.'],
    ['rolagem', 'Imagem rolando', 'A imagem desce rolando, como TV fora de sincronia, e sai pelo mesmo caminho.'],
    ['entrelacado', 'Linhas entrelaçadas', 'Linhas pares e ímpares preenchem a tela em duas passadas.'],
  ];
  const LIBRARY = TV.map(([sub, name, desc]) => ({ id: `tv-${sub}`, family: 'tv', familyName: 'TV antiga', desc, name, special: sub, layers: 1 }));
  for (const f of FAMILIES) for (const [sub, name, field, style, out = 'same', layers = 1, dir = null] of f.items) {
    LIBRARY.push({ id: `${f.id}-${sub}`, family: f.id, familyName: f.name, desc: f.desc, name, field, style, out, layers, dir });
  }
  const FAMILY_LIST = [{ id: 'tv', name: 'TV antiga' }, ...FAMILIES.map((f) => ({ id: f.id, name: f.name }))];
  const byId = (id) => LIBRARY.find((x) => x.id === id) || LIBRARY.find((x) => x.id === 'varredura-dir');

  /* Tempo de entrada/saída de cada peça (por animação e grade) */
  const planCache = new Map();
  // Grade das máscaras: tempos em arrays compactos (são 90 mil pontos) e no máximo 16 animações guardadas
  const maskCache = new Map();
  function maskPlan(variant) {
    if (maskCache.has(variant.id)) return maskCache.get(variant.id);
    const cells = CELLS.solido; const n = cells.length; const vals = new Float32Array(n); let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const x = variant.field(cells[i]); vals[i] = x; if (x < lo) lo = x; if (x > hi) hi = x; }
    const span = hi - lo || 1; const spread = variant.layers > 1 ? 0.22 : 0.3;
    const inD = new Float32Array(n), outD = new Float32Array(n);
    for (let i = 0; i < n; i++) { const f = (vals[i] - lo) / span; const g = variant.out === 'rev' ? 1 - f : variant.out === 'rand' ? cells[i].rnd : f; inD[i] = IN0 + f * spread; outD[i] = OUT0 + g * spread; }
    const p = { inD, outD }; if (maskCache.size >= 16) maskCache.delete(maskCache.keys().next().value); maskCache.set(variant.id, p); return p;
  }
  function plan(variant, gridId) {
    const key = variant.id + '|' + gridId; if (planCache.has(key)) return planCache.get(key);
    const cells = CELLS[gridId]; const solid = gridId === 'solido';
    const vals = cells.map(variant.field); let lo = Infinity, hi = -Infinity;
    for (const x of vals) { if (x < lo) lo = x; if (x > hi) hi = x; }
    const span = hi - lo || 1; const spread = variant.layers > 1 ? 0.22 : 0.3; const jit = solid ? 0 : 0.02;
    const p = cells.map((t, i) => {
      const f = (vals[i] - lo) / span;
      const g = variant.out === 'rev' ? 1 - f : variant.out === 'rand' ? t.rnd : f;
      const dir = typeof variant.dir === 'function' ? variant.dir(t) : variant.dir || [0, 0];
      return { t, inD: IN0 + f * spread + t.rnd * jit, outD: OUT0 + g * spread + t.rnd * jit, dir };
    });
    planCache.set(key, p); return p;
  }

  /* ---------------- Cores ---------------- */
  const hex2rgb = (h) => (/^#[0-9a-f]{6}$/i.test(h || '') ? h : '#000000').replace('#', '').match(/\w\w/g).map((x) => parseInt(x, 16));
  const rgb = (a, al = 1) => `rgba(${a.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(',')},${al})`;
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const WHITE = [255, 255, 255], BLACK = [0, 0, 0];
  const toHex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  /** Cores efetivas: do tema (principal, destaque, fundo escuro, texto e a cor fria) ou as escolhidas na página */
  function colorsFor(theme, T) {
    const pal = L.palette(theme);
    const themeC = { main: theme.primary, accent: theme.accent, dark: pal['obs-0'], text: pal.text };
    const c = T && T.colorMode === 'propria' ? { main: T.main || themeC.main, accent: T.accent || themeC.accent, dark: T.dark || themeC.dark, text: T.text || themeC.text } : themeC;
    const cool = T && T.colorMode === 'propria' ? toHex(mix(hex2rgb(c.main), hex2rgb(c.accent), 0.5)) : theme.cool;
    return { ...c, cool, theme: themeC };
  }

  /* ---------------- Ícones prontos (24×24, desenho em linha) ---------------- */
  const ICONS = {
    controle: 'M6.5 8.5h11a4.5 4.5 0 0 1 4.3 5.8l-.9 3a2.6 2.6 0 0 1-4.5.9L15 16.5H9l-1.4 1.7a2.6 2.6 0 0 1-4.5-.9l-.9-3a4.5 4.5 0 0 1 4.3-5.8zM8 11v3.5M6.25 12.75h3.5M15.5 12h.01M17.5 14h.01',
    coracao: 'M12 20s-7.2-4.4-9.1-8.6C1.5 8.3 3.6 4.8 7 4.8c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.4 0 5.5 3.5 4.1 6.6C19.2 15.6 12 20 12 20z',
    estrela: 'M12 2.8l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17l-5.6 2.9 1.1-6.2L3 9.4l6.2-.9z',
    raio: 'M13.5 2 4.5 13.5h6.5L10 22l9.5-12H13z',
    coroa: 'M3 8.5l4.6 3.8L12 5l4.4 7.3L21 8.5l-1.8 10.3H4.8zM5 21.5h14',
    trofeu: 'M7.5 3.5h9v5.2a4.5 4.5 0 0 1-9 0zM7.5 5.5H4.5a3 3 0 0 0 3 4.5M16.5 5.5h3a3 3 0 0 1-3 4.5M12 13.2v3.8M8 21h8M9.5 17h5v4h-5z',
    fogo: 'M12 21.5c-4.1 0-7-2.9-7-6.6 0-4.2 3.8-6.2 3.8-10.4 2.6 1.4 4.2 4 4.2 6.1 1-.9 1.6-2.1 1.6-3.6 2.4 2 4.4 5 4.4 7.9 0 3.7-2.9 6.6-7 6.6z',
    play: 'M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19zM10 8.2v7.6l6.2-3.8z',
    espada: 'M20.5 3.5l-.8 4.6-8.9 8.9-3.8-3.8 8.9-8.9zM4.8 12.8l6.4 6.4M8 16l-4.6 4.6',
  };
  const ICON_NAMES = { logo: 'Logo do canal', imagem: 'Imagem enviada', nenhum: 'Sem ícone', controle: 'Controle', coracao: 'Coração', estrela: 'Estrela', raio: 'Raio', coroa: 'Coroa', trofeu: 'Troféu', fogo: 'Fogo', play: 'Play', espada: 'Espada' };

  /* ---------------- Peças pré-desenhadas por estilo ---------------- */
  const PAD = 40;
  function escamaPath(kind) {
    if (kind === 'hex') { const p = new Path2D(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; const x = 50 + 62 * Math.cos(a), y = 60 + 62 * Math.sin(a); i ? p.lineTo(x, y) : p.moveTo(x, y); } p.closePath(); return p; }
    if (kind === 'dots') { const p = new Path2D(); p.arc(50, 60, 64, 0, Math.PI * 2); return p; }
    if (kind === 'lines') { const p = new Path2D(); p.moveTo(50, -18); p.lineTo(128, 60); p.lineTo(50, 138); p.lineTo(-28, 60); p.closePath(); return p; }
    if (kind === 'none') { const p = new Path2D(); p.roundRect(-14, -4, 128, 128, 18); return p; }
    return new Path2D('M50 0 C78 0 100 18 100 44 C100 74 74 100 50 120 C26 100 0 74 0 44 C0 18 22 0 50 0 Z');
  }
  const HEXP = (() => { const p = new Path2D(); for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * Math.PI / 3; const x = 50 + 57.7 * Math.cos(a), y = 57.75 + 57.7 * Math.sin(a); i ? p.lineTo(x, y) : p.moveTo(x, y); } p.closePath(); return p; })();
  const DIAMOND = new Path2D('M50 0 L100 50 L50 100 L0 50 Z');
  function sprite(g, paint) {
    const c = document.createElement('canvas'); c.width = (g.bw + PAD * 2) * 2; c.height = (g.bh + PAD * 2) * 2;
    const x = c.getContext('2d'); x.scale(2, 2); x.translate(PAD, PAD); paint(x); return c;
  }
  function makePieces(style, C, theme) {
    const g = GEOM[style]; const main = hex2rgb(C.main), acc = hex2rgb(C.accent), dark = hex2rgb(C.dark), cool = hex2rgb(C.cool);
    if (style === 'escamas') {
      const shape = escamaPath(theme.texture); const moss = mix(main, dark, 0.68);
      const body = (top, bottom, edge) => sprite(g, (x) => { const gr = x.createLinearGradient(0, 0, 0, 120); gr.addColorStop(0, rgb(top)); gr.addColorStop(1, rgb(bottom)); x.fillStyle = gr; x.fill(shape); x.lineWidth = 4; x.strokeStyle = rgb(edge, 0.25); x.stroke(shape); });
      return {
        body: [0.85, 1, 1.15].map((k) => body(moss.map((v) => v * k), dark, main)),
        layers: [cool, acc].map((c) => body(c, mix(c, BLACK, 0.5), mix(c, WHITE, 0.4))),
        glow: sprite(g, (x) => { x.lineWidth = 4; x.strokeStyle = rgb(main); x.shadowColor = rgb(main, 0.8); x.shadowBlur = 8; x.stroke(shape); }),
      };
    }
    if (style === 'pixels') {
      const block = (c) => sprite(g, (x) => {
        x.fillStyle = rgb(c); x.fillRect(0, 0, 100, 100);
        x.fillStyle = rgb(mix(c, WHITE, 0.35)); x.fillRect(0, 0, 100, 12); x.fillRect(0, 0, 12, 100);
        x.fillStyle = rgb(mix(c, BLACK, 0.38)); x.fillRect(0, 88, 100, 12); x.fillRect(88, 0, 12, 100);
        x.strokeStyle = rgb(mix(c, BLACK, 0.6)); x.lineWidth = 3; x.strokeRect(1.5, 1.5, 97, 97);
      });
      return {
        body: [0.82, 1, 1.12].map((k) => block(main.map((v) => v * k))),
        layers: [cool, acc].map(block),
        glow: sprite(g, (x) => { x.strokeStyle = rgb(mix(main, WHITE, 0.7)); x.lineWidth = 8; x.strokeRect(4, 4, 92, 92); }),
      };
    }
    if (style === 'neon') {
      const cell = (edge) => sprite(g, (x) => {
        const gr = x.createLinearGradient(0, 0, 0, 115); gr.addColorStop(0, rgb(mix(dark, edge, 0.16))); gr.addColorStop(1, rgb(dark)); x.fillStyle = gr; x.fill(HEXP);
        x.shadowColor = rgb(edge, 0.9); x.shadowBlur = 14; x.lineWidth = 5; x.strokeStyle = rgb(edge); x.stroke(HEXP);
        x.shadowBlur = 0; x.lineWidth = 1.5; x.strokeStyle = rgb(mix(edge, WHITE, 0.6), 0.9); x.stroke(HEXP);
      });
      return {
        body: [cell(main), cell(main), cell(mix(main, acc, 0.35))],
        layers: [cool, acc].map(cell),
        glow: sprite(g, (x) => { x.shadowColor = rgb(acc); x.shadowBlur = 18; x.lineWidth = 8; x.strokeStyle = rgb(mix(acc, WHITE, 0.3)); x.stroke(HEXP); }),
      };
    }
    if (style === 'bolhas') {
      const ball = (c) => sprite(g, (x) => {
        const gr = x.createRadialGradient(36, 30, 4, 50, 50, 52); gr.addColorStop(0, rgb(mix(c, WHITE, 0.5))); gr.addColorStop(0.45, rgb(c)); gr.addColorStop(1, rgb(mix(c, dark, 0.55)));
        x.beginPath(); x.arc(50, 50, 50, 0, Math.PI * 2); x.fillStyle = gr; x.fill();
        x.lineWidth = 2; x.strokeStyle = rgb(mix(c, BLACK, 0.45), 0.6); x.stroke();
        x.beginPath(); x.ellipse(35, 27, 15, 9, -0.6, 0, Math.PI * 2); x.fillStyle = 'rgba(255,255,255,.55)'; x.fill();
      });
      return {
        body: [0.85, 1, 1.12].map((k) => ball(main.map((v) => v * k))),
        layers: [ball(cool), ball(acc)],
        glow: sprite(g, (x) => { x.beginPath(); x.arc(50, 50, 48, 0, Math.PI * 2); x.lineWidth = 6; x.shadowColor = '#fff'; x.shadowBlur = 12; x.strokeStyle = rgb(mix(main, WHITE, 0.7)); x.stroke(); }),
      };
    }
    if (style === 'tijolos') {
      const mortar = mix(dark, WHITE, 0.12);
      const brick = (c, seed) => sprite(g, (x) => {
        x.fillStyle = rgb(mortar); x.fillRect(0, 0, 100, 50);
        const gr = x.createLinearGradient(0, 3, 0, 47); gr.addColorStop(0, rgb(mix(c, WHITE, 0.12))); gr.addColorStop(1, rgb(mix(c, BLACK, 0.22)));
        x.fillStyle = gr; x.beginPath(); x.roundRect(2.5, 2.5, 95, 45, 3); x.fill();
        for (let i = 0; i < 14; i++) { x.fillStyle = rgb(mix(c, BLACK, 0.35), 0.35); x.fillRect(6 + hash(i, seed) * 86, 6 + hash(seed, i) * 36, 2.2, 1.6); }
        x.fillStyle = rgb(mix(c, WHITE, 0.3), 0.5); x.fillRect(3, 3, 94, 2);
      });
      const tone = mix(main, dark, 0.15);
      return {
        body: [0.82, 1, 1.12].map((k, i) => brick(tone.map((v) => v * k), i + 1)),
        layers: [brick(cool, 7), brick(acc, 9)],
        glow: sprite(g, (x) => { x.lineWidth = 4; x.strokeStyle = rgb(mix(main, WHITE, 0.7)); x.strokeRect(2, 2, 96, 46); }),
      };
    }
    if (style === 'triangulos') {
      const TRI = new Path2D('M50 0 L100 86.6 L0 86.6 Z');
      const tri = (c) => sprite(g, (x) => {
        const gr = x.createLinearGradient(20, 0, 80, 86.6); gr.addColorStop(0, rgb(mix(c, WHITE, 0.22))); gr.addColorStop(1, rgb(mix(c, BLACK, 0.25)));
        x.fillStyle = gr; x.fill(TRI); x.lineWidth = 1.2; x.strokeStyle = rgb(mix(c, WHITE, 0.35), 0.35); x.stroke(TRI);
      });
      return {
        body: [mix(main, dark, 0.35), main, mix(main, acc, 0.22)].map(tri),
        layers: [tri(cool), tri(acc)],
        glow: sprite(g, (x) => { x.lineWidth = 5; x.lineJoin = 'round'; x.shadowColor = '#fff'; x.shadowBlur = 10; x.strokeStyle = rgb(mix(main, WHITE, 0.75)); x.stroke(TRI); }),
      };
    }
    // cristal: losango com quatro faces
    const gem = (c, k = 1) => sprite(g, (x) => {
      const base = c.map((v) => v * k);
      const face = (pts, col) => { x.beginPath(); x.moveTo(...pts[0]); for (const p of pts.slice(1)) x.lineTo(...p); x.closePath(); x.fillStyle = rgb(col); x.fill(); };
      face([[50, 0], [50, 50], [0, 50]], mix(base, WHITE, 0.32)); face([[50, 0], [100, 50], [50, 50]], mix(base, WHITE, 0.08));
      face([[0, 50], [50, 50], [50, 100]], mix(base, BLACK, 0.18)); face([[50, 50], [100, 50], [50, 100]], mix(base, BLACK, 0.4));
      x.lineWidth = 2; x.strokeStyle = rgb(mix(base, WHITE, 0.55), 0.7); x.stroke(DIAMOND);
    });
    return {
      body: [0.85, 1, 1.15].map((k) => gem(main, k)),
      layers: [gem(cool), gem(acc)],
      glow: sprite(g, (x) => { x.shadowColor = rgb(WHITE); x.shadowBlur = 12; x.lineWidth = 6; x.strokeStyle = rgb(mix(main, WHITE, 0.75)); x.stroke(DIAMOND); }),
    };
  }

  /* ---------------- Kit: tudo o que depende do estilo, das cores e da marca ---------------- */
  const kitCache = new Map();
  async function kit(theme, brand, T) {
    const style = T.style || 'escamas'; const C = colorsFor(theme, T);
    const key = JSON.stringify([style, C, theme.texture, theme.fontDisplay, brand.logo, brand.logoVersion, brand.name, T.icon, T.image, T.iconSize, T.showText, T.label]);
    if (kitCache.has(key)) return kitCache.get(key);
    const K = { key, style, C, theme, brand, icon: T.icon || 'logo', iconSize: Number(T.iconSize) || 1, showText: T.showText !== false, label: (T.label || '').trim() || brand.name || '' };
    K.rgb = { main: hex2rgb(C.main), accent: hex2rgb(C.accent), dark: hex2rgb(C.dark), cool: hex2rgb(C.cool), text: hex2rgb(C.text) };
    if (!isMask(style)) { K.geom = GEOM[style]; K.pieces = makePieces(style, C, theme); }
    if (K.icon === 'logo') {
      let img = new Image();
      img.src = brand.logo ? `/brand/${encodeURIComponent(brand.logo)}?v=${brand.logoVersion}` : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(L.markSVGStatic({ ...theme, primary: C.main, accent: C.accent }, { size: 240 }));
      await new Promise((res) => { img.onload = res; img.onerror = res; });
      K.logo = img.naturalWidth ? img : null; K.logoRatio = K.logo && brand.logo ? img.naturalHeight / img.naturalWidth : 132 / 112;
    } else if (K.icon === 'imagem' && T.image) {
      const img = new Image(); img.src = `/media/${encodeURIComponent(T.image)}`;
      await new Promise((res) => { img.onload = res; img.onerror = res; });
      if (img.naturalWidth) { K.logo = img; K.logoRatio = img.naturalHeight / img.naturalWidth; }
    }
    await document.fonts.load(`700 64px '${theme.fontDisplay}'`).catch(() => {});
    // Preenchimento dos estilos de máscara (sólido, tinta, papel): cor, degradê e granulado
    K.rgb.ink = mix(K.rgb.main, K.rgb.dark, 0.5);
    const MS = MASK_STYLES[style] || MASK_STYLES.solido;
    const grain = (() => { const c = document.createElement('canvas'); c.width = c.height = 192; const x = c.getContext('2d'); const d = x.createImageData(192, 192);
      for (let i = 0; i < d.data.length; i += 4) { const v = 128 + (hash(i * 0.11, 3.7) - 0.5) * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); return c; })();
    K.paintFill = (ctx, w, h, which) => {
      const c = K.rgb[which];
      if (which === 'main' && style === 'papel') { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, rgb(mix(c, WHITE, 0.07))); g.addColorStop(1, rgb(mix(c, BLACK, 0.1))); ctx.fillStyle = g; }
      else if (which === 'main') { const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, rgb(mix(c, WHITE, 0.08))); g.addColorStop(1, rgb(mix(c, K.rgb.dark, 0.45))); ctx.fillStyle = g; }
      else ctx.fillStyle = rgb(c);
      ctx.fillRect(0, 0, w, h);
      if (MS.grain) { ctx.save(); ctx.globalAlpha = MS.grain; ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = ctx.createPattern(grain, 'repeat'); ctx.fillRect(0, 0, w, h); ctx.restore(); }
    };
    // Canvases de apoio, por tamanho de saída
    const sized = new Map();
    K.buf = (w, h, name) => { const k = `${name}|${w}x${h}`; if (!sized.has(k)) { const c = document.createElement('canvas'); c.width = w; c.height = h; sized.set(k, c); } return sized.get(k); };
    // Tela totalmente coberta pelo estilo (base da TV antiga)
    K.full = (w, h) => {
      const k = `full|${w}x${h}`; if (sized.has(k)) return sized.get(k);
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      if (isMask(style)) K.paintFill(x, w, h, 'main');
      else { x.setTransform(w / W, 0, 0, h / H, 0, 0); for (const cell of CELLS[style]) drawPiece(x, K, cell, K.pieces.body[Math.min(2, Math.floor(cell.tone * 3))], 0, 1, 1, 0, 0); }
      sized.set(k, c); return c;
    };
    // Chiado de TV (3 quadros que se alternam)
    K.noise = [0, 1, 2].map((n) => { const c = document.createElement('canvas'); c.width = 256; c.height = 144; const x = c.getContext('2d'); const d = x.createImageData(256, 144);
      for (let i = 0; i < d.data.length; i += 4) { const v = 30 + hash(i * 0.37 + n * 91.3, n) * 200; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); return c; });
    if (kitCache.size > 12) kitCache.clear();
    kitCache.set(key, K); return K;
  }

  /* ---------------- Desenho ---------------- */
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const back = (p) => { const c1 = 1.6, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };
  const outCubic = (p) => 1 - Math.pow(1 - p, 3);
  const inCubic = (p) => p * p * p;

  function drawPiece(cx, K, cell, img, rot, sx, sy, ox, oy) {
    const g = K.geom;
    cx.save(); cx.translate(cell.cx + ox, cell.cy + oy); if (rot) cx.rotate(rot);
    cx.scale(sx * g.cw / g.bw, (cell.flip ? -sy : sy) * g.ch / g.bh);
    cx.drawImage(img, -g.bw / 2 - PAD, -g.bh / 2 - PAD, g.bw + PAD * 2, g.bh + PAD * 2);
    cx.restore();
  }

  // Ícone + texto no meio (aparece com a tela coberta)
  function overlay(cx, t, K) {
    const a = clamp((t - 0.3) / 0.12) * (1 - clamp((t - 0.6) / 0.1)); if (a <= 0) return;
    const isImg = K.icon === 'logo' || K.icon === 'imagem';
    const hasIcon = K.icon !== 'nenhum' && (!isImg || K.logo); const hasText = K.showText && K.label;
    if (!hasIcon && !hasText) return;
    const sc = 0.82 + 0.18 * back(clamp((t - 0.3) / 0.16));
    let iw = 240 * sc * K.iconSize, ih = isImg ? iw * K.logoRatio : iw;
    const maxH = 420 * sc * K.iconSize; if (ih > maxH) { iw *= maxH / ih; ih = maxH; } // imagens altas não passam do limite
    const fs = Math.round(64 * sc); const gap = 34;
    const total = (hasIcon ? ih : 0) + (hasText ? fs : 0) + (hasIcon && hasText ? gap : 0);
    let y = H / 2 - total / 2;
    cx.save(); cx.globalAlpha = a; cx.shadowColor = rgb(K.rgb.main, 0.55); cx.shadowBlur = 60;
    if (hasIcon) {
      if (isImg) cx.drawImage(K.logo, W / 2 - iw / 2, y, iw, ih);
      else {
        const p = new Path2D(ICONS[K.icon]); cx.save(); cx.translate(W / 2 - iw / 2, y); cx.scale(iw / 24, iw / 24);
        cx.lineJoin = cx.lineCap = 'round'; cx.fillStyle = rgb(K.rgb.text, 0.16); cx.fill(p); cx.lineWidth = 1.7; cx.strokeStyle = rgb(K.rgb.text); cx.stroke(p); cx.restore();
      }
      y += ih + gap;
    }
    if (hasText) {
      cx.shadowBlur = 24; cx.shadowColor = rgb(K.rgb.dark, 0.8);
      cx.font = `700 ${fs}px '${K.theme.fontDisplay}'`; cx.textAlign = 'center'; cx.textBaseline = 'top'; cx.fillStyle = rgb(K.rgb.text);
      const txt = K.label.toUpperCase(); if ('letterSpacing' in cx) cx.letterSpacing = txt.length > 14 ? '8px' : '20px';
      let size = fs; while (size > 24 && cx.measureText(txt).width > W * 0.86) { size -= 4; cx.font = `700 ${size}px '${K.theme.fontDisplay}'`; }
      cx.fillText(txt, W / 2 + 10, y);
    }
    cx.restore();
  }

  function tileDrawer(variant, K) {
    const P = plan(variant, K.style); const nLayers = variant.layers > 1 ? 3 : 1; const pcs = K.pieces;
    const fn = (cx, t) => {
      for (let li = 0; li < nLayers; li++) {
        // camada 0 = cor fria (fundo), 1 = destaque, 2 = cor principal (frente). Entram em sequência e saem na ordem inversa.
        const inOff = nLayers > 1 ? li * 0.06 : 0, outOff = nLayers > 1 ? (2 - li) * 0.06 : 0;
        const top = nLayers === 1 || li === 2;
        for (const s of P) {
          const pin = clamp((t - s.inD - inOff) / DUR), pout = clamp((t - s.outD - outOff) / DUR);
          if (pin <= 0 || pout >= 1) continue;
          const leaving = pout > 0;
          const k = leaving ? 1 - inCubic(pout) : (variant.style === 'pop' || variant.style === 'spin' ? back(pin) : outCubic(pin));
          if (k <= 0.002) continue;
          let rot = 0, sx = k, sy = k, ox = 0, oy = 0, alpha = 1; const r = Math.min(1, k);
          switch (variant.style) {
            case 'pop': rot = (1 - r) * -0.55; break;
            case 'spin': rot = (1 - r) * (leaving ? 2.4 : -2.4); break;
            case 'flip': sx = k; sy = 1; if (k < 0.05) continue; break;
            case 'drop': sx = sy = 0.7 + 0.3 * r; oy = (leaving ? 1 : -1) * (1 - r) * 170; alpha = r; break;
            case 'fly': sx = sy = 0.55 + 0.45 * r; ox = (leaving ? 1 : -1) * s.dir[0] * (1 - r) * 260; oy = (leaving ? 1 : -1) * s.dir[1] * (1 - r) * 260; alpha = Math.min(1, r * 1.6); break;
            default: break; // grow
          }
          cx.globalAlpha = alpha;
          drawPiece(cx, K, s.t, top ? pcs.body[Math.min(2, Math.floor(s.t.tone * 3))] : pcs.layers[li], rot, sx, sy, ox, oy);
          if (top) {
            const glow = Math.max(pin < 1 ? Math.sin(pin * Math.PI) : 0, leaving ? Math.sin(pout * Math.PI) : 0);
            if (glow > 0.04) { cx.globalAlpha = alpha * glow * 0.75; drawPiece(cx, K, s.t, pcs.glow, rot, sx, sy, ox, oy); }
          }
        }
      }
      cx.globalAlpha = 1; overlay(cx, t, K);
    };
    const starts = P.map((s) => s.inD).sort((a, b) => a - b);
    fn.thumbT = starts[Math.floor(starts.length * 0.28)] + DUR * 0.45;
    return fn;
  }

  // Estilos de máscara (sólido, tinta, papel): máscara de baixa resolução por camada, ampliada com suavização e preenchida
  const edgeCache = {};
  function edgeNoise(st) { // atraso extra (0..amp) por ponto: deixa a borda irregular sem mudar a cobertura no corte
    if (edgeCache[st]) return edgeCache[st];
    const M = MASK_STYLES[st]; const out = new Float32Array(CELLS.solido.length);
    if (M.amp) CELLS.solido.forEach((c, i) => { out[i] = (0.72 * vnoise(c.u, c.v, M.freq[0], 1) + 0.28 * vnoise(c.u, c.v, M.freq[1], 2)) * M.amp; });
    return (edgeCache[st] = out);
  }
  function maskDrawer(variant, K) {
    const P = maskPlan(variant); const { mw, mh } = MASK; const M = MASK_STYLES[K.style]; const N = edgeNoise(K.style); const inD = P.inD, outD = P.outD;
    let layers;
    if (variant.layers > 1 || M.shadow) layers = [{ c: 'cool', i: 0, o: 0.1 }, { c: 'accent', i: 0.05, o: 0.05 }, { c: 'main', i: 0.1, o: 0 }];
    else layers = [{ c: M.rim, i: 0, o: 0.05 }, { c: 'main', i: 0.05, o: 0 }]; // a cor da borda vem na frente
    if (M.shadow && variant.layers <= 1) layers = layers.map((l, i) => ({ ...l, i: l.i * 0.7, o: l.o * 0.7 })); // papel: camadas mais juntas
    const m = document.createElement('canvas'); m.width = mw; m.height = mh; const mx = m.getContext('2d'); const img = mx.createImageData(mw, mh); const d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = 255; }
    const fn = (cx, t) => {
      const tw = cx.canvas.width, th = cx.canvas.height; const lay = K.buf(tw, th, 'layer'); const lx = lay.getContext('2d');
      for (const Ly of layers) {
        let any = false;
        const ti = t - Ly.i, to = t - Ly.o;
        for (let i = 0; i < inD.length; i++) {
          const n = N[i]; let a = (ti - inD[i] - n) / SDUR; if (a <= 0) { d[i * 4 + 3] = 0; continue; } if (a > 1) a = 1;
          let b = (to - outD[i] - n) / SDUR; if (b >= 1) { d[i * 4 + 3] = 0; continue; } if (b > 0) a *= 1 - b;
          d[i * 4 + 3] = (a * 255) | 0; any = true;
        }
        if (!any) continue;
        mx.putImageData(img, 0, 0);
        const paint = (fillFn, dx = 0, dy = 0) => {
          lx.setTransform(1, 0, 0, 1, 0, 0); lx.globalCompositeOperation = 'source-over'; lx.clearRect(0, 0, tw, th); fillFn();
          lx.globalCompositeOperation = 'destination-in'; lx.imageSmoothingEnabled = true; lx.imageSmoothingQuality = 'high'; lx.drawImage(m, dx, dy, tw, th);
          lx.globalCompositeOperation = 'source-over';
          cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.drawImage(lay, 0, 0); cx.restore();
        };
        if (M.shadow) paint(() => { lx.fillStyle = 'rgba(0,0,0,.5)'; lx.fillRect(0, 0, tw, th); }, tw * 0.005, th * 0.012); // sombra do recorte
        paint(() => K.paintFill(lx, tw, th, Ly.c));
      }
      overlay(cx, t, K);
    };
    const starts = Float32Array.from(inD).sort();
    fn.thumbT = starts[Math.floor(starts.length * 0.4)] + 0.05;
    return fn;
  }

  // TV antiga: a tela inteira do estilo escolhido, ligando e desligando como TV de tubo
  function tvDrawer(variant, K) {
    const kind = variant.special;
    const fn = (cx, t) => {
      if (t <= IN0 || t >= 1.12) return;
      const tw = cx.canvas.width, th = cx.canvas.height; const full = K.full(tw, th); const lineH = Math.max(2, th * 0.006);
      cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0);
      const scan = (x, y, w, h) => { cx.fillStyle = 'rgba(0,0,0,.2)'; const step = Math.max(2, Math.round(th / 270)); for (let yy = Math.ceil(y / step) * step; yy < y + h; yy += step) cx.fillRect(x, yy, w, Math.max(1, step / 2)); };
      const flash = (x, y, w, h, a) => { if (a > 0) { cx.fillStyle = `rgba(255,255,255,${Math.min(1, a)})`; cx.fillRect(x, y, w, h); } };
      const noise = (a) => { cx.globalAlpha = a; cx.imageSmoothingEnabled = false; cx.drawImage(K.noise[Math.floor(t * 30) % 3], 0, 0, tw, th); cx.imageSmoothingEnabled = true; cx.globalAlpha = 1; };
      const fullOn = (jit = 0) => { cx.drawImage(full, jit, 0, tw, th); scan(0, 0, tw, th); };
      const glowLine = (w, h) => { cx.shadowColor = 'rgba(255,255,255,.9)'; cx.shadowBlur = th * 0.03; cx.fillStyle = '#fff'; cx.fillRect((tw - w) / 2, (th - h) / 2, w, h); cx.shadowBlur = 0; };
      // ----- entrada -----
      if (t < 0.66) {
        if (kind === 'classica') {
          if (t < 0.14) glowLine(tw * outCubic((t - IN0) / 0.1), lineH);
          else if (t < 0.4) { const p = outCubic((t - 0.14) / 0.26); const h = lineH + (th - lineH) * p; const y = (th - h) / 2; cx.drawImage(full, 0, y, tw, h); scan(0, y, tw, h); flash(0, y, tw, h, (1 - p) * 0.95); }
          else { fullOn(); flash(0, 0, tw, th, 0.05 * Math.max(0, Math.sin(t * 90))); }
        } else if (kind === 'chiado') {
          if (t < 0.3) noise(clamp((t - IN0) / 0.2));
          else { fullOn(); if (t < 0.48) noise(1 - (t - 0.3) / 0.18); }
        } else if (kind === 'rolagem') {
          const p = clamp((t - IN0) / 0.38); const y = -th * (1 - outCubic(p)); const jit = p < 1 ? (hash(Math.floor(t * 40)) - 0.5) * tw * 0.02 : 0;
          cx.drawImage(full, jit, y, tw, th); scan(0, Math.max(0, y), tw, th + y);
          if (p < 1) { cx.fillStyle = '#000'; cx.fillRect(0, y + th - th * 0.04, tw, th * 0.04); flash(0, y + th - th * 0.07, tw, th * 0.03, 0.35); }
        } else { // entrelaçado: linhas pares, depois ímpares
          const N = 54, bh = th / N;
          for (let i = 0; i < N; i++) {
            const k = Math.floor(i / 2); const st = (i % 2 ? 0.22 : IN0) + (k / (N / 2)) * 0.2; const p = clamp((t - st) / 0.03); if (p <= 0) continue;
            const hh = (bh + 1) * p; const y = i * bh + (bh - hh) / 2; cx.drawImage(full, 0, i * bh, tw, bh, 0, y, tw, hh);
            if (p < 1) flash(0, y, tw, hh, (1 - p) * 0.8);
          }
          scan(0, 0, tw, th);
        }
      } else {
        // ----- saída -----
        if (kind === 'rolagem') {
          const p = clamp((t - 0.66) / 0.4); const y = th * inCubic(p);
          cx.drawImage(full, 0, y, tw, th); scan(0, y, tw, th - y); if (p > 0 && p < 1) { cx.fillStyle = '#000'; cx.fillRect(0, y, tw, th * 0.04); }
        } else if (kind === 'entrelacado') {
          const N = 54, bh = th / N;
          for (let i = 0; i < N; i++) {
            const k = Math.floor(i / 2); const st = (i % 2 ? 0.66 : 0.84) + (k / (N / 2)) * 0.2; const p = clamp((t - st) / 0.03); if (p >= 1) continue;
            const hh = (bh + 1) * (1 - p); const y = i * bh + (bh - hh) / 2; cx.drawImage(full, 0, i * bh, tw, bh, 0, y, tw, hh); if (p > 0) flash(0, y, tw, hh, p * 0.8);
          }
          scan(0, 0, tw, th);
        } else {
          // desliga: encolhe para uma linha, depois um ponto (clássica e chiado)
          if (t < 0.86) { const p = inCubic((t - 0.66) / 0.2); const h = th - (th - lineH) * p; const y = (th - h) / 2; cx.drawImage(full, 0, y, tw, h); scan(0, y, tw, h); flash(0, y, tw, h, p); }
          else if (t < 0.98) glowLine(Math.max(lineH * 2, tw * (1 - outCubic((t - 0.86) / 0.12))), lineH);
          else { const p = (t - 0.98) / 0.14; cx.globalAlpha = 1 - p; cx.shadowColor = '#fff'; cx.shadowBlur = th * 0.03; cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(tw / 2, th / 2, lineH * 1.4 * (1 - p * 0.6), 0, Math.PI * 2); cx.fill(); }
        }
      }
      cx.restore();
      overlay(cx, t, K);
    };
    fn.thumbT = kind === 'classica' ? 0.25 : kind === 'chiado' ? 0.2 : kind === 'rolagem' ? 0.22 : 0.24;
    return fn;
  }

  function drawer(variant, K) {
    if (variant.special) return tvDrawer(variant, K);
    return isMask(K.style) ? maskDrawer(variant, K) : tileDrawer(variant, K);
  }

  /* ---------------- Gravação do stinger ---------------- */
  function whoosh(actx, dest, dur, cut) {
    const n = Math.floor(actx.sampleRate * dur); const buf = actx.createBuffer(1, n, actx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = actx.createBufferSource(); src.buffer = buf;
    const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
    const g = actx.createGain(); const t0 = actx.currentTime + 0.02; const k = dur / TOTAL;
    bp.frequency.setValueAtTime(500, t0); bp.frequency.exponentialRampToValueAtTime(3100, t0 + cut - 0.06 * k); bp.frequency.exponentialRampToValueAtTime(800, t0 + dur - 0.05);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.3 * k); g.gain.exponentialRampToValueAtTime(0.06, t0 + cut); g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.8 * k); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur - 0.04);
    src.connect(bp).connect(g).connect(dest); src.start(t0); src.stop(t0 + dur);
    const o = actx.createOscillator(); const og = actx.createGain(); o.frequency.value = 180; o.connect(og).connect(dest);
    og.gain.setValueAtTime(0.0001, t0); og.gain.setValueAtTime(0.0001, t0 + cut - 0.03); og.gain.exponentialRampToValueAtTime(0.3, t0 + cut); og.gain.exponentialRampToValueAtTime(0.0001, t0 + cut + 0.25);
    o.start(t0); o.stop(t0 + dur);
  }
  async function record(variantId, T) {
    const S = D().S; const theme = L.effectiveTheme(S, null);
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    if (!mime) throw new Error('Este navegador não grava vídeo. Use Chrome ou Edge.');
    // 1280×720 (o OBS escala para o canvas): metade do custo de codificação, sem perder quadros em PC mais simples
    const OW = 1280, OH = 720;
    const cv = document.createElement('canvas'); cv.width = OW; cv.height = OH; cv.style.cssText = 'position:fixed;left:-99999px;top:0'; document.body.appendChild(cv);
    const cx = cv.getContext('2d');
    T = T || S.transition || {}; const dur = durOf(T), k = TOTAL / dur;
    const draw = drawer(byId(variantId), await kit(theme, S.brand, T));
    const paint = (t) => { cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, OW, OH); cx.setTransform(OW / W, 0, 0, OH / H, 0, 0); draw(cx, t); };
    paint(0);
    const stream = cv.captureStream(0); const vtrack = stream.getVideoTracks()[0];
    const frame = (t) => { paint(t); if (vtrack.requestFrame) vtrack.requestFrame(); };
    const actx = new AudioContext(); const dest = actx.createMediaStreamDestination(); dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
    const rec = new MediaRecorder(stream, { mimeType: mime.includes('vp9') ? 'video/webm;codecs=vp9,opus' : 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 10e6, audioBitsPerSecond: 128e3 });
    const parts = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    rec.start(); await new Promise((r) => setTimeout(r, 30));
    if (T.sound !== false) whoosh(actx, dest, dur, cutMsOf(T) / 1000);
    const t0 = performance.now();
    await new Promise((resolve) => { (function f() { const t = (performance.now() - t0) / 1000; frame(Math.min(t, dur) * k); if (t < dur + 0.15) setTimeout(f, 1000 / 60); else resolve(); })(); });
    rec.stop(); await done; actx.close(); cv.remove();
    return new Blob(parts, { type: 'video/webm' });
  }

  /* ---------------- Instalação no OBS ---------------- */
  const CFG_KEYS = ['variant', 'style', 'colorMode', 'main', 'accent', 'dark', 'text', 'icon', 'image', 'iconSize', 'showText', 'label', 'duration', 'sound'];
  const cfgOf = (o) => Object.fromEntries(CFG_KEYS.map((k) => [k, o[k]]));
  const slugify = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'transicao';
  async function installBlob(blob, { target, name = '', slug, scenes = null, point }) {
    const q = new URLSearchParams({ target, point: String(point), slug }); if (name) q.set('name', name); if (scenes) q.set('scenes', JSON.stringify(scenes));
    const r = await fetch(`/api/obs/transition/custom?${q}`, { method: 'POST', headers: { 'X-Lyzard': '1', 'Content-Type': 'application/octet-stream' }, body: blob });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j;
  }
  /** Guarda o que foi instalado (nome no OBS + configuração), para regravar quando o tema mudar */
  async function rememberInstall(rec) {
    const list = (D().S.transition.installs || []).filter((x) => x.name !== rec.name); list.push(rec);
    await D().save('transition', { installs: list.slice(-20), installed: rec.cfg.variant }, true);
  }

  /* ---------------- Refazer sozinho quando o tema ou a marca mudam ----------------
     A gravação acontece no navegador, então só roda com o painel aberto. Durante a live espera ela acabar
     (gravar vídeo pesa na CPU). Atualizar uma transição que já existe não recarrega nada no OBS. */
  const AUTO = { key: '', timer: 0, running: false, warned: false };
  const brandThemeKey = () => { const S = D().S; return JSON.stringify([L.effectiveTheme(S, null), S.brand.logo, S.brand.logoVersion, S.brand.name]); };
  const scheduleAuto = (ms = 4000) => { clearTimeout(AUTO.timer); AUTO.timer = setTimeout(runAuto, ms); };
  async function runAuto() {
    const S = D().S; const list = S.transition?.installs || [];
    if (!S.transition?.autoRefresh || !list.length || AUTO.running) return;
    const o = D().ST?.obs;
    if (!o?.connected) return scheduleAuto(20000);
    if (o.streaming) { if (!AUTO.warned) { AUTO.warned = true; D().toast('O tema mudou: as transições do OBS serão refeitas quando a live acabar.'); } return scheduleAuto(20000); }
    if (document.hidden) { document.addEventListener('visibilitychange', () => scheduleAuto(800), { once: true }); return; }
    AUTO.running = true; AUTO.warned = false; let ok = 0;
    try {
      for (const ins of list) {
        const blob = await record(ins.cfg.variant, ins.cfg);
        const j = await installBlob(blob, { target: 'update', name: ins.name, slug: ins.slug, point: cutMsOf(ins.cfg) });
        if (j.installed) ok++;
      }
      if (ok) D().toast(`Transições do OBS refeitas com o tema novo ✓ (${ok})`);
    } catch (e) { D().toast('Não consegui refazer as transições: ' + e.message, true); }
    AUTO.running = false;
    document.dispatchEvent(new CustomEvent('lyzard:transitions-updated'));
  }
  document.addEventListener('lyzard:ready', () => { AUTO.key = brandThemeKey(); });
  document.addEventListener('lyzard:settings', () => { const k = brandThemeKey(); if (AUTO.key && k !== AUTO.key) scheduleAuto(); AUTO.key = k; });

  window.LyzardTransitions = { LIBRARY, FAMILIES: FAMILY_LIST, STYLES, ICONS, TOTAL, CUT, W, H, kit, drawer, record, byId, colorsFor, durOf, cutMsOf, installBlob };

  /* =====================================================================
     Página do painel
     ===================================================================== */
  if (!$('#p-transicoes')) return;
  let selected = null, filter = 'todas', K = null, T = null;
  const theme = () => L.effectiveTheme(D().S, null);

  // Cenas de exemplo atrás da prévia grande, para ver o momento da troca
  const shots = { A: null, B: null };
  function sceneBg(cx, which, pal) {
    if (T?.preview?.useObs && shots[which]) { cx.drawImage(shots[which], 0, 0, W, H); return; }
    const a = which === 'A' ? [pal['obs-1'], pal['obs-3']] : [pal['obs-3'], pal.moss];
    const g = cx.createLinearGradient(0, 0, W, H); g.addColorStop(0, a[0]); g.addColorStop(1, a[1]); cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    cx.fillStyle = 'rgba(255,255,255,.05)'; for (let i = 0; i < 6; i++) cx.fillRect(160 + i * 280, which === 'A' ? 640 : 300, 200, 200);
    cx.fillStyle = pal.text; cx.globalAlpha = 0.85; cx.font = `700 120px '${theme().fontDisplay}'`; cx.textAlign = 'center'; cx.textBaseline = 'alphabetic';
    if ('letterSpacing' in cx) cx.letterSpacing = '0px';
    cx.fillText(which === 'A' ? 'CENA A' : 'CENA B', W / 2, H / 2 + 40); cx.globalAlpha = 1;
  }

  const stage = $('#trStage'), sctx = stage.getContext('2d');
  let stageDraw = null, stageRaf = 0;
  function playStage() {
    cancelAnimationFrame(stageRaf); const t0 = performance.now(); const pal = L.palette(theme());
    const dur = durOf(T), k = TOTAL / dur;
    (function loop(now) {
      const cyc = dur + 1.1; const tr = ((now - t0) / 1000) % cyc - 0.45; const t = tr * k;
      sctx.setTransform(stage.width / W, 0, 0, stage.height / H, 0, 0); sctx.globalAlpha = 1;
      sceneBg(sctx, t < CUT ? 'A' : 'B', pal);
      if (t >= 0 && t <= TOTAL) stageDraw(sctx, t);
      stageRaf = requestAnimationFrame(loop);
    })(performance.now());
  }

  function select(id, save = true) {
    selected = byId(id);
    $('#trFam').textContent = selected.familyName; $('#trName').textContent = selected.name; $('#trDesc').textContent = selected.desc;
    $$('.tr-card').forEach((c) => c.classList.toggle('on', c.dataset.id === selected.id));
    stageDraw = drawer(selected, K); playStage();
    if (save && T.variant !== selected.id) { T.variant = selected.id; D().save('transition.variant', selected.id, true); }
  }

  // Miniaturas: quadro parado no meio da entrada; ao passar o mouse, anima
  const paintCanvas = (cv, d, t) => { const c = cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, cv.width, cv.height); c.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0); if (t >= 0 && t <= TOTAL) d(c, t); };
  function thumb(card) {
    const d = drawer(byId(card.dataset.id), K); card._draw = d; card._kit = K.key;
    paintCanvas(card.querySelector('canvas'), d, d.thumbT);
  }
  function animateCard(card, on) {
    cancelAnimationFrame(card._raf);
    if (!on) { thumb(card); return; }
    if (card._kit !== K.key) thumb(card);
    const cv = card.querySelector('canvas'); const t0 = performance.now();
    const dur = durOf(T), k = TOTAL / dur;
    (function loop(now) { paintCanvas(cv, card._draw, (((now - t0) / 1000) % (dur + 0.35)) * k); card._raf = requestAnimationFrame(loop); })(t0);
  }

  function renderFilters() {
    const chips = [['todas', 'Todas'], ...FAMILY_LIST.map((f) => [f.id, f.name])];
    $('#trFilters').innerHTML = chips.map(([id, n]) => `<button class="chip${filter === id ? ' on' : ''}" data-f="${id}">${n}</button>`).join('');
    $$('#trFilters .chip').forEach((b) => (b.onclick = () => { filter = b.dataset.f; renderFilters(); renderGrid(); }));
  }
  let io = null;
  function observeCards() {
    if (io) io.disconnect();
    io = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting && e.target._kit !== K.key) thumb(e.target); }), { root: $('#content'), rootMargin: '200px' });
    $$('.tr-card').forEach((c) => io.observe(c));
  }
  function renderGrid() {
    const inst = new Set((D().S.transition?.installs || []).map((i) => i.cfg.variant));
    const list = LIBRARY.filter((v) => filter === 'todas' || v.family === filter);
    $('#trCount').textContent = list.length === LIBRARY.length ? `${LIBRARY.length} animações` : `${list.length} de ${LIBRARY.length}`;
    $('#trGrid').innerHTML = list.map((v) => `<button class="tr-card${selected && v.id === selected.id ? ' on' : ''}" data-id="${v.id}">
        <canvas width="320" height="180"></canvas>
        <span class="tr-meta"><span class="tr-fam">${v.familyName}</span><span class="tr-nm">${v.name}</span></span>
        ${inst.has(v.id) ? '<span class="tr-badge">No OBS</span>' : ''}</button>`).join('');
    $$('.tr-card').forEach((card) => {
      card.onmouseenter = () => animateCard(card, true);
      card.onmouseleave = () => animateCard(card, false);
      card.onfocus = card.onmouseenter; card.onblur = card.onmouseleave;
      card.onclick = () => { select(card.dataset.id); $('#trHero').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
    });
    observeCards();
  }

  /* ---------- Personalizar: estilo, cores, ícone e texto ---------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function renderStyles() {
    const box = $('#trStyles');
    box.innerHTML = STYLES.map((s) => `<button class="tr-style${T.style === s.id ? ' on' : ''}" data-style="${s.id}"><canvas width="192" height="108"></canvas><b>${s.name}</b><small>${s.desc}</small></button>`).join('');
    for (const b of $$('.tr-style', box)) {
      b.onclick = () => change({ style: b.dataset.style });
      const k = await kit(theme(), D().S.brand, { ...T, style: b.dataset.style, icon: 'nenhum', showText: false });
      const cv = b.querySelector('canvas'); const c = cv.getContext('2d');
      c.drawImage(k.full(cv.width, cv.height), 0, 0);
    }
  }
  function renderColors() {
    const C = colorsFor(theme(), T); const own = T.colorMode === 'propria';
    $('#trThemeColors').checked = !own;
    for (const [k, id] of [['main', '#trMain'], ['accent', '#trAccent'], ['dark', '#trDark'], ['text', '#trText']]) { const el = $(id); el.value = C[k]; el.disabled = !own; }
    $('#trColors').classList.toggle('off', !own);
  }
  function renderIcons() {
    $('#trIcons').innerHTML = Object.keys(ICON_NAMES).map((id) => {
      if (id === 'imagem' && !T.image) return '';
      const inner = id === 'logo' ? '<span class="tr-ico-logo">Logo</span>' : id === 'imagem' ? `<img src="/media/${encodeURIComponent(T.image)}" alt="">` : id === 'nenhum' ? '<svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19" opacity=".5"/></svg>' : `<svg viewBox="0 0 24 24"><path d="${ICONS[id]}"/></svg>`;
      return `<button class="tr-ico${T.icon === id ? ' on' : ''}" data-icon="${id}" title="${ICON_NAMES[id]}" aria-label="${ICON_NAMES[id]}">${inner}</button>`;
    }).join('');
    $$('#trIcons .tr-ico').forEach((b) => (b.onclick = () => change({ icon: b.dataset.icon })));
    $('#trImageBtn').textContent = T.image ? 'Trocar imagem…' : 'Enviar imagem…';
    const sz = Number(T.iconSize) || 1; $('#trIconSize').value = sz; $('#trIconSizeOut').textContent = Math.round(sz * 100) + '%';
    $('#trIconSize').disabled = T.icon === 'nenhum';
    $('#trShowText').checked = T.showText !== false;
    const inp = $('#trLabel'); if (document.activeElement !== inp) inp.value = T.label || ''; inp.placeholder = D().S.brand.name || 'Nome do canal'; inp.disabled = T.showText === false;
  }

  function renderTiming() {
    const d = durOf(T); $('#trDuration').value = d; $('#trDurationOut').textContent = d.toFixed(2).replace('.', ',') + ' s';
    $('#trDurationHint').textContent = `A cena troca aos ${cutMsOf(T)} ms, com a tela coberta.`;
    $('#trCut').textContent = `troca de cena aos ${cutMsOf(T)} ms`; $('#trSound').checked = T.sound !== false;
  }
  let saveTimer = 0, rebuildTimer = 0;
  function change(patch, { quickSave = false } = {}) {
    Object.assign(T, patch);
    clearTimeout(saveTimer); saveTimer = setTimeout(() => D().save('transition', { ...patch, ...pick(T) }, true), quickSave ? 0 : 500);
    clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, 120);
    if ('style' in patch) $$('.tr-style').forEach((b) => b.classList.toggle('on', b.dataset.style === T.style));
    if ('icon' in patch || 'showText' in patch) renderIcons();
    if ('colorMode' in patch) renderColors();
    if ('duration' in patch || 'sound' in patch) { renderTiming(); if (stageDraw) playStage(); }
    if ('iconSize' in patch || 'image' in patch) renderIcons();
  }
  const pick = (o) => ({ style: o.style, colorMode: o.colorMode, main: o.main, accent: o.accent, dark: o.dark, text: o.text, icon: o.icon, image: o.image, iconSize: o.iconSize, showText: o.showText, label: o.label, duration: o.duration, sound: o.sound });
  async function rebuild(stylesToo = 'colorMode') {
    K = await kit(theme(), D().S.brand, T);
    stageDraw = drawer(selected, K); playStage();
    observeCards(); // redesenha só as miniaturas visíveis; as outras quando aparecerem
    if (stylesToo) renderStyles();
  }

  $('#trThemeColors').onchange = (e) => {
    if (e.target.checked) change({ colorMode: 'tema' });
    else { const C = colorsFor(theme(), { colorMode: 'tema' }); change({ colorMode: 'propria', main: T.main || C.main, accent: T.accent || C.accent, dark: T.dark || C.dark, text: T.text || C.text }); }
  };
  for (const [k, id] of [['main', '#trMain'], ['accent', '#trAccent'], ['dark', '#trDark'], ['text', '#trText']]) $(id).oninput = (e) => change({ [k]: e.target.value });
  $('#trShowText').onchange = (e) => change({ showText: e.target.checked });
  $('#trIconSize').oninput = (e) => change({ iconSize: Number(e.target.value) });
  $('#trDuration').oninput = (e) => change({ duration: Number(e.target.value) });
  $('#trSound').onchange = (e) => change({ sound: e.target.checked });
  $('#trImageFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      if (f.size > 25 * 1024 * 1024) throw new Error('Imagem grande demais (máx. 25 MB).');
      const r = await fetch('/api/media?kind=visual', { method: 'POST', headers: { 'X-Lyzard': '1', 'X-Filename': encodeURIComponent(f.name), 'Content-Type': 'application/octet-stream' }, body: f });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText);
      if (!/\.(png|gif|webp|jpg)$/i.test(j.file)) throw new Error('Envie uma imagem (PNG, WebP, JPG ou GIF).');
      change({ icon: 'imagem', image: j.file }, { quickSave: true }); D().toast('Imagem enviada ✓');
    } catch (err) { D().toast(err.message, true); }
  };
  $('#trLabel').oninput = (e) => change({ label: e.target.value.slice(0, 40) });
  $('#trReset').onclick = () => { change({ style: 'escamas', colorMode: 'tema', main: '', accent: '', dark: '', text: '', icon: 'logo', iconSize: 1, showText: true, label: '', duration: TOTAL, sound: true }); renderColors(); renderIcons(); renderTiming(); };

  /* ---------- Prévia com as cenas do OBS ---------- */
  let obsScenes = [];
  const prev = () => T.preview || (T.preview = { useObs: false, sceneA: '', sceneB: '' });
  const savePrev = () => D().save('transition.preview', { ...prev() }, true);
  async function loadScenes() { try { obsScenes = await D().api('/api/obs/scenes'); } catch { obsScenes = []; } }
  function renderPreviewCtl() {
    const p = prev(); $$('#trPrevMode button').forEach((b) => b.classList.toggle('on', (b.dataset.m === 'obs') === !!p.useObs));
    $('#trPrevObs').hidden = !p.useObs;
    const opts = obsScenes.length ? obsScenes.map((x) => `<option>${esc(x)}</option>`).join('') : '<option value="">OBS desconectado</option>';
    [['#trSceneA', 'sceneA', 0], ['#trSceneB', 'sceneB', 1]].forEach(([id, k, i]) => { const el = $(id); el.innerHTML = opts; el.value = obsScenes.includes(p[k]) ? p[k] : (obsScenes[i] || obsScenes[0] || ''); });
  }
  async function loadShots() {
    shots.A = shots.B = null; if (!prev().useObs) return;
    const get = async (scene) => {
      if (!scene) return null; const r = await D().api(`/api/obs/screenshot?scene=${encodeURIComponent(scene)}&w=960`);
      const img = new Image(); img.src = r.image; await img.decode().catch(() => {}); return img.naturalWidth ? img : null;
    };
    try { [shots.A, shots.B] = await Promise.all([get($('#trSceneA').value), get($('#trSceneB').value)]); }
    catch (e) { $('#trStatus').textContent = 'Não consegui tirar foto das cenas (o OBS está aberto?). Usando as cenas de exemplo.'; }
  }
  $$('#trPrevMode button').forEach((b) => (b.onclick = async () => {
    prev().useObs = b.dataset.m === 'obs'; if (prev().useObs) await loadScenes();
    renderPreviewCtl(); prev().sceneA = $('#trSceneA').value; prev().sceneB = $('#trSceneB').value; savePrev(); await loadShots();
  }));
  $('#trSceneA').onchange = $('#trSceneB').onchange = async () => { prev().sceneA = $('#trSceneA').value; prev().sceneB = $('#trSceneB').value; savePrev(); await loadShots(); };
  $('#trShotRefresh').onclick = async () => { await loadScenes(); renderPreviewCtl(); await loadShots(); D().toast('Fotos das cenas atualizadas'); };

  /* ---------- Onde usar: todas as cenas ou só algumas ---------- */
  let overrides = null, target = 'all'; const picked = new Set();
  async function loadOverrides() { try { overrides = await D().api('/api/obs/transition/overrides'); } catch { overrides = null; } renderScenes(); }
  const autoName = () => {
    const same = (D().S.transition.combos || []).find((c) => JSON.stringify(cfgOf(c)) === JSON.stringify(cfgOf(T)));
    if (same) return same.name;
    return `${selected.familyName} ${selected.name} · ${STYLES.find((x) => x.id === T.style)?.name || ''}`.slice(0, 40);
  };
  function updateInstallLabel() {
    const n = picked.size; const b = $('#trInstall');
    b.textContent = target === 'all' ? 'Gerar e instalar em todas as cenas' : n ? `Gerar e instalar em ${n} cena${n > 1 ? 's' : ''}` : 'Marque as cenas abaixo';
    b.disabled = busy || (target === 'scenes' && !n);
    $('#trObsName').placeholder = autoName();
    $('#trWhereHint').textContent = target === 'all'
      ? 'Vira a transição padrão do OBS (“Lyzard • Escamas”). Cenas com transição própria continuam com a delas.'
      : `Cria ou atualiza a transição “Lyzard • ${($('#trObsName').value.trim() || autoName())}” e coloca nas cenas marcadas. Se ela já existir no OBS, a atualização funciona até ao vivo.`;
  }
  function renderScenes() {
    $$('#trTarget button').forEach((b) => b.classList.toggle('on', b.dataset.t === target));
    $('#trSceneTools').hidden = target !== 'scenes';
    const box = $('#trScenes'); const pick = target === 'scenes';
    if (!overrides) box.innerHTML = '<div class="tr-empty">Conecte o OBS para ver as cenas.</div>';
    else box.innerHTML = overrides.map((o) => `<label class="tr-scene ${pick ? 'pick' : 'nopick'}">${pick ? `<input type="checkbox" value="${esc(o.scene)}"${picked.has(o.scene) ? ' checked' : ''}>` : ''}<span class="tr-scene-nm">${esc(o.scene)}</span>${o.transition ? `<button class="tr-clear" data-clear="${esc(o.scene)}" title="A cena volta a usar a transição padrão">Remover</button>` : ''}<span class="tr-scene-uses">${o.transition ? `usa <b>${esc(o.transition.replace(/^Lyzard • /, ''))}</b>` : 'usa a padrão'}</span></label>`).join('');
    $$('#trScenes input').forEach((i) => (i.onchange = () => { i.checked ? picked.add(i.value) : picked.delete(i.value); updateInstallLabel(); }));
    $$('#trScenes .tr-clear').forEach((b) => (b.onclick = async (e) => {
      e.preventDefault(); e.stopPropagation();
      try { overrides = await D().api('/api/obs/transition/override', { method: 'POST', body: JSON.stringify({ scene: b.dataset.clear, transition: null }) }); renderScenes(); D().toast(`“${b.dataset.clear}” voltou a usar a transição padrão`); }
      catch (err) { D().toast(err.message, true); }
    }));
    updateInstallLabel();
  }
  $$('#trTarget button').forEach((b) => (b.onclick = () => { target = b.dataset.t; renderScenes(); }));
  $('#trSelAll').onclick = () => { (overrides || []).forEach((o) => picked.add(o.scene)); renderScenes(); };
  $('#trSelNone').onclick = () => { picked.clear(); renderScenes(); };
  $('#trObsName').oninput = updateInstallLabel;
  $('#trOvRefresh').onclick = loadOverrides;
  $('#trAuto').onchange = (e) => { T.autoRefresh = e.target.checked; D().save('transition.autoRefresh', e.target.checked, true); };
  document.addEventListener('lyzard:transitions-updated', () => { if (ready) { loadOverrides(); renderGrid(); } });

  /* ---------- Combinações salvas ---------- */
  const combos = () => D().S.transition.combos || [];
  async function renderCombos() {
    const list = combos(); const box = $('#trCombos');
    if (!list.length) { box.innerHTML = '<div class="tr-empty">Nenhuma combinação salva ainda. Monte uma transição e clique em “Salvar a atual”.</div>'; return; }
    box.innerHTML = list.map((c) => `<button class="tr-combo" data-id="${c.id}"><canvas width="320" height="180"></canvas>
      <span class="tr-meta"><span class="tr-nm">${esc(c.name)}</span><small>${esc(byId(c.variant).familyName)} · ${esc(STYLES.find((x) => x.id === c.style)?.name || '')} · ${durOf(c).toFixed(2).replace('.', ',')} s</small></span>
      <span class="tr-del" role="button" tabindex="0" data-del="${c.id}" title="Excluir" aria-label="Excluir ${esc(c.name)}">×</span></button>`).join('');
    for (const b of $$('.tr-combo', box)) {
      const c = list.find((x) => x.id === b.dataset.id);
      b.onclick = (e) => { if (e.target.closest('[data-del]')) { e.stopPropagation(); D().save('transition', { combos: combos().filter((x) => x.id !== c.id) }, true).then(renderCombos); D().toast(`“${c.name}” excluída`); return; } loadCombo(c); };
      const K2 = await kit(theme(), D().S.brand, c); paintCanvas(b.querySelector('canvas'), drawer(byId(c.variant), K2), 0.6);
    }
  }
  function loadCombo(c) {
    Object.assign(T, cfgOf(c)); D().save('transition', cfgOf(T), true);
    $('#trObsName').value = c.name; renderColors(); renderIcons(); renderTiming(); select(c.variant, false);
    $$('.tr-style').forEach((b) => b.classList.toggle('on', b.dataset.style === T.style)); rebuild();
    $('#trHero').scrollIntoView({ behavior: 'smooth', block: 'start' }); D().toast(`“${c.name}” carregada`);
  }
  async function saveCombo(name) {
    name = (name || autoName()).trim().slice(0, 40); const id = slugify(name);
    const list = combos().filter((x) => x.id !== id); list.push({ id, name, ...cfgOf(T) });
    await D().save('transition', { combos: list.slice(-24) }, true); renderCombos(); return name;
  }
  $('#trComboSave').onclick = async () => { const n = await saveCombo($('#trComboName').value); $('#trComboName').value = ''; D().toast(`Combinação “${n}” salva ✓`); };

  /* ---------- Gravar e instalar ---------- */
  let busy = false;
  async function generate(install) {
    if (busy) return; busy = true;
    const st = $('#trStatus'); const btns = [$('#trInstall'), $('#trDownload')]; btns.forEach((b) => (b.disabled = true));
    try {
      st.textContent = 'Gravando a transição… deixe esta aba aberta e visível por alguns segundos.';
      const blob = await record(selected.id, T);
      if (!install) {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `transicao-${selected.id}-${T.style}.webm`; a.click();
        st.textContent = `Arquivo baixado (${(blob.size / 1024 / 1024).toFixed(1)} MB). No OBS: transição "Stinger", ponto de transição ${cutMsOf(T)} ms.`;
      } else {
        st.textContent = 'Instalando no OBS…'; const point = cutMsOf(T);
        let j, slug, nm = '';
        if (target === 'all') { slug = 'padrao'; j = await installBlob(blob, { target: 'all', slug, point }); }
        else {
          nm = ($('#trObsName').value.trim() || autoName()).slice(0, 40); if (/^escamas$/i.test(nm)) nm += ' 2';
          slug = slugify(nm); j = await installBlob(blob, { target: 'scenes', name: nm, slug, scenes: [...picked], point });
        }
        if (j.installed) {
          await rememberInstall({ slug, name: j.name, target, scenes: target === 'scenes' ? [...picked] : [], cfg: cfgOf(T) });
          if (target === 'scenes' && !combos().some((c) => c.name === nm)) await saveCombo(nm);
          overrides = j.overrides || overrides; renderScenes(); renderGrid(); renderCombos();
          const where = target === 'all' ? 'como transição padrão' : `em ${picked.size} cena${picked.size > 1 ? 's' : ''}`;
          st.textContent = `“${j.name}” ${j.mode === 'live' ? 'atualizada' : 'criada'} ${where} ✓`; D().toast('Transição no OBS ✓');
        } else st.textContent = `Arquivo salvo, mas não instalado: ${j.message || 'verifique o OBS'}`;
      }
    } catch (err) { st.textContent = err.message; D().toast(err.message, true); }
    busy = false; btns.forEach((b) => (b.disabled = false)); updateInstallLabel();
  }

  let lastKey = '';
  const themeKey = () => { const S = D().S; return JSON.stringify([theme(), S.brand.logo, S.brand.logoVersion, S.brand.name]); };
  async function refresh() {
    const S = D().S; T = { ...S.transition }; lastKey = themeKey();
    K = await kit(theme(), S.brand, T);
    renderColors(); renderIcons(); renderTiming(); renderFilters(); renderGrid(); select(T.variant || 'varredura-dir', false); renderStyles();
    $('#trAuto').checked = T.autoRefresh !== false;
    renderScenes(); renderCombos(); renderPreviewCtl();
    loadOverrides(); if (prev().useObs) { await loadScenes(); renderPreviewCtl(); await loadShots(); }
  }
  $('#trInstall').onclick = () => generate(true);
  $('#trDownload').onclick = () => generate(false);
  $('#trRandom').onclick = () => { const v = LIBRARY[Math.floor(Math.random() * LIBRARY.length)]; select(v.id); const c = $(`.tr-card[data-id="${v.id}"]`); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); };

  // Só anima quando a página está aberta (economiza GPU durante a live)
  const visible = () => $('#p-transicoes').classList.contains('active');
  let ready = false;
  async function onShow() {
    if (!visible()) { cancelAnimationFrame(stageRaf); return; }
    if (!ready) { ready = true; await refresh(); return; }
    if (stageDraw) playStage(); loadOverrides(); if (prev().useObs) loadShots();
  }
  // a página fica visível quando o painel liga a classe "active" (ao abrir pelo menu ou direto pelo endereço)
  new MutationObserver(() => { if (D()?.S) onShow(); }).observe($('#p-transicoes'), { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('lyzard:ready', () => setTimeout(onShow, 0));
  // Tema ou marca mudaram em outra página: refaz tudo
  document.addEventListener('lyzard:settings', () => { if (themeKey() !== lastKey) { lastKey = themeKey(); if (ready) { ready = false; onShow(); } } });
})();
