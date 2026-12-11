'use strict';
const { isolate } = require('./helpers');
isolate();
const test = require('node:test');
const assert = require('node:assert/strict');
const gs = require('../src/gamesource');

/** BMP 24 bits (cor de cada pixel vinda de fn) em data URL, como o OBS devolve */
function bmpUrl(w, h, fn) {
  const stride = Math.ceil((w * 3) / 4) * 4; const size = 54 + stride * h; const b = Buffer.alloc(size);
  b.write('BM', 0, 'latin1'); b.writeUInt32LE(size, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14);
  b.writeInt32LE(w, 18); b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, bl] = fn(x, y); const i = 54 + (h - 1 - y) * stride + x * 3; b[i] = bl; b[i + 1] = g; b[i + 2] = r; }
  return 'data:image/bmp;base64,' + b.toString('base64');
}
const colorful = bmpUrl(48, 27, (x, y) => [(x * 40) % 256, (y * 60) % 256, ((x + y) * 25) % 256]);
const black = bmpUrl(48, 27, () => [2, 2, 2]);

/** Item de cena com a fonte ocupando (x, y, w, h) num canvas 1920×1080 */
const item = (sourceName, inputKind, [x, y, w, h], extra = {}, t = {}) => ({
  sourceName, inputKind, sourceType: 'OBS_SOURCE_TYPE_INPUT', sceneItemEnabled: true, isGroup: false, ...extra,
  sceneItemTransform: { positionX: x, positionY: y, alignment: 5, scaleX: w / (t.sourceWidth ?? 1920), scaleY: h / (t.sourceHeight ?? 1080), sourceWidth: 1920, sourceHeight: 1080, boundsType: 'OBS_BOUNDS_NONE', cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, ...t },
});

/** OBS de mentira: inputs, cenas, configurações, filtros e o que cada fonte mostra */
function fakeObs({ inputs, scenes, program, settings = {}, filters = {}, active = {}, shots = {} }) {
  return {
    connected: true, currentScene: program,
    obs: {
      call: async (req, d = {}) => {
        if (req === 'GetInputList') return { inputs: inputs.map(([inputName, k]) => ({ inputName, inputKind: k, unversionedInputKind: k })) };
        if (req === 'GetVideoSettings') return { baseWidth: 1920, baseHeight: 1080 };
        if (req === 'GetCurrentProgramScene') return { currentProgramSceneName: program };
        if (req === 'GetStudioModeEnabled') return { studioModeEnabled: false };
        if (req === 'GetSceneItemList' || req === 'GetGroupSceneItemList') return { sceneItems: scenes[d.sceneName] || [] };
        if (req === 'GetInputSettings') return { inputSettings: settings[d.inputName] || {} };
        if (req === 'GetSourceFilterList') return { filters: filters[d.sourceName] || [] };
        if (req === 'GetSourceActive') return { videoActive: !!active[d.sourceName], videoShowing: !!active[d.sourceName] };
        if (req === 'GetSourceScreenshot') { const s = shots[d.sourceName]; if (s instanceof Error) throw s; return { imageData: s || colorful }; }
        throw new Error('pedido inesperado ' + req);
      },
    },
  };
}

test('jogo no PC: a captura de jogo em tela cheia ganha da webcam no canto e da placa desligada', async () => {
  const o = fakeObs({
    program: 'Gameplay',
    inputs: [['Webcam', 'dshow_input'], ['Jogo', 'game_capture'], ['Placa', 'dshow_input'], ['Navegador', 'window_capture']],
    scenes: { Gameplay: [item('Jogo', 'game_capture', [0, 0, 1920, 1080]), item('Webcam', 'dshow_input', [1500, 760, 400, 300], {}, { sourceWidth: 640, sourceHeight: 480 })] },
    settings: { Webcam: { video_device_id: 'HD Pro Webcam C920:\\\\?\\usb#vid_046d' }, Placa: { video_device_id: 'Elgato HD60 X:\\\\?\\usb#vid_0fd9' }, Jogo: { window: 'Hollow Knight:UnityWndClass:hollow_knight.exe' }, Navegador: { window: 'YouTube:Chrome_WidgetWin_1:chrome.exe' } },
    active: { Jogo: true, Webcam: true },
  });
  const d = await gs.detect(o);
  assert.equal(d.chosen, 'Jogo');
  const by = Object.fromEntries(d.candidates.map((c) => [c.name, c]));
  assert.equal(by.Webcam.type, 'webcam'); assert.equal(by.Placa.type, 'placa'); assert.equal(by.Jogo.type, 'jogo');
  assert.ok(by.Navegador.score < by.Jogo.score, 'janela do navegador não é o jogo');
  assert.ok(by.Jogo.why.includes('na cena que está no ar'));
});

