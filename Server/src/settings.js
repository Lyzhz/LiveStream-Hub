'use strict';
const TS = require('../public/thumb-styles.js');
const OBS_SETUP = require('./obssetup'); // estilos/layouts das thumbnails (mesmo arquivo do painel)
/** Preferências editáveis pelo painel (Server/data/settings.json), com padrões seguros. */
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const config = require('./config');
const log = require('./logger').createLogger('settings');

const FILE = path.join(config.dataDir, 'settings.json');

const DEFAULTS = {
  channel: {
    displayName: 'Lyzard',
    twitch: 'lyzardh',
    youtube: '@LyzardLive',
    kick: 'lyzardh',
    instagram: '',
    discord: '',
    schedule: 'Seg • Qua • Sex — 20h',
  },
  alerts: {
    enabled: true,
    volume: 0.6,
    gapMs: 700,
    types: {
      follow:          { enabled: true, label: 'Novo seguidor',     headline: 'Um novo lagarto chegou!',        detail: '{user} começou a seguir',             sound: 'follow.wav',  durationMs: 6000, media: '', mediaPos: 'badge' },
      sub:             { enabled: true, label: 'Nova inscrição',    headline: '{user} se juntou à toca!',       detail: 'Obrigado pela inscrição {tier}',      sound: 'sub.wav',     durationMs: 8000, media: '', mediaPos: 'badge' },
      resub:           { enabled: true, label: 'Reinscrição',       headline: '{user} continua na toca!',       detail: '{months} meses de inscrição',         sound: 'sub.wav',     durationMs: 8000, showMessage: true, media: '', mediaPos: 'badge' },
      giftsub:         { enabled: true, label: 'Inscrições presenteadas', headline: '{user} presenteou {count} inscrições!', detail: 'A toca agradece a generosidade', sound: 'gift.wav', durationMs: 8000, media: '', mediaPos: 'badge' },
      raid:            { enabled: true, label: 'Raid',              headline: 'Raid de {user}!',                detail: '{viewers} lagartos chegando na toca', sound: 'raid.wav',   durationMs: 9000, media: '', mediaPos: 'badge' },
      cheer:           { enabled: true, label: 'Bits',              headline: '{user} mandou {amount}!',        detail: '{message}',                           sound: 'tip.wav',     durationMs: 7000, showMessage: true, media: '', mediaPos: 'badge' },
      yt_subscriber:   { enabled: true, label: 'Novo inscrito',     headline: 'Um novo lagarto no YouTube!',    detail: '{user} se inscreveu no canal',        sound: 'follow.wav',  durationMs: 6000, media: '', mediaPos: 'badge' },
      superchat:       { enabled: true, label: 'Super Chat',        headline: '{user} enviou um Super Chat!',   detail: '{amount} — {message}',                sound: 'tip.wav',     durationMs: 9000, showMessage: true, media: '', mediaPos: 'badge' },
      supersticker:    { enabled: true, label: 'Super Sticker',     headline: '{user} enviou um Super Sticker!', detail: '{amount}',                           sound: 'tip.wav',     durationMs: 7000, media: '', mediaPos: 'badge' },
      membership:      { enabled: true, label: 'Novo membro',       headline: '{user} virou membro!',           detail: 'Nível: {level}',                      sound: 'sub.wav',     durationMs: 8000, media: '', mediaPos: 'badge' },
      member_milestone:{ enabled: true, label: 'Marco de membro',   headline: '{user} é membro há {months} meses!', detail: '{message}',                       sound: 'sub.wav',     durationMs: 8000, showMessage: true, media: '', mediaPos: 'badge' },
      member_gift:     { enabled: true, label: 'Assinaturas presenteadas', headline: '{user} presenteou {count} assinaturas!', detail: 'Mais lagartos na toca', sound: 'gift.wav', durationMs: 8000, media: '', mediaPos: 'badge' },
      livepix:         { enabled: true, label: 'LivePix',           headline: '{user} mandou {amount}!',        detail: '{message}',                           sound: 'tip.wav',     durationMs: 8000, showMessage: true, media: '', mediaPos: 'badge' },
      kicks:           { enabled: true, label: 'Kicks',             headline: '{user} enviou {amount}!',        detail: '{message}',                           sound: 'tip.wav',     durationMs: 7000, showMessage: true, media: '', mediaPos: 'badge' },
    },
    // Apoios grandes ganham a versão "épica": maior, mais longa e com som próprio.
    epic: {
      enabled: true,
      label: 'Apoio épico',
      sound: 'epic.wav',
      extraMs: 4000,
      resubMonths: 12,   // reinscrição / marco de membro (meses)
      giftCount: 5,      // inscrições ou assinaturas presenteadas
      bits: 1000,        // bits da Twitch
      raidViewers: 25,   // pessoas no raid
      superchat: 50,     // valor do Super Chat / Super Sticker (na moeda do apoio)
      kicks: 500,        // Kicks
      livepix: 50,       // valor do LivePix (R$)
    },
  },
  // Visual de todos os overlays. "preset" é só o nome do tema de origem; as cores abaixo é que valem.
  theme: {
    preset: 'lyzard',
    primary: '#34E39B',   // cor principal (bordas, brilhos, destaques)
    accent: '#F2C14E',    // cor de destaque (apoios, números, épico)
    cool: '#6FD3E4',      // cor secundária fria (raid, detalhes)
    surface: '#08110D',   // fundo das placas
    text: '#EEF7F2',
    fontDisplay: 'Chakra Petch',
    fontBody: 'Barlow SC',
    texture: 'scales',    // scales | hex | dots | lines | none
  },
  // Marca: nome e logo usados nos overlays, na transição e nas thumbnails
  brand: {
    name: 'LYZARD',
    tagline: 'Toca do lagarto',  // frase curta abaixo do nome (tela "Começando")
    logo: '',             // arquivo enviado pelo painel (data/brand); vazio = símbolo padrão
    logoVersion: 0,
  },
  // Perfis por jogo: quando o jogo detectado contém "game", aplicam-se estas mudanças
  gameProfiles: [],
  livepix: {
    enabled: true,
    showMessage: true,
  },
  transition: {
    variant: 'varredura-dir', // animação escolhida (painel → Transições)
    style: 'escamas',         // do que a transição é feita (10 estilos, veja ENUMS)
    colorMode: 'tema',        // 'tema' = cores do tema; 'propria' = as quatro cores abaixo
    main: '', accent: '', dark: '', text: '',
    icon: 'logo',             // 'logo' (logo do canal), 'imagem' (enviada na página), 'nenhum' ou um ícone pronto
    image: '',                // imagem enviada na página Transições (data/media)
    iconSize: 1,              // tamanho do ícone/imagem (0,5–1,8)
    showText: true,
    label: '',                // texto no meio; vazio = nome do canal
    duration: 1.15,           // segundos; a troca de cena acontece na metade (≈50,4%)
    sound: true,              // som de "whoosh" junto com a transição
    installed: '',            // última instalada no OBS
    autoRefresh: true,        // regrava as transições instaladas quando o tema ou a marca mudam
    preview: { useObs: false, sceneA: '', sceneB: '' }, // prévia com as cenas de verdade do OBS
    combos: [],               // combinações salvas
    installs: [],             // o que foi instalado no OBS (para regravar)
  },
  thumbs: {
    auto: true,        // tira fotos do jogo durante a live
    onLiveEnd: true,   // cria a thumbnail sozinho quando a live acaba
    everyMin: 3,       // minutos entre fotos
    mode: 'melhor',    // melhor (fotos da live, senão internet) · captura · internet
    source: '',        // fonte de captura do OBS (vazio = a primeira ativa)
    face: '',          // sua foto/arte usada nas thumbnails automáticas
    layout: { ...TS.DEFAULT }, // layout das thumbnails automáticas (painel → Thumbnails → Meus layouts)
    layouts: [],       // layouts salvos com nome
    gameLayouts: [],   // layout padrão de cada jogo: [{ key, name, layout }] (vale para as automáticas e "Nova neste jogo")
    cleanupMonths: 6,  // apaga as imagens não usadas de thumbnails mais velhas que isso (0 = nunca)
  },
  setup: {
    done: false,
  },
  obsSetup: JSON.parse(JSON.stringify(OBS_SETUP.DEFAULTS)), // escolhas do painel → Configurar OBS (também usadas pelo Configurar-OBS.bat)
  ticker: {
    enabled: true,
    intervalSec: 9,
    // "Rótulo | texto". Variáveis: {schedule} {twitch} {youtube} {kick} {instagram} {discord} {game}.
    // Mensagens com variável vazia são puladas automaticamente.
    messages: [
      'Lives | {schedule}',
      'Jogando hoje | {game}',
      'Apoie a live | Doações e Pix no painel do canal',
      'Comunidade | Discord: {discord}',
      'Instagram | {instagram}',
      'Clipes | Os melhores momentos vão para o YouTube',
    ],
  },
  webcam: {
    theme: 'auto',       // auto (pelo horário) | day | night
    nightStartHour: 18,
    nightEndHour: 6,
  },
  clips: {
    autoStartReplay: true, // liga o replay buffer do OBS sozinho quando a live começa
  },
  chat: {
    maxMessages: 12,
    backgroundOpacity: 0.82,
    fontSize: 20,
    fadeAfterSec: 0,
    showPlatformTag: true,
    showBadges: true,
    platforms: { twitch: true, youtube: true, kick: true },
    hideCommands: true,
    blockedWords: [],
    ignoredUsers: ['nightbot', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'botrixoficial', 'kickbot'],
    maxLength: 240,
  },
  nowPlaying: {
    enabled: true,
    label: 'JOGANDO AGORA',
    position: 'auto',      // auto | top-left | top-right | bottom-left | bottom-right | top-center
    size: 'md',            // sm | md | lg
    style: 'plate',        // plate | minimal
    priority: ['twitch', 'kick'],
    override: '',
  },
  gameplay: { showBrandTag: true, showPlatforms: true },
  scenes: {
    startingSoon: { title: 'A live já vai começar', subtitle: 'Pegue sua água e se ajeite na toca.', countdownMinutes: 5 },
    brb:          { title: 'Volto já', subtitle: 'O lagarto saiu pra tomar um sol rapidinho.' },
    justChatting: { title: 'Papo na toca' },
    intermission: { title: 'Intervalo', subtitle: 'Salvando o progresso…', nextUp: '' },
    ending:       { title: 'Valeu pela live!', subtitle: 'Até a próxima, lagartada.' },
    offline:      { title: 'Toca fechada', subtitle: 'Volte no próximo horário de live.' },
  },
};

