'use strict';
/**
 * Configuração completa do OBS para o Lyzard — usada pelo painel (aba "Configurar OBS") e pelo Configurar-OBS.bat.
 *
 * Tudo é escolhido nas opções (settings.obsSetup): perfil (resolução, fps, encoder pela placa de vídeo, bitrate,
 * gravação, replay buffer), quais cenas criar, webcam, fonte do jogo (PC e/ou placa de captura), chat, filtros do
 * microfone, transição e atalhos. Antes de mexer, faz backup das cenas e perfis do OBS (dá para restaurar depois).
 * Nada existente é apagado: perfis, coleções e cenas que você já tinha continuam no OBS.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const config = require('./config');
const transition = require('./obs-transition');

const BASE_URL = () => config.localBaseUrl;
const ROOT = () => config.rootDir;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ nomes */
const S = {
  webcamComp: '[Lyzard] Webcam',
  gameplay: { tl: 'Gameplay • Cam Sup. Esquerda', tr: 'Gameplay • Cam Sup. Direita', bl: 'Gameplay • Cam Inf. Esquerda', br: 'Gameplay • Cam Inf. Direita' },
  nocam: 'Gameplay • Sem Webcam',
  starting: 'Starting Soon', brb: 'Be Right Back', chatting: 'Just Chatting', intermission: 'Intervalo', ending: 'Encerramento', offline: 'Offline',
};
const I = {
  game: 'Captura de Jogo', card: 'Placa de Captura', cam: 'Webcam', frame: 'Lyzard • Moldura Webcam',
  alertsL: 'Lyzard • Alertas (esq.)', alertsR: 'Lyzard • Alertas (dir.)', alertsC: 'Lyzard • Alertas (centro)', chat: 'Lyzard • Chat',
};
/** Cenas que o painel deixa escolher, na ordem em que aparecem (e o atalho Ctrl+Alt+tecla de cada uma) */
const SCENE_LIST = [
  { key: 'tl', name: S.gameplay.tl, group: 'Gameplay', desc: 'Jogo + webcam no canto superior esquerdo', hotkey: '1' },
  { key: 'tr', name: S.gameplay.tr, group: 'Gameplay', desc: 'Jogo + webcam no canto superior direito', hotkey: '2' },
  { key: 'bl', name: S.gameplay.bl, group: 'Gameplay', desc: 'Jogo + webcam no canto inferior esquerdo', hotkey: '3' },
  { key: 'br', name: S.gameplay.br, group: 'Gameplay', desc: 'Jogo + webcam no canto inferior direito', hotkey: '4' },
  { key: 'nocam', name: S.nocam, group: 'Gameplay', desc: 'Só o jogo, com a camada e os alertas (sem webcam)', hotkey: '' },
  { key: 'chatting', name: S.chatting, group: 'Telas', desc: 'Webcam grande para conversar', hotkey: '5' },
  { key: 'brb', name: S.brb, group: 'Telas', desc: '“Já volto”', hotkey: '6' },
  { key: 'intermission', name: S.intermission, group: 'Telas', desc: 'Pausa mais longa', hotkey: '7' },
  { key: 'starting', name: S.starting, group: 'Telas', desc: 'Contagem antes de começar', hotkey: '8' },
  { key: 'ending', name: S.ending, group: 'Telas', desc: 'Fim da live', hotkey: '9' },
  { key: 'offline', name: S.offline, group: 'Telas', desc: 'Tela de canal offline', hotkey: '0' },
];
const sceneName = (k) => (SCENE_LIST.find((s) => s.key === k) || {}).name;

/* ------------------------------------------------------------------ opções */
const DEFAULTS = {
  sections: { profile: true, scenes: true, audio: true, extras: true },
  profileName: 'Lyzard-RTX4060',
  base: 'auto', output: '1920x1080', fps: 60,          // base = canvas (auto = tamanho do monitor)
  encoder: 'auto', bitrate: 6000,                       // encoder: auto (pela placa de vídeo), nvenc, amd, qsv, x264
  record: true, recFormat: 'mkv', recQuality: 'alta', recFolder: '',
  replay: true, replaySec: 60,
  scenes: { tl: true, tr: true, bl: true, br: true, nocam: false, chatting: true, brb: true, intermission: true, starting: true, ending: true, offline: true },
  webcam: true, webcamDevice: '',                       // '' = a webcam que já está no OBS
  gamePc: true, gameCard: false, cardDevice: '',         // jogo no PC (captura de jogo) e/ou console (placa de captura)
  chat: 'oculto',                                       // chat nas cenas de gameplay: oculto, visivel, nao
  micFilters: true, micPreset: 'normal',                // normal, baixa (voz baixa/mic longe), barulho (ambiente barulhento)
  alertsMonitor: true,                                  // ouvir os alertas no fone
  transition: true, hotkeys: true, startScene: 'starting',
};
const ENUMS = {
  base: ['auto', '1920x1080', '2560x1440', '3840x2160', '1280x720'], output: ['1280x720', '1920x1080', '2560x1440', '3840x2160'],
  encoder: ['auto', 'nvenc', 'amd', 'qsv', 'x264'], recFormat: ['mkv', 'hybrid_mp4', 'mp4'], recQuality: ['edicao', 'alta', 'leve'],
  chat: ['oculto', 'visivel', 'nao'], micPreset: ['normal', 'baixa', 'barulho'], startScene: SCENE_LIST.map((s) => s.key),
};
const RANGES = { fps: [24, 120], bitrate: [1000, 50000], replaySec: [10, 600] };

