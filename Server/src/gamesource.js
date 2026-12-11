'use strict';
/**
 * Descobre qual fonte do OBS é o jogo, para a foto da thumbnail.
 *
 * O jogo pode vir do próprio PC (Captura de jogo, de janela ou de tela) ou de um console por uma placa de captura
 * (Dispositivo de captura de vídeo, Blackmagic, AJA). O problema: a webcam usa o mesmo tipo de fonte que a placa.
 * Para cada fonte de captura, olhamos:
 *  - se está na cena que está no ar (inclusive dentro de cenas aninhadas e grupos) e quanto da tela ela ocupa;
 *  - o nome do aparelho (Elgato, AVerMedia, "USB Video"… x Logitech, "Webcam", câmera virtual…), o nome da fonte
 *    e os filtros (chroma key e remoção de fundo são coisa de webcam);
 *  - o programa capturado (navegador, Discord e o próprio OBS não são o jogo);
 *  - se tem imagem (jogo fechado, placa sem sinal e captura que não "pegou" o jogo ficam pretas ou com 0×0).
 * A fonte escolhida no painel vale sempre que estiver com imagem; senão fica a de maior nota.
 * Também devolve o recorte que a fonte tem na cena, para a foto sair igual ao que aparece na live.
 */
const log = require('./logger').createLogger('thumbs');

const PC_KINDS = {
  game_capture: 'jogo', window_capture: 'janela', monitor_capture: 'tela', screen_capture: 'tela', display_capture: 'tela',
  xshm_input: 'tela', xcomposite_input: 'janela', 'pipewire-desktop-capture-source': 'tela', 'pipewire-screen-capture-source': 'tela',
  'pipewire-window-capture-source': 'janela',
};
const DEVICE_KINDS = ['dshow_input', 'av_capture_input', 'av_capture_input_v2', 'macos-avcapture', 'macos-avcapture-fast', 'v4l2_input'];
const CARD_KINDS = ['decklink-input', 'aja_source'];
const CARD_RE = /elgato(?!.*facecam)|hd ?60|4k ?60|4k ?x\b|4k ?s\b|game ?capture|avermedia|live ?gamer|\bgc\d{3}|magewell|blackmagic|decklink|intensity|ultrastudio|ripsaw|ezcap|genki|shadowcast|hdmi|usb ?3\.?0? ?capture|usb ?video|video ?capture|capture ?(card|device)|placa|mirabox|acasis|ugreen|nzxt ?signal|hauppauge|epiphan|startech|j5create|digitnow|rybozen|guermok/i;
const CAM_RE = /web ?cam|c[aâ]mera|\bcam\b|facecam|\bc(9[0-9]{2}|270|310|615|505)\b|brio|streamcam|kiyo|lifecam|integrated|integrada|facetime|virtual|droidcam|iriun|ivcam|epoccam|nvidia broadcast|snap ?camera|vcam|insta360|obsbot|emeet|ps ?eye|kinect|logi(tech)?\b|razer kiyo|hd pro|hd user facing|front camera/i;
const GAME_NAME_RE = /jogo|game|gameplay|captura|capture|placa|console|switch|ps ?[2-5]|playstation|xbox|nintendo|retro|emulad|emulat|steam|deck|tela|monitor|display|desktop|hdmi/i;
const CAM_NAME_RE = /cam|c[aâ]mera|rosto|face|selfie|eu$|^eu\b/i;
const NOT_GAME_EXE_RE = /^(chrome|firefox|msedge|opera|brave|vivaldi|discord|obs(32|64)?|explorer|spotify|code|devenv|slack|teams|ms-teams|whatsapp|telegram|steamwebhelper|epicgameslauncher|battle\.net|notepad|vlc)\.exe$/i;
const CAM_FILTER_RE = /chroma_key|color_key|nvidia_greenscreen|background_removal|backgroundremoval|ndi_filter_mask|mask_filter/i;

const kindOf = (i) => i.unversionedInputKind || i.inputKind || '';
const isCapture = (k) => k in PC_KINDS || DEVICE_KINDS.includes(k) || CARD_KINDS.includes(k) || /capture|avcapture/.test(k);

