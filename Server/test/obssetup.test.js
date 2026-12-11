'use strict';
const { isolate } = require('./helpers');
isolate();
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('../src/obssetup');

test('opções: valores inválidos voltam ao padrão; o resto é mantido', () => {
  const o = os.clean({ base: '999x1', fps: 500, bitrate: 'x', encoder: 'amd', profileName: 'Meu/Perfil', scenes: { nocam: true, tl: 'sim' }, chat: 'visivel' });
  assert.equal(o.base, 'auto'); assert.equal(o.fps, 120); assert.equal(o.bitrate, 6000); assert.equal(o.encoder, 'amd');
  assert.equal(o.profileName, 'MeuPerfil'); assert.equal(o.scenes.nocam, true); assert.equal(o.scenes.tl, true); assert.equal(o.chat, 'visivel');
});

test('encoder automático pela placa de vídeo, resolução pelo monitor e saída nunca maior que a tela', () => {
  const o = os.clean({});
  const nv = os.resolve(o, { gpu: { family: 'nvenc', av1: true }, monitors: [{ w: 2560, h: 1440 }], obsVersion: '31.0.1' });
  assert.deepEqual([nv.W, nv.H, nv.OW, nv.OH, nv.streamEnc, nv.recEnc], [2560, 1440, 1920, 1080, 'obs_nvenc_h264_tex', 'obs_nvenc_av1_tex']);
  const old = os.resolve(o, { gpu: { family: 'nvenc', av1: false }, obsVersion: '30.2.3' });
  assert.equal(old.streamEnc, 'jim_nvenc'); assert.equal(old.recEnc, 'jim_hevc_nvenc');
  const amd = os.resolve(os.clean({ output: '2560x1440' }), { gpu: { family: 'amd', av1: true }, monitors: [{ w: 1920, h: 1080 }] });
  assert.deepEqual([amd.W, amd.OW, amd.streamEnc, amd.recEnc], [1920, 1920, 'h264_texture_amf', 'av1_texture_amf']);
  const cpu = os.resolve(os.clean({ encoder: 'x264', recQuality: 'edicao' }), {});
  assert.equal(cpu.streamEnc, 'obs_x264'); assert.equal(os.encoderSettings(cpu, 4500).record.crf, 18);
});

test('prévia: cenas de webcam somem sem webcam e a placa aparece no plano', () => {
  const plan = os.plan(os.clean({ webcam: false, gameCard: true, cardDevice: 'Elgato HD60 S:x', scenes: { nocam: true } }), {});
  const cenas = plan.find((s) => s.sec === 'Cenas').items.join(' ');
  assert.match(cenas, /Gameplay • Sem Webcam/); assert.doesNotMatch(cenas.split('.')[0], /Cam Sup/);
  assert.match(cenas, /placa de captura \(Elgato HD60 S\)/);
});

test('arquivos de outra cópia do Lyzard (ex.: pasta do OneDrive) passam a apontar para esta instalação', () => {
  const path = require('path'); const root = path.resolve(__dirname, '..', '..');
  const j = { sources: [{ filters: [{ settings: { image_path: 'C:/Users/x/OneDrive/Live Zelda/Lyzard-Streaming-v2/Lyzard-Streaming/Overlays/Webcam-Frame/webcam-mask-1440p.png' } }] }, { settings: { file: 'D:/Fotos/Overlays/minha.png' } }],
    transitions: [{ settings: { path: 'C:/Antigo/Lyzard-Streaming/Branding/Transitions/nao-existe.webm' } }] };
  assert.equal(os.relinkPaths(j, root), 1);
  assert.equal(path.resolve(j.sources[0].filters[0].settings.image_path), path.join(root, 'Overlays', 'Webcam-Frame', 'webcam-mask-1440p.png'));
  assert.equal(j.sources[1].settings.file, 'D:/Fotos/Overlays/minha.png', 'pasta que não é do Lyzard: não mexe');
  assert.match(j.transitions[0].settings.path, /Antigo/, 'arquivo que não existe aqui: não mexe');
});
