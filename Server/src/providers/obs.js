'use strict';
/** OBS Studio via obs-websocket v5: troca de cena, estatísticas (CPU/GPU/frames), status e refresh das Browser Sources. */
const { OBSWebSocket } = require('obs-websocket-js');
const config = require('../config');
const bus = require('../bus');
const settings = require('../settings');
const { backoff } = require('../oauth');
const log = require('../logger').createLogger('obs');

class OBSProvider {
  constructor() {
    this.obs = new OBSWebSocket();
    this.connected = false; this.currentScene = null; this.attempt = 0; this.lastError = null;
    this.obs.on('ConnectionClosed', (err) => {
      if (this.connected) log.warn('Conexão com o OBS encerrada.', err?.message);
      this.connected = false; this.schedule();
    });
    this.obs.on('CurrentProgramSceneChanged', (d) => { this.currentScene = d.sceneName; bus.broadcast('obs-scene', { scene: d.sceneName }); });
    this.mic = { name: null, muted: null };
    this.streaming = false; this.streamStartedAt = null;
    this.obs.on('InputMuteStateChanged', (d) => {
      if (d.inputName !== this.mic.name) return;
      this.mic.muted = !!d.inputMuted;
      bus.broadcast('obs-mic', this.mic);
    });
    this.obs.on('InputNameChanged', (d) => { if (d.oldInputName === this.mic.name) this.mic.name = d.inputName; });
    this.obs.on('StreamStateChanged', (d) => {
      if (d.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED') { this.streaming = true; this.streamStartedAt = Date.now(); }
      if (d.outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED') { this.streaming = false; this.streamStartedAt = null; }
      bus.broadcast('obs-stream', { active: d.outputActive });
      if (d.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED') this.autoStartReplay('a live começou');
    });
    this.replay = { available: null, active: false, lastClip: null, lastError: null };
    this.obs.on('ReplayBufferStateChanged', (d) => { this.replay.active = !!d.outputActive; });
    this.obs.on('ReplayBufferSaved', (d) => {
      this.replay.lastClip = { path: d.savedReplayPath, at: Date.now() };
      log.info(`Clipe salvo: ${d.savedReplayPath}`);
      bus.record('clip', { path: d.savedReplayPath });
      (this.clipWaiters || []).splice(0).forEach((r) => r(d.savedReplayPath));
    });
  }

  status() { return { enabled: config.obs.enabled, connected: this.connected, url: config.obs.url, currentScene: this.currentScene, lastError: this.lastError, passwordSet: !!config.obs.password, replay: this.replay, mic: this.mic, streaming: this.connected && this.streaming, streamStartedAt: this.streamStartedAt }; }

  /* ---------------- Microfone (aviso só no painel) ---------------- */
  async detectMic() {
    try {
      let name = (await this.obs.call('GetSpecialInputs')).mic1 || null;
      if (!name) {
        const { inputs } = await this.obs.call('GetInputList');
        name = (inputs.find((i) => /input_capture$/.test(i.inputKind) && !/output/.test(i.inputKind)) || {}).inputName || null;
      }
      this.mic = { name, muted: name ? !!(await this.obs.call('GetInputMute', { inputName: name })).inputMuted : null };
    } catch { this.mic = { name: null, muted: null }; }
    return this.mic;
  }
  async setMicMuted(muted) {
    this.ensure();
    if (!this.mic.name) await this.detectMic();
    if (!this.mic.name) throw new Error('Não encontrei o microfone no OBS (Configurações → Áudio → Microfone/Auxiliar).');
    await this.obs.call('SetInputMute', { inputName: this.mic.name, inputMuted: !!muted });
    this.mic.muted = !!muted;
    return this.mic;
  }

  /* ---------------- Transições ---------------- */
  async transitions() {
    this.ensure();
    const t = require('../obs-transition');
    const r = await this.obs.call('GetSceneTransitionList');
    const { currentSceneCollectionName } = await this.obs.call('GetSceneCollectionList');
    let duration = null; try { duration = (await this.obs.call('GetCurrentSceneTransition')).transitionDuration; } catch { /* ignore */ }
    return {
      current: r.currentSceneTransitionName, duration, collection: currentSceneCollectionName,
      list: (r.transitions || []).map((x) => ({ name: x.transitionName, kind: x.transitionKind, fixed: !!x.transitionFixed })),
      lyzard: { name: t.STINGER_NAME, installed: (r.transitions || []).some((x) => x.transitionName === t.STINGER_NAME) },
    };
  }
  async setTransition(name, duration) {
    this.ensure();
    if (name) await this.obs.call('SetCurrentSceneTransition', { transitionName: name });
    if (duration) { try { await this.obs.call('SetCurrentSceneTransitionDuration', { transitionDuration: Math.max(50, Math.min(20000, Number(duration))) }); } catch { /* transições de duração fixa (stinger) */ } }
    return this.transitions();
  }
  /**
   * Coloca um stinger do painel no OBS.
   * - Se a transição com esse nome já existe, só troca o vídeo e o ponto de troca (sem recarregar nada, funciona ao vivo).
   * - Se não existe, cria na coleção atual (troca de coleção por ~3 s; recusa ao vivo/gravando).
   * target: 'all' = vira a transição padrão · 'scenes' = vale só nas cenas indicadas · 'update' = só atualiza.
   */
  async placeStinger({ name, file, point, target = 'all', scenes = [] }) {
    this.ensure();
    const t = require('../obs-transition');
    const call = (req, data) => this.obs.call(req, data);
    const list = (await call('GetSceneTransitionList')).transitions || [];
    let mode;
    if (list.some((x) => x.transitionName === name)) { await this.updateStingerLive(name, file, point); mode = 'live'; }
    else {
      const { currentSceneCollectionName } = await call('GetSceneCollectionList');
      await t.installStinger(call, currentSceneCollectionName, { file, point, name, makeCurrent: target === 'all' });
      mode = 'created';
    }
    if (target === 'all') await call('SetCurrentSceneTransition', { transitionName: name });
    if (target === 'scenes') for (const s of scenes) await call('SetSceneSceneTransitionOverride', { sceneName: s, transitionName: name });
    log.info(`Transição "${name}" ${mode === 'live' ? 'atualizada' : 'criada'} (${target}${target === 'scenes' ? ': ' + scenes.join(', ') : ''})`);
    return { mode, ...(await this.transitions()), overrides: await this.sceneOverrides() };
  }
  /** Troca o vídeo de um stinger existente: vira a transição atual por um instante, ajusta e volta para a anterior. */
  async updateStingerLive(name, file, point) {
    const prev = (await this.obs.call('GetCurrentSceneTransition')).transitionName;
    await this.obs.call('SetCurrentSceneTransition', { transitionName: name });
    try { await this.obs.call('SetCurrentSceneTransitionSettings', { transitionSettings: { path: file.replace(/\\/g, '/'), tp_type: 0, transition_point: point }, overlay: true }); }
    finally { if (prev && prev !== name) await this.obs.call('SetCurrentSceneTransition', { transitionName: prev }).catch(() => {}); }
  }
  /** Transição própria de cada cena (null = usa a padrão). */
  async sceneOverrides() {
    const out = [];
    for (const scene of await this.scenes()) {
      try { const r = await this.obs.call('GetSceneSceneTransitionOverride', { sceneName: scene }); out.push({ scene, transition: r.transitionName || null }); }
      catch { out.push({ scene, transition: null }); }
    }
    return out;
  }
  async setSceneOverride(scene, transitionName) {
    this.ensure();
    await this.obs.call('SetSceneSceneTransitionOverride', { sceneName: scene, transitionName: transitionName || null });
    return this.sceneOverrides();
  }
  /** Foto de uma cena (prévia das transições com as cenas de verdade). */
  async screenshot(scene, width = 960) {
    this.ensure();
    const r = await this.obs.call('GetSourceScreenshot', { sourceName: scene, imageFormat: 'jpg', imageWidth: Math.round(width), imageCompressionQuality: 82 });
    return r.imageData;
  }
  async installStinger(opts = {}) {
    this.ensure();
    const t = require('../obs-transition');
    const r = await t.installStinger((req, data) => this.obs.call(req, data), 'Lyzard', opts);
    log.info(`Transição "${t.STINGER_NAME}" instalada em ${r.file}`);
    return this.transitions();
  }

  /* ---------------- Clipes (replay buffer) ---------------- */
  async refreshReplay() {
    try { const r = await this.obs.call('GetReplayBufferStatus'); this.replay.available = true; this.replay.active = !!r.outputActive; this.replay.lastError = null; }
    catch (err) { this.replay.available = false; this.replay.active = false; this.replay.lastError = 'O replay buffer está desativado no perfil do OBS. Rode o Configurar-OBS.bat ou ative em Configurações → Saída → Replay Buffer.'; }
    return this.replay;
  }

  async autoStartReplay(why) {
    if (!settings.get().clips.autoStartReplay || !this.connected) return;
    await this.refreshReplay();
    if (this.replay.available && !this.replay.active) {
      try { await this.obs.call('StartReplayBuffer'); this.replay.active = true; log.info(`Replay buffer ligado (${why}).`); } catch (err) { log.warn('Não foi possível ligar o replay buffer', err.message); }
    }
  }

  async startReplay() { this.ensure(); await this.refreshReplay(); if (!this.replay.available) throw new Error(this.replay.lastError); if (!this.replay.active) await this.obs.call('StartReplayBuffer'); this.replay.active = true; return this.replay; }
  async stopReplay() { this.ensure(); if (this.replay.active) await this.obs.call('StopReplayBuffer'); this.replay.active = false; return this.replay; }

  /** Salva os últimos segundos. Se o buffer estava desligado, liga e avisa (ainda não há o que salvar). */
  async saveClip() {
    this.ensure();
    await this.refreshReplay();
    if (!this.replay.available) throw new Error(this.replay.lastError);
    if (!this.replay.active) {
      await this.obs.call('StartReplayBuffer'); this.replay.active = true;
      return { started: true, message: 'O replay buffer estava desligado e foi ligado agora. Ele guarda a partir deste momento: salve o clipe daqui a pouco.' };
    }
    const saved = new Promise((resolve) => { (this.clipWaiters = this.clipWaiters || []).push(resolve); setTimeout(() => resolve(null), 8000); });
    await this.obs.call('SaveReplayBuffer');
    const path = await saved;
    return { saved: true, path };
  }

  start() { if (config.obs.enabled) this.connect(); }

  async connect() {
    clearTimeout(this.timer);
    try {
      const info = await this.obs.connect(config.obs.url, config.obs.password || undefined);
      this.connected = true; this.attempt = 0; this.lastError = null;
      const cur = await this.obs.call('GetCurrentProgramScene');
      this.currentScene = cur.currentProgramSceneName || cur.sceneName;
      log.info(`Conectado ao OBS (websocket ${info.obsWebSocketVersion}). Cena: ${this.currentScene}`);
      await this.refreshReplay();
      await this.detectMic();
      const st = await this.obs.call('GetStreamStatus').catch(() => null);
      this.streaming = !!st?.outputActive;
      this.streamStartedAt = this.streaming ? Date.now() - (st.outputDuration || 0) : null;
      if (st?.outputActive) this.autoStartReplay('a live já estava no ar');
    } catch (err) {
      this.connected = false;
      this.lastError = /auth/i.test(err.message) ? 'Senha do OBS WebSocket incorreta (OBS_WS_PASSWORD no .env).' : err.message;
      if (this.attempt === 0) log.warn(`OBS indisponível: ${this.lastError}`);
      this.schedule();
    }
  }

  schedule() { clearTimeout(this.timer); if (config.obs.enabled) this.timer = setTimeout(() => this.connect(), backoff(this.attempt++, 2000, 30000)); }

  ensure() { if (!this.connected) throw new Error('OBS não conectado'); }

  async scenes() { this.ensure(); const r = await this.obs.call('GetSceneList'); return (r.scenes || []).map((s) => s.sceneName).reverse(); }
  async setScene(sceneName) { this.ensure(); await this.obs.call('SetCurrentProgramScene', { sceneName }); return { scene: sceneName }; }

  async stats() {
    this.ensure();
    const [s, stream, video] = await Promise.all([
      this.obs.call('GetStats'),
      this.obs.call('GetStreamStatus').catch(() => null),
      this.obs.call('GetVideoSettings').catch(() => null),
    ]);
    return {
      cpuUsage: s.cpuUsage, memoryUsageMb: s.memoryUsage, activeFps: s.activeFps,
      averageFrameRenderTimeMs: s.averageFrameRenderTime,
      renderSkippedFrames: s.renderSkippedFrames, renderTotalFrames: s.renderTotalFrames,
      outputSkippedFrames: s.outputSkippedFrames, outputTotalFrames: s.outputTotalFrames,
      stream: stream ? { active: stream.outputActive, skippedFrames: stream.outputSkippedFrames, totalFrames: stream.outputTotalFrames, congestion: stream.outputCongestion } : null,
      video: video ? { base: `${video.baseWidth}x${video.baseHeight}`, output: `${video.outputWidth}x${video.outputHeight}`, fps: video.fpsNumerator / video.fpsDenominator } : null,
    };
  }

  async refreshBrowserSources() {
    this.ensure();
    const { inputs } = await this.obs.call('GetInputList', { inputKind: 'browser_source' });
    for (const i of inputs) { try { await this.obs.call('PressInputPropertiesButton', { inputName: i.inputName, propertyName: 'refreshnocache' }); } catch { /* ignore */ } }
    return { refreshed: inputs.length };
  }
}

module.exports = new OBSProvider();
