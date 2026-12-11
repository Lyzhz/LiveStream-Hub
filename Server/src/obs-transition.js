'use strict';
/**
 * Transição stinger "Lyzard • Escamas".
 *
 * O obs-websocket não cria transições novas — elas vivem no JSON da coleção de cenas. Para instalar:
 *   1. troca o OBS para outra coleção (o JSON da Lyzard fica livre para edição);
 *   2. grava a transição no JSON;
 *   3. volta para a coleção Lyzard (o OBS recarrega e a transição aparece).
 * Usado pelo painel (botão "Instalar transição") e pelo Configurar-OBS.bat.
 */
const fs = require('fs');
const path = require('path');
const config = require('./config');

const STINGER_NAME = 'Lyzard • Escamas';
const TEMP_COLLECTION = 'Lyzard (temporária)';
const stingerFile = () => path.join(config.rootDir, 'Branding', 'Transitions', 'lyzard-stinger.webm');
const customStingerFile = () => path.join(config.rootDir, 'Branding', 'Transitions', 'stinger-personalizado.webm');
const customDir = () => path.join(config.rootDir, 'Branding', 'Transitions', 'personalizadas');

function obsDir() {
  const appdata = process.env.APPDATA;
  if (!appdata) throw new Error('APPDATA não encontrado: a instalação automática só funciona no Windows, no mesmo PC do OBS.');
  return path.join(appdata, 'obs-studio', 'basic');
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));

/** Localiza o JSON de uma coleção de cenas pelo campo "name" (o OBS troca espaços/acentos no nome do arquivo). */
function collectionFileOf(name) {
  const root = path.join(obsDir(), 'scenes');
  if (!fs.existsSync(root)) return null;
  for (const f of fs.readdirSync(root).filter((x) => x.endsWith('.json'))) {
    try { if (readJson(path.join(root, f)).name === name) return path.join(root, f); } catch { /* ignora */ }
  }
  return null;
}

/** Acrescenta/atualiza uma transição stinger no objeto da coleção (por padrão a "Lyzard • Escamas", como atual). */
function applyStinger(json, { file = stingerFile(), point = 530, name = STINGER_NAME, makeCurrent = true } = {}) {
  if (!fs.existsSync(file)) throw new Error(`Vídeo da transição não encontrado: ${file}`);
  json.transitions = (json.transitions || []).filter((t) => t.name !== name);
  json.transitions.push({
    name, id: 'obs_stinger_transition', hotkeys: {},
    settings: { path: file.replace(/\\/g, '/'), tp_type: 0, transition_point: point, audio_monitoring: 0, audio_fade_style: 0, hw_decode: true },
  });
  if (makeCurrent) { json.current_transition = name; json.transition_duration = 300; }
  return json;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Executa `edit(json)` no JSON da coleção `collection` com ela inativa e volta para ela.
 * `call(req, data)` = obs-websocket. Recusa se estiver ao vivo ou gravando (o OBS recarrega as cenas).
 */
async function editCollectionOffline(call, collection, edit) {
  const [stream, rec] = await Promise.all([call('GetStreamStatus'), call('GetRecordStatus')]);
  if (stream?.outputActive || rec?.outputActive) throw new Error('Pare a live e a gravação antes: o OBS recarrega a coleção de cenas por 2 segundos.');
  const { currentSceneCollectionName: current, sceneCollections = [] } = await call('GetSceneCollectionList');
  if (!sceneCollections.includes(collection)) throw new Error(`A coleção "${collection}" não existe no OBS. Rode o Configurar-OBS.bat primeiro.`);
  obsDir(); // falha cedo fora do Windows
  let parked = null, file = null;
  if (current === collection) {
    parked = sceneCollections.find((c) => c !== collection) || null;
    if (parked) await call('SetCurrentSceneCollection', { sceneCollectionName: parked });
    else { await call('CreateSceneCollection', { sceneCollectionName: TEMP_COLLECTION }); parked = TEMP_COLLECTION; }
    await wait(1500);
  }
  try {
    // o OBS grava o JSON ao sair da coleção, então o arquivo é procurado só agora
    file = collectionFileOf(collection);
    if (!file) throw new Error('Não achei o arquivo da coleção em %APPDATA%\\obs-studio. O servidor precisa rodar no mesmo PC do OBS.');
    const json = readJson(file);
    edit(json);
    fs.copyFileSync(file, file + '.lyzard-bak');
    fs.writeFileSync(file, JSON.stringify(json, null, 4));
  } finally {
    if (parked) { await call('SetCurrentSceneCollection', { sceneCollectionName: collection }); await wait(1500); }
  }
  return { file, parkedOn: parked };
}

/** Instala a transição stinger na coleção e a deixa como atual. */
async function installStinger(call, collection = 'Lyzard', opts = {}) {
  const r = await editCollectionOffline(call, collection, (json) => applyStinger(json, opts));
  if (opts.makeCurrent !== false) { try { await call('SetCurrentSceneTransition', { transitionName: opts.name || STINGER_NAME }); } catch { /* já vem como atual pelo JSON */ } }
  return r;
}

module.exports = { STINGER_NAME, TEMP_COLLECTION, stingerFile, customStingerFile, customDir, obsDir, collectionFileOf, applyStinger, editCollectionOffline, installStinger, readJson };
