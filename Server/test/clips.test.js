'use strict';
const { isolate } = require('./helpers');
isolate();
const test = require('node:test');
const assert = require('node:assert/strict');

test('clipes: liga o replay buffer se estiver desligado e salva quando ativo', async () => {
  const obs = require('../src/providers/obs');
  const calls = []; let active = false; let available = true;
  obs.connected = true;
  obs.obs.call = async (req) => {
    calls.push(req);
    if (req === 'GetReplayBufferStatus') { if (!available) throw new Error('604'); return { outputActive: active }; }
    if (req === 'StartReplayBuffer') { active = true; return {}; }
    if (req === 'SaveReplayBuffer') { setTimeout(() => obs.obs.emit('ReplayBufferSaved', { savedReplayPath: 'C:/Videos/Lyzard/Clipe 2026-11-22.mkv' }), 20); return {}; }
    return {};
  };
  const first = await obs.saveClip();
  assert.equal(first.started, true, 'primeiro clique liga o buffer');
  const second = await obs.saveClip();
  assert.equal(second.saved, true); assert.match(second.path, /Clipe .*\.mkv$/);
  assert.equal(obs.status().replay.lastClip.path, second.path);
  available = false;
  await assert.rejects(obs.saveClip(), /replay buffer está desativado/);
});

test('transições: lista, aplica e instala a Lyzard trocando de coleção e voltando', async () => {
  const fs = require('fs'); const path = require('path'); const os = require('os');
  const appdata = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-tr-')); process.env.APPDATA = appdata;
  const scenes = path.join(appdata, 'obs-studio', 'basic', 'scenes'); fs.mkdirSync(scenes, { recursive: true });
  const obs = require('../src/providers/obs');
  const st = { collection: 'Lyzard', transitions: [{ transitionName: 'Esmaecer', transitionKind: 'fade_transition', transitionFixed: false }], current: 'Esmaecer', switches: [] };
  obs.connected = true;
  obs.obs.call = async (req, d) => {
    switch (req) {
      case 'GetStreamStatus': case 'GetRecordStatus': return { outputActive: false };
      case 'GetSceneCollectionList': return { currentSceneCollectionName: st.collection, sceneCollections: ['Sem nome', 'Lyzard'] };
      case 'SetCurrentSceneCollection':
        st.switches.push(d.sceneCollectionName);
        if (st.collection === 'Lyzard') fs.writeFileSync(path.join(scenes, 'Lyzard.json'), JSON.stringify({ name: 'Lyzard', sources: [] }));
        if (d.sceneCollectionName === 'Lyzard') { const j = JSON.parse(fs.readFileSync(path.join(scenes, 'Lyzard.json'), 'utf8')); for (const t of j.transitions || []) if (!st.transitions.some((x) => x.transitionName === t.name)) st.transitions.push({ transitionName: t.name, transitionKind: t.id, transitionFixed: true }); st.current = j.current_transition || st.current; }
        st.collection = d.sceneCollectionName; return {};
      case 'GetSceneTransitionList': return { currentSceneTransitionName: st.current, transitions: st.transitions };
      case 'GetCurrentSceneTransition': return { transitionDuration: 300 };
      case 'SetCurrentSceneTransition': if (!st.transitions.some((x) => x.transitionName === d.transitionName)) throw new Error('not found'); st.current = d.transitionName; return {};
      default: return {};
    }
  };
  let t = await obs.transitions();
  assert.equal(t.lyzard.installed, false); assert.equal(t.current, 'Esmaecer');
  t = await obs.installStinger();
  assert.deepEqual(st.switches, ['Sem nome', 'Lyzard'], 'estaciona em outra coleção e volta');
  assert.equal(t.lyzard.installed, true); assert.equal(t.current, 'Lyzard • Escamas');
  t = await obs.setTransition('Esmaecer', 400);
  assert.equal(t.current, 'Esmaecer');
  st.collection = 'Lyzard';
  obs.obs.call = async (req) => (req === 'GetStreamStatus' ? { outputActive: true } : {});
  await assert.rejects(obs.installStinger(), /Pare a live/);
});

test('microfone: detecta, acompanha o mute do OBS e desmuta pelo painel', async () => {
  const obs = require('../src/providers/obs');
  const bus = require('../src/bus');
  let muted = true; const sent = [];
  const orig = bus.broadcast.bind(bus); bus.broadcast = (t, p) => { sent.push([t, { ...p }]); return orig(t, p); };
  obs.connected = true;
  obs.obs.call = async (req, d) => {
    if (req === 'GetSpecialInputs') return { mic1: 'Mic/Aux' };
    if (req === 'GetInputMute') return { inputMuted: muted };
    if (req === 'SetInputMute') { muted = d.inputMuted; return {}; }
    return {};
  };
  await obs.detectMic();
  assert.deepEqual(obs.status().mic, { name: 'Mic/Aux', muted: true });
  obs.obs.emit('InputMuteStateChanged', { inputName: 'Mic/Aux', inputMuted: false });
  assert.equal(obs.status().mic.muted, false);
  assert.ok(sent.some(([t, p]) => t === 'obs-mic' && p.muted === false), 'avisa o painel na hora');
  obs.obs.emit('InputMuteStateChanged', { inputName: 'Outro', inputMuted: true });
  assert.equal(obs.status().mic.muted, false, 'ignora outras fontes');
  await obs.setMicMuted(true); assert.equal(muted, true);
  await obs.setMicMuted(false); assert.equal(muted, false);
  obs.obs.emit('StreamStateChanged', { outputActive: true, outputState: 'OBS_WEBSOCKET_OUTPUT_STARTED' });
  assert.equal(obs.status().streaming, true); assert.ok(obs.status().streamStartedAt);
  obs.obs.emit('StreamStateChanged', { outputActive: false, outputState: 'OBS_WEBSOCKET_OUTPUT_STOPPED' });
  assert.equal(obs.status().streaming, false);
  bus.broadcast = orig;
});

