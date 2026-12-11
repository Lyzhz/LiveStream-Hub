/* Painel Lyzard — lógica da interface (sem dependências). */
(() => {
  'use strict';
  const { el, markSVG, PLATFORM_NAMES } = window.Lyzard;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const H = { 'Content-Type': 'application/json', 'X-Lyzard': '1' };
  const api = async (path, opts = {}) => {
    const r = await fetch(path, { ...opts, headers: { ...H, ...(opts.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  };
  const toast = (msg, err) => { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(t._h); t._h = setTimeout(() => (t.className = ''), 3200); };
  const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const nest = (p, v) => p.split('.').reverse().reduce((acc, k) => ({ [k]: acc }), v);
  const time = (t) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
  let S = null, ST = null, sounds = [], obsScenes = [];

  $('#logo').innerHTML = markSVG({ size: 34 });

  /** Acesso para os módulos do painel (aparência, assistente). */
  window.LyzardDash = {
    api, toast, el, $, $$, bind: (scope) => bind(scope), save: (p, v, q) => save(p, v, q),
    get S() { return S; }, get ST() { return ST; }, get sounds() { return sounds; },
    async reloadSettings() { S = await api('/api/settings'); sounds = await api('/api/sounds'); restyle(); renderSceneCards(); renderAlertTypes(); bind(); document.dispatchEvent(new CustomEvent('lyzard:settings', { detail: S })); return S; },
    testAlert: (t, p, e) => testAlert(t, p, e), restartNow: () => restartNow(),
  };

  /* ---------------- Navegação ---------------- */
  function show(page) {
    if (!$('#p-' + page)) page = 'inicio';
    $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'p-' + page));
    $$('#nav a, #bottomNav a').forEach((a) => a.classList.toggle('active', a.dataset.page === page));
    const p = $('#p-' + page);
    $('#pageTitle').textContent = p.dataset.title; $('#pageSub').textContent = p.dataset.sub || '';
    // Prévias só carregam na página visível (economiza CPU/GPU)
    $$('.preview[data-src]').forEach((pv) => mountPreview(pv, p.contains(pv)));
    $('#content').scrollTop = 0;
  }
  addEventListener('hashchange', () => show(location.hash.slice(1)));

  function mountPreview(pv, on) {
    const existing = pv.querySelector('iframe');
    if (!on) { if (existing) existing.remove(); return; }
    if (existing) return;
    const f = document.createElement('iframe');
    const w = +pv.dataset.w, h = +pv.dataset.h;
    f.width = w; f.height = h; f.src = pv.dataset.src; f.setAttribute('scrolling', 'no'); f.setAttribute('allowtransparency', 'true');
    pv.appendChild(f);
    const fit = () => { f.style.transform = `scale(${pv.clientWidth / w})`; };
    new ResizeObserver(fit).observe(pv); fit();
  }

  /* ---------------- Formulários ligados às configurações ---------------- */
  /** O painel usa o mesmo tema e a mesma marca dos overlays. */
  function restyle() { if (!S) return; Lyzard.applyTheme(S.theme); Lyzard.applyBrand(S.brand); }
  async function save(path, value, quiet) {
    try { S = await api('/api/settings', { method: 'PUT', body: JSON.stringify(nest(path, value)) }); if (!quiet) toast('Salvo ✓'); renderAlertSummaries(); restyle(); document.dispatchEvent(new CustomEvent('lyzard:settings', { detail: S })); }
    catch (e) { toast('Não foi possível salvar: ' + e.message, true); }
  }
  function bind(scope = document) {
    $$('[data-path]', scope).forEach((inp) => {
      const p = inp.dataset.path, v = get(S, p);
      if (inp.type === 'checkbox') inp.checked = !!v;
      else if (inp.hasAttribute('data-list')) inp.value = (v || []).join('\n');
      else if (document.activeElement !== inp) inp.value = v ?? '';
      if (inp._bound) return; inp._bound = true;
      const handler = () => {
        let val = inp.type === 'checkbox' ? inp.checked : inp.value;
        if (inp.type === 'number' || inp.type === 'range') val = Number(val);
        if (inp.hasAttribute('data-list')) val = inp.value.split('\n').map((x) => x.trim()).filter(Boolean);
        save(p, val, inp.type === 'range');
      };
      inp.addEventListener('change', handler);
      if (inp.type === 'text') { let t; inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(handler, 600); }); }
    });
  }

  /* ---------------- Alertas ---------------- */
  /** Botão de envio de arquivo (som ou mídia) para a pasta do servidor. */
  function uploadBtn(label, accept, kind, done) {
    const l = el('label', 'btn mini', label); l.style.cursor = 'pointer';
    const i = el('input'); i.type = 'file'; i.accept = accept; i.hidden = true; l.appendChild(i);
    l.addEventListener('click', (e) => e.stopPropagation());
    i.onchange = async () => {
      const f = i.files[0]; i.value = ''; if (!f) return;
      try {
        toast('Enviando…');
        const r = await fetch(`/api/media?kind=${kind}`, { method: 'POST', headers: { 'X-Lyzard': '1', 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(f.name) }, body: f });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText);
        await done(j.file); toast('Arquivo enviado ✓');
      } catch (e) { toast(e.message, true); }
    };
    return l;
  }
  const TYPE_PLATFORMS = { follow: ['twitch', 'kick'], sub: ['twitch', 'kick'], resub: ['twitch', 'kick'], giftsub: ['twitch', 'kick'], raid: ['twitch'], cheer: ['twitch'], yt_subscriber: ['youtube'], superchat: ['youtube'], supersticker: ['youtube'], membership: ['youtube'], member_milestone: ['youtube'], member_gift: ['youtube'], kicks: ['kick'], livepix: ['livepix'] };
  let openType = 'follow';
  function renderAlertTypes() {
    const host = $('#alertTypes'); host.textContent = '';
    for (const [type, d] of Object.entries(S.alerts.types)) {
      const det = el('details', 'atype'); det.dataset.type = type; if (type === openType) det.open = true;
      const sum = el('summary');
      const sw = el('label', 'switch'); sw.style.cssText = 'border:0;padding:0'; const cb = el('input'); cb.type = 'checkbox'; cb.dataset.path = `alerts.types.${type}.enabled`; sw.appendChild(cb);
      sw.addEventListener('click', (e) => e.stopPropagation());
      const pf = el('span', 'pfs'); (TYPE_PLATFORMS[type] || []).forEach((p) => pf.appendChild(el('span', 'pf ' + p)));
      const t = el('div'); t.appendChild(el('div', 't', d.label)); t.appendChild(el('div', 'h', ''));
      const test = el('button', 'mini', 'Testar'); test.onclick = (e) => { e.preventDefault(); testAlert(type); };
      sum.append(sw, t, pf, test); det.appendChild(sum);
      const body = el('div', 'body');
      const f = el('div', 'fields f2');
      const field = (label, key, kind = 'text', attrs = {}) => { const l = el('label', null, label); const i = el(kind === 'select' ? 'select' : 'input'); if (kind !== 'select') i.type = kind; Object.assign(i, attrs); i.dataset.path = `alerts.types.${type}.${key}`; l.appendChild(i); return { l, i }; };
      f.appendChild(field('Rótulo (pequeno, acima)', 'label').l);
      f.appendChild(field('Duração (milissegundos)', 'durationMs', 'number', { min: 2000, max: 30000, step: 500 }).l);
      const hl = field('Título', 'headline').l; hl.style.gridColumn = '1 / -1'; f.appendChild(hl);
      const dt = field('Detalhe', 'detail').l; dt.style.gridColumn = '1 / -1'; f.appendChild(dt);
      const snd = field('Som', 'sound', 'select'); const sel = snd.i;
      sel.appendChild(el('option', null, '(sem som)')).value = '';
      sounds.forEach((s) => { const o = el('option', null, s.replace(/^custom\//, '★ ')); o.value = s; sel.appendChild(o); });
      f.appendChild(snd.l);
      // Envio de som próprio e de GIF/imagem/vídeo para este alerta
      const up = el('div', 'media-row');
      const sndUp = uploadBtn('Enviar som…', 'audio/mpeg,audio/wav,audio/ogg,.mp3,.wav,.ogg', 'sound', async (file) => { sounds = await api('/api/sounds'); await save(`alerts.types.${type}.sound`, file); renderAlertTypes(); });
      up.appendChild(sndUp);
      const mediaBox = el('div', 'media-box');
      if (d.media) {
        const isVid = /\.(webm|mp4)$/i.test(d.media);
        const m = el(isVid ? 'video' : 'img'); m.src = '/media/' + encodeURIComponent(d.media); if (isVid) { m.muted = true; m.autoplay = true; m.loop = true; m.playsInline = true; }
        mediaBox.appendChild(m);
        const pos = el('select'); [['badge', 'No selo (no lugar do símbolo)'], ['above', 'Grande, acima do alerta']].forEach(([v, t]) => { const o = el('option', null, t); o.value = v; pos.appendChild(o); }); pos.dataset.path = `alerts.types.${type}.mediaPos`;
        mediaBox.appendChild(pos);
        const rm = el('button', 'ghost mini', 'Remover mídia'); rm.onclick = async (e) => { e.preventDefault(); await save(`alerts.types.${type}.media`, ''); renderAlertTypes(); }; mediaBox.appendChild(rm);
      }
      mediaBox.appendChild(uploadBtn(d.media ? 'Trocar GIF/vídeo…' : 'Enviar GIF, imagem ou vídeo…', 'image/gif,image/png,image/webp,image/jpeg,video/webm,video/mp4', 'visual', async (file) => { await save(`alerts.types.${type}.media`, file); renderAlertTypes(); }));
      up.appendChild(mediaBox);
      up.style.gridColumn = '1 / -1'; f.appendChild(up);
      if ('showMessage' in d) { const sm = el('label', 'switch', 'Mostrar a mensagem do usuário'); const c = el('input'); c.type = 'checkbox'; c.dataset.path = `alerts.types.${type}.showMessage`; sm.appendChild(c); f.appendChild(sm); }
      body.appendChild(f); det.appendChild(body);
      det.addEventListener('toggle', () => { if (det.open) { openType = type; $$('.atype').forEach((o) => o !== det && (o.open = false)); } });
      host.appendChild(det);
    }
    bind(host); renderAlertSummaries();
  }
  function renderAlertSummaries() {
    if (!S) return;
    $$('.atype').forEach((d) => { const def = S.alerts.types[d.dataset.type]; const h = $('.h', d); if (h) h.textContent = def.headline; });
  }
  const EPIC_TYPES = ['resub', 'giftsub', 'cheer', 'raid', 'superchat', 'supersticker', 'member_milestone', 'member_gift', 'kicks', 'livepix'];
  async function testAlert(type, platform, epic) {
    try {
      const r = await api('/api/test/alert', { method: 'POST', body: JSON.stringify({ type, platform, epic }) });
      const n = ST?.server.overlaysConnected ?? 0;
      toast(n ? `Teste enviado (${n} overlay${n > 1 ? 's' : ''} no OBS)` : (r.receivers ? 'Teste enviado à prévia (nenhum overlay do OBS conectado)' : 'Nenhum overlay aberto'));
    } catch (e) { toast(e.message, true); }
  }
  $('#previewAlertBtn').onclick = () => testAlert(openType);
  $('#testEpic').onclick = () => testAlert(EPIC_TYPES.includes(openType) ? openType : 'giftsub', undefined, true);
  function fillEpicSounds() {
    const sel = $('#epicSound'); if (!sel || sel.options.length) return;
    sel.appendChild(el('option', null, '(mesmo som do evento)')).value = '';
    sounds.forEach((s) => { const o = el('option', null, s); o.value = s; sel.appendChild(o); });
  }
  $('#previewSound').onchange = (e) => {
    const pv = $('#p-alertas .preview'); pv.dataset.src = '/overlay/alerts?preview=1' + (e.target.checked ? '' : '&mute=1');
    mountPreview(pv, false); mountPreview(pv, true);
  };

  /* ---------------- Chat ---------------- */
  $$('[data-chat]').forEach((b) => (b.onclick = () => api('/api/test/chat', { method: 'POST', body: JSON.stringify({ platform: b.dataset.chat }) })));
  $('#clearChat').onclick = () => api('/api/test/chat-clear', { method: 'POST' });

  /* ---------------- Início ---------------- */
  [['follow', 'twitch', 'Follow'], ['sub', 'twitch', 'Inscrição'], ['raid', 'twitch', 'Raid'], ['superchat', 'youtube', 'Super Chat'], ['kicks', 'kick', 'Kicks'], ['livepix', 'livepix', 'LivePix']].forEach(([t, p, l]) => {
    const b = el('button'); b.appendChild(el('span', 'pf ' + p)); b.appendChild(document.createTextNode(l)); b.onclick = () => testAlert(t, p); $('#quickTests').appendChild(b);
  });
  const chatTest = el('button', null, 'Mensagem no chat'); chatTest.onclick = () => api('/api/test/chat', { method: 'POST', body: '{}' }); $('#quickTests').appendChild(chatTest);

  function renderSteps() {
    const t = ST.twitch, y = ST.youtube, k = ST.kick, o = ST.obs;
    const lyzardScenes = obsScenes.some((s) => /^Gameplay/.test(s));
    const steps = [
      ['OBS conectado', o.connected ? `Cena atual: ${o.currentScene}` : (o.lastError || 'Abra o OBS e ative o WebSocket'), o.connected, 'obs'],
      ['Cenas Lyzard no OBS', lyzardScenes ? 'Coleção de cenas encontrada' : 'Rode Configurar-OBS.bat', lyzardScenes, 'obs'],
      ['Twitch conectada', t.authorized ? `Conta ${t.login} • EventSub ${t.eventsub === 'connected' ? 'ativo' : t.eventsub}` : (t.configured ? 'Clique em Conectar' : 'Falta o Client ID no .env'), t.authorized && t.eventsub === 'connected', 'conexoes'],
      ['YouTube conectado', y.authorized ? `Canal ${y.login || ''}` : (y.configured ? 'Clique em Conectar' : 'Falta o Client ID no .env'), y.authorized, 'conexoes'],
      ['Kick conectada', k.authorized ? (k.webhookReady ? `Canal ${k.login || ''}` : (ST.tunnel?.webhookUrl ? 'Cole o endereço do webhook no app da Kick' : 'Falta o endereço público (túnel)')) : (k.configured ? 'Clique em Conectar' : 'Falta o Client ID no .env'), k.authorized && k.webhookReady, 'conexoes'],
    ];
    const host = $('#steps'); host.textContent = '';
    const allDone = steps.every((x) => x[2]);
    $('#stepsTitle').textContent = allDone ? 'Tudo pronto' : 'Primeiros passos';
    $('#stepsLead').hidden = allDone;
    if (allDone) {
      const g = el('div', 'all-good'); g.appendChild(el('div', 'n', '✓'));
      const tx = el('div'); tx.appendChild(el('b', null, 'OBS, Twitch, YouTube e Kick conectados')); tx.appendChild(el('div', 'muted small', `Cena atual: ${o.currentScene || '—'}`)); g.appendChild(tx);
      host.appendChild(g);
    } else {
      steps.forEach(([title, sub, done, go], i) => {
        const s = el('div', 'step' + (done ? ' done' : ''));
        s.appendChild(el('div', 'n', done ? '✓' : String(i + 1)));
        const tx = el('div'); tx.appendChild(el('b', null, title)); tx.appendChild(el('span', null, sub)); s.appendChild(tx);
        if (!done && go) { const a = el('a', 'btn mini', 'Resolver'); a.href = '#' + go; s.appendChild(a); } else s.appendChild(el('span'));
        host.appendChild(s);
      });
    }
    $('#connBadge').hidden = steps.slice(2).every((x) => x[2]);
  }

  /* ---------------- Conexões ---------------- */
  const copyBox = (value) => { const d = el('div', 'copy'); d.appendChild(el('code', null, value)); const b = el('button', 'mini', 'Copiar'); b.onclick = () => navigator.clipboard.writeText(value).then(() => toast('Copiado')); d.appendChild(b); return d; };
  function guide(items) { const ol = el('ol', 'guide'); items.forEach((it) => { const li = el('li'); (Array.isArray(it) ? it : [it]).forEach((p) => li.appendChild(typeof p === 'string' ? document.createTextNode(p) : p)); ol.appendChild(li); }); return ol; }
  const B = (t) => el('b', null, t); const C = (t) => el('code', null, t);

  function connCard({ key, name, letter, status, lines, warn, guideItems, canConnect }) {
    const c = el('div', 'card');
    const head = el('div', 'conn-head');
    head.appendChild(el('div', 'logo ' + key, letter)); head.appendChild(el('h3', null, name));
    head.appendChild(el('span', 'pill ' + status[0], status[1])); c.appendChild(head);
    const info = el('div', 'small muted'); info.style.marginTop = '12px'; lines.filter(Boolean).forEach((l) => info.appendChild(el('div', null, l))); c.appendChild(info);
    if (warn) { const n = el('div', 'notice small', warn); n.style.marginTop = '12px'; c.appendChild(n); }
    const row = el('div', 'row'); row.style.marginTop = '14px';
    if (canConnect === 'connect') { const a = el('a', 'btn primary', `Conectar ${name}`); a.href = `/auth/${key}/login`; row.appendChild(a); }
    if (canConnect === 'connected') {
      const a = el('a', 'btn', 'Reautorizar'); a.href = `/auth/${key}/login`; row.appendChild(a);
      const d = el('button', 'danger', 'Desconectar'); d.onclick = async () => { if (confirm(`Desconectar ${name}? Os tokens serão revogados e apagados deste PC.`)) { await api(`/api/auth/${key}/disconnect`, { method: 'POST' }); toast(`${name} desconectado`); poll(); } }; row.appendChild(d);
    }
    if (row.children.length) c.appendChild(row);
    if (guideItems) { const det = el('details', 'howto'); det.appendChild(el('summary', null, 'Como configurar (passo a passo)')); det.appendChild(guide(guideItems)); if (canConnect === 'setup') det.open = true; c.appendChild(det); }
    return c;
  }

  function tunnelBox(tn, k) {
    const box = el('div', 'tunnel-box');
    const head = el('div', 'row between');
    head.appendChild(el('b', null, 'Endereço público (Cloudflare Tunnel)'));
    const pill = tn.state === 'up' || tn.fixed ? ['ok', tn.fixed ? 'Fixo' : 'Túnel ativo'] : tn.state === 'starting' ? ['warn', 'Abrindo…'] : tn.mode === 'off' ? ['', 'Desligado'] : ['err', tn.state === 'missing' ? 'Não instalado' : 'Caiu'];
    head.appendChild(el('span', 'pill ' + pill[0], pill[1])); box.appendChild(head);
    if (tn.webhookUrl) {
      box.appendChild(el('div', 'small muted', 'Cole este endereço em Webhooks no app da Kick:'));
      box.appendChild(copyBox(tn.webhookUrl));
      if (!tn.kickConfirmed) {
        box.appendChild(el('div', 'notice small', tn.fixed ? 'Confirme que este é o endereço configurado no app da Kick.' : 'O endereço do túnel rápido muda toda vez que o servidor reinicia. Se ainda não colou este, cole agora na Kick.'));
        const row = el('div', 'row'); row.style.marginTop = '10px';
        const open = el('a', 'btn', 'Abrir app da Kick'); open.href = 'https://kick.com/settings/developer'; open.target = '_blank'; open.rel = 'noopener'; row.appendChild(open);
        const ok = el('button', 'primary', 'Já colei'); ok.onclick = async () => { await api('/api/tunnel/confirm', { method: 'POST' }); toast('Assinando os eventos da Kick…'); setTimeout(poll, 1500); }; row.appendChild(ok);
        box.appendChild(row);
      } else box.appendChild(el('div', 'small ok-text', k.webhookReady ? '✓ Endereço confirmado e eventos assinados.' : '✓ Endereço confirmado. Assinando eventos…'));
    } else if (tn.lastError) box.appendChild(el('div', 'notice small', tn.lastError));
    else if (tn.mode === 'off') box.appendChild(el('div', 'small muted', 'Túnel desligado (TUNNEL=off no .env).'));
    else box.appendChild(el('div', 'small muted', 'Abrindo o túnel…'));
    return box;
  }

  function renderConnections() {
    const { twitch: t, youtube: y, kick: k, obs: o, server } = ST;
    const r = server.redirectUris; const host = $('#connCards');
    const open = $$('#connCards details.howto').map((d) => d.open);
    host.textContent = '';
    const st = (p, okTxt, okCond, pending) => (!p.configured ? ['warn', 'Configurar'] : !p.authorized ? ['warn', 'Não conectado'] : okCond ? ['ok', okTxt] : ['warn', pending]);
    host.appendChild(connCard({
      key: 'twitch', name: 'Twitch', letter: 'T',
      status: st(t, 'Ativo', t.eventsub === 'connected', t.eventsub),
      lines: [t.login && `Conta: ${t.login}`, t.authorized && `Último evento: ${time(t.lastEventAt)}`, t.lastError],
      warn: [t.missingScopes?.length && `Permissões faltando (${t.missingScopes.join(', ')}). Clique em Reautorizar.`, t.subscriptionErrors?.length && `Eventos que falharam: ${t.subscriptionErrors.map((e) => e.type).join(', ')}.`].filter(Boolean).join(' ') || null,
      canConnect: !t.configured ? 'setup' : t.authorized ? 'connected' : 'connect',
      guideItems: [['Acesse ', B('dev.twitch.tv/console/apps'), ' e clique em ', B('Registrar seu aplicativo'), ' (categoria: Broadcaster Suite).'], ['Em ', B('URLs de redirecionamento OAuth'), ', cole:', copyBox(r.twitch)], ['Tipo de cliente: ', B('Confidencial'), '. Salve, abra o app e gere um ', B('Segredo do cliente'), '.'], ['Copie o ID e o segredo para ', C('Server/.env'), ' (', C('TWITCH_CLIENT_ID'), ' e ', C('TWITCH_CLIENT_SECRET'), ') e reinicie o servidor.'], ['Volte aqui e clique em ', B('Conectar Twitch'), '. Você autoriza com a sua conta de streamer.']],
    }));
    host.appendChild(connCard({
      key: 'youtube', name: 'YouTube', letter: 'Y',
      status: st(y, y.mode === 'poll' ? 'Chat (consulta)' : 'Chat ao vivo', y.state === 'connected', y.state === 'waiting-live' ? 'Aguardando live' : y.state),
      lines: [y.login && `Canal: ${y.login}`, y.authorized && `Cota usada hoje (estimada): ${y.quotaUsedEstimate} de 10.000`, y.lastError],
      canConnect: !y.configured ? 'setup' : y.authorized ? 'connected' : 'connect',
      guideItems: [['No ', B('console.cloud.google.com'), ', crie um projeto e ative a ', B('YouTube Data API v3'), '.'], ['Em ', B('Tela de consentimento OAuth'), ': tipo Externo, adicione seu e-mail como usuário de teste e depois clique em ', B('Publicar app'), ' (em modo de teste, o Google expira o acesso a cada 7 dias).'], ['Em ', B('Credenciais → Criar credenciais → ID do cliente OAuth'), ', escolha ', B('App para computador'), '. O endereço de retorno usado é:', copyBox(r.youtube)], ['Copie o ID e a chave secreta para ', C('YOUTUBE_CLIENT_ID'), ' e ', C('YOUTUBE_CLIENT_SECRET'), ' no ', C('Server/.env'), ' e reinicie.'], ['Clique em ', B('Conectar YouTube'), ' e escolha o canal da live. O Google vai avisar que o app não é verificado: é o seu próprio app, pode continuar.']],
    }));
    const tn = ST.tunnel || {};
    const kickCard = connCard({
      key: 'kick', name: 'Kick', letter: 'K',
      status: st(k, 'Recebendo eventos', k.webhookReady, !tn.url ? 'Sem endereço público' : 'Falta o webhook'),
      lines: [k.login && `Canal: ${k.login}`, k.authorized && `Último evento recebido: ${time(k.lastWebhookAt)}`, k.lastError],
      canConnect: !k.configured ? 'setup' : k.authorized ? 'connected' : 'connect',
      guideItems: [['Acesse ', B('kick.com/settings/developer'), ' e crie um aplicativo.'], ['Em ', B('Redirect URL'), ', cole:', copyBox(r.kick)], ['Marque os escopos ', B('Ler informações do usuário'), ', ', B('Ler informações do canal'), ' e ', B('Inscrever-se em eventos'), '.'], ['Copie Client ID e Client Secret para ', C('KICK_CLIENT_ID'), ' e ', C('KICK_CLIENT_SECRET'), ' no ', C('Server/.env'), ', reinicie e clique em ', B('Conectar Kick'), '.'], ['Instale o túnel uma única vez: abra o terminal e rode ', C('winget install --id Cloudflare.cloudflared'), '. O Lyzard abre o túnel sozinho ao iniciar.'], ['No app da Kick, ative ', B('Webhooks'), ' e cole o endereço do quadro "Endereço público" acima. Ele muda a cada vez que o servidor reinicia.']],
    });
    if (k.configured) kickCard.insertBefore(tunnelBox(tn, k), kickCard.querySelector('details.howto'));
    host.appendChild(kickCard);
    const lp = ST.livepix || {};
    host.appendChild(connCard({
      key: 'livepix', name: 'LivePix', letter: 'L',
      status: !lp.configured ? ['warn', 'Configurar'] : !lp.enabled ? ['', 'Desligado'] : lp.lastError && !lp.authorized ? ['err', 'Erro'] : lp.mode === 'webhook' ? ['ok', 'Tempo real'] : lp.authorized ? ['ok', `Consultando a cada ${20}s`] : ['warn', 'Conectando…'],
      lines: [lp.authorized && `Modo: ${lp.mode === 'webhook' ? 'webhook pelo túnel (instantâneo)' : 'consulta periódica'}`, lp.authorized && `Última doação: ${time(lp.lastEventAt)}`, lp.lastError],
      canConnect: !lp.configured ? 'setup' : null,
      guideItems: [['Em ', B('livepix.gg'), ', abra ', B('Configurações da conta → Aplicações'), ' e crie um aplicativo (marque as permissões de ', B('mensagens'), ' e ', B('webhooks'), ').'], ['Copie Client ID e Client Secret para ', C('LIVEPIX_CLIENT_ID'), ' e ', C('LIVEPIX_CLIENT_SECRET'), ' no ', C('Server/.env'), ' (ou use o Assistente) e reinicie.'], ['Pronto: o Lyzard registra o webhook sozinho pelo túnel e, sem túnel, consulta as doações a cada 20 segundos. O alerta é o “LivePix” em Alertas.']],
    }));
    host.appendChild(connCard({
      key: 'obs', name: 'OBS Studio', letter: '◉',
      status: o.connected ? ['ok', 'Conectado'] : ['err', 'Desconectado'],
      lines: [o.url, o.currentScene && `Cena no ar: ${o.currentScene}`, !o.passwordSet && 'OBS_WS_PASSWORD está vazio no .env', o.lastError],
      guideItems: [['No OBS: ', B('Ferramentas → Configurações do Servidor WebSocket'), '. Marque ', B('Ativar servidor WebSocket'), ' (porta 4455).'], ['Clique em ', B('Mostrar informações de conexão'), ' e confira se a senha é a mesma de ', C('OBS_WS_PASSWORD'), ' no ', C('Server/.env'), '.'], 'O painel reconecta sozinho quando o OBS abre.'],
    }));
    $$('#connCards details.howto').forEach((d, i) => { if (open[i] !== undefined) d.open = open[i]; });
  }

  /* ---------------- Jogando agora ---------------- */
  function renderNowPlaying() {
    const np = ST.nowPlaying; const c = np.current;
    const reasons = { offline: 'Nenhuma plataforma ao vivo agora — o overlay fica oculto.', disabled: 'Desativado nas configurações.' };
    $('#npBig').textContent = c.visible ? c.game : 'Oculto';
    $('#npWhy').textContent = c.visible ? `Vindo de ${PLATFORM_NAMES[c.platform] || c.platform}${c.stale ? ' (usando cache: a última consulta falhou)' : ''}` : `${reasons[c.reason] || c.reason}${c.upcoming ? ` Categoria configurada: ${c.upcoming}.` : ''}`;
    const ph = $('#npPlatforms'); ph.textContent = '';
    for (const [p, v] of Object.entries(np.platforms)) {
      const line = el('div', 'row'); line.style.marginTop = '6px';
      line.appendChild(el('span', 'pf ' + p)); line.appendChild(el('b', null, PLATFORM_NAMES[p]));
      line.appendChild(el('span', 'pill ' + (v.live ? 'ok' : ''), v.live ? 'ao vivo' : 'offline'));
      line.appendChild(el('span', 'muted', `${v.category || 'sem categoria'} • ${time(v.updatedAt)}${v.error ? ' • erro: ' + v.error : ''}`));
      ph.appendChild(line);
    }
    if (!Object.keys(np.platforms).length) ph.appendChild(el('div', 'muted', 'Conecte a Twitch para a detecção automática.'));
    const obsLive = ST.obs.connected && ST.obs.streaming;
    $('#heroLabel').textContent = c.visible ? (c.label || 'Jogando agora') : obsLive ? 'Ao vivo pelo OBS' : 'Fora do ar';
    $('#heroGame').textContent = c.visible ? c.game : (c.upcoming || (obsLive ? 'Transmitindo' : 'Nenhuma live no momento'));
    $('#heroSub').textContent = c.visible ? `Detectado na ${PLATFORM_NAMES[c.platform] || c.platform}` : obsLive ? 'As plataformas levam alguns segundos para mostrar a live como no ar.' : (c.upcoming ? 'Categoria configurada na Twitch' : 'Quando você entrar ao vivo, o jogo aparece aqui automaticamente.');
    const strip = $('#liveStrip'); strip.textContent = '';
    const heroPf = $('#heroPlatforms'); if (heroPf) heroPf.textContent = '';
    ['twitch', 'youtube', 'kick'].forEach((p) => {
      const live = p === 'youtube' ? ST.youtube.state === 'connected' : !!np.platforms[p]?.live;
      const chip = el('span', 'live-chip' + (live ? ' on' : '')); chip.appendChild(el('span', 'dot')); chip.appendChild(document.createTextNode(PLATFORM_NAMES[p])); strip.appendChild(chip);
      if (heroPf) { const hc = el('span', 'hero-chip' + (live ? ' on' : '')); hc.appendChild(el('span', 'dot')); hc.appendChild(document.createTextNode(PLATFORM_NAMES[p] + ' ')); hc.appendChild(el('small', null, live ? 'ao vivo' : 'offline')); heroPf.appendChild(hc); }
    });
  }

  /* ---------------- Cenas ---------------- */
  const SCENES = [
    ['starting', 'Starting Soon', 'Começando', [['Título', 'scenes.startingSoon.title'], ['Subtítulo', 'scenes.startingSoon.subtitle'], ['Contagem (minutos)', 'scenes.startingSoon.countdownMinutes', 'number']]],
    ['brb', 'Be Right Back', 'Volto já', [['Título', 'scenes.brb.title'], ['Subtítulo', 'scenes.brb.subtitle']]],
    ['chatting', 'Just Chatting', 'Just Chatting', [['Título', 'scenes.justChatting.title']]],
    ['intermission', 'Intervalo', 'Intervalo', [['Título', 'scenes.intermission.title'], ['Subtítulo', 'scenes.intermission.subtitle'], ['A seguir (vazio = categoria)', 'scenes.intermission.nextUp']]],
    ['ending', 'Encerramento', 'Encerramento', [['Título', 'scenes.ending.title'], ['Subtítulo', 'scenes.ending.subtitle']]],
    ['offline', 'Offline', 'Offline', [['Título', 'scenes.offline.title'], ['Subtítulo', 'scenes.offline.subtitle']]],
    ['gameplay-tl', 'Gameplay • webcam sup. esquerda', 'Gameplay • Cam Sup. Esquerda', []],
    ['gameplay-tr', 'Gameplay • webcam sup. direita', 'Gameplay • Cam Sup. Direita', []],
    ['gameplay-bl', 'Gameplay • webcam inf. esquerda', 'Gameplay • Cam Inf. Esquerda', []],
    ['gameplay-br', 'Gameplay • webcam inf. direita', 'Gameplay • Cam Inf. Direita', []],
  ];
  function renderSceneCards() {
    const host = $('#sceneCards');
    SCENES.forEach(([key, title, obsName, fields]) => {
      const c = el('div', 'card scene-card'); c.dataset.obs = obsName;
      const pv = el('div', 'preview' + (key.startsWith('gameplay') ? ' game' : '')); pv.dataset.src = `/overlay/${key}?preview=1`; pv.dataset.w = 1920; pv.dataset.h = 1080; c.appendChild(pv);
      const m = el('div', 'meta'); const top = el('div', 'row between'); top.appendChild(el('h3', null, title));
      const go = el('button', 'mini', 'Pôr no ar'); go.onclick = () => setScene(obsName); top.appendChild(go); m.appendChild(top);
      fields.forEach(([label, path, type]) => { const l = el('label', null, label); const i = el('input'); i.type = type || 'text'; i.dataset.path = path; l.appendChild(i); m.appendChild(l); });
      c.appendChild(m); host.appendChild(c);
    });
  }

  /* ---------------- OBS ---------------- */
  async function setScene(name) {
    try { await api('/api/obs/scene', { method: 'POST', body: JSON.stringify({ scene: name }) }); toast(`No ar: ${name}`); poll(); }
    catch (e) { toast(ST?.obs.connected ? `Cena "${name}" não existe no OBS. Rode Configurar-OBS.bat.` : 'OBS não conectado', true); }
  }
  const SCENE_META = [
    [/starting|começando/i, 'Abertura da live', 'Abertura'],
    [/gameplay/i, 'Jogo com webcam no canto', 'Jogo'],
    [/chatting|webcam|conversa/i, 'Conversa com o chat', 'Talk'],
    [/be right back|volto|pausa|intervalo|intermission/i, 'Pausa curta', 'Pausa'],
    [/chat/i, 'Consulta e leitura', 'Chat'],
    [/ending|encerramento/i, 'Fechamento da live', 'Fim'],
    [/offline/i, 'Canal fora do ar', 'Offline'],
  ];
  function sceneButtons(host) {
    host.textContent = '';
    if (!ST.obs.connected) { host.appendChild(el('div', 'muted', 'Conecte o OBS para trocar de cena por aqui.')); return; }
    obsScenes.forEach((s) => {
      const current = s === ST.obs.currentScene;
      const meta = SCENE_META.find(([re]) => re.test(s));
      const b = el('button', current ? 'current' : '');
      b.appendChild(el('b', null, s));
      b.appendChild(el('span', 'scene-desc', meta ? meta[1] : 'Cena do OBS'));
      b.appendChild(el('span', 'scene-tag', current ? 'No ar' : (meta ? meta[2] : 'Cena')));
      b.onclick = () => setScene(s); host.appendChild(b);
    });
  }
  async function renderStats() {
    const host = $('#stats'); if (!ST.obs.connected) { host.textContent = ''; host.appendChild(el('div', 'muted', 'Sem conexão com o OBS.')); return; }
    try {
      const x = await api('/api/obs/stats'); host.textContent = '';
      const box = (label, v, cls) => { const c = el('div', 'stat'); c.appendChild(el('div', 'small muted', label)); c.appendChild(el('div', 'v ' + (cls || ''), v)); host.appendChild(c); };
      const pct = (a, b) => (b ? ((a / b) * 100).toFixed(2) + '%' : '0%');
      box('CPU do OBS', `${x.cpuUsage.toFixed(1)}%`, x.cpuUsage > 25 ? 'bad' : 'good');
      box('FPS', x.activeFps.toFixed(1), x.activeFps < 58 ? 'bad' : 'good');
      box('Tempo de render', `${x.averageFrameRenderTimeMs.toFixed(2)} ms`, x.averageFrameRenderTimeMs > 8 ? 'bad' : 'good');
      box('Memória', `${Math.round(x.memoryUsageMb)} MB`);
      box('Perdidos (render/GPU)', pct(x.renderSkippedFrames, x.renderTotalFrames), x.renderSkippedFrames / (x.renderTotalFrames || 1) > 0.005 ? 'bad' : 'good');
      box('Perdidos (encoder)', pct(x.outputSkippedFrames, x.outputTotalFrames), x.outputSkippedFrames / (x.outputTotalFrames || 1) > 0.005 ? 'bad' : 'good');
      if (x.video) box('Vídeo', `${x.video.output} @ ${Math.round(x.video.fps)}`);
      if (x.stream) box('Transmissão', x.stream.active ? `No ar • ${pct(x.stream.skippedFrames, x.stream.totalFrames)} perdidos` : 'Parada', x.stream.active ? 'good' : '');
    } catch { /* OBS caiu entre chamadas */ }
  }
  $('#refreshSources').onclick = async () => { try { const r = await api('/api/obs/refresh-sources', { method: 'POST' }); toast(`${r.refreshed} Browser Sources recarregadas`); } catch (e) { toast(e.message, true); } };

  /* ---------------- Fontes ---------------- */
  [['Gameplay • webcam sup. esquerda', 'gameplay-tl', '2560 × 1440'], ['Gameplay • webcam sup. direita', 'gameplay-tr', '2560 × 1440'], ['Gameplay • webcam inf. esquerda', 'gameplay-bl', '2560 × 1440'], ['Gameplay • webcam inf. direita', 'gameplay-br', '2560 × 1440'], ['Moldura da webcam', 'webcam-frame', '1920 × 1080'], ['Alertas (a única fonte com som)', 'alerts', '1280 × 360'], ['Chat', 'chat', '600 × 900'], ['Jogando agora (avulso)', 'now-playing', '1000 × 150'], ['Starting Soon', 'starting', '2560 × 1440'], ['Be Right Back', 'brb', '2560 × 1440'], ['Just Chatting', 'chatting', '2560 × 1440'], ['Intervalo', 'intermission', '2560 × 1440'], ['Encerramento', 'ending', '2560 × 1440'], ['Offline', 'offline', '2560 × 1440']].forEach(([n, k, size]) => {
    const tr = el('tr'); const url = `${location.origin}/overlay/${k}`;
    tr.appendChild(el('td', null, n)); const td = el('td'); td.appendChild(el('code', null, url)); tr.appendChild(td); tr.appendChild(el('td', 'muted', size));
    const b = el('button', 'mini', 'Copiar'); b.onclick = () => navigator.clipboard.writeText(url).then(() => toast('Endereço copiado')); const tb = el('td'); tb.appendChild(b); tr.appendChild(tb);
    $('#urls tbody').appendChild(tr);
  });

  /* ---------------- Registros ---------------- */
  const KIND_LABEL = { follow: 'seguiu', sub: 'se inscreveu', resub: 'renovou', giftsub: 'presenteou subs', raid: 'raid', cheer: 'bits', yt_subscriber: 'inscreveu-se', superchat: 'Super Chat', supersticker: 'Super Sticker', membership: 'virou membro', member_milestone: 'marco de membro', member_gift: 'presenteou', kicks: 'Kicks', livepix: 'LivePix' };
  function feed(host, list, max) {
    host.textContent = '';
    const items = list.filter((e) => e.kind === 'alert').slice(0, max);
    if (!items.length) { host.appendChild(el('div', 'empty', 'Nenhum evento ainda. Use um teste rápido para ver como fica.')); return; }
    items.forEach((e) => {
      const it = el('div', 'it');
      it.appendChild(el('span', 'feed-ava ' + e.platform, (e.vars?.user || '?').trim().charAt(0).toUpperCase() || '?'));
      const tx = el('span'); tx.appendChild(el('b', null, e.vars?.user || '—')); tx.appendChild(document.createTextNode(` ${KIND_LABEL[e.type] || e.type}${e.vars?.amount ? ' • ' + e.vars.amount : ''}${e.vars?.count ? ' • ' + e.vars.count : ''}${e.vars?.viewers ? ' • ' + e.vars.viewers + ' pessoas' : ''}`));
      tx.appendChild(el('span', 'when', time(e.at))); it.appendChild(tx);
      it.appendChild(e.test ? el('span', 'pill', 'teste') : el('span'));
      host.appendChild(it);
    });
  }
  async function logs() {
    const [h, l] = await Promise.all([api('/api/history'), api('/api/logs')]);
    feed($('#homeFeed'), h, 8); feed($('#feed'), h, 100);
    const sl = $('#serverLog'); sl.textContent = '';
    l.forEach((e) => sl.appendChild(el('div', e.level, `${e.ts.slice(11, 19)} [${e.scope}] ${e.msg}`)));
  }

  /* ---------------- Atualização periódica ---------------- */
  async function poll() {
    try { ST = await api('/api/status'); }
    catch { $('#dotSrv').className = 'dot'; $('#txtSrv').textContent = 'Servidor desligado'; return; }
    $('#dotSrv').className = 'dot ok';
    const n = ST.server.overlaysConnected; $('#txtSrv').textContent = `Servidor ok · ${n} overlay${n === 1 ? '' : 's'}`;
    $('#dotObs').className = 'dot ' + (ST.obs.connected ? 'ok' : ''); $('#txtObs').textContent = ST.obs.connected ? `OBS • ${ST.obs.currentScene}` : 'OBS desconectado';
    $('#obsLead').textContent = ST.obs.connected ? `Conectado em ${ST.obs.url}` : 'OBS desconectado — abra o OBS e ative o WebSocket.';
    if (ST.obs.connected) { try { obsScenes = await api('/api/obs/scenes'); } catch { obsScenes = []; } } else obsScenes = [];
    renderSteps(); renderNowPlaying(); renderConnections(); renderReplay();
    if (location.hash === '#obs') loadTransitions();
    sceneButtons($('#homeScenes')); sceneButtons($('#obsScenes'));
    $$('.scene-card').forEach((c) => c.classList.toggle('current', c.dataset.obs === ST.obs.currentScene));
    if ($('#p-obs').classList.contains('active')) renderStats();
    renderBanners(); applyLiveMode();
  }

  /* ---------------- Avisos no topo (só aparecem aqui no painel, nunca na live) ---------------- */
  const ICON = {
    micOff: '<svg viewBox="0 0 24 24"><path d="M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.9-.8"/><path d="M19 11a7 7 0 0 1-1.2 3.9M5 11a7 7 0 0 0 11 5.7M12 19v3M3 3l18 18"/></svg>',
    link: '<svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
  };
  const baseTitle = document.title;
  function banner(kind, icon, title, sub, actions) {
    const b = el('div', 'banner ' + kind); const ic = el('div', 'ic'); ic.innerHTML = icon; b.appendChild(ic);
    const tx = el('div', 'tx'); tx.appendChild(el('b', null, title)); if (sub) (typeof sub === 'string' ? tx.appendChild(el('span', null, sub)) : tx.appendChild(sub)); b.appendChild(tx);
    const row = el('div', 'row'); actions.forEach((a) => row.appendChild(a)); b.appendChild(row);
    return b;
  }
  function renderBanners() {
    const host = $('#banners'); host.textContent = '';
    const o = ST.obs, k = ST.kick, tn = ST.tunnel || {};
    const micMuted = o.connected && o.mic && o.mic.muted === true;
    if (micMuted) {
      const un = el('button', 'primary', 'Desmutar');
      un.onclick = async () => { try { await api('/api/obs/mic', { method: 'POST', body: JSON.stringify({ muted: false }) }); toast('Microfone ligado'); } catch (e) { toast(e.message, true); } poll(); };
      host.appendChild(banner('bad' + (o.streaming ? ' pulse' : ''), ICON.micOff, o.streaming ? 'Você está ao vivo com o microfone mutado' : 'Microfone mutado no OBS', `Fonte: ${o.mic.name}. Este aviso aparece só aqui no painel.`, [un]));
    }
    document.title = (micMuted ? '🔇 ' : '') + baseTitle;
    if (k.configured && k.authorized && tn.webhookUrl && !tn.kickConfirmed) {
      const sub = el('div'); sub.appendChild(el('span', null, tn.fixed ? 'Confirme que este é o endereço configurado em Webhooks no app da Kick:' : 'O túnel abriu com um endereço novo. Cole em Webhooks no app da Kick para receber follows, subs e chat:'));
      sub.appendChild(el('br')); sub.appendChild(el('code', null, tn.webhookUrl));
      const cp = el('button', null, 'Copiar'); cp.onclick = () => navigator.clipboard.writeText(tn.webhookUrl).then(() => toast('Endereço copiado'));
      const op = el('a', 'btn', 'Abrir app da Kick'); op.href = 'https://kick.com/settings/developer'; op.target = '_blank'; op.rel = 'noopener';
      const ok = el('button', 'primary', 'Já colei'); ok.onclick = async () => { await api('/api/tunnel/confirm', { method: 'POST' }); toast('Assinando os eventos da Kick…'); setTimeout(poll, 1500); };
      host.appendChild(banner('warn', ICON.link, 'Endereço da Kick mudou', sub, [cp, op, ok]));
    }
  }

  /* ---------------- Modo ao vivo ---------------- */
  const MODE_KEY = 'lyzard.liveMode';
  let liveMode = 'auto'; try { liveMode = localStorage.getItem(MODE_KEY) || 'auto'; } catch { /* ignore */ }
  const isLiveNow = () => !!(ST && (ST.obs.streaming || Object.values(ST.nowPlaying?.platforms || {}).some((p) => p.live)));
  function applyLiveMode() {
    const on = liveMode === 'on' || (liveMode === 'auto' && isLiveNow());
    document.body.classList.toggle('live-mode', on);
    $('#modeBtn').classList.toggle('on', on);
    $('#modeTxt').textContent = 'Modo ao vivo: ' + ({ auto: on ? 'auto (no ar)' : 'auto', on: 'ligado', off: 'desligado' })[liveMode];
    if (on && $('#p-inicio').classList.contains('active')) renderHealth();
  }
  $('#modeBtn').onclick = () => {
    liveMode = { auto: 'on', on: 'off', off: 'auto' }[liveMode];
    try { localStorage.setItem(MODE_KEY, liveMode); } catch { /* ignore */ }
    applyLiveMode();
    toast({ auto: 'Modo ao vivo automático: liga sozinho quando a live começa', on: 'Modo ao vivo ligado', off: 'Modo ao vivo desligado' }[liveMode]);
  };
  function dur(ms) { const t = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return h ? `${h}h${String(m).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; }
  async function renderHealth() {
    const host = $('#liveHealth');
    $('#liveClock').textContent = ST.obs.streaming && ST.obs.streamStartedAt ? `AO VIVO • ${dur(Date.now() - ST.obs.streamStartedAt)}` : (isLiveNow() ? 'AO VIVO' : 'FORA DO AR');
    $('#liveClock').className = 'pill ' + (isLiveNow() ? 'err' : '');
    if (!ST.obs.connected) { host.textContent = ''; host.appendChild(el('div', 'muted small', 'OBS desconectado.')); return; }
    try {
      const x = await api('/api/obs/stats'); host.textContent = '';
      const box = (label, v, cls) => { const c = el('div', 'stat'); c.appendChild(el('div', 'small muted', label)); c.appendChild(el('div', 'v ' + (cls || ''), v)); host.appendChild(c); };
      const pct = (a, b) => (b ? ((a / b) * 100).toFixed(2) + '%' : '0%');
      const sDrop = x.stream?.totalFrames ? x.stream.skippedFrames / x.stream.totalFrames : 0;
      box('Frames perdidos (rede)', x.stream?.active ? pct(x.stream.skippedFrames, x.stream.totalFrames) : '—', sDrop > 0.005 ? 'bad' : 'good');
      box('Encoder', pct(x.outputSkippedFrames, x.outputTotalFrames), x.outputSkippedFrames / (x.outputTotalFrames || 1) > 0.005 ? 'bad' : 'good');
      box('FPS', x.activeFps.toFixed(0), x.activeFps < 58 ? 'bad' : 'good');
      box('CPU do OBS', `${x.cpuUsage.toFixed(0)}%`, x.cpuUsage > 25 ? 'bad' : 'good');
    } catch { /* OBS caiu entre chamadas */ }
  }

  /* ---------------- Chat ao vivo no painel (conexão própria, não conta como overlay) ---------------- */
  (function liveSocket() {
    const host = $('#miniChat'); let first = true, attempt = 0;
    function add(m) {
      if (first) { host.textContent = ''; first = false; }
      const d = el('div', 'm'); d.dataset.id = m.id; d.dataset.platform = m.platform; d.dataset.user = m.userId || '';
      d.appendChild(el('span', 'pf ' + m.platform));
      const u = el('span', 'u', m.user); if (m.color) u.style.color = m.color; d.appendChild(u);
      (m.fragments || []).forEach((f) => { if (f.type === 'emote' && f.url) { const i = el('img'); i.src = f.url; i.alt = f.text; d.appendChild(i); } else d.appendChild(document.createTextNode(f.text)); });
      const stick = host.scrollHeight - host.scrollTop - host.clientHeight < 40;
      host.appendChild(d); while (host.children.length > 80) host.firstChild.remove();
      if (stick) host.scrollTop = host.scrollHeight;
    }
    function open() {
      const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?preview=1');
      ws.onopen = () => { attempt = 0; };
      ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        const p = msg.payload;
        if (msg.type === 'hello') { host.textContent = ''; first = true; (p.chat || []).forEach(add); if (first) host.appendChild(el('div', 'muted small', 'As mensagens aparecem aqui.')); }
        else if (msg.type === 'chat') add(p);
        else if (msg.type === 'chat-delete') host.querySelectorAll(`.m[data-id="${CSS.escape(p.id)}"]`).forEach((x) => x.classList.add('del'));
        else if (msg.type === 'chat-clear-user') host.querySelectorAll(`.m[data-platform="${p.platform}"][data-user="${CSS.escape(p.userId)}"]`).forEach((x) => x.classList.add('del'));
        else if (msg.type === 'chat-clear') host.querySelectorAll(p.platform ? `.m[data-platform="${p.platform}"]` : '.m').forEach((x) => x.remove());
        else if (msg.type === 'obs-mic' && ST) { ST.obs.mic = p; renderBanners(); }
        else if (msg.type === 'obs-stream') setTimeout(poll, 800);
      };
      ws.onclose = () => setTimeout(open, Math.min(15000, 800 * 2 ** Math.min(attempt++, 5)));
    }
    open();
  })();

  /* ---------------- Backup das configurações ---------------- */
  $('#exportBtn').onclick = async () => {
    const data = await api('/api/settings');
    const blob = new Blob([JSON.stringify({ app: 'lyzard-streaming', version: 1, exportedAt: new Date().toISOString(), settings: data }, null, 2)], { type: 'application/json' });
    const a = el('a'); a.href = URL.createObjectURL(blob); a.download = `lyzard-config-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Backup baixado');
  };
  $('#importFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const box = $('#importPreview'); box.textContent = ''; box.hidden = false;
    let parsed;
    try { const j = JSON.parse(await f.text()); parsed = j && j.app === 'lyzard-streaming' ? j : { settings: j }; if (!parsed.settings || typeof parsed.settings !== 'object' || Array.isArray(parsed.settings)) throw new Error(); }
    catch { box.appendChild(el('div', 'tx', `“${f.name}” não é um backup do Lyzard.`)); const x = el('button', 'ghost', 'Fechar'); x.onclick = () => (box.hidden = true); box.appendChild(x); return; }
    const parts = Object.keys(parsed.settings).filter((k) => ST && true);
    box.appendChild(el('div', 'tx', `“${f.name}”${parsed.exportedAt ? ` • exportado em ${new Date(parsed.exportedAt).toLocaleString('pt-BR')}` : ''} • ${parts.length} seções. As configurações atuais serão substituídas pelas do arquivo.`));
    const no = el('button', 'ghost', 'Cancelar'); no.onclick = () => (box.hidden = true);
    const yes = el('button', 'primary', 'Aplicar backup');
    yes.onclick = async () => {
      try { await api('/api/settings', { method: 'PUT', body: JSON.stringify(parsed.settings) }); toast('Backup aplicado. Recarregando…'); setTimeout(() => location.reload(), 900); }
      catch (err) { toast(err.message, true); }
    };
    box.appendChild(no); box.appendChild(yes);
  };

  /* ---------------- Reiniciar o servidor ---------------- */
  let restartArm = null;
  $('#restartBtn').onclick = async (e) => {
    const b = e.currentTarget;
    if (!b.classList.contains('confirm')) {
      b.classList.add('confirm'); b.lastChild.textContent = 'Clique de novo para reiniciar';
      clearTimeout(restartArm); restartArm = setTimeout(() => { b.classList.remove('confirm'); b.lastChild.textContent = 'Reiniciar servidor'; }, 4000);
      return;
    }
    clearTimeout(restartArm); b.classList.remove('confirm'); b.lastChild.textContent = 'Reiniciar servidor';
    restartNow();
  };
  async function restartNow() {
    try { await api('/api/server/restart', { method: 'POST' }); } catch (err) { toast(err.message, true); return; }
    const ov = el('div', 'restarting'); const box = el('div', 'box'); box.appendChild(el('div', 'spin')); box.appendChild(el('div', null, 'Reiniciando o servidor…')); ov.appendChild(box); document.body.appendChild(ov);
    const started = Date.now(); let wentDown = false;
    await new Promise((r) => setTimeout(r, 1200));
    for (;;) {
      try {
        const s = await fetch('/api/status', { cache: 'no-store' }).then((x) => x.json());
        if (wentDown || s.server.uptimeSec < 5) { location.reload(); return; }
      } catch { wentDown = true; }
      if (Date.now() - started > 45000) { box.lastChild.textContent = 'O servidor não voltou. Veja a janela do Lyzard.'; return; }
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  /* ---------------- Transições ---------------- */
  let transLoadedAt = 0;
  async function loadTransitions(force) {
    if (!ST?.obs.connected) { $('#transLead').textContent = 'OBS desconectado.'; return; }
    if (!force && Date.now() - transLoadedAt < 15000) return;
    transLoadedAt = Date.now();
    try {
      const t = await api('/api/obs/transitions');
      const sel = $('#transSelect'); sel.textContent = '';
      t.list.forEach((x) => { const o = el('option', null, x.name + (x.kind === 'obs_stinger_transition' ? ' (vídeo)' : '')); o.value = x.name; o.dataset.fixed = x.fixed ? '1' : ''; o.dataset.kind = x.kind; sel.appendChild(o); });
      sel.value = t.current;
      $('#transDur').value = t.duration || 300;
      syncDur();
      $('#transLead').textContent = t.lyzard.installed
        ? (t.current === t.lyzard.name ? `Em uso: ${t.current} ✓` : `Em uso: ${t.current}. A transição Lyzard está instalada, é só escolher abaixo.`)
        : `Em uso: ${t.current}. A transição Lyzard ainda não está instalada nesta coleção (${t.collection}).`;
      $('#transInstall').textContent = t.lyzard.installed ? 'Reinstalar transição Lyzard' : 'Instalar transição Lyzard • Escamas';
    } catch (e) { $('#transLead').textContent = e.message; }
  }
  function syncDur() { const o = $('#transSelect').selectedOptions[0]; const stinger = o?.dataset.kind === 'obs_stinger_transition'; $('#transDur').disabled = !!(o?.dataset.fixed) || stinger; if (stinger) $('#transDur').title = 'A duração vem do vídeo'; }
  $('#transSelect').onchange = syncDur;
  $('#transApply').onclick = async () => {
    try { await api('/api/obs/transition', { method: 'POST', body: JSON.stringify({ name: $('#transSelect').value, duration: $('#transDur').disabled ? undefined : Number($('#transDur').value) }) }); toast('Transição aplicada no OBS'); }
    catch (e) { toast(e.message, true); }
    loadTransitions(true);
  };
  $('#transInstall').onclick = async (e) => {
    const b = e.currentTarget; b.classList.add('busy'); b.disabled = true; toast('Instalando… o OBS vai trocar de coleção por alguns segundos');
    try { await api('/api/obs/transition/install', { method: 'POST' }); toast('Transição Lyzard • Escamas instalada e em uso ✓'); }
    catch (err) { toast(err.message, true); }
    b.classList.remove('busy'); b.disabled = false; loadTransitions(true);
  };
  window.addEventListener('hashchange', () => { if (location.hash === '#obs') loadTransitions(true); });
  $('#transPlay').onclick = () => { const v = $('#transPreview'); v.currentTime = 0; v.play(); };
  // mostra o quadro do meio (tela coberta, com o logo) enquanto parado
  $('#transPreview').addEventListener('loadeddata', (e) => { e.target.currentTime = 0.5; }, { once: true });
  $('#transPreview').addEventListener('ended', (e) => { e.target.currentTime = 0.5; });

  /* ---------------- Clipes ---------------- */
  async function saveClip(btn) {
    btn.classList.add('busy');
    try {
      const r = await api('/api/obs/clip', { method: 'POST' });
      if (r.started) toast(r.message);
      else toast(r.path ? `Clipe salvo: ${r.path.split(/[\\/]/).pop()}` : 'Clipe salvo ✓');
    } catch (e) { toast(e.message, true); }
    btn.classList.remove('busy'); poll();
  }
  $('#clipBtn').onclick = (e) => saveClip(e.currentTarget);
  $('#clipBtn2').onclick = (e) => saveClip(e.currentTarget);
  $('#replayToggle').onclick = async () => {
    const on = ST?.obs.replay?.active;
    try { await api(`/api/obs/replay/${on ? 'stop' : 'start'}`, { method: 'POST' }); toast(on ? 'Replay buffer desligado' : 'Replay buffer ligado: guardando os últimos 60 s'); } catch (e) { toast(e.message, true); }
    poll();
  };
  function renderReplay() {
    const o = ST.obs, r = o.replay || {};
    $('#clipBtn').hidden = !o.connected;
    $('#replayToggle').textContent = r.active ? 'Desligar' : 'Ligar';
    $('#replayToggle').disabled = !o.connected || r.available === false;
    $('#clipBtn2').disabled = !o.connected || r.available === false;
    $('#replayLead').textContent = !o.connected ? 'OBS desconectado.' : r.available === false ? r.lastError : r.active
      ? `Gravando os últimos 60 s.${r.lastClip ? ' Último clipe: ' + time(r.lastClip.at) + '.' : ''}` : 'Desligado: ligue para poder salvar clipes.';
  }

  // Retorno do OAuth
  const q = new URLSearchParams(location.search);
  if (q.get('auth')) {
    const name = PLATFORM_NAMES[q.get('auth')] || q.get('auth');
    q.get('ok') ? toast(`${name} conectado com sucesso!`) : toast(`Não foi possível conectar ${name}: ${q.get('error')}`, true);
    history.replaceState(null, '', '/dashboard#conexoes');
  }

  (async () => {
    [S, sounds] = await Promise.all([api('/api/settings'), api('/api/sounds')]);
    restyle();
    renderSceneCards(); renderAlertTypes(); fillEpicSounds(); bind();
    document.dispatchEvent(new CustomEvent('lyzard:ready', { detail: S }));
    await poll(); logs();
    show(location.hash.slice(1) || 'inicio');
    setInterval(poll, 4000); setInterval(logs, 5000);
  })().catch((e) => toast('Servidor indisponível: ' + e.message, true));
})();