const LIMITS = {
  'alerts.volume': [0, 1], 'alerts.gapMs': [0, 10000],
  'chat.maxMessages': [1, 50], 'chat.backgroundOpacity': [0, 1], 'chat.fontSize': [12, 40], 'chat.fadeAfterSec': [0, 600], 'chat.maxLength': [20, 500],
  'scenes.startingSoon.countdownMinutes': [0, 180],
  'alerts.epic.extraMs': [0, 15000], 'alerts.epic.resubMonths': [1, 240], 'alerts.epic.giftCount': [1, 500], 'alerts.epic.bits': [1, 1000000],
  'alerts.epic.raidViewers': [1, 100000], 'alerts.epic.superchat': [1, 100000], 'alerts.epic.kicks': [1, 1000000],
  'alerts.epic.livepix': [1, 100000], 'brand.logoVersion': [0, 1e15],
  'transition.duration': [0.6, 3], 'transition.iconSize': [0.5, 1.8],
  'transition.combos.duration': [0.6, 3], 'transition.combos.iconSize': [0.5, 1.8],
  'transition.installs.cfg.duration': [0.6, 3], 'transition.installs.cfg.iconSize': [0.5, 1.8],
  'ticker.intervalSec': [4, 60], 'thumbs.everyMin': [1, 30], 'thumbs.cleanupMonths': [0, 24], 'webcam.nightStartHour': [0, 23], 'webcam.nightEndHour': [0, 23],
};