test('transições do painel: cria por cena, atualiza ao vivo sem trocar coleção e remove a da cena', async () => {
  const fs = require('fs'); const path = require('path'); const os = require('os');
  const appdata = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-tr2-')); process.env.APPDATA = appdata;
  const scenesDir = path.join(appdata, 'obs-studio', 'basic', 'scenes'); fs.mkdirSync(scenesDir, { recursive: true });
  const video = path.join(appdata, 'v.webm'); fs.writeFileSync(video, 'x');
  const obs = require('../src/providers/obs');
  const st = { collection: 'Minha', current: 'Esmaecer', transitions: [{ transitionName: 'Esmaecer', transitionKind: 'fade_transition' }], switches: [], overrides: {}, settings: {}, live: false };
  obs.connected = true;
  obs.obs.call = async (req, d) => {
    switch (req) {
      case 'GetStreamStatus': return { outputActive: st.live };
      case 'GetRecordStatus': return { outputActive: false };
      case 'GetSceneCollectionList': return { currentSceneCollectionName: st.collection, sceneCollections: ['Minha', 'Outra'] };
      case 'SetCurrentSceneCollection':
        st.switches.push(d.sceneCollectionName);
        if (st.collection === 'Minha') fs.writeFileSync(path.join(scenesDir, 'Minha.json'), JSON.stringify({ name: 'Minha', sources: [] }));
        if (d.sceneCollectionName === 'Minha') { const j = JSON.parse(fs.readFileSync(path.join(scenesDir, 'Minha.json'), 'utf8')); for (const t of j.transitions || []) if (!st.transitions.some((x) => x.transitionName === t.name)) st.transitions.push({ transitionName: t.name, transitionKind: t.id }); if (j.current_transition) st.current = j.current_transition; }
        st.collection = d.sceneCollectionName; return {};
      case 'GetSceneTransitionList': return { currentSceneTransitionName: st.current, transitions: st.transitions };
      case 'GetCurrentSceneTransition': return { transitionName: st.current, transitionDuration: 300 };
      case 'SetCurrentSceneTransition': if (!st.transitions.some((x) => x.transitionName === d.transitionName)) throw new Error('not found'); st.current = d.transitionName; return {};
      case 'SetCurrentSceneTransitionSettings': st.settings[st.current] = d.transitionSettings; return {};
      case 'GetSceneList': return { scenes: [{ sceneName: 'BRB' }, { sceneName: 'Gameplay' }] };
      case 'SetSceneSceneTransitionOverride': st.overrides[d.sceneName] = d.transitionName; return {};
      case 'GetSceneSceneTransitionOverride': return { transitionName: st.overrides[d.sceneName] || null };
      default: return {};
    }
  };
  // 1) nova transição só na cena BRB: cria na coleção atual sem virar a padrão
  let r = await obs.placeStinger({ name: 'Lyzard • Neon', file: video, point: 600, target: 'scenes', scenes: ['BRB'] });
  assert.equal(r.mode, 'created'); assert.deepEqual(st.switches, ['Outra', 'Minha']);
  assert.equal(st.current, 'Esmaecer', 'a transição padrão continua a mesma');
  const by = (list, n) => list.find((x) => x.scene === n).transition;
  assert.equal(by(r.overrides, 'BRB'), 'Lyzard • Neon'); assert.equal(by(r.overrides, 'Gameplay'), null);
  // 2) regravar a mesma: troca só o vídeo, sem trocar de coleção, funciona ao vivo e devolve a transição atual
  st.live = true;
  r = await obs.placeStinger({ name: 'Lyzard • Neon', file: video, point: 700, target: 'update' });
  assert.equal(r.mode, 'live'); assert.equal(st.switches.length, 2);
  assert.equal(st.settings['Lyzard • Neon'].transition_point, 700); assert.equal(st.current, 'Esmaecer');
  // 3) criar outra ao vivo é recusado (precisa recarregar a coleção)
  await assert.rejects(obs.placeStinger({ name: 'Lyzard • Outra', file: video, point: 580, target: 'all' }), /Pare a live/);
  // 4) remover a da cena
  const ov = await obs.setSceneOverride('BRB', null);
  assert.equal(by(ov, 'BRB'), null);
});
