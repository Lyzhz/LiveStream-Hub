'use strict';
/** Roda scripts/setup-obs.js contra um OBS simulado (protocolo obs-websocket v5, com senha). */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { WebSocketServer } = require('ws');
const test = require('node:test');
const assert = require('node:assert/strict');

const PASSWORD = 'senha-de-teste';
const appdata = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-appdata-'));
const basic = path.join(appdata, 'obs-studio', 'basic');
fs.mkdirSync(path.join(basic, 'profiles', 'Sem_nome'), { recursive: true });
fs.mkdirSync(path.join(basic, 'scenes'), { recursive: true });
fs.writeFileSync(path.join(basic, 'profiles', 'Sem_nome', 'basic.ini'), '﻿[General]\nName=Sem nome\n');
fs.writeFileSync(path.join(basic, 'profiles', 'Sem_nome', 'service.json'), '{"type":"rtmp_common","settings":{"service":"Twitch"}}');
fs.writeFileSync(path.join(basic, 'scenes', 'Sem_nome_2.json'), JSON.stringify({ name: 'Sem nome 2', sources: [] }));

const obs = {
  profiles: ['Sem nome'], profile: 'Sem nome', params: {},
  collections: ['Sem nome 2'], collection: 'Sem nome 2',
  scenes: {}, inputs: { 'Dispositivo de captura de vídeo': { kind: 'dshow_input', settings: { video_device_id: 'fifine' } }, 'Mic/Aux': { kind: 'wasapi_input_capture', settings: { device_id: 'mic-1' } }, 'Áudio do desktop': { kind: 'wasapi_output_capture', settings: { device_id: 'default' } } },
  filters: {}, monitor: {}, video: null, transition: null, program: null, log: [],
};
let nextId = 1;
const slug = (n) => n.replace(/\s+/g, '_');
function writeCollectionFile(name) {
  const sources = Object.keys(obs.scenes).map((s) => ({ id: 'scene', name: s, hotkeys: {} }));
  fs.writeFileSync(path.join(basic, 'scenes', slug(name) + '.json'), JSON.stringify({ name, sources }));
}
const R = {
  GetStreamStatus: () => ({ outputActive: false }), GetRecordStatus: () => ({ outputActive: false }),
  GetSceneCollectionList: () => ({ currentSceneCollectionName: obs.collection, sceneCollections: obs.collections }),
  GetProfileList: () => ({ currentProfileName: obs.profile, profiles: obs.profiles }),
  CreateProfile: ({ profileName }) => { obs.profiles.push(profileName); obs.profile = profileName; const d = path.join(basic, 'profiles', slug(profileName)); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'basic.ini'), `\uFEFF[General]\nName=${profileName}\n`); },
  SetCurrentProfile: ({ profileName }) => { obs.profile = profileName; },
  SetProfileParameter: (d) => { obs.params[`${d.parameterCategory}.${d.parameterName}`] = d.parameterValue; },
  SetVideoSettings: (d) => { obs.video = d; },
  GetSpecialInputs: () => ({ desktop1: 'Áudio do desktop', mic1: 'Mic/Aux' }),
  GetInputList: () => ({ inputs: Object.entries(obs.inputs).map(([n, v]) => ({ inputName: n, inputKind: v.kind })) }),
  GetInputSettings: ({ inputName }) => { if (!obs.inputs[inputName]) throw new Error('not found'); return { inputSettings: obs.inputs[inputName].settings }; },
  SetInputSettings: ({ inputName, inputSettings }) => { if (!obs.inputs[inputName]) throw new Error('not found'); Object.assign(obs.inputs[inputName].settings, inputSettings); },
  CreateSceneCollection: ({ sceneCollectionName }) => { obs.collections.push(sceneCollectionName); obs.collection = sceneCollectionName; obs.scenes = { Cena: [] }; for (const k of Object.keys(obs.inputs)) if (!['Mic/Aux', 'Áudio do desktop'].includes(k)) delete obs.inputs[k]; },
  SetCurrentSceneCollection: ({ sceneCollectionName }) => { if (obs.collection === 'Lyzard') writeCollectionFile('Lyzard'); obs.collection = sceneCollectionName; },
  CreateScene: ({ sceneName }) => { if (obs.scenes[sceneName]) throw new Error('already exists'); obs.scenes[sceneName] = []; },
  RemoveScene: ({ sceneName }) => { delete obs.scenes[sceneName]; },
  GetSceneList: () => ({ scenes: Object.keys(obs.scenes).map((s) => ({ sceneName: s })) }),
  GetSceneItemList: ({ sceneName }) => ({ sceneItems: obs.scenes[sceneName] }),
  CreateInput: ({ sceneName, inputName, inputKind, inputSettings, sceneItemEnabled }) => { if (obs.inputs[inputName]) throw new Error('already exists'); obs.inputs[inputName] = { kind: inputKind, settings: inputSettings }; const id = nextId++; obs.scenes[sceneName].push({ sceneItemId: id, sourceName: inputName, enabled: sceneItemEnabled !== false }); return { sceneItemId: id }; },
  CreateSceneItem: ({ sceneName, sourceName, sceneItemEnabled }) => { if (!obs.inputs[sourceName] && !obs.scenes[sourceName]) throw new Error('no source'); const id = nextId++; obs.scenes[sceneName].push({ sceneItemId: id, sourceName, enabled: sceneItemEnabled !== false }); return { sceneItemId: id }; },
  // como no OBS de verdade: tirar o último item de uma fonte apaga a fonte
  RemoveSceneItem: ({ sceneName, sceneItemId }) => {
    const it = obs.scenes[sceneName].find((i) => i.sceneItemId === sceneItemId);
    obs.scenes[sceneName] = obs.scenes[sceneName].filter((i) => i.sceneItemId !== sceneItemId);
    if (it && obs.inputs[it.sourceName] && !Object.values(obs.scenes).some((l) => l.some((i) => i.sourceName === it.sourceName))) delete obs.inputs[it.sourceName];
  },
  SetSceneItemTransform: ({ sceneName, sceneItemId, sceneItemTransform }) => { const it = obs.scenes[sceneName].find((i) => i.sceneItemId === sceneItemId); it.t = sceneItemTransform; },
  SetSceneItemEnabled: ({ sceneName, sceneItemId, sceneItemEnabled }) => { obs.scenes[sceneName].find((i) => i.sceneItemId === sceneItemId).enabled = sceneItemEnabled; },
  CreateSourceFilter: ({ sourceName, filterName, filterKind, filterSettings }) => { (obs.filters[sourceName] ||= []).push({ filterName, filterKind, filterSettings }); },
  SetSourceFilterSettings: () => ({}),
  SetInputAudioMonitorType: ({ inputName, monitorType }) => { obs.monitor[inputName] = monitorType; },
  GetSceneTransitionList: () => ({ transitions: [{ transitionName: 'Esmaecer', transitionKind: 'fade_transition' }, { transitionName: 'Corte', transitionKind: 'cut_transition' }] }),
  SetCurrentSceneTransition: ({ transitionName }) => { obs.transition = transitionName; },
  SetCurrentSceneTransitionDuration: () => ({}),
  SetCurrentProgramScene: ({ sceneName }) => { obs.program = sceneName; },
};

