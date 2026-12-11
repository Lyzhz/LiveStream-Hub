'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const tunnel = require('../tunnel');
const media = require('../media');
const setup = require('../setup');
const settings = require('../settings');
const bus = require('../bus');
const nowPlaying = require('../nowplaying');
const oauth = require('../oauth');
const { recent } = require('../logger');
const log = require('../logger').createLogger('http');
const providers = { twitch: require('../providers/twitch'), youtube: require('../providers/youtube'), kick: require('../providers/kick'), livepix: require('../providers/livepix') };
const obs = require('../providers/obs');

const OVERLAYS = {
  'gameplay-tl': 'Gameplay/top-left', 'gameplay-tr': 'Gameplay/top-right', 'gameplay-bl': 'Gameplay/bottom-left', 'gameplay-br': 'Gameplay/bottom-right',
  'webcam-frame': 'Webcam-Frame', alerts: 'Alerts', chat: 'Chat', 'now-playing': 'Now-Playing',
  starting: 'Starting-Soon', brb: 'Be-Right-Back', chatting: 'Just-Chatting', intermission: 'Intermission', ending: 'Ending', offline: 'Offline',
};

const DEMO_USERS = ['LagartoTeste', 'GeckoDemo', 'IguanaDeTeste', 'Camaleao_Demo', 'TeiuTeste'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const DEMO_ALERTS = {
  follow: { platforms: ['twitch', 'kick'], vars: () => ({ user: pick(DEMO_USERS) }) },
  sub: { platforms: ['twitch', 'kick'], vars: () => ({ user: pick(DEMO_USERS), tier: 'Tier 1' }) },
  resub: { platforms: ['twitch', 'kick'], vars: () => ({ user: pick(DEMO_USERS), months: 7, tier: 'Tier 1', message: 'Sete meses na toca e contando!' }) },
  giftsub: { platforms: ['twitch', 'kick'], vars: () => ({ user: pick(DEMO_USERS), count: 3, tier: 'Tier 1' }) },
  raid: { platforms: ['twitch'], vars: () => ({ user: pick(DEMO_USERS), viewers: 42 }) },
  cheer: { platforms: ['twitch'], vars: () => ({ user: pick(DEMO_USERS), amount: '500 bits', message: 'Pra ajudar no próximo chefe!' }) },
  yt_subscriber: { platforms: ['youtube'], vars: () => ({ user: pick(DEMO_USERS) }) },
  superchat: { platforms: ['youtube'], vars: () => ({ user: pick(DEMO_USERS), amount: 'R$ 20,00', message: 'Vai pelo atalho da montanha!' }) },
  supersticker: { platforms: ['youtube'], vars: () => ({ user: pick(DEMO_USERS), amount: 'R$ 5,00', message: 'Sticker' }) },
  membership: { platforms: ['youtube'], vars: () => ({ user: pick(DEMO_USERS), level: 'Toca' }) },
  member_milestone: { platforms: ['youtube'], vars: () => ({ user: pick(DEMO_USERS), months: 3, message: 'Três meses!' }) },
  member_gift: { platforms: ['youtube'], vars: () => ({ user: pick(DEMO_USERS), count: 3 }) },
  kicks: { platforms: ['kick'], vars: () => ({ user: pick(DEMO_USERS), amount: '100 Kicks', message: 'GG!' }) },
  livepix: { platforms: ['livepix'], vars: () => ({ user: pick(DEMO_USERS), amount: 'R$ 10,00', message: 'Pra ajudar no próximo chefe!' }) },
};
// Valores grandes para testar a versão épica de cada alerta
const EPIC_VARS = { resub: { months: 24, message: 'Dois anos de live juntos!' }, giftsub: { count: 20 }, cheer: { amount: '5000 bits', message: 'Pela vitória!' }, raid: { viewers: 180 }, superchat: { amount: 'R$ 100,00', message: 'Bora zerar hoje!' }, member_milestone: { months: 24 }, member_gift: { count: 20 }, kicks: { amount: '1000 Kicks' }, livepix: { amount: 'R$ 100,00', message: 'Bora zerar hoje!' } };
const DEMO_CHAT = ['Boa noite, toca!', 'Essa parte do templo é chata demais KKKK', 'vai pela esquerda!', 'Overlay ficou lindo', 'Qual a build hoje?', 'GG', 'O lagarto não erra'];

function router() {
  const r = express.Router();

  // -------- Overlays e assets estáticos
  for (const dir of ['Overlays', 'Branding', 'Twitch', 'YouTube', 'Kick']) r.use(`/${dir}`, express.static(path.join(config.rootDir, dir), { fallthrough: true, maxAge: 0 }));
  r.get('/overlay/:name', (req, res) => {
    const rel = OVERLAYS[req.params.name];
    if (!rel) return res.status(404).send('Overlay inexistente');
    const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    res.redirect(302, `/Overlays/${rel}/index.html${q}`);
  });
  r.get('/favicon.ico', (req, res) => res.sendFile(path.join(config.rootDir, 'Branding', 'Logo', 'lyzard-mark.svg')));
  r.get(['/', '/dashboard'], (req, res) => res.sendFile(path.join(config.serverDir, 'public', 'dashboard.html')));
  r.use('/public', express.static(path.join(config.serverDir, 'public')));

  // -------- Arquivos enviados pelo painel (logo, sons e mídias dos alertas)
  r.get('/brand/:file', media.serve(media.BRAND_DIR, /^logo\.(png|webp|svg|jpg)$/));
  r.get('/media/sounds/:file', media.serve(media.SOUND_DIR, /^[a-z0-9-]{1,60}\.(wav|mp3|ogg)$/i));
  r.get('/media/:file', media.serve(media.MEDIA_DIR, /^[a-z0-9-]{1,60}\.(png|gif|webp|jpg|webm|mp4)$/i));
  const raw = (limit) => express.raw({ type: () => true, limit });
  r.post('/api/brand/logo', raw('2mb'), (req, res) => {
    try {
      const file = media.saveLogo(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
      res.json(settings.update({ brand: { logo: file, logoVersion: Date.now() } }).brand);
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  r.delete('/api/brand/logo', (req, res) => { media.removeLogo(); res.json(settings.update({ brand: { logo: '', logoVersion: Date.now() } }).brand); });
  r.get('/api/media', (req, res) => res.json(media.listMedia()));
  r.post('/api/media', raw('25mb'), (req, res) => {
    try {
      const kind = req.query.kind === 'sound' ? 'sound' : 'visual';
      const name = decodeURIComponent(String(req.headers['x-filename'] || 'arquivo'));
      res.json({ file: media.saveMedia(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), name, kind) });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  r.delete('/api/media', (req, res) => { try { media.removeMedia(req.query.name); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); } });
  // Thumbnails: galeria, automáticas (fotos do jogo durante a live / arte do jogo na internet) e imagens do editor
  const thumbs = require('../thumbauto');
  r.get('/thumbs/img/:file', media.serve(thumbs.IMG, thumbs.FILE_RE));
  const tWrap = (fn) => async (req, res) => { try { res.json(await fn(req)); } catch (e) { res.status(e.status || 400).json({ error: e.message }); } };
  const notFound = () => Object.assign(new Error('Thumbnail não encontrada.'), { status: 404 });
  r.get('/api/thumbs', tWrap(() => ({ projects: thumbs.list(), session: thumbs.sessionInfo(), crops: thumbs.crops(), usage: (({ bytes, files }) => ({ bytes, files }))(thumbs.usage()) })));
  r.get('/api/thumbs/sources', tWrap(() => thumbs.listSources()));
  r.post('/api/thumbs', express.json({ limit: '64kb' }), tWrap((req) => thumbs.create(req.body || {})));
  r.put('/api/thumbs/:id', express.json({ limit: '64kb' }), tWrap((req) => thumbs.update(req.params.id, req.body || {}) || Promise.reject(notFound())));
  r.delete('/api/thumbs/:id', tWrap((req) => ({ ok: thumbs.remove(req.params.id) })));
  r.post('/api/thumbs/:id/variants', express.json({ limit: '4kb' }), tWrap((req) => { const b = req.body || {}; return thumbs.makeVariants(req.params.id, { count: b.count, style: b.style !== false, bg: b.bg !== false, accent: b.accent === true }) || Promise.reject(notFound()); }));
  r.get('/api/thumbs/cleanup', tWrap((req) => thumbs.cleanupPreview(req.query.months != null ? Math.max(0, Math.min(24, Number(req.query.months) || 0)) : undefined)));
  r.post('/api/thumbs/cleanup', express.json({ limit: '4kb' }), tWrap((req) => thumbs.cleanup(req.body?.months != null ? Math.max(0, Math.min(24, Number(req.body.months) || 0)) : undefined)));
  r.post('/api/thumbs/auto', express.json({ limit: '4kb' }), tWrap((req) => thumbs.autoCreate({ mode: ['melhor', 'captura', 'internet'].includes(req.body?.mode) ? req.body.mode : undefined, origin: 'manual' })));
  r.post('/api/thumbs/capture', tWrap(async () => {
    if (!obs.connected) throw Object.assign(new Error('O OBS está desconectado.'), { status: 409 });
    const g = await thumbs.grab('cap'); if (!g) throw Object.assign(new Error('Não achei o jogo no OBS: nenhuma captura de jogo, janela, tela ou placa de captura com imagem na cena que está no ar. Deixe a cena do jogo no ar (ou escolha a fonte em “Automático”).'), { status: 409 });
    return { file: g.file, score: g.score, source: g.source, type: g.type, crop: g.crop || null };
  }));
  r.post('/api/thumbs/internet', express.json({ limit: '4kb' }), tWrap(async (req) => {
    const game = String(req.body?.game || '').slice(0, 80).trim(); if (!game) throw new Error('Informe o jogo.');
    const files = await thumbs.internetImages(game, 6);
    if (!files.length) throw Object.assign(new Error(`Não achei imagens de “${game}”. Confira o nome do jogo.`), { status: 404 });
    return { files };
  }));
  r.post('/api/thumbs/upload', raw('15mb'), tWrap((req) => ({ file: thumbs.saveUpload(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)) })));

  // -------- OAuth
  r.get('/auth/:provider/login', (req, res) => {
    const p = providers[req.params.provider];
    if (!p) return res.status(404).end();
    if (!p.configured) return res.status(400).send(`Preencha ${req.params.provider.toUpperCase()}_CLIENT_ID e _CLIENT_SECRET no Server/.env e reinicie o servidor.`);
    const { state, challenge } = oauth.begin(req.params.provider);
    res.redirect(p.authUrl(state, challenge));
  });
  r.get('/auth/:provider/callback', async (req, res) => {
    const name = req.params.provider; const p = providers[name];
    if (!p) return res.status(404).end();
    const entry = oauth.consume(String(req.query.state || ''), name);
    if (req.query.error) return res.redirect(`/dashboard?auth=${name}&error=${encodeURIComponent(String(req.query.error_description || req.query.error))}`);
    if (!entry || !req.query.code) return res.redirect(`/dashboard?auth=${name}&error=${encodeURIComponent('Sessão de autorização inválida ou expirada. Tente de novo.')}`);
    try { await p.handleCallback(String(req.query.code), entry.verifier); res.redirect(`/dashboard?auth=${name}&ok=1`); }
    catch (err) { log.error(`OAuth ${name} falhou`, err.message); res.redirect(`/dashboard?auth=${name}&error=${encodeURIComponent(err.message)}`); }
  });
  r.post('/api/auth/:provider/disconnect', async (req, res) => {
    const p = providers[req.params.provider]; if (!p) return res.status(404).end();
    await p.disconnect(); res.json({ ok: true });
  });

  // -------- Webhooks (único caminho acessível pelo túnel público)
  r.post('/webhooks/kick', express.raw({ type: '*/*', limit: '512kb' }), (req, res) => providers.kick.webhook(req, res));
  r.post('/webhooks/livepix/:secret', express.json({ limit: '64kb' }), (req, res) => providers.livepix.webhook(req, res));

  // Túnel: o usuário confirma que colou o endereço no app da Kick → tenta assinar os eventos de novo
  r.post('/api/tunnel/confirm', (req, res) => { tunnel.confirm(); providers.kick.trySubscribe(); res.json({ ok: true }); });

  // -------- API do painel / overlays
  r.get('/api/status', (req, res) => res.json({
    server: { version: '2.0.0', uptimeSec: Math.round(process.uptime()), overlaysConnected: bus.overlayCount, previewsConnected: bus.clients.size - bus.overlayCount, redirectUris: { twitch: providers.twitch.redirectUri, youtube: providers.youtube.redirectUri, kick: providers.kick.redirectUri }, port: config.port, publicBaseUrl: config.publicBaseUrl || null, canRestart: process.env.LYZARD_SUPERVISED === '1' },
    twitch: providers.twitch.status(), youtube: providers.youtube.status(), kick: providers.kick.status(), livepix: providers.livepix.status(), obs: obs.status(),
    tunnel: tunnel.status(),
    nowPlaying: nowPlaying.snapshot(),
  }));
  r.get('/api/settings', (req, res) => res.json(settings.get()));
  // Assistente: status das chaves (sem valores), gravação no .env e teste do OBS
  r.get('/api/setup/env', (req, res) => res.json({ ...setup.envStatus(), redirectUris: { twitch: providers.twitch.redirectUri, youtube: providers.youtube.redirectUri, kick: providers.kick.redirectUri }, canRestart: process.env.LYZARD_SUPERVISED === '1' }));
  r.post('/api/setup/env', express.json({ limit: '16kb' }), (req, res) => { try { res.json({ saved: setup.writeEnv(req.body?.values) }); } catch (e) { res.status(400).json({ error: e.message }); } });
  r.post('/api/setup/obs-test', express.json({ limit: '4kb' }), async (req, res) => res.json(await setup.testObs(String(req.body?.url || ''), String(req.body?.password || ''))));
  r.get('/api/settings/defaults', (req, res) => res.json(settings.DEFAULTS));
  r.put('/api/settings', express.json({ limit: '200kb' }), (req, res) => res.json(settings.update(req.body || {})));
  r.post('/api/settings/reset', (req, res) => res.json(settings.reset()));
  r.get('/api/history', (req, res) => res.json(bus.history.slice(-100).reverse()));
  r.get('/api/logs', (req, res) => res.json(recent.slice(-200).reverse()));
  r.get('/api/sounds', (req, res) => {
    const dir = path.join(config.rootDir, 'Overlays', 'Common', 'audio');
    const builtIn = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(wav|mp3|ogg)$/i.test(f)) : [];
    res.json([...builtIn, ...media.listMedia().sounds]);
  });

  // Modo de demonstração (eventos marcados como TESTE no histórico/log)
  r.post('/api/test/alert', express.json(), (req, res) => {
    const type = String(req.body?.type || 'follow');
    const demo = DEMO_ALERTS[type]; if (!demo) return res.status(400).json({ error: 'Tipo inválido' });
    const platform = demo.platforms.includes(req.body?.platform) ? req.body.platform : demo.platforms[0];
    const epic = typeof req.body?.epic === 'boolean' ? req.body.epic : undefined;
    const vars = { ...demo.vars(), ...(epic ? (EPIC_VARS[type] || {}) : {}), ...(req.body?.vars || {}) };
    res.json({ receivers: bus.alert({ type, platform, vars, test: true, epic }) });
  });
  r.post('/api/test/chat', express.json(), (req, res) => {
    const platform = ['twitch', 'youtube', 'kick'].includes(req.body?.platform) ? req.body.platform : pick(['twitch', 'youtube', 'kick']);
    const user = req.body?.user || pick(DEMO_USERS);
    res.json({ receivers: bus.chat({ platform, user, userId: `demo-${user}`, text: req.body?.text || pick(DEMO_CHAT), badges: req.body?.badges || [], test: true }) });
  });
  r.post('/api/test/chat-clear', (req, res) => { ['twitch', 'youtube', 'kick'].forEach((p) => bus.chatClear(p)); res.json({ ok: true }); });

  // OBS
  r.get('/api/obs/scenes', async (req, res) => { try { res.json(await obs.scenes()); } catch (e) { res.status(503).json({ error: e.message }); } });
  r.post('/api/obs/scene', express.json(), async (req, res) => { try { res.json(await obs.setScene(String(req.body?.scene || ''))); } catch (e) { res.status(503).json({ error: e.message }); } });
  r.get('/api/obs/stats', async (req, res) => { try { res.json(await obs.stats()); } catch (e) { res.status(503).json({ error: e.message }); } });
  // Reinício pelo painel: só quando aberto pelo Lyzard.exe ou pelo Iniciar-Lyzard-Streaming.bat (que sobem o servidor de novo)
  r.post('/api/server/restart', (req, res) => {
    if (process.env.LYZARD_SUPERVISED !== '1') return res.status(409).json({ error: 'Este servidor não foi aberto pelo Lyzard (ícone) nem pelo Iniciar-Lyzard-Streaming.bat, então não volta sozinho. Feche e abra por um deles uma vez.' });
    res.json({ ok: true });
    setTimeout(() => process.emit('lyzard-restart'), 200);
  });
  r.post('/api/obs/mic', express.json(), async (req, res) => { try { res.json(await obs.setMicMuted(!!req.body?.muted)); } catch (e) { res.status(503).json({ error: e.message }); } });
  r.get('/api/obs/transitions', async (req, res) => { try { res.json(await obs.transitions()); } catch (e) { res.status(503).json({ error: e.message }); } });
  r.post('/api/obs/transition', express.json(), async (req, res) => { try { res.json(await obs.setTransition(String(req.body?.name || ''), req.body?.duration)); } catch (e) { res.status(503).json({ error: e.message }); } });
  // Transição gerada no painel (WebM com alfa): salva ao lado da padrão e instala no OBS
  // Stinger gravado no painel. ?target=all (padrão) | scenes (&scenes=["Cena"]) | update · ?name= nome da transição no OBS · ?slug= arquivo
  r.post('/api/obs/transition/custom', express.raw({ type: () => true, limit: '40mb' }), async (req, res) => {
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (media.sniff(buf) !== 'webm') return res.status(400).json({ error: 'Arquivo de vídeo inválido.' });
    const t = require('../obs-transition');
    const target = ['all', 'scenes', 'update'].includes(req.query.target) ? req.query.target : 'all';
    const point = Math.round(Math.min(5000, Math.max(100, Number(req.query.point) || 580)));
    const clean = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
    let name = clean(req.query.name, 60); if (!name) name = t.STINGER_NAME;
    if (!/^Lyzard • /.test(name)) name = 'Lyzard • ' + name;
    const slug = (String(req.query.slug || 'padrao').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'padrao').slice(0, 40);
    let scenes = [];
    if (target === 'scenes') {
      try { scenes = JSON.parse(String(req.query.scenes || '[]')); } catch { scenes = []; }
      scenes = (Array.isArray(scenes) ? scenes : []).filter((x) => typeof x === 'string').map((x) => clean(x, 200)).filter(Boolean).slice(0, 100);
      if (!scenes.length) return res.status(400).json({ error: 'Escolha pelo menos uma cena.' });
    }
    // Um arquivo novo a cada gravação (o OBS só relê o vídeo quando o caminho muda); os antigos do mesmo nome são apagados
    const dir = t.customDir(); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${slug}-${Date.now()}.webm`);
    fs.writeFileSync(file, buf);
    for (const f of fs.readdirSync(dir)) if (f.startsWith(slug + '-') && f.endsWith('.webm') && path.join(dir, f) !== file && /^\d+\.webm$/.test(f.slice(slug.length + 1))) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* em uso pelo OBS: sai na próxima */ } }
    if (!obs.connected) return res.json({ installed: false, file, message: 'O OBS está desconectado: abra o OBS e clique de novo em instalar.' });
    try { res.json({ installed: true, file, point, name, ...(await obs.placeStinger({ name, file, point, target, scenes })) }); }
    catch (e) { res.json({ installed: false, file, message: e.message }); }
  });
  r.get('/api/obs/transition/overrides', async (req, res) => { try { res.json(await obs.sceneOverrides()); } catch (e) { res.status(503).json({ error: e.message }); } });
  r.post('/api/obs/transition/override', express.json({ limit: '4kb' }), async (req, res) => {
    try { res.json(await obs.setSceneOverride(String(req.body?.scene || '').slice(0, 200), req.body?.transition ? String(req.body.transition).slice(0, 80) : null)); }
    catch (e) { res.status(503).json({ error: e.message }); }
  });
  r.get('/api/obs/screenshot', async (req, res) => {
    try { res.json({ image: await obs.screenshot(String(req.query.scene || '').slice(0, 200), Math.min(1920, Math.max(160, Number(req.query.w) || 960))) }); }
    catch (e) { res.status(503).json({ error: e.message }); }
  });
  r.post('/api/obs/transition/install', async (req, res) => { try { res.json(await obs.installStinger()); } catch (e) { res.status(503).json({ error: e.message }); } });
  r.post('/api/obs/clip', async (req, res) => { try { res.json(await obs.saveClip()); } catch (e) { res.status(503).json({ error: e.message }); } });
  r.post('/api/obs/replay/:action', async (req, res) => {
    try { res.json(req.params.action === 'start' ? await obs.startReplay() : req.params.action === 'stop' ? await obs.stopReplay() : (() => { throw new Error('Ação inválida'); })()); }
    catch (e) { res.status(503).json({ error: e.message }); }
  });
  // -------- Configurar OBS (aba do painel; o Configurar-OBS.bat usa as mesmas escolhas)
  const obssetup = require('../obssetup');
  const obsCall = async (req, data) => (await obs.obs.call(req, data)) || {};
  const needObs = () => { if (!obs.connected) throw Object.assign(new Error('O OBS está desconectado: abra o OBS (com o WebSocket ligado) e tente de novo.'), { status: 409 }); };
  r.get('/api/obs/setup', tWrap(async () => {
    const options = obssetup.clean(settings.get().obsSetup || {});
    let info = null; if (obs.connected) { try { info = await obssetup.detect(obsCall); } catch { info = null; } }
    if (!info) info = { gpu: await obssetup.gpuInfo().then((g) => ({ name: g.name, family: g.family, av1: g.av1, names: g.names })), backups: obssetup.listBackups(), devices: [], current: [], monitors: [] };
    return { connected: obs.connected, options, info, plan: obssetup.plan(options, info), resolved: obssetup.resolve(options, info), scenes: obssetup.SCENE_LIST, defaults: obssetup.DEFAULTS, job: obssetup.status(0) };
  }));
  r.post('/api/obs/setup/plan', express.json({ limit: '16kb' }), tWrap(async (req) => {
    const options = obssetup.clean(req.body?.options || {}); const info = req.body?.info && typeof req.body.info === 'object' ? req.body.info : {};
    const safeInfo = { monitors: Array.isArray(info.monitors) ? info.monitors.slice(0, 8) : [], video: info.video || null, gpu: info.gpu || {}, obsVersion: String(info.obsVersion || ''), mic: String(info.mic || '').slice(0, 200) };
    return { plan: obssetup.plan(options, safeInfo), resolved: obssetup.resolve(options, safeInfo) };
  }));
  r.post('/api/obs/setup/devices', tWrap(async () => { needObs(); const i = await obssetup.detect(obsCall, { probe: true }); return { devices: i.devices, current: i.current }; }));
  r.post('/api/obs/setup/run', express.json({ limit: '16kb' }), tWrap(async (req) => {
    needObs(); const options = obssetup.clean(req.body?.options || settings.get().obsSetup || {});
    settings.update({ obsSetup: options });
    return obssetup.start(obsCall, options);
  }));
  r.get('/api/obs/setup/status', tWrap((req) => obssetup.status(Math.max(0, Number(req.query.since) || 0))));
  r.get('/api/obs/setup/backups', tWrap(() => obssetup.listBackups()));
  r.post('/api/obs/setup/backup', tWrap(() => ({ path: require('path').basename(obssetup.backup('manual')) })));
  r.post('/api/obs/setup/restore', express.json({ limit: '4kb' }), tWrap((req) => obssetup.restore(String(req.body?.name || ''))));
  r.post('/api/obs/setup/open-backups', tWrap(() => {
    const dir = process.env.LYZARD_BACKUP_DIR || require('path').join(config.rootDir, 'OBS', 'Backups'); require('fs').mkdirSync(dir, { recursive: true });
    if (process.platform === 'win32') require('child_process').spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
    return { dir };
  }));
  r.post('/api/obs/refresh-sources', async (req, res) => { try { res.json(await obs.refreshBrowserSources()); } catch (e) { res.status(503).json({ error: e.message }); } });

  return r;
}

module.exports = { router, OVERLAYS, DEMO_ALERTS };