/** Nome do aparelho (placa/webcam) que a fonte usa, pelas configurações dela */
function deviceName(st = {}) {
  const v = st.video_device_id || st.device_name || st.device || st.device_id || st.device_hash || '';
  return String(v).split(':')[0].replace(/#[0-9a-f]{2}/gi, (m) => String.fromCharCode(parseInt(m.slice(1), 16))).trim();
}
/** Programa capturado (Captura de jogo/janela): "Título:Classe:programa.exe" */
function exeOf(st = {}) { const w = String(st.window || ''); return w.includes(':') ? w.split(':').pop().trim() : ''; }

/** Retângulo que um item ocupa no espaço do pai (sem rotação) */
function itemRect(t = {}) {
  const cw = Math.max(0, (t.sourceWidth || 0) - (t.cropLeft || 0) - (t.cropRight || 0));
  const ch = Math.max(0, (t.sourceHeight || 0) - (t.cropTop || 0) - (t.cropBottom || 0));
  const bounded = t.boundsType && t.boundsType !== 'OBS_BOUNDS_NONE';
  let w, h;
  if (bounded) {
    w = t.boundsWidth || 0; h = t.boundsHeight || 0;
    if (cw && ch && /SCALE_INNER|SCALE_TO_WIDTH|SCALE_TO_HEIGHT/.test(t.boundsType)) { const r = Math.min(w / cw, h / ch); w = cw * r; h = ch * r; }
  } else { w = cw * Math.abs(t.scaleX ?? 1); h = ch * Math.abs(t.scaleY ?? 1); }
  const al = t.alignment ?? 5;
  const x = (t.positionX || 0) - (al & 1 ? 0 : al & 2 ? w : w / 2);
  const y = (t.positionY || 0) - (al & 4 ? 0 : al & 8 ? h : h / 2);
  return { x, y, w, h };
}

/** Percorre a cena (e cenas aninhadas/grupos) e devolve, por fonte, quanto da tela ela ocupa e o recorte */
async function walkScene(call, sceneName, CW, CH) {
  const seen = new Map(); const visiting = new Set();
  async function walk(name, isGroup, map, depth) {
    if (depth > 6 || visiting.has(name)) return; visiting.add(name);
    let items = [];
    try { items = (await call(isGroup ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName: name })).sceneItems || []; } catch { /* cena sumiu */ }
    for (const it of items) {
      if (it.sceneItemEnabled === false) continue;
      const t = it.sceneItemTransform || {}; const r = itemRect(t);
      const g = { x: map.x + r.x * map.sx, y: map.y + r.y * map.sy, w: r.w * map.sx, h: r.h * map.sy };
      const ix = Math.max(0, Math.min(CW, g.x + g.w) - Math.max(0, g.x)), iy = Math.max(0, Math.min(CH, g.y + g.h) - Math.max(0, g.y));
      const cov = (ix * iy) / (CW * CH);
      if (it.isGroup || it.sourceType === 'OBS_SOURCE_TYPE_SCENE') {
        const innerW = it.isGroup ? (t.sourceWidth || CW) : CW, innerH = it.isGroup ? (t.sourceHeight || CH) : CH;
        if (g.w > 0 && g.h > 0) await walk(it.sourceName, !!it.isGroup, { x: g.x, y: g.y, sx: g.w / innerW, sy: g.h / innerH }, depth + 1);
        continue;
      }
      const sw = t.sourceWidth || 0, sh = t.sourceHeight || 0;
      const crop = sw && sh ? { l: (t.cropLeft || 0) / sw, t: (t.cropTop || 0) / sh, r: (t.cropRight || 0) / sw, b: (t.cropBottom || 0) / sh } : null;
      const prev = seen.get(it.sourceName);
      if (!prev || cov > prev.coverage) seen.set(it.sourceName, { coverage: cov, crop, sourceWidth: sw, sourceHeight: sh, rect: g });
    }
    visiting.delete(name);
  }
  await walk(sceneName, false, { x: 0, y: 0, sx: 1, sy: 1 }, 0);
  return seen;
}