const msgpack = require('@msgpack/msgpack');
const wss = new WebSocketServer({ port: 0, handleProtocols: (protocols) => (protocols.has('obswebsocket.json') ? 'obswebsocket.json' : [...protocols][0]) });
const salt = crypto.randomBytes(8).toString('base64'), challenge = crypto.randomBytes(8).toString('base64');
const expected = crypto.createHash('sha256').update(crypto.createHash('sha256').update(PASSWORD + salt).digest('base64') + challenge).digest('base64');
wss.on('connection', (ws) => {
  const packed = ws.protocol === 'obswebsocket.msgpack';
  const out = (o) => ws.send(packed ? Buffer.from(msgpack.encode(o)) : JSON.stringify(o));
  out(({ op: 0, d: { obsWebSocketVersion: '5.5.0', rpcVersion: 1, authentication: { challenge, salt } } }));
  ws.on('message', (raw) => {
    const m = packed ? msgpack.decode(raw) : JSON.parse(raw);
    if (m.op === 1) { if (m.d.authentication !== expected) return ws.close(4009); return out({ op: 2, d: { negotiatedRpcVersion: 1 } }); }
    if (m.op === 6) {
      const { requestType, requestId, requestData } = m.d; obs.log.push(requestType);
      let responseData, status = { result: true, code: 100 };
      try { if (!R[requestType]) throw new Error('unknown ' + requestType); responseData = R[requestType](requestData || {}); }
      catch (e) { status = { result: false, code: 600, comment: e.message }; }
      out({ op: 7, d: { requestType, requestId, requestStatus: status, responseData } });
    }
  });
});