test('console: a placa de captura (dentro de uma cena aninhada, com recorte) ganha; captura de jogo sem jogo aberto e webcam com chroma ficam de fora', async () => {
  const o = fakeObs({
    program: 'Ao vivo',
    inputs: [['Dispositivo de captura de vídeo', 'dshow_input'], ['Dispositivo de captura de vídeo 2', 'dshow_input'], ['Captura de jogo', 'game_capture']],
    scenes: {
      'Ao vivo': [
        { sourceName: 'Console', sourceType: 'OBS_SOURCE_TYPE_SCENE', sceneItemEnabled: true, isGroup: false, sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, scaleX: 1, scaleY: 1, sourceWidth: 1920, sourceHeight: 1080, boundsType: 'OBS_BOUNDS_NONE' } },
        item('Dispositivo de captura de vídeo 2', 'dshow_input', [1400, 700, 480, 360], {}, { sourceWidth: 1280, sourceHeight: 720 }),
        item('Captura de jogo', 'game_capture', [0, 0, 1920, 1080], {}, { sourceWidth: 0, sourceHeight: 0 }),
      ],
      Console: [item('Dispositivo de captura de vídeo', 'dshow_input', [0, 0, 1920, 1080], {}, { cropTop: 54, cropBottom: 54 })],
    },
    settings: { 'Dispositivo de captura de vídeo': { video_device_id: 'USB Video:\\\\?\\usb#vid_534d' }, 'Dispositivo de captura de vídeo 2': { video_device_id: 'Logitech StreamCam:\\\\?\\usb#vid_046d' } },
    filters: { 'Dispositivo de captura de vídeo 2': [{ filterKind: 'chroma_key_filter_v2', filterEnabled: true }] },
    active: { 'Dispositivo de captura de vídeo': true, 'Dispositivo de captura de vídeo 2': true, 'Captura de jogo': true },
  });
  const d = await gs.detect(o);
  assert.equal(d.chosen, 'Dispositivo de captura de vídeo');
  const by = Object.fromEntries(d.candidates.map((c) => [c.name, c]));
  assert.equal(by['Dispositivo de captura de vídeo'].type, 'placa');
  assert.ok(by['Dispositivo de captura de vídeo'].coverage > 0.85, 'vê a placa dentro da cena aninhada');
  assert.deepEqual(by['Dispositivo de captura de vídeo'].crop, { l: 0, t: 0.05, r: 0, b: 0.05 }, 'leva o recorte da cena');
  assert.equal(by['Dispositivo de captura de vídeo 2'].type, 'webcam');
  assert.equal(by['Captura de jogo'].signal, false, 'captura de jogo 0×0 = jogo fechado');
});

test('só a webcam no ar: nenhuma fonte; a escolhida no painel vale, mas não se estiver sem imagem', async () => {
  const base = {
    program: 'Conversa',
    inputs: [['Câmera', 'dshow_input'], ['Placa', 'dshow_input'], ['Jogo', 'game_capture']],
    scenes: { Conversa: [item('Câmera', 'dshow_input', [0, 0, 1920, 1080])] },
    settings: { 'Câmera': { video_device_id: 'Razer Kiyo Pro:x' }, Placa: { video_device_id: 'AVerMedia Live Gamer 4K:x' } },
    active: { 'Câmera': true },
  };
  assert.equal((await gs.detect(fakeObs(base))).chosen, null, 'nunca a webcam');
  // escolhida "Placa" mas sem sinal (tela preta) e fora do ar → continua sem fonte
  assert.equal((await gs.detect(fakeObs({ ...base, shots: { Placa: black } }), { chosen: 'Placa' })).chosen, null);
  // com imagem, a escolhida vale mesmo fora da cena
  assert.equal((await gs.detect(fakeObs(base), { chosen: 'Placa' })).chosen, 'Placa');
});

test('posição e tamanho do item na tela (alinhamento, escala, bounds e recorte)', () => {
  const r = gs.itemRect({ positionX: 960, positionY: 540, alignment: 0, scaleX: 0.5, scaleY: 0.5, sourceWidth: 1920, sourceHeight: 1080, boundsType: 'OBS_BOUNDS_NONE' });
  assert.deepEqual(r, { x: 480, y: 270, w: 960, h: 540 });
  const b = gs.itemRect({ positionX: 0, positionY: 0, alignment: 5, sourceWidth: 1440, sourceHeight: 1080, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 1920, boundsHeight: 1080 });
  assert.deepEqual(b, { x: 0, y: 0, w: 1440, h: 1080 }, 'conteúdo 4:3 dentro do bounds 16:9');
  assert.equal(gs.deviceName({ video_device_id: 'Elgato HD60 S#3A Plus:\\\\?\\usb' }), 'Elgato HD60 S: Plus');
});