function isPlainObject(v) { return v && typeof v === 'object' && !Array.isArray(v); }

const HEX = /^#[0-9a-f]{6}$/i;
const COLOR_KEYS = /(^theme\.(primary|accent|cool|surface|text)$)|(^gameProfiles\.(primary|accent)$)|(^transition\.(combos\.|installs\.cfg\.)?(main|accent|dark|text)$)/;
const TR = /^transition\.(?:combos\.|installs\.cfg\.)?/; // mesmas regras para a transição atual, combinações e instaladas
const TR_ENUMS = {
  style: ['escamas', 'solido', 'pixels', 'neon', 'cristal', 'bolhas', 'tijolos', 'triangulos', 'tinta', 'papel'],
  colorMode: ['tema', 'propria'],
  icon: ['logo', 'imagem', 'nenhum', 'controle', 'coracao', 'estrela', 'raio', 'coroa', 'trofeu', 'fogo', 'play', 'espada'],
};
const ENUMS = {
  'theme.texture': ['scales', 'hex', 'dots', 'lines', 'none'],
  'theme.fontDisplay': ['Chakra Petch', 'Barlow SC', 'Orbitron', 'Rajdhani', 'Inter', 'Pixelify Sans', 'Fredoka'],
  'theme.fontBody': ['Chakra Petch', 'Barlow SC', 'Orbitron', 'Rajdhani', 'Inter', 'Pixelify Sans', 'Fredoka'],
  'webcam.theme': ['auto', 'day', 'night'],
  'transition.installs.target': ['all', 'scenes', 'update'],
  'thumbs.mode': ['melhor', 'captura', 'internet'],
};
for (const pre of ['transition.', 'transition.combos.', 'transition.installs.cfg.']) for (const [k, v] of Object.entries(TR_ENUMS)) ENUMS[pre + k] = v;
// Listas de objetos: cada item é validado por este formato
const TR_CFG = { variant: 'varredura-dir', style: 'escamas', colorMode: 'tema', main: '', accent: '', dark: '', text: '', icon: 'logo', image: '', iconSize: 1, showText: true, label: '', duration: 1.15, sound: true };
const ITEM_SHAPES = {
  gameProfiles: { enabled: true, game: '', primary: '', accent: '', nowPlayingLabel: '', episodeLabel: '', tickerExtra: [] },
  'transition.combos': { id: '', name: '', ...TR_CFG },
  'transition.installs': { slug: '', name: '', target: 'all', scenes: [], cfg: { ...TR_CFG } },
};
// Campo que precisa estar preenchido para o item valer
const ITEM_REQUIRED = { gameProfiles: 'game', 'transition.combos': 'id', 'transition.installs': 'slug' };