test('setup-obs.js configura perfil, coleção e cenas com backup', async (t) => {
  t.after(() => wss.close());
  const port = wss.address().port;
  const envFile = path.join(appdata, 'test.env'); fs.writeFileSync(envFile, '');
  const code = await new Promise((resolve) => {
    const p = spawn(process.execPath, ['scripts/setup-obs.js', '--yes'], { env: { ...process.env, APPDATA: appdata, USERPROFILE: appdata, OBS_WS_URL: `ws://127.0.0.1:${port}`, OBS_WS_PASSWORD: PASSWORD, LYZARD_ENV_FILE: envFile, LYZARD_BACKUP_DIR: path.join(appdata, 'backups'), LYZARD_DATA_DIR: path.join(appdata, 'd'), LYZARD_LOG_DIR: path.join(appdata, 'l') }, cwd: path.join(__dirname, '..') });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (c) => { if (c) console.log(out); resolve(c); });
  });
  assert.equal(code, 0);
  // vídeo e encoder
  assert.deepEqual([obs.video.baseWidth, obs.video.baseHeight, obs.video.outputWidth, obs.video.outputHeight, obs.video.fpsNumerator], [2560, 1440, 1920, 1080, 60]);
  assert.equal(obs.params['Video.ScaleType'], 'lanczos'); assert.equal(obs.params['AdvOut.RecFormat2'], 'mkv'); assert.equal(obs.params['Video.AutoRemux'], 'true');
  const prof = path.join(basic, 'profiles', 'Lyzard-RTX4060');
  const enc = JSON.parse(fs.readFileSync(path.join(prof, 'streamEncoder.json'), 'utf8'));
  assert.equal(enc.bitrate, 6000); assert.equal(enc.keyint_sec, 2); assert.equal(enc.rate_control, 'CBR');
  assert.ok(fs.existsSync(path.join(prof, 'service.json')), 'service.json copiado');
  // backup
  const backups = fs.readdirSync(path.join(appdata, 'backups'));
  assert.ok(fs.existsSync(path.join(appdata, 'backups', backups[0], 'profiles', 'Sem_nome', 'basic.ini')), 'perfil antigo copiado no backup');
  assert.ok(backups.length >= 1);
  // cenas independentes
  const names = Object.keys(obs.scenes);
  for (const n of ['Gameplay • Cam Sup. Esquerda', 'Gameplay • Cam Sup. Direita', 'Gameplay • Cam Inf. Esquerda', 'Gameplay • Cam Inf. Direita', 'Starting Soon', 'Be Right Back', 'Just Chatting', 'Intervalo', 'Encerramento', 'Offline', '[Lyzard] Webcam']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('Cena'), 'cena vazia padrão removida');
  const tl = obs.scenes['Gameplay • Cam Sup. Esquerda'].map((i) => i.sourceName);
  assert.deepEqual(tl.slice(0, 4), ['Captura de Jogo', '[Lyzard] Webcam', 'Lyzard • Gameplay (TL)', 'Lyzard • Alertas (dir.)']);
  const camItem = obs.scenes['Gameplay • Cam Inf. Direita'].find((i) => i.sourceName === '[Lyzard] Webcam');
  assert.ok(camItem.t.positionX > 1800 && camItem.t.positionY > 1000, 'webcam no canto inferior direito');
  // webcam reaproveitada + máscara + filtros de microfone + monitoramento dos alertas
  assert.equal(obs.inputs.Webcam.settings.video_device_id, 'fifine');
  assert.ok(obs.filters.Webcam.some((f) => f.filterName === 'Recorte Lyzard'));
  assert.deepEqual(obs.filters['Mic/Aux'].map((f) => f.filterKind), ['noise_suppress_filter_v2', 'noise_gate_filter', 'compressor_filter', 'limiter_filter']);
  assert.equal(obs.monitor['Lyzard • Alertas (centro)'], 'OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT');
  assert.equal(obs.inputs['Lyzard • Alertas (centro)'].settings.shutdown, true, 'alertas desligam quando ocultos (sem som duplicado)');
  assert.equal(obs.transition, 'Lyzard • Escamas', 'stinger vira a transição atual'); assert.equal(obs.program, 'Starting Soon');
  // atalhos gravados no JSON da coleção
  const coll = JSON.parse(fs.readFileSync(path.join(basic, 'scenes', 'Lyzard.json'), 'utf8'));
  assert.deepEqual(coll.sources.find((s) => s.name === 'Starting Soon').hotkeys['OBSBasic.SelectScene'], [{ control: true, alt: true, key: 'OBS_KEY_8' }]);
  // transição stinger como padrão da coleção
  const st = coll.transitions.find((x) => x.id === 'obs_stinger_transition');
  assert.equal(coll.current_transition, 'Lyzard • Escamas'); assert.equal(st.settings.transition_point, 530); assert.match(st.settings.path, /lyzard-stinger\.webm$/);
  // replay buffer ligado no perfil + atalho Ctrl+Alt+C no basic.ini (BOM preservado)
  assert.equal(obs.params['AdvOut.RecRB'], 'true'); assert.equal(obs.params['AdvOut.RecRBTime'], '60');
  const ini = fs.readFileSync(path.join(prof, 'basic.ini'), 'utf8');
  assert.ok(ini.startsWith('\uFEFF'), 'BOM mantido');
  assert.match(ini, /\[Hotkeys\][\s\S]*ReplayBuffer=\{"ReplayBuffer\.Save":\[\{"control":true,"alt":true,"key":"OBS_KEY_C"\}\]\}/);
  // coleção e perfil antigos intactos
  assert.ok(obs.collections.includes('Sem nome 2') && obs.profiles.includes('Sem nome'));

  // 2ª execução já estando na coleção Lyzard (caso que antes pulava a transição)
  assert.equal(obs.collection, 'Lyzard');
  const f = path.join(basic, 'scenes', 'Lyzard.json');
  const j = JSON.parse(fs.readFileSync(f, 'utf8')); delete j.transitions; delete j.current_transition; fs.writeFileSync(f, JSON.stringify(j));
  obs.transition = null;
  const code2 = await new Promise((resolve) => {
    const p = spawn(process.execPath, ['scripts/setup-obs.js', '--yes'], { env: { ...process.env, APPDATA: appdata, USERPROFILE: appdata, OBS_WS_URL: `ws://127.0.0.1:${port}`, OBS_WS_PASSWORD: PASSWORD, LYZARD_ENV_FILE: envFile, LYZARD_BACKUP_DIR: path.join(appdata, 'backups2'), LYZARD_DATA_DIR: path.join(appdata, 'd'), LYZARD_LOG_DIR: path.join(appdata, 'l') }, cwd: path.join(__dirname, '..') });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (c) => { if (c) console.log(out); resolve(c); });
  });
  assert.equal(code2, 0);
  const j2 = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(j2.current_transition, 'Lyzard • Escamas'); assert.ok(j2.transitions.some((x) => x.id === 'obs_stinger_transition'));
  assert.equal(obs.collection, 'Lyzard', 'voltou para a coleção Lyzard');
  assert.equal(obs.transition, 'Lyzard • Escamas');

  // 3ª execução com as escolhas do painel: sem webcam, console pela placa de captura + jogo no PC, cena sem webcam,
  // 1080p30, só perfil e cenas (sem áudio e sem extras)
  fs.mkdirSync(path.join(appdata, 'd3'), { recursive: true });
  fs.writeFileSync(path.join(appdata, 'd3', 'settings.json'), JSON.stringify({ obsSetup: {
    sections: { profile: true, scenes: true, audio: false, extras: false }, base: '1920x1080', output: '1920x1080', fps: 30, encoder: 'x264', bitrate: 4500, replay: false,
    webcam: false, gamePc: true, gameCard: true, cardDevice: 'Elgato HD60 X:dev', chat: 'nao', scenes: { nocam: true, brb: false },
  } }));
  obs.params = {}; delete obs.filters['Mic/Aux'];
  const code3 = await new Promise((resolve) => {
    const p = spawn(process.execPath, ['scripts/setup-obs.js', '--yes'], { env: { ...process.env, APPDATA: appdata, USERPROFILE: appdata, OBS_WS_URL: `ws://127.0.0.1:${port}`, OBS_WS_PASSWORD: PASSWORD, LYZARD_ENV_FILE: envFile, LYZARD_BACKUP_DIR: path.join(appdata, 'backups3'), LYZARD_DATA_DIR: path.join(appdata, 'd3'), LYZARD_LOG_DIR: path.join(appdata, 'l') }, cwd: path.join(__dirname, '..') });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (c) => { if (c) console.log(out); resolve(c); });
  });
  assert.equal(code3, 0);
  assert.deepEqual([obs.video.baseWidth, obs.video.baseHeight, obs.video.fpsNumerator], [1920, 1080, 30]);
  assert.equal(obs.params['AdvOut.Encoder'], 'obs_x264'); assert.equal(obs.params['AdvOut.RecRB'], 'false');
  assert.equal(JSON.parse(fs.readFileSync(path.join(prof, 'streamEncoder.json'), 'utf8')).bitrate, 4500);
  const nc = obs.scenes['Gameplay • Sem Webcam'].map((i) => i.sourceName);
  assert.deepEqual(nc.slice(0, 2), ['Placa de Captura', 'Captura de Jogo'], 'placa por baixo, captura de jogo por cima');
  assert.ok(!nc.includes('[Lyzard] Webcam') && !nc.includes('Lyzard • Chat'), 'sem webcam e sem chat');
  assert.equal(obs.inputs['Placa de Captura'].settings.video_device_id, 'Elgato HD60 X:dev');
  assert.ok(!obs.filters['Mic/Aux'], 'áudio desmarcado: filtros do microfone não mexidos');
  wss.close();
});