/** Nota de cada fonte (função pura, testável). c: dados coletados da fonte. */
function scoreSource(c, chosen = '') {
  const why = []; let s = 0; const k = c.kind; const dev = c.device || ''; const nm = c.name || '';
  let type = PC_KINDS[k] || (CARD_KINDS.includes(k) ? 'placa' : 'dispositivo');
  if (type === 'dispositivo') {
    const camDev = CAM_RE.test(dev), cardDev = CARD_RE.test(dev);
    const camName = CAM_NAME_RE.test(nm) && !GAME_NAME_RE.test(nm), gameName = GAME_NAME_RE.test(nm) && !CAM_NAME_RE.test(nm);
    let cam = 0;
    if (cardDev && !camDev) cam -= 2; if (camDev && !cardDev) cam += 2;
    if (gameName) cam -= 1; if (camName) cam += 1.5;
    if (c.camFilters) cam += 1.5;
    if (c.sourceWidth && c.sourceHeight) { const ar = c.sourceWidth / c.sourceHeight; if (Math.abs(ar - 4 / 3) < 0.05 || c.sourceWidth < 1000) cam += 0.5; }
    if (c.coverage > 0 && c.coverage < 0.15) cam += 1; else if (c.coverage >= 0.5) cam -= 1;
    type = cam >= 1.5 ? 'webcam' : cam <= -1 ? 'placa' : 'dispositivo';
    if (type === 'webcam') { s -= 120; why.push(c.camFilters ? 'parece webcam (filtro de fundo/chroma)' : 'parece webcam'); }
    else if (type === 'placa') s += 30;
    else s += 5;
  } else if (type === 'placa') s += 35;
  else if (type === 'jogo') s += 35;
  else if (type === 'janela') { s += 18; }
  else if (type === 'tela') { s += 8; }
  if ((type === 'jogo' || type === 'janela') && c.exe && NOT_GAME_EXE_RE.test(c.exe)) { s -= 60; why.push(`captura ${c.exe}, não um jogo`); }
  if (type !== 'webcam') { if (GAME_NAME_RE.test(nm) && !CAM_NAME_RE.test(nm)) s += 12; else if (CAM_NAME_RE.test(nm) && !GAME_NAME_RE.test(nm)) s -= 30; }
  if (c.inProgram) { s += 40; why.push('na cena que está no ar'); }
  else if (c.inPreview) { s += 15; why.push('na cena de prévia'); }
  else if (c.active) s += 8;
  if (c.inProgram || c.inPreview) {
    s += 60 * Math.min(1, (c.coverage || 0) / 0.6);
    if (c.coverage < 0.12) { s -= 25; why.push('ocupa pouco da tela'); } else if (c.coverage >= 0.6) why.push('ocupa a tela toda');
  }
  if (c.signal === false) { s -= 200; why.push(type === 'jogo' ? 'sem imagem (o jogo não está aberto ou a captura não pegou o jogo)' : 'sem imagem (sem sinal)'); }
  if (chosen && nm === chosen) { if (c.signal !== false) { s += 500; why.unshift('escolhida no painel'); } else why.unshift('escolhida no painel, mas sem imagem agora'); }
  return { type, score: Math.round(s), why };
}

const TYPE_LABEL = { jogo: 'Jogo no PC (captura de jogo)', janela: 'Janela do PC', tela: 'Tela do PC', placa: 'Placa de captura', webcam: 'Webcam', dispositivo: 'Dispositivo de vídeo' };

/**
 * Lista as fontes de captura com a nota e a escolhida.
 * o: provider do OBS. opts.chosen: fonte escolhida no painel. opts.shots: testar se tem imagem (foto pequena).
 */