/** Mescla `patch` sobre `base` respeitando o formato dos padrões (ignora chaves desconhecidas e tipos errados). */
function mergeShape(shape, base, patch, prefix = '') {
  const out = {};
  for (const key of Object.keys(shape)) {
    const full = prefix ? `${prefix}.${key}` : key;
    const def = shape[key];
    const cur = base?.[key];
    const inc = patch?.[key];
    if (full === 'thumbs.layout') { out[key] = TS.clean(isPlainObject(inc) ? inc : (cur || def), isPlainObject(inc) && isPlainObject(cur) ? cur : TS.DEFAULT); continue; }
    if (full === 'obsSetup') { out[key] = OBS_SETUP.clean(isPlainObject(inc) ? inc : {}, isPlainObject(cur) ? cur : OBS_SETUP.DEFAULTS); continue; }
    if (full === 'thumbs.gameLayouts') {
      if (!Array.isArray(inc)) { out[key] = cur ?? def; continue; }
      const seen = new Set();
      out[key] = inc.filter(isPlainObject).map((x) => ({ name: String(x.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80), key: TS.gameKey(x.name || x.key), layout: TS.clean(isPlainObject(x.layout) ? x.layout : {}) }))
        .filter((x) => x.key && !seen.has(x.key) && seen.add(x.key)).slice(0, 200);
      continue;
    }
    if (full === 'thumbs.layouts') {
      out[key] = Array.isArray(inc)
        ? inc.filter(isPlainObject).slice(0, 30).map((x) => ({ id: String(x.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40), name: String(x.name || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 40), ...TS.clean(x) })).filter((x) => x.id && x.name)
        : (cur ?? def);
      continue;
    }
    if (isPlainObject(def)) {
      // objetos com chaves livres (ex.: alerts.types) mantêm estrutura do padrão
      out[key] = mergeShape(def, isPlainObject(cur) ? cur : def, isPlainObject(inc) ? inc : undefined, full);
    } else if (inc === undefined) {
      out[key] = cur === undefined ? def : cur;
    } else if (Array.isArray(def) && ITEM_SHAPES[full]) {
      const shape2 = ITEM_SHAPES[full];
      const req = ITEM_REQUIRED[full];
      out[key] = Array.isArray(inc) ? inc.filter(isPlainObject).slice(0, 50).map((x) => mergeShape(shape2, shape2, x, full)).filter((x) => String(x[req] || '').trim()) : (cur ?? def);
    } else if (typeof def === 'number') {
      let n = Number(inc);
      if (!Number.isFinite(n)) n = cur ?? def;
      if (LIMITS[full]) n = Math.min(LIMITS[full][1], Math.max(LIMITS[full][0], n));
      if (full.endsWith('durationMs')) n = Math.min(30000, Math.max(2000, n));
      out[key] = n;
    } else if (typeof def === 'boolean') {
      out[key] = typeof inc === 'boolean' ? inc : (cur ?? def);
    } else if (Array.isArray(def)) {
      out[key] = Array.isArray(inc) ? inc.filter((x) => typeof x === 'string').map((x) => x.trim()).filter(Boolean).slice(0, 200) : (cur ?? def);
    } else {
      let v = typeof inc === 'string' ? inc.slice(0, 300) : (cur ?? def);
      if (COLOR_KEYS.test(full) && v !== '' && !HEX.test(v)) v = HEX.test(cur || '') || cur === '' ? cur : def;
      if (ENUMS[full] && !ENUMS[full].includes(v)) v = ENUMS[full].includes(cur) ? cur : def;
      if (full === 'thumbs.face' && v && !/^[a-z0-9-]{1,80}\.(jpg|png|webp)$/.test(v)) v = '';
      if (full === 'thumbs.source') v = v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);
      if (TR.test(full)) {
        const k = full.replace(TR, '');
        if (['variant', 'installed', 'id', 'slug'].includes(k) && v && !/^[a-z0-9-]{1,40}$/.test(v)) v = typeof cur === 'string' && /^[a-z0-9-]{1,40}$/.test(cur) ? cur : def;
        if (k === 'image' && v && !/^[a-z0-9_-]{1,60}\.(png|gif|webp|jpg)$/i.test(v)) v = '';
        if (k === 'label' || k === 'name') v = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 40);
      }
      if (full === 'brand.logo' && v && !/^logo\.(png|webp|svg|jpg)$/.test(v)) v = '';
      if (/\.media$/.test(full) && v && !/^[a-z0-9_-]{1,60}\.(png|gif|webp|jpg|webm|mp4)$/i.test(v)) v = '';
      if (/\.sound$/.test(full) && v && !/^(custom\/)?[\w .()-]{1,80}\.(wav|mp3|ogg)$/i.test(v)) v = cur ?? def;
      out[key] = v;
    }
  }
  return out;
}

class Settings extends EventEmitter {
  constructor() {
    super();
    let stored = {};
    try { if (fs.existsSync(FILE)) stored = JSON.parse(fs.readFileSync(FILE, 'utf8')); }
    catch (err) { log.warn('settings.json inválido; usando padrões.', err.message); }
    this.value = mergeShape(DEFAULTS, DEFAULTS, stored);
  }
  get() { return this.value; }
  update(patch) {
    this.value = mergeShape(DEFAULTS, this.value, patch);
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.value, null, 2), 'utf8');
    fs.renameSync(tmp, FILE);
    this.emit('change', this.value);
    return this.value;
  }
  reset() { return this.update(DEFAULTS); }
}

module.exports = new Settings();
module.exports.DEFAULTS = DEFAULTS;
module.exports.mergeShape = mergeShape;