/** Valida opções vindas de fora (o que não for válido volta ao padrão) */
function clean(o = {}, base = DEFAULTS) {
  const out = JSON.parse(JSON.stringify({ ...DEFAULTS, ...base, sections: { ...DEFAULTS.sections, ...(base.sections || {}) }, scenes: { ...DEFAULTS.scenes, ...(base.scenes || {}) } }));
  if (!o || typeof o !== 'object') return out;
  for (const [k, list] of Object.entries(ENUMS)) if (list.includes(o[k])) out[k] = o[k];
  for (const [k, [a, b]] of Object.entries(RANGES)) if (o[k] !== undefined && o[k] !== '' && Number.isFinite(Number(o[k]))) out[k] = Math.round(Math.min(b, Math.max(a, Number(o[k]))));
  for (const k of ['record', 'replay', 'webcam', 'gamePc', 'gameCard', 'micFilters', 'alertsMonitor', 'transition', 'hotkeys']) if (typeof o[k] === 'boolean') out[k] = o[k];
  for (const g of ['sections', 'scenes']) if (o[g] && typeof o[g] === 'object') for (const k of Object.keys(out[g])) if (typeof o[g][k] === 'boolean') out[g][k] = o[g][k];
  const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
  if (typeof o.profileName === 'string') { const n = str(o.profileName, 60).replace(/[\\/:*?"<>|]/g, ''); if (n) out.profileName = n; }
  if (typeof o.recFolder === 'string') out.recFolder = str(o.recFolder, 260);
  if (typeof o.webcamDevice === 'string') out.webcamDevice = str(o.webcamDevice, 400);
  if (typeof o.cardDevice === 'string') out.cardDevice = str(o.cardDevice, 400);
  return out;
}

/* ------------------------------------------------------------------ OBS e Windows */
function obsDir() { return transition.obsDir(); }
/**
 * Onde os backups do OBS moram: FORA da pasta do projeto, para nunca irem parar
 * num repositório (o perfil do OBS guarda chave de transmissão). LYZARD_BACKUP_DIR
 * continua valendo para quem quiser escolher outro lugar.
 */
function backupRoot() {
  if (process.env.LYZARD_BACKUP_DIR) return process.env.LYZARD_BACKUP_DIR;
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local'), 'Lyzard Streaming', 'Backups');
  if (process.platform === 'darwin') return path.join(require('os').homedir(), 'Library', 'Application Support', 'Lyzard Streaming', 'Backups');
  return path.join(process.env.XDG_DATA_HOME || path.join(require('os').homedir(), '.local', 'share'), 'lyzard-streaming', 'backups');
}
/** Arquivos do perfil que guardam chave de transmissão: nunca entram no backup. */
const SECRET_FILE = /^(service\.json|obs-multi-rtmp\.json)(\.|$)/i;

/** Localiza a pasta de um perfil pelo Name= do basic.ini (o OBS troca espaços/acentos no nome da pasta). */
function profileDirOf(name) {
  const root = path.join(obsDir(), 'profiles');
  if (!fs.existsSync(root)) return null;
  for (const d of fs.readdirSync(root)) {
    const ini = path.join(root, d, 'basic.ini');
    if (fs.existsSync(ini) && new RegExp(`^Name=${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(fs.readFileSync(ini, 'utf8').replace(/^\uFEFF/, ''))) return path.join(root, d);
  }
  return null;
}
/** Grava `key=value` numa seção de um .ini do OBS, preservando BOM, quebras de linha e o resto do arquivo. */
function setIniKey(file, section, key, value) {
  let raw = fs.readFileSync(file, 'utf8');
  const bom = raw.startsWith('\uFEFF'); if (bom) raw = raw.slice(1);
  const nl = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `[${section}]`);
  if (start === -1) { if (lines[lines.length - 1] !== '') lines.push(''); lines.push(`[${section}]`, `${key}=${value}`, ''); }
  else {
    let end = lines.findIndex((l, i) => i > start && /^\[.+\]\s*$/.test(l)); if (end === -1) end = lines.length;
    const at = lines.findIndex((l, i) => i > start && i < end && l.startsWith(`${key}=`));
    if (at > -1) lines[at] = `${key}=${value}`; else lines.splice(start + 1, 0, `${key}=${value}`);
  }
  fs.writeFileSync(file, (bom ? '\uFEFF' : '') + lines.join(nl), 'utf8');
}

/** Backup de scenes/, profiles/ e global.ini → pasta de dados do usuário/<data>, sem arquivos de chave. */
function backup(tag = '') {
  const src = obsDir();
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19) + (tag ? '-' + tag : '');
  const dest = path.join(backupRoot(), stamp);
  fs.mkdirSync(dest, { recursive: true });
  for (const sub of ['scenes', 'profiles']) if (fs.existsSync(path.join(src, sub))) fs.cpSync(path.join(src, sub), path.join(dest, sub), { recursive: true, filter: (f) => !SECRET_FILE.test(path.basename(f)) });
  const globalIni = path.join(path.dirname(src), 'global.ini');
  if (fs.existsSync(globalIni)) fs.copyFileSync(globalIni, path.join(dest, 'global.ini'));
  fs.writeFileSync(path.join(dest, 'CHAVES-NAO-INCLUIDAS.txt'),
    'Este backup nao contem chaves de transmissao de proposito.\r\n' +
    'service.json e obs-multi-rtmp.json ficam de fora para a chave nunca vazar junto com o backup.\r\n' +
    'Ao restaurar, as chaves que ja estao no OBS sao mantidas; se trocar de PC, cole as chaves de novo no OBS.\r\n');
  return dest;
}
function dirSize(d) { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); n += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } } catch { /* ignora */ } return n; }
function listBackups() {
  const root = backupRoot(); if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}/.test(e.name))
    .map((e) => { const p = path.join(root, e.name); const st = fs.statSync(p); return { name: e.name, at: st.mtimeMs, bytes: dirSize(p), collections: fs.existsSync(path.join(p, 'scenes')) ? fs.readdirSync(path.join(p, 'scenes')).filter((f) => f.endsWith('.json')).length : 0 }; })
    .sort((a, b) => b.name.localeCompare(a.name)).slice(0, 15);
}
/** O OBS está aberto? (no Windows, pela lista de processos) */
function obsRunning() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((res) => execFile('tasklist', ['/FI', 'IMAGENAME eq obs64.exe', '/NH'], { timeout: 5000, windowsHide: true }, (e, out) => res(e ? null : /obs64\.exe/i.test(String(out)))));
}
/** Volta um backup: só com o OBS fechado. Antes faz um backup do estado atual (dá para desfazer a restauração). */
async function restore(name) {
  if (!/^[\w-]{10,80}$/.test(String(name || ''))) throw Object.assign(new Error('Backup inválido.'), { status: 400 });
  const src = path.join(backupRoot(), name); if (!fs.existsSync(src)) throw Object.assign(new Error('Backup não encontrado.'), { status: 404 });
  if (await obsRunning()) throw Object.assign(new Error('Feche o OBS antes de restaurar (ele regrava as cenas ao fechar).'), { status: 409 });
  const before = backup('antes-de-restaurar');
  const dst = obsDir();
  for (const sub of ['scenes', 'profiles']) if (fs.existsSync(path.join(src, sub))) fs.cpSync(path.join(src, sub), path.join(dst, sub), { recursive: true, force: true });
  if (fs.existsSync(path.join(src, 'global.ini'))) fs.copyFileSync(path.join(src, 'global.ini'), path.join(path.dirname(dst), 'global.ini'));
  return { restored: name, safety: path.basename(before) };
}

let gpuCache = null;
/** Placas de vídeo (Windows) → família do encoder e se tem AV1 */
function gpuInfo() {
  if (gpuCache) return Promise.resolve(gpuCache);
  const parse = (names) => {
    const all = names.join(' | ');
    const nv = names.find((n) => /nvidia|geforce|rtx|gtx|quadro/i.test(n)), amd = names.find((n) => /radeon|\bamd\b/i.test(n) && !/radeon\(tm\) graphics$/i.test(n)), arc = names.find((n) => /\barc\b/i.test(n)), intel = names.find((n) => /intel/i.test(n));
    let family = 'x264', av1 = false, hevc = false, name = names[0] || '';
    if (nv) { family = 'nvenc'; name = nv; av1 = /rtx\s*(40|50)\d{2}/i.test(nv); hevc = !/gtx\s*(9|7|6)\d{2}/i.test(nv); }
    else if (amd) { family = 'amd'; name = amd; av1 = /rx\s*(7|9)\d{3}/i.test(amd); hevc = true; }
    else if (arc) { family = 'qsv'; name = arc; av1 = true; hevc = true; }
    else if (intel) { family = 'qsv'; name = intel; hevc = true; }
    return (gpuCache = { names, family, av1, hevc, name, all });
  };
  if (process.platform !== 'win32') return Promise.resolve(parse([]));
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_VideoController).Name'], { timeout: 6000, windowsHide: true },
    (e, out) => res(parse(e ? [] : String(out).split(/\r?\n/).map((x) => x.trim()).filter(Boolean)))));
}

/* ------------------------------------------------------------------ detecção */
const CARD_RE = /elgato(?!.*facecam)|hd ?60|4k ?60|game ?capture|avermedia|live ?gamer|\bgc\d{3}|magewell|blackmagic|decklink|ezcap|genki|shadowcast|hdmi|usb ?3\.?0? ?capture|usb ?video|video ?capture|capture ?(card|device)|mirabox|acasis|ugreen|hauppauge/i;
const CAM_RE = /web ?cam|c[aâ]mera|\bcam\b|facecam|\bc(9[0-9]{2}|270|310|615|505)\b|brio|streamcam|kiyo|lifecam|integrated|facetime|droidcam|iriun|ivcam|insta360|obsbot|emeet|logi(tech)?\b|hd pro/i;
const devKind = (n) => (/virtual/i.test(n) ? 'virtual' : CAM_RE.test(n) && !CARD_RE.test(n) ? 'webcam' : CARD_RE.test(n) ? 'placa' : 'outro');

/** Lista os dispositivos de vídeo (webcam, placa de captura). Usa uma fonte de vídeo existente ou cria uma temporária. */
async function videoDevices(call, { probe = false } = {}) {
  const kinds = ['dshow_input', 'av_capture_input_v2', 'av_capture_input', 'v4l2_input'];
  const { inputs = [] } = await call('GetInputList').catch(() => ({}));
  let src = inputs.find((i) => kinds.includes(i.unversionedInputKind || i.inputKind));
  const prop = (k) => (k === 'v4l2_input' ? 'device_id' : /av_capture/.test(k) ? 'device' : 'video_device_id');
  const list = async (name, kind) => ((await call('GetInputPropertiesListPropertyItems', { inputName: name, propertyName: prop(kind) }).catch(() => ({}))).propertyItems || [])
    .filter((x) => x.itemValue && x.itemEnabled !== false).map((x) => ({ name: x.itemName, id: String(x.itemValue), kind: devKind(x.itemName) }));
  if (src) return list(src.inputName, src.unversionedInputKind || src.inputKind);
  if (!probe || process.platform !== 'win32') return [];
  // nenhuma fonte de vídeo no OBS: cria uma temporária numa cena temporária, lista e apaga as duas
  const scene = 'Lyzard • detectando', name = 'Lyzard • detectando dispositivos';
  try {
    await call('CreateScene', { sceneName: scene }).catch(() => {});
    await call('CreateInput', { sceneName: scene, inputName: name, inputKind: 'dshow_input', inputSettings: {}, sceneItemEnabled: false });
    return await list(name, 'dshow_input');
  } catch { return []; }
  finally { await call('RemoveInput', { inputName: name }).catch(() => {}); await call('RemoveScene', { sceneName: scene }).catch(() => {}); }
}

/** Tudo o que o painel mostra antes de configurar */
async function detect(call, { probe = false } = {}) {
  const safe = (r, d) => call(r, d).catch(() => ({}));
  const [ver, st, rec, mons, vid, profs, colls, special] = await Promise.all([safe('GetVersion'), safe('GetStreamStatus'), safe('GetRecordStatus'), safe('GetMonitorList'), safe('GetVideoSettings'), safe('GetProfileList'), safe('GetSceneCollectionList'), safe('GetSpecialInputs')]);
  const busy = !!(st.outputActive || rec.outputActive);
  const devices = busy ? [] : await videoDevices(call, { probe });
  const gpu = await gpuInfo();
  // webcam e placa que já estão no OBS (para pré-selecionar)
  const { inputs = [] } = await safe('GetInputList');
  const current = [];
  for (const i of inputs.filter((x) => /dshow_input|av_capture|v4l2/.test(x.unversionedInputKind || x.inputKind || '')).slice(0, 8)) {
    const s = (await safe('GetInputSettings', { inputName: i.inputName })).inputSettings || {};
    const id = String(s.video_device_id || s.device || s.device_id || ''); const dname = id.split(':')[0];
    current.push({ input: i.inputName, id, name: dname, kind: devKind(`${dname} ${i.inputName}`) });
  }
  return {
    obsVersion: ver.obsVersion || '', wsVersion: ver.obsWebSocketVersion || '', platform: process.platform,
    streaming: !!st.outputActive, recording: !!rec.outputActive, busy,
    monitors: (mons.monitors || []).map((m) => ({ w: m.monitorWidth, h: m.monitorHeight, name: m.monitorName })).filter((m) => m.w && m.h),
    video: vid.baseWidth ? { base: `${vid.baseWidth}x${vid.baseHeight}`, output: `${vid.outputWidth}x${vid.outputHeight}`, fps: Math.round((vid.fpsNumerator || 60) / (vid.fpsDenominator || 1)) } : null,
    profile: profs.currentProfileName || '', profiles: profs.profiles || [], collection: colls.currentSceneCollectionName || '', collections: colls.sceneCollections || [],
    mic: special.mic1 || '', desktop: special.desktop1 || '',
    gpu: { name: gpu.name, family: gpu.family, av1: gpu.av1, names: gpu.names },
    devices, current, backups: listBackups(),
  };
}

/* ------------------------------------------------------------------ do jeito escolhido para valores concretos */
const parseRes = (s) => { const m = /^(\d+)x(\d+)$/.exec(String(s)); return m ? [Number(m[1]), Number(m[2])] : null; };
function resolve(o, info = {}) {
  let base = parseRes(o.base);
  if (!base) { const m = (info.monitors || [])[0]; base = m ? [m.w, m.h] : (parseRes(info.video?.base) || [2560, 1440]); }
  let out = parseRes(o.output) || [1920, 1080];
  if (out[0] > base[0]) out = [base[0], base[1]];
  const gpu = info.gpu || {};
  const family = o.encoder === 'auto' ? (gpu.family || 'nvenc') : o.encoder;
  const major = Number(String(info.obsVersion || '31').split('.')[0]) || 31;
  const av1 = o.encoder === 'auto' ? (gpu.family ? !!gpu.av1 : true) : family === 'nvenc' ? (gpu.av1 ?? true) : !!gpu.av1;
  const ids = {
    nvenc: major >= 31 ? { h264: 'obs_nvenc_h264_tex', hevc: 'obs_nvenc_hevc_tex', av1: 'obs_nvenc_av1_tex' } : { h264: 'jim_nvenc', hevc: 'jim_hevc_nvenc', av1: 'jim_av1_nvenc' },
    amd: { h264: 'h264_texture_amf', hevc: 'h265_texture_amf', av1: 'av1_texture_amf' },
    qsv: { h264: 'obs_qsv11_v2', hevc: 'obs_qsv11_hevc', av1: 'obs_qsv11_av1' },
    x264: { h264: 'obs_x264', hevc: 'obs_x264', av1: 'obs_x264' },
  }[family];
  const recCodec = family === 'x264' ? 'h264' : av1 ? 'av1' : 'hevc';
  const q = { edicao: 18, alta: 23, leve: 28 }[o.recQuality] ?? 23;
  return { W: base[0], H: base[1], OW: out[0], OH: out[1], fps: o.fps, family, streamEnc: ids.h264, recEnc: ids[recCodec], recCodec, q };
}
const FAMILY_NAME = { nvenc: 'NVIDIA NVENC', amd: 'AMD (AMF)', qsv: 'Intel Quick Sync', x264: 'x264 (processador)' };
function encoderSettings(r, bitrate) {
  const stream = {
    nvenc: { rate_control: 'CBR', bitrate, keyint_sec: 2, preset2: 'p5', tune: 'hq', multipass: 'qres', profile: 'high', bf: 2, lookahead: false, psycho_aq: true, adaptive_quantization: true },
    amd: { rate_control: 'CBR', bitrate, keyint_sec: 2, preset: 'quality', profile: 'high', bf: 2 },
    qsv: { rate_control: 'CBR', bitrate, keyint_sec: 2, target_usage: 'TU2', profile: 'high', bframes: 2 },
    x264: { rate_control: 'CBR', bitrate, keyint_sec: 2, preset: 'veryfast', profile: 'high', tune: '' },
  }[r.family];
  const record = {
    nvenc: { rate_control: 'CQP', cqp: r.q, target_quality: r.q, keyint_sec: 2, preset2: 'p5', tune: 'hq', multipass: 'disabled', profile: 'main', bf: 2, lookahead: false, adaptive_quantization: true },
    amd: { rate_control: 'CQP', cqp: r.q, keyint_sec: 2, preset: 'quality' },
    qsv: { rate_control: 'CQP', cqp: r.q, keyint_sec: 2, target_usage: 'TU2' },
    x264: { rate_control: 'CRF', crf: r.q, keyint_sec: 2, preset: 'veryfast' },
  }[r.family];
  return { stream, record };
}
const MIC_PRESETS = {
  normal: { gate: [-38, -45], comp: { ratio: 4, threshold: -20, output_gain: 2 } },
  baixa: { gate: [-46, -53], comp: { ratio: 4, threshold: -26, output_gain: 5 } },
  barulho: { gate: [-32, -40], comp: { ratio: 5, threshold: -18, output_gain: 1 } },
};
const recDirOf = (o) => o.recFolder || path.join(process.env.USERPROFILE || process.env.HOME || 'C:\\', 'Videos', 'Lyzard');

/** O que vai acontecer, em frases (para o painel e o .bat) */
function plan(o, info = {}) {
  const r = resolve(o, info); const out = [];
  out.push({ sec: 'Segurança', items: [`Backup das cenas e perfis do OBS na pasta de dados do usuário, fora do projeto e sem chaves de transmissão (dá para restaurar no painel).`, 'Nada que você já tem é apagado: perfis, coleções e cenas antigas continuam no OBS.'] });
  if (o.sections.profile) {
    const it = [`Perfil “${o.profileName}”: tela ${r.W}×${r.H} → transmissão ${r.OW}×${r.OH} a ${r.fps} fps (redimensionamento Lanczos).`,
      `Transmissão: ${FAMILY_NAME[r.family]} H.264, ${o.bitrate} kbps CBR, keyframe a cada 2 s.`];
    if (o.record) it.push(`Gravação: ${FAMILY_NAME[r.family]} ${r.recCodec.toUpperCase()}, qualidade ${{ edicao: 'para edição', alta: 'alta', leve: 'leve' }[o.recQuality]}, arquivo ${o.recFormat === 'hybrid_mp4' ? 'MP4 híbrido' : o.recFormat.toUpperCase()} em ${recDirOf(o)}.`);
    it.push(o.replay ? `Replay buffer: últimos ${o.replaySec} s, atalho Ctrl+Alt+C para salvar clipe.` : 'Replay buffer desligado.');
    it.push('Suas chaves de transmissão continuam só no OBS (o perfil novo copia o serviço do perfil atual).');
    out.push({ sec: 'Perfil e qualidade', items: it });
  }
  if (o.sections.scenes) {
    const on = SCENE_LIST.filter((s) => o.scenes[s.key] && !(s.group === 'Gameplay' && s.key !== 'nocam' && !o.webcam));
    const it = [`Coleção de cenas “Lyzard” com ${on.length} cena${on.length === 1 ? '' : 's'}: ${on.map((s) => s.name).join(', ')}.`];
    const game = [o.gamePc && 'captura de jogo (jogo no PC)', o.gameCard && `placa de captura${o.cardDevice ? ` (${o.cardDevice.split(':')[0]})` : ''}`].filter(Boolean);
    it.push(game.length ? `Jogo nas cenas de gameplay: ${game.join(' + ')}.` : 'Sem fonte de jogo nas cenas de gameplay.');
    it.push(o.webcam ? `Webcam com moldura e cantos recortados${o.webcamDevice ? ` (${o.webcamDevice.split(':')[0]})` : ' (a que já está no OBS)'}.` : 'Sem webcam.');
    it.push({ oculto: 'Chat nas cenas de gameplay, oculto (ligue quando quiser).', visivel: 'Chat visível nas cenas de gameplay.', nao: 'Sem chat nas cenas de gameplay.' }[o.chat]);
    if (!o.webcam && ['tl', 'tr', 'bl', 'br'].some((k) => o.scenes[k])) it.push('Sem webcam: as cenas “Gameplay • Cam …” não são criadas (use “Gameplay • Sem Webcam”).');
    it.push('Cenas desmarcadas que já existem não são apagadas.');
    out.push({ sec: 'Cenas', items: it });
  }
  if (o.sections.audio) {
    const it = [];
    if (o.micFilters) it.push(`Microfone${info.mic ? ` “${info.mic}”` : ''}: supressão de ruído, noise gate, compressor e limitador (ajuste ${{ normal: 'padrão', baixa: 'para voz baixa ou microfone longe', barulho: 'para ambiente barulhento' }[o.micPreset]}).`);
    if (o.alertsMonitor) it.push('Alertas tocam no seu fone também (monitorar e transmitir).');
    if (!it.length) it.push('Nada no áudio.');
    out.push({ sec: 'Áudio', items: it });
  }
  if (o.sections.extras) {
    const it = [];
    if (o.transition) it.push(`Transição “${transition.STINGER_NAME}” como padrão.`);
    if (o.hotkeys) it.push('Atalhos Ctrl+Alt+1…0 para trocar de cena.');
    it.push(`Termina na cena “${sceneName(o.startScene)}”.`);
    out.push({ sec: 'Extras', items: it });
  }
  return out;
}

/* ------------------------------------------------------------------ execução */
function makeOps(call, io) {
  const tryCall = async (req, data) => { try { return (await call(req, data)) || {}; } catch (e) { return { error: e.message }; } };
  const inputExists = async (name) => !(await tryCall('GetInputSettings', { inputName: name })).error;
  async function ensureInput(scene, name, kind, settings, enabled = true) {
    if (await inputExists(name)) {
      if (settings) await tryCall('SetInputSettings', { inputName: name, inputSettings: settings, overlay: true });
      const { sceneItems = [] } = await call('GetSceneItemList', { sceneName: scene });
      const found = sceneItems.find((i) => i.sourceName === name);
      if (found) return found.sceneItemId;
      return (await call('CreateSceneItem', { sceneName: scene, sourceName: name, sceneItemEnabled: enabled })).sceneItemId;
    }
    return (await call('CreateInput', { sceneName: scene, inputName: name, inputKind: kind, inputSettings: settings || {}, sceneItemEnabled: enabled })).sceneItemId;
  }
  async function addSource(scene, source, enabled = true) {
    const { sceneItems = [] } = await call('GetSceneItemList', { sceneName: scene });
    const found = sceneItems.find((i) => i.sourceName === source);
    if (found) return found.sceneItemId;
    return (await call('CreateSceneItem', { sceneName: scene, sourceName: source, sceneItemEnabled: enabled })).sceneItemId;
  }
  async function place(scene, id, { x = 0, y = 0, w, h, bounds = 'OBS_BOUNDS_SCALE_INNER', align = 5 } = {}) {
    const t = { positionX: x, positionY: y, rotation: 0, alignment: align };
    if (w && h) Object.assign(t, { boundsType: bounds, boundsWidth: w, boundsHeight: h, boundsAlignment: 0 });
    await call('SetSceneItemTransform', { sceneName: scene, sceneItemId: id, sceneItemTransform: t });
  }
  async function ensureScene(name) { const r = await tryCall('CreateScene', { sceneName: name }); if (r.error && !/exist/i.test(r.error)) throw new Error(r.error); }
  return { tryCall, inputExists, ensureInput, addSource, place, ensureScene };
}
const browser = (url, width, height, extra = {}) => ({ url: `${BASE_URL()}${url}`, width, height, fps: 60, fps_custom: true, reroute_audio: true, shutdown: false, restart_when_active: false, css: 'body { background-color: rgba(0,0,0,0); margin: 0; overflow: hidden; }', ...extra });

async function setupProfile(call, o, r, io) {
  const { tryCall } = makeOps(call, io);
  io.step(`Perfil “${o.profileName}”`);
  const { currentProfileName: previous, profiles = [] } = await call('GetProfileList');
  if (!profiles.includes(o.profileName)) { await call('CreateProfile', { profileName: o.profileName }); io.log('Perfil criado.'); }
  else { await call('SetCurrentProfile', { profileName: o.profileName }); io.log('Perfil já existia: atualizando.'); }
  const P = (c, n, v) => call('SetProfileParameter', { parameterCategory: c, parameterName: n, parameterValue: String(v) });
  const v = await tryCall('SetVideoSettings', { baseWidth: r.W, baseHeight: r.H, outputWidth: r.OW, outputHeight: r.OH, fpsNumerator: r.fps, fpsDenominator: 1 });
  if (v.error) io.warn('Não deu para mudar a resolução agora (feche as janelas de configuração do OBS e rode de novo): ' + v.error);
  await P('Video', 'ScaleType', 'lanczos');
  await P('Video', 'ColorFormat', 'NV12'); await P('Video', 'ColorSpace', '709'); await P('Video', 'ColorRange', 'Partial');
  await P('Video', 'AutoRemux', o.recFormat === 'mkv' ? 'true' : 'false');
  await P('Output', 'Mode', 'Advanced');
  await P('Output', 'Reconnect', 'true'); await P('Output', 'RetryDelay', '2'); await P('Output', 'MaxRetries', '25');
  await P('Stream1', 'EnableMultitrackVideo', 'false');
  await P('AdvOut', 'Encoder', r.streamEnc);
  await P('AdvOut', 'ApplyServiceSettings', 'true');
  await P('AdvOut', 'TrackIndex', '1');
  await P('AdvOut', 'Track1Bitrate', '160');
  if (o.record) {
    await P('AdvOut', 'RecType', 'Standard');
    const recDir = recDirOf(o);
    try { fs.mkdirSync(recDir, { recursive: true }); } catch (e) { io.warn(`Não consegui criar a pasta de gravação ${recDir}: ${e.message}`); }
    await P('AdvOut', 'RecFilePath', recDir);
    await P('AdvOut', 'RecFormat2', o.recFormat);
    await P('AdvOut', 'RecEncoder', r.recEnc);
    await P('AdvOut', 'RecTracks', '1');
    await P('AdvOut', 'RecRescale', 'false');
  }
  await P('AdvOut', 'RecRB', o.replay ? 'true' : 'false');
  if (o.replay) { await P('AdvOut', 'RecRBTime', String(o.replaySec)); await P('AdvOut', 'RecRBSize', String(Math.max(512, Math.round(o.replaySec * 34)))); await P('SimpleOutput', 'RecRBPrefix', 'Clipe'); }
  await P('Output', 'FilenameFormatting', '%CCYY-%MM-%DD %hh-%mm-%ss');
  await P('Audio', 'SampleRate', '48000'); await P('Audio', 'ChannelSetup', 'Stereo');
  io.log(`Vídeo ${r.W}×${r.H} → ${r.OW}×${r.OH} a ${r.fps} fps (Lanczos), saída avançada, ${FAMILY_NAME[r.family]}.`);

  // Os JSON dos encoders só podem ser gravados com o perfil inativo (o OBS sobrescreveria): estaciona em outro perfil.
  await wait(500);
  const lyzDir = profileDirOf(o.profileName);
  let other = previous !== o.profileName ? previous : profiles.find((p) => p !== o.profileName), temp = false;
  if (!other) { other = 'Lyzard (temporário)'; temp = true; await tryCall('CreateProfile', { profileName: other }); }
  else await call('SetCurrentProfile', { profileName: other });
  await wait(800);
  try {
    if (!lyzDir) { io.warn('Pasta do perfil não encontrada; ajuste o encoder à mão (Documentação/OBS-SETUP.md).'); return; }
    const prevDir = temp ? null : profileDirOf(other);
    for (const f of ['service.json', 'obs-multi-rtmp.json']) {
      if (!prevDir) break;
      const from = path.join(prevDir, f);
      if (fs.existsSync(from) && !fs.existsSync(path.join(lyzDir, f))) { fs.copyFileSync(from, path.join(lyzDir, f)); io.log(`Copiado ${f} do perfil “${other}” (as chaves continuam só no OBS).`); }
    }
    const enc = encoderSettings(r, o.bitrate);
    fs.writeFileSync(path.join(lyzDir, 'streamEncoder.json'), JSON.stringify(enc.stream));
    if (o.record) fs.writeFileSync(path.join(lyzDir, 'recordEncoder.json'), JSON.stringify(enc.record));
    io.log(`Transmissão: H.264 ${o.bitrate} kbps CBR, keyframe 2 s.${o.record ? ` Gravação: ${r.recCodec.toUpperCase()} qualidade ${r.q}.` : ''}`);
    if (o.replay) {
      try { setIniKey(path.join(lyzDir, 'basic.ini'), 'Hotkeys', 'ReplayBuffer', JSON.stringify({ 'ReplayBuffer.Save': [{ control: true, alt: true, key: 'OBS_KEY_C' }] })); io.log(`Replay buffer: últimos ${o.replaySec} s, Ctrl+Alt+C salva o clipe.`); }
      catch (e) { io.warn('Não foi possível gravar o atalho do replay buffer: ' + e.message); }
    }
  } finally {
    await call('SetCurrentProfile', { profileName: o.profileName });
    if (temp) { await wait(300); await tryCall('RemoveProfile', { profileName: other }); }
  }
}

async function setupScenes(call, o, r, info, io) {
  const ops = makeOps(call, io); const { tryCall, ensureInput, addSource, place, ensureScene, inputExists } = ops;
  const { W, H } = r; const K = W / 1920, U = W / 2560;
  io.step('Coleção de cenas “Lyzard”');
  const { sceneCollections = [], currentSceneCollectionName } = await call('GetSceneCollectionList');
  if (!sceneCollections.includes('Lyzard')) { await call('CreateSceneCollection', { sceneCollectionName: 'Lyzard' }); io.log('Coleção criada.'); }
  else { if (currentSceneCollectionName !== 'Lyzard') await call('SetCurrentSceneCollection', { sceneCollectionName: 'Lyzard' }); io.log('Coleção já existia: completando e atualizando.'); }
  await wait(1200);

  // Áudio global: reaproveita os dispositivos do OBS de antes
  const special = await tryCall('GetSpecialInputs');
  if (special.mic1 && info.prev?.micSettings) await tryCall('SetInputSettings', { inputName: special.mic1, inputSettings: info.prev.micSettings, overlay: true });
  if (special.desktop1 && info.prev?.deskSettings) await tryCall('SetInputSettings', { inputName: special.desktop1, inputSettings: info.prev.deskSettings, overlay: true });

  const gpKeys = ['tl', 'tr', 'bl', 'br'].filter((k) => o.scenes[k] && o.webcam);
  const want = [...(o.webcam && (gpKeys.length || o.scenes.chatting) ? [S.webcamComp] : []), ...gpKeys.map((k) => S.gameplay[k]), ...(o.scenes.nocam ? [S.nocam] : []),
    ...['starting', 'brb', 'chatting', 'intermission', 'ending', 'offline'].filter((k) => o.scenes[k]).map((k) => S[k])];
  for (const n of want) await ensureScene(n);
  // as fontes de alerta precisam de uma cena para nascer; usa a primeira que existir
  if (!want.length) { io.warn('Nenhuma cena marcada.'); return; }

  // ---- Webcam (câmera com máscara chanfrada + moldura, ocupando o canvas da cena aninhada)
  if (o.webcam && want.includes(S.webcamComp)) {
    const camSettings = o.webcamDevice ? { video_device_id: o.webcamDevice } : info.prev?.camSettings;
    const camKind = info.prev?.camKind || 'dshow_input';
    const camId = await ensureInput(S.webcamComp, I.cam, camKind, camSettings || undefined);
    await place(S.webcamComp, camId, { x: 0, y: 0, w: W, h: H, bounds: 'OBS_BOUNDS_SCALE_OUTER' });
    const maskPath = path.join(ROOT(), 'Overlays', 'Webcam-Frame', 'webcam-mask-1440p.png');
    let mask = await tryCall('CreateSourceFilter', { sourceName: I.cam, filterName: 'Recorte Lyzard', filterKind: 'mask_filter_v2', filterSettings: { type: 'mask_alpha_filter.effect', image_path: maskPath } });
    if (mask.error && !/exist/i.test(mask.error)) mask = await tryCall('CreateSourceFilter', { sourceName: I.cam, filterName: 'Recorte Lyzard', filterKind: 'mask_filter', filterSettings: { type: 'mask_alpha_filter.effect', image_path: maskPath } });
    if (mask.error && /exist/i.test(mask.error)) await tryCall('SetSourceFilterSettings', { sourceName: I.cam, filterName: 'Recorte Lyzard', filterSettings: { image_path: maskPath } });
    const frameId = await ensureInput(S.webcamComp, I.frame, 'browser_source', browser('/overlay/webcam-frame', 1920, 1080));
    await place(S.webcamComp, frameId, { x: 0, y: 0, w: W, h: H, bounds: 'OBS_BOUNDS_STRETCH' });
    io.log(`Webcam${o.webcamDevice ? ` “${o.webcamDevice.split(':')[0]}”` : info.prev?.camName ? ` “${info.prev.camName}” (a que já estava no OBS)` : ''} com moldura e cantos recortados.`);
  }

  // ---- Fontes compartilhadas: jogo (placa embaixo, captura de jogo por cima: ela fica transparente sem jogo aberto)
  const gameScenes = [...gpKeys.map((k) => S.gameplay[k]), ...(o.scenes.nocam ? [S.nocam] : [])];
  if (gameScenes.length) {
    const first = gameScenes[0];
    if (o.gameCard) {
      const id = await ensureInput(first, I.card, 'dshow_input', { ...(o.cardDevice ? { video_device_id: o.cardDevice } : {}), deactivate_when_not_showing: false });
      await place(first, id, { x: 0, y: 0, w: W, h: H });
      io.log(`Placa de captura${o.cardDevice ? ` “${o.cardDevice.split(':')[0]}”` : ' (escolha o aparelho nas propriedades da fonte “Placa de Captura”)'} em tela cheia.`);
    }
    if (o.gamePc) {
      const id = await ensureInput(first, I.game, 'game_capture', { capture_mode: 'any_fullscreen', capture_cursor: false, allow_transparency: false, hook_rate: 1 });
      await place(first, id, { x: 0, y: 0, w: W, h: H });
    }
  }
  const alertBox = { w: Math.round(922 * U), h: Math.round(259 * U) };
  // Alertas: cada fonte nasce direto na primeira cena que a usa (no OBS, tirar o último item de uma fonte apaga a fonte).
  // Elas desligam quando não estão visíveis: nunca há som duplicado.
  const ALIGN = { [I.alertsL]: 'left', [I.alertsR]: 'right', [I.alertsC]: 'center' };
  const addAlerts = (scene, name) => ensureInput(scene, name, 'browser_source', browser(`/overlay/alerts?align=${ALIGN[name]}`, 1280, 360, { shutdown: true }));

  // ---- Gameplay
  const camW = Math.round(W * 0.235), camH = Math.round(camW * 9 / 16), M = Math.round(64 * U);
  const camPos = { tl: [M, M], tr: [W - M - camW, M], bl: [M, H - M - camH], br: [W - M - camW, H - M - camH] };
  for (const k of [...gpKeys, ...(o.scenes.nocam ? ['nocam'] : [])]) {
    const scene = k === 'nocam' ? S.nocam : S.gameplay[k];
    if (o.gameCard) { const c = await addSource(scene, I.card); await place(scene, c, { x: 0, y: 0, w: W, h: H }); }
    if (o.gamePc) { const g = await addSource(scene, I.game); await place(scene, g, { x: 0, y: 0, w: W, h: H }); }
    if (k !== 'nocam') { const c = await addSource(scene, S.webcamComp); await place(scene, c, { x: camPos[k][0], y: camPos[k][1], w: camW, h: camH, bounds: 'OBS_BOUNDS_STRETCH' }); }
    const ovKey = k === 'nocam' ? 'tl' : k;
    const ovName = `Lyzard • Gameplay (${k === 'nocam' ? 'sem webcam' : k.toUpperCase()})`;
    const ov = await ensureInput(scene, ovName, 'browser_source', browser(`/overlay/gameplay-${ovKey}`, W, H)); await place(scene, ov, { x: 0, y: 0, w: W, h: H });
    const right = k === 'tl' || k === 'bl' || k === 'nocam'; // alertas no lado oposto da webcam
    const a = await addAlerts(scene, right ? I.alertsR : I.alertsL);
    await place(scene, a, { x: right ? W - M - alertBox.w : M, y: Math.round(150 * K), w: alertBox.w, h: alertBox.h });
    if (o.chat !== 'nao') {
      const show = o.chat === 'visivel';
      const ch = await ensureInput(scene, I.chat, 'browser_source', browser('/overlay/chat?opacity=0.7', 600, 900), show);
      await tryCall('SetSceneItemEnabled', { sceneName: scene, sceneItemId: ch, sceneItemEnabled: show });
      const chatW = Math.round(camW * 0.8), chatH = Math.round(chatW * 1.5);
      const pos = k === 'nocam' ? [M, Math.round(H * 0.3)] : camPos[k];
      await place(scene, ch, { x: pos[0], y: k === 'nocam' ? pos[1] : k.startsWith('t') ? pos[1] + camH + 24 : pos[1] - chatH - 24, w: chatW, h: chatH });
    }
    io.log(`${scene}: ${[o.gameCard && 'placa', o.gamePc && 'jogo', k !== 'nocam' && 'webcam', 'camada', 'alertas', o.chat !== 'nao' && `chat${o.chat === 'oculto' ? ' (oculto)' : ''}`].filter(Boolean).join(' + ')}.`);
  }

  // ---- Telas cheias
  const full = async (scene, key, url, extra) => { const id = await ensureInput(scene, `Lyzard • ${key}`, 'browser_source', browser(url, W, H, extra)); await place(scene, id, { x: 0, y: 0, w: W, h: H }); };
  const alertsTop = async (scene, y = Math.round(40 * U)) => { const a = await addAlerts(scene, I.alertsC); await place(scene, a, { x: Math.round((W - alertBox.w) / 2), y, w: alertBox.w, h: alertBox.h }); };
  const made = [];
  if (o.scenes.starting) { await full(S.starting, 'Starting Soon', '/overlay/starting', { restart_when_active: true }); await alertsTop(S.starting); made.push(S.starting); }
  if (o.scenes.brb) { await full(S.brb, 'Be Right Back', '/overlay/brb', { restart_when_active: true }); await alertsTop(S.brb); made.push(S.brb); }
  if (o.scenes.chatting) {
    await full(S.chatting, 'Just Chatting', '/overlay/chatting');
    if (o.webcam) { const c = await addSource(S.chatting, S.webcamComp); await place(S.chatting, c, { x: Math.round(72 * K), y: Math.round(150 * K), w: Math.round(1216 * K), h: Math.round(684 * K), bounds: 'OBS_BOUNDS_STRETCH' }); }
    await alertsTop(S.chatting, Math.round(150 * K) + 24); made.push(S.chatting);
  }
  if (o.scenes.intermission) { await full(S.intermission, 'Intervalo', '/overlay/intermission'); await alertsTop(S.intermission); made.push(S.intermission); }
  if (o.scenes.ending) { await full(S.ending, 'Encerramento', '/overlay/ending'); await alertsTop(S.ending); made.push(S.ending); }
  if (o.scenes.offline) { await full(S.offline, 'Offline', '/overlay/offline'); made.push(S.offline); }
  if (made.length) io.log(`${made.join(', ')} prontas.`);

  if (o.alertsMonitor && o.sections.audio) for (const n of Object.keys(ALIGN)) await tryCall('SetInputAudioMonitorType', { inputName: n, monitorType: 'OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT' });

  // Remove a cena vazia padrão criada pelo OBS ("Cena"/"Scene"), só se estiver vazia
  const { scenes = [] } = await tryCall('GetSceneList');
  for (const sc of scenes) if (/^(Cena|Scene)( \d+)?$/.test(sc.sceneName)) { const { sceneItems = [] } = await tryCall('GetSceneItemList', { sceneName: sc.sceneName }); if (!sceneItems.length) await tryCall('RemoveScene', { sceneName: sc.sceneName }); }
}

async function setupAudio(call, o, io) {
  const { tryCall } = makeOps(call, io);
  const special = await tryCall('GetSpecialInputs'); const mic = special.mic1;
  if (o.micFilters) {
    if (!mic) { io.warn('Microfone não encontrado no OBS. Escolha em Configurações → Áudio → Microfone/Auxiliar e rode de novo.'); }
    else {
      io.step(`Filtros do microfone (“${mic}”)`);
      const p = MIC_PRESETS[o.micPreset] || MIC_PRESETS.normal;
      const filters = [
        ['1 • Supressão de ruído', 'noise_suppress_filter_v2', { method: 'rnnoise' }],
        ['2 • Noise gate', 'noise_gate_filter', { open_threshold: p.gate[0], close_threshold: p.gate[1], attack_time: 25, hold_time: 200, release_time: 150 }],
        ['3 • Compressor', 'compressor_filter', { ratio: p.comp.ratio, threshold: p.comp.threshold, attack_time: 6, release_time: 60, output_gain: p.comp.output_gain }],
        ['4 • Limitador', 'limiter_filter', { threshold: -2.0, release_time: 60 }],
      ];
      for (const [name, kind, settings] of filters) {
        const r = await tryCall('CreateSourceFilter', { sourceName: mic, filterName: name, filterKind: kind, filterSettings: settings });
        if (r.error && /exist/i.test(r.error)) await tryCall('SetSourceFilterSettings', { sourceName: mic, filterName: name, filterSettings: settings });
        if (r.error && !/exist/i.test(r.error)) io.warn(`${name}: ${r.error}`); else io.log(name);
      }
      await tryCall('SetInputAudioMonitorType', { inputName: mic, monitorType: 'OBS_MONITORING_TYPE_NONE' });
    }
  }
  if (o.alertsMonitor) for (const n of [I.alertsL, I.alertsR, I.alertsC]) await tryCall('SetInputAudioMonitorType', { inputName: n, monitorType: 'OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT' });
}

/**
 * Aponta para esta instalação os arquivos que o OBS usa de outra cópia do Lyzard (ex.: a pasta do projeto no OneDrive,
 * de quando o Configurar-OBS.bat rodou de lá): máscara da webcam, vídeos de transição, imagens. Só troca caminhos
 * de uma pasta "Lyzard…" cujo arquivo existe aqui. Devolve quantos trocou.
 */
function relinkPaths(json, root = ROOT()) {
  let n = 0; const here = path.resolve(root).toLowerCase();
  const fix = (v) => {
    if (typeof v !== 'string' || v.length > 600) return v;
    const m = /^(.*?)[\\/](Branding|Overlays|OBS)[\\/](.+)$/i.exec(v);
    if (!m || !/^([a-z]:|\\\\|\/)/i.test(m[1]) || !/lyzard/i.test(m[1])) return v;
    if (path.resolve(m[1]).toLowerCase() === here) return v;
    const rest = m[3].split(/[\\/]/); const target = path.join(root, m[2], ...rest);
    if (!fs.existsSync(target)) return v;
    n++; return v.includes('/') && !v.includes('\\') ? target.replace(/\\/g, '/') : target;
  };
  const walk = (o) => { if (Array.isArray(o)) o.forEach((x, i) => { if (x && typeof x === 'object') walk(x); else o[i] = fix(x); }); else if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (o[k] && typeof o[k] === 'object') walk(o[k]); else o[k] = fix(o[k]); } };
  walk(json); return n;
}

/** Edita o objeto da coleção: caminhos desta instalação, transição stinger e atalhos de cena */
function patchCollection(o, io) {
  return (json) => {
    const n = relinkPaths(json); if (n) io.log(`${n} arquivo${n > 1 ? 's' : ''} do OBS apontado${n > 1 ? 's' : ''} para esta instalação (${ROOT()}).`);
    if (o.sections.extras && o.transition) { try { transition.applyStinger(json); } catch (e) { io.warn(e.message + ' (mantida a transição atual)'); } }
    if (o.sections.extras && o.hotkeys) for (const s of SCENE_LIST.filter((x) => x.hotkey)) {
      const src = (json.sources || []).find((x) => x.id === 'scene' && x.name === s.name);
      if (src) { src.hotkeys = src.hotkeys || {}; src.hotkeys['OBSBasic.SelectScene'] = [{ control: true, alt: true, key: `OBS_KEY_${s.hotkey}` }]; }
    }
    return json;
  };
}

/** Lê os dispositivos do OBS de antes (webcam, microfone, áudio do desktop) para reaproveitar na coleção nova */
async function previousDevices(call) {
  const prev = {};
  try {
    const sp = await call('GetSpecialInputs');
    if (sp.mic1) prev.micSettings = (await call('GetInputSettings', { inputName: sp.mic1 })).inputSettings;
    if (sp.desktop1) prev.deskSettings = (await call('GetInputSettings', { inputName: sp.desktop1 })).inputSettings;
    const { inputs = [] } = await call('GetInputList');
    const vids = inputs.filter((i) => i.inputKind === 'dshow_input' || i.unversionedInputKind === 'dshow_input');
    let cam = null;
    for (const v of vids) { const s = (await call('GetInputSettings', { inputName: v.inputName })).inputSettings || {}; const n = String(s.video_device_id || '').split(':')[0]; if (devKind(`${n} ${v.inputName}`) !== 'placa' && v.inputName !== I.card) { cam = { v, s, n }; break; } }
    if (cam) { prev.camKind = cam.v.inputKind; prev.camSettings = cam.s; prev.camName = cam.n || cam.v.inputName; }
  } catch { /* segue com padrões */ }
  return prev;
}

/**
 * Configura o OBS com as opções o. call = obs-websocket; io = { step, log, warn }.
 * Retorna um resumo. Recusa se estiver ao vivo ou gravando.
 */
async function run(call, opts, io) {
  const o = clean(opts);
  const st = await call('GetStreamStatus'); const rc = await call('GetRecordStatus');
  if (st?.outputActive || rc?.outputActive) throw new Error('Pare a transmissão e a gravação antes de configurar o OBS.');
  const info = await detect(call, { probe: false });
  const r = resolve(o, info);
  io.step('Backup');
  io.log('Salvo em ' + backup());
  info.prev = await previousDevices(call);
  if (info.prev.camName && o.webcam && !o.webcamDevice) io.log(`Webcam encontrada: “${info.prev.camName}”, será reaproveitada.`);
  if (o.sections.profile) await setupProfile(call, o, r, io);
  if (o.sections.scenes) await setupScenes(call, o, r, info, io);
  else if (o.sections.audio || o.sections.extras) {
    const { sceneCollections = [], currentSceneCollectionName } = await call('GetSceneCollectionList');
    if (sceneCollections.includes('Lyzard') && currentSceneCollectionName !== 'Lyzard') { await call('SetCurrentSceneCollection', { sceneCollectionName: 'Lyzard' }); await wait(1200); }
  }
  if (o.sections.audio) await setupAudio(call, o, io);
  if (o.sections.scenes || o.sections.extras) {
    io.step([o.sections.extras && o.hotkeys && 'Atalhos de cena (Ctrl+Alt+1…0)', o.sections.extras && o.transition && `transição “${transition.STINGER_NAME}”`, 'arquivos desta instalação'].filter(Boolean).join(', '));
    try {
      const res = await transition.editCollectionOffline(call, 'Lyzard', patchCollection(o, io));
      io.log(`Gravado em ${path.basename(res.file)}.${res.parkedOn ? ` (o OBS passou 2 s na coleção “${res.parkedOn}” para liberar o arquivo)` : ''}`);
      if (o.sections.extras && o.transition) await call('SetCurrentSceneTransition', { transitionName: transition.STINGER_NAME }).catch(() => {});
    } catch (e) { io.warn('Não foi possível gravar atalhos/transição: ' + e.message); }
  }
  if (o.sections.extras || o.sections.scenes) await call('SetCurrentProgramScene', { sceneName: sceneName(o.startScene) }).catch(() => {});
  return { ok: true, profile: o.sections.profile ? o.profileName : null, collection: o.sections.scenes ? 'Lyzard' : null, video: `${r.W}x${r.H}→${r.OW}x${r.OH}@${r.fps}`, encoder: r.family };
}

/* ------------------------------------------------------------------ tarefa do painel (com progresso) */
let job = null;
function start(call, opts) {
  if (job && job.running) throw Object.assign(new Error('A configuração já está rodando.'), { status: 409 });
  job = { id: Date.now().toString(36), running: true, startedAt: Date.now(), lines: [], result: null, error: null };
  const push = (kind) => (text) => job.lines.push({ kind, text: String(text), at: Date.now() });
  const io = { step: push('step'), log: push('log'), warn: push('warn') };
  const j = job;
  run(call, opts, io).then((r) => { j.result = r; j.lines.push({ kind: 'ok', text: 'OBS configurado ✓', at: Date.now() }); })
    .catch((e) => { j.error = e.message; j.lines.push({ kind: 'error', text: e.message, at: Date.now() }); })
    .finally(() => { j.running = false; j.endedAt = Date.now(); });
  return status();
}
function status(since = 0) { return job ? { id: job.id, running: job.running, startedAt: job.startedAt, endedAt: job.endedAt || null, result: job.result, error: job.error, total: job.lines.length, lines: job.lines.slice(since) } : { running: false, lines: [], total: 0 }; }

module.exports = { backupRoot, relinkPaths, S, I, SCENE_LIST, DEFAULTS, ENUMS, RANGES, clean, detect, resolve, plan, run, start, status, backup, listBackups, restore, obsRunning, gpuInfo, encoderSettings, setIniKey, profileDirOf, videoDevices, FAMILY_NAME, _resetGpu: () => { gpuCache = null; } };