async function detect(o, { chosen = '', shots = true } = {}) {
  const call = (r, d) => o.obs.call(r, d);
  const safe = async (r, d, def = {}) => { try { return (await call(r, d)) || def; } catch { return def; } };
  const { inputs = [] } = await safe('GetInputList');
  const caps = inputs.filter((i) => isCapture(kindOf(i)));
  if (!caps.length) return { chosen: null, candidates: [] };
  const vs = await safe('GetVideoSettings'); const CW = vs.baseWidth || 1920, CH = vs.baseHeight || 1080;
  const prog = (await safe('GetCurrentProgramScene')).currentProgramSceneName || o.currentScene || '';
  const studio = (await safe('GetStudioModeEnabled')).studioModeEnabled;
  const prev = studio ? (await safe('GetCurrentPreviewScene')).currentPreviewSceneName : '';
  const inProg = prog ? await walkScene(call, prog, CW, CH) : new Map();
  const inPrev = prev && prev !== prog ? await walkScene(call, prev, CW, CH) : new Map();

  const cands = [];
  for (const i of caps) {
    const name = i.inputName, kind = kindOf(i);
    const p = inProg.get(name), q = inPrev.get(name);
    const where = p || q || {};
    const c = { name, kind, inProgram: !!p, inPreview: !p && !!q, coverage: where.coverage || 0, crop: where.crop || null, sourceWidth: where.sourceWidth, sourceHeight: where.sourceHeight };
    const st = (await safe('GetInputSettings', { inputName: name })).inputSettings || {};
    c.device = deviceName(st); c.exe = exeOf(st);
    if (DEVICE_KINDS.includes(kind)) {
      const { filters = [] } = await safe('GetSourceFilterList', { sourceName: name });
      c.camFilters = filters.some((f) => f.filterEnabled !== false && CAM_FILTER_RE.test(f.filterKind || ''));
    }
    const a = await safe('GetSourceActive', { sourceName: name }); c.active = !!a.videoActive; c.showing = !!a.videoShowing;
    if (!c.inProgram && !c.inPreview && c.showing) c.inPreview = true;
    if ((p || q) && where.sourceWidth === 0) c.signal = false;
    cands.push(c);
  }
  // Foto pequena das que podem ser o jogo: preta e lisa = sem imagem
  if (shots) {
    const { parseBmp } = require('./thumbauto');
    const pre = cands.map((c) => ({ c, s: scoreSource(c, chosen).score })).filter((x) => x.c.signal !== false && (x.c.active || x.c.inProgram || x.c.name === chosen) && x.s > -50).sort((a, b) => b.s - a.s).slice(0, 4);
    for (const { c } of pre) {
      try {
        const r = await call('GetSourceScreenshot', { sourceName: c.name, imageFormat: 'bmp', imageWidth: 48, imageHeight: 27 });
        const b = Buffer.from(String(r.imageData).split(',')[1] || '', 'base64'); const { px } = parseBmp(b);
        let sum = 0, sq = 0; const n = px.length / 3;
        for (let j = 0; j < n; j++) { const L = 0.299 * px[j * 3] + 0.587 * px[j * 3 + 1] + 0.114 * px[j * 3 + 2]; sum += L; sq += L * L; }
        const mean = sum / n, std = Math.sqrt(Math.max(0, sq / n - mean * mean));
        if (mean < 14 && std < 5) c.signal = false; else c.signal = true;
      } catch (e) { if (/0x0|width|size|render/i.test(e.message || '')) c.signal = false; }
    }
  }
  const out = cands.map((c) => { const r = scoreSource(c, chosen); return { ...c, ...r, label: TYPE_LABEL[r.type] }; }).sort((a, b) => b.score - a.score);
  const best = out.find((c) => c.score > 0 && c.signal !== false && c.type !== 'webcam' && (c.active || c.inProgram || c.inPreview || c.name === chosen));
  if (chosen && best && best.name !== chosen) log.debug(`Fonte escolhida “${chosen}” sem imagem; usando “${best.name}”`);
  return { chosen: best ? best.name : null, candidates: out };
}

module.exports = { detect, scoreSource, itemRect, walkScene, deviceName, exeOf, isCapture, CARD_RE, CAM_RE, TYPE_LABEL };
