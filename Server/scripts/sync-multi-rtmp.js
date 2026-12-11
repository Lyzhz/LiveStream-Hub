'use strict';
/**
 * Ajusta os encoders do plugin obs-multi-rtmp (YouTube e Kick) no perfil do Lyzard (o nome escolhido no painel → Configurar OBS).
 * NÃO lê, grava nem exibe chaves de transmissão: os destinos (servidor/chave) que você já
 * cadastrou no plugin são mantidos exatamente como estão. Feche o OBS antes de rodar.
 *
 *  YouTube: AV1 NVENC 2560×1440 60 fps, CBR 18 Mbps (YouTube recomenda 6–24 Mbps p/ 1440p60 AV1)
 *  Kick:    H.264 NVENC 1920×1080 60 fps, CBR 6 Mbps, keyframe 2 s, perfil main (guia oficial da Kick: CBR 1–8 Mbps)
 */
const fs = require('fs');
const path = require('path');

const appdata = process.env.APPDATA;
if (!appdata) { console.error('Rode no Windows (APPDATA ausente).'); process.exit(1); }
const root = path.join(appdata, 'obs-studio', 'basic', 'profiles');
// nome do perfil: o escolhido no painel → Configurar OBS (padrão Lyzard-RTX4060)
let PROFILE = 'Lyzard-RTX4060';
try { PROFILE = require('../src/settings').get().obsSetup?.profileName || PROFILE; } catch { /* padrão */ }
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const dir = fs.existsSync(root) && fs.readdirSync(root).map((d) => path.join(root, d)).find((d) => {
  const ini = path.join(d, 'basic.ini');
  return fs.existsSync(ini) && new RegExp(`^Name=${esc(PROFILE)}\\s*$`, 'm').test(fs.readFileSync(ini, 'utf8').replace(/^\uFEFF/, ''));
});
if (!dir) { console.error(`Perfil "${PROFILE}" não encontrado. Configure antes pelo painel (Configurar OBS) ou pelo Configurar-OBS.bat.`); process.exit(1); }
const file = path.join(dir, 'obs-multi-rtmp.json');
if (!fs.existsSync(file)) { console.error('obs-multi-rtmp.json não existe neste perfil. Cadastre os destinos no plugin (Docks → Multiple output) e rode de novo.'); process.exit(1); }

fs.copyFileSync(file, `${file}.bak-${Date.now()}`);
const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
const base = { adaptive_quantization: true, bf: 2, keyint_sec: 2, lookahead: false, rate_control: 'CBR', preset: 'p5', preset2: 'p5', tune: 'hq', multipass: 'qres', device: -1, repeat_headers: false };
const PRESETS = {
  youtube: { encoder: 'obs_nvenc_av1_tex', resolution: '2560x1440', param: { ...base, bitrate: 18000, max_bitrate: 18000, profile: 'main' } },
  kick: { encoder: 'obs_nvenc_h264_tex', resolution: '1920x1080', param: { ...base, bitrate: 6000, max_bitrate: 6000, profile: 'main' } },
};
let changed = 0;
for (const t of cfg.targets || []) {
  const kind = /you ?tube/i.test(t.name) ? 'youtube' : /kick/i.test(t.name) ? 'kick' : null;
  if (!kind) continue;
  const vc = (cfg.video_configs || []).find((v) => v.id === t['video-config']);
  if (!vc) { console.warn(`Destino "${t.name}" usa o encoder principal; nada alterado.`); continue; }
  vc.encoder = PRESETS[kind].encoder; vc.resolution = PRESETS[kind].resolution; vc['fps-denumerator'] = 1;
  vc.param = { ...vc.param, ...PRESETS[kind].param };
  changed++;
  console.log(`✓ ${t.name}: ${vc.encoder} ${vc.resolution} @ ${vc.param.bitrate} kbps`);
}
fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
console.log(changed ? '\nPronto. Abra o OBS e confira o dock "Multiple output".' : '\nNenhum destino YouTube/Kick encontrado no plugin.');
