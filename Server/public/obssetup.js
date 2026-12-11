/* Painel → Configurar OBS: escolhas (salvas em settings.obsSetup), prévia do que vai acontecer, execução com progresso
   ao vivo e backups. O Configurar-OBS.bat usa as mesmas escolhas. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const page = $('#p-obssetup'); if (!page) return;
  const D = () => window.LyzardDash;
  const api = (p, o) => D().api(p, o);
  const toast = (m, e) => D() && D().toast(m, e);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const setP = (o, p, v) => { const ks = p.split('.'); let a = o; ks.slice(0, -1).forEach((k) => (a = a[k] = a[k] || {})); a[ks[ks.length - 1]] = v; };

  let st = null; // { connected, options, info, plan, resolved, scenes, defaults, job }
  let opt = null;

  /* ---------- carregar ---------- */
  async function load() {
    try { st = await api('/api/obs/setup'); } catch (e) { $('#osStatus').innerHTML = `<span class="pill err">${esc(e.message)}</span>`; return; }
    opt = st.options; render();
    if (st.job && st.job.running) follow(0);
  }

  /* ---------- desenhar ---------- */
  const FAM = { nvenc: 'NVIDIA NVENC', amd: 'AMD', qsv: 'Intel Quick Sync', x264: 'x264 (processador)' };
  function render() {
    const i = st.info || {};
    const mon = (i.monitors || [])[0];
    const pills = [
      st.connected ? `<span class="pill ok">OBS conectado${i.obsVersion ? ' · ' + esc(i.obsVersion) : ''}</span>` : '<span class="pill err">OBS desconectado: abra o OBS com o WebSocket ligado</span>',
      i.busy ? '<span class="pill warn">Ao vivo ou gravando: pare antes de configurar</span>' : '',
      i.gpu && i.gpu.name ? `<span class="pill">Placa de vídeo: ${esc(i.gpu.name)}</span>` : '<span class="pill">Placa de vídeo não identificada</span>',
      mon ? `<span class="pill">Monitor: ${mon.w}×${mon.h}</span>` : '',
      i.profile ? `<span class="pill">Perfil atual: ${esc(i.profile)}</span>` : '',
      i.collection ? `<span class="pill${i.collection === 'Lyzard' ? ' ok' : ''}">Cenas atuais: ${esc(i.collection)}</span>` : '',
    ].filter(Boolean);
    $('#osStatus').innerHTML = pills.join('');

    // selects que dependem da detecção
    const autoBase = mon ? `${mon.w}×${mon.h}, do monitor` : i.video ? `${i.video.base.replace('x', '×')}, a atual` : '2560×1440';
    $('#osBase').innerHTML = `<option value="auto">Automática (${autoBase})</option>` + ['1280x720', '1920x1080', '2560x1440', '3840x2160'].map((r) => `<option value="${r}">${r.replace('x', '×')}</option>`).join('');
    const g = i.gpu || {};
    $('#osEnc').innerHTML = `<option value="auto">Automático (${g.family ? FAM[g.family] + (g.name ? ' · ' + esc(g.name) : '') : 'NVIDIA NVENC'})</option>` + Object.entries(FAM).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
    $('#osStart').innerHTML = st.scenes.map((s) => `<option value="${s.key}">${esc(s.name)}</option>`).join('');
    renderDevices();
    $('#osMicName').textContent = i.mic ? `Microfone no OBS: “${i.mic}”` : st.connected ? 'Microfone não encontrado no OBS (Configurações → Áudio).' : '';

    // cenas
    const groups = [...new Set(st.scenes.map((s) => s.group))];
    $('#osScenes').innerHTML = groups.map((gr) => `<div class="os-sgroup"><div class="tr-sec">${gr}</div><div class="os-sgrid">${st.scenes.filter((s) => s.group === gr).map((s) => `
      <label class="os-scene" data-k="${s.key}"><input type="checkbox" data-os="scenes.${s.key}"><span><b>${esc(s.name)}</b><small>${esc(s.desc)}</small></span>${s.hotkey ? `<kbd title="Atalho">Ctrl+Alt+${s.hotkey}</kbd>` : ''}</label>`).join('')}</div></div>`).join('');
    bindAll(); fill(); renderPlan(st.plan); renderBackups(i.backups || []);
  }
  function renderDevices() {
    const i = st.info || {}; const devs = i.devices || []; const cur = i.current || [];
    const label = (d) => `${esc(d.name)}${d.kind === 'webcam' ? ' · webcam' : d.kind === 'placa' ? ' · placa de captura' : d.kind === 'virtual' ? ' · câmera virtual' : ''}`;
    const curCam = cur.find((c) => c.kind !== 'placa');
    const cams = devs.filter((d) => d.kind !== 'placa').concat(devs.filter((d) => d.kind === 'placa'));
    const cards = devs.filter((d) => d.kind === 'placa').concat(devs.filter((d) => d.kind !== 'placa' && d.kind !== 'virtual'));
    const withSaved = (list, saved) => (saved && !list.some((d) => d.id === saved) ? [{ id: saved, name: saved.split(':')[0] + ' (não encontrada agora)', kind: '' }, ...list] : list);
    $('#osCam').innerHTML = `<option value="">${curCam ? `A que já está no OBS (${esc(curCam.name || curCam.input)})` : 'A primeira que o OBS achar'}</option>` + withSaved(cams, opt.webcamDevice).map((d) => `<option value="${esc(d.id)}">${label(d)}</option>`).join('');
    $('#osCard').innerHTML = `<option value="">Escolher depois no OBS</option>` + withSaved(cards, opt.cardDevice).map((d) => `<option value="${esc(d.id)}">${label(d)}</option>`).join('');
    $('#osProbeInfo').textContent = !st.connected ? '' : devs.length ? `${devs.length} aparelho${devs.length > 1 ? 's' : ''} de vídeo encontrado${devs.length > 1 ? 's' : ''}.` : 'Nenhum aparelho listado ainda: clique para detectar.';
  }
  function fill() {
    $$('[data-os]', page).forEach((inp) => {
      const v = getP(opt, inp.dataset.os);
      if (inp.type === 'checkbox') inp.checked = !!v; else if (document.activeElement !== inp) inp.value = v ?? '';
    });
    const presets = ['3500', '4500', '6000', '8000'];
    const bs = $('#osBitrateSel'); const custom = !presets.includes(String(opt.bitrate)) || bs.dataset.custom === '1';
    bs.value = custom ? 'custom' : String(opt.bitrate); $('#osBitrateWrap').style.display = custom ? '' : 'none';
    $$('#osMicPreset button').forEach((b) => b.classList.toggle('on', b.dataset.v === opt.micPreset));
    $$('#osChat button').forEach((b) => b.classList.toggle('on', b.dataset.v === opt.chat));
    // dependências e seções desligadas
    $$('[data-dep]', page).forEach((el) => el.classList.toggle('os-off', !getP(opt, el.dataset.dep)));
    $$('[data-sec]', page).forEach((el) => el.classList.toggle('os-dim', !opt.sections[el.dataset.sec]));
    $$('.os-scene').forEach((el) => {
      const k = el.dataset.k; const camOnly = ['tl', 'tr', 'bl', 'br'].includes(k);
      el.classList.toggle('os-off', camOnly && !opt.webcam); el.title = camOnly && !opt.webcam ? 'Precisa de webcam: sem webcam, use “Gameplay • Sem Webcam”.' : '';
    });
    $$('.os-sec').forEach((el) => el.classList.toggle('on', el.querySelector('input').checked));
    const busy = !st.connected || (st.info && st.info.busy) || !Object.values(opt.sections).some(Boolean);
    ['#osRun', '#osRunTop'].forEach((s) => { $(s).disabled = busy || running; });
  }
  let bound = false;
  function bindAll() {
    $$('[data-os]', page).forEach((inp) => {
      if (inp._os) return; inp._os = true;
      const ev = inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(ev, () => {
        let v = inp.type === 'checkbox' ? inp.checked : inp.value;
        if (inp.hasAttribute('data-n')) v = Number(v);
        setP(opt, inp.dataset.os, v); changed(inp.type === 'text' || inp.type === 'number');
      });
    });
    if (bound) return; bound = true;
    $('#osBitrateSel').onchange = (e) => { const v = e.target.value; e.target.dataset.custom = v === 'custom' ? '1' : ''; if (v !== 'custom') opt.bitrate = Number(v); fill(); changed(); };
    $$('#osMicPreset button').forEach((b) => (b.onclick = () => { opt.micPreset = b.dataset.v; changed(); }));
    $$('#osChat button').forEach((b) => (b.onclick = () => { opt.chat = b.dataset.v; changed(); }));
    $('#osAllScenes').onclick = () => { st.scenes.forEach((s) => (opt.scenes[s.key] = true)); changed(); };
    $('#osMinScenes').onclick = () => { st.scenes.forEach((s) => (opt.scenes[s.key] = ['tl', 'starting', 'brb', 'ending'].includes(s.key) || (s.key === 'nocam' && !opt.webcam))); changed(); };
    $('#osRun').onclick = runNow; $('#osRunTop').onclick = () => { $('#osPlanCard').scrollIntoView({ behavior: 'smooth' }); runNow(); };
    $('#osGoPlan').onclick = (e) => { e.preventDefault(); $('#osPlanCard').scrollIntoView({ behavior: 'smooth' }); };
    $('#osProbe').onclick = (e) => busyBtn(e.currentTarget, async () => {
      const r = await api('/api/obs/setup/devices', { method: 'POST' }); st.info.devices = r.devices; st.info.current = r.current; renderDevices(); fill();
      toast(r.devices.length ? `${r.devices.length} aparelho(s) de vídeo encontrados` : 'Nenhum aparelho de vídeo encontrado', !r.devices.length);
    });
    $('#osBackupNow').onclick = (e) => busyBtn(e.currentTarget, async () => { const r = await api('/api/obs/setup/backup', { method: 'POST' }); toast('Backup feito: ' + r.path); renderBackups(await api('/api/obs/setup/backups')); });
    $('#osOpenBackups').onclick = (e) => busyBtn(e.currentTarget, async () => { const r = await api('/api/obs/setup/open-backups', { method: 'POST' }); toast('Pasta: ' + r.dir); });
  }

  /* ---------- salvar + prévia ---------- */
  let saveT = 0, planT = 0;
  function changed(slow) {
    fill();
    clearTimeout(planT); planT = setTimeout(refreshPlan, slow ? 400 : 120);
    clearTimeout(saveT); saveT = setTimeout(() => D().save('obsSetup', opt, true), slow ? 700 : 250);
  }
  async function refreshPlan() {
    try { const r = await api('/api/obs/setup/plan', { method: 'POST', body: JSON.stringify({ options: opt, info: st.info }) }); renderPlan(r.plan); }
    catch { /* mantém a anterior */ }
  }
  function renderPlan(plan) {
    $('#osPlan').innerHTML = plan.map((sec) => `<div class="os-psec"><b>${esc(sec.sec)}</b><ul>${sec.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('');
    $('#osPlanLead').textContent = !st.connected ? 'Abra o OBS (com o WebSocket ligado) para configurar.' : st.info && st.info.busy ? 'Pare a live e a gravação para configurar.' : 'Confira antes de rodar. Leva uns 20 segundos; o OBS pisca ao trocar de perfil e de coleção.';
  }

  /* ---------- rodar ---------- */
  let running = false;
  const busyBtn = async (b, fn) => { b.disabled = true; b.classList.add('busy'); try { await fn(); } catch (e) { toast(e.message, true); } b.disabled = false; b.classList.remove('busy'); };
  async function runNow() {
    if (running) return;
    clearTimeout(saveT); await D().save('obsSetup', opt, true);
    try { const r = await api('/api/obs/setup/run', { method: 'POST', body: JSON.stringify({ options: opt }) }); $('#osLog').innerHTML = ''; follow(0, r); }
    catch (e) { toast(e.message, true); }
  }
  async function follow(since, first) {
    running = true; fill(); const log = $('#osLog'); log.hidden = false; let n = since;
    const add = (lines) => {
      for (const l of lines) {
        const d = document.createElement('div'); d.className = 'os-l os-l-' + l.kind;
        d.textContent = (l.kind === 'step' ? '▶ ' : l.kind === 'warn' ? '⚠ ' : l.kind === 'error' ? '✖ ' : l.kind === 'ok' ? '' : '   ') + l.text; log.appendChild(d);
      }
      log.scrollTop = log.scrollHeight;
    };
    let s = first || null;
    for (;;) {
      if (!s) { try { s = await api('/api/obs/setup/status?since=' + n); } catch { await new Promise((r) => setTimeout(r, 1200)); continue; } }
      add(s.lines); n = s.total;
      if (!s.running) break;
      s = null; await new Promise((r) => setTimeout(r, 600));
    }
    running = false;
    if (s.error) toast('A configuração parou: ' + s.error, true); else toast('OBS configurado ✓');
    const keep = log.innerHTML; await load(); $('#osLog').innerHTML = keep; $('#osLog').hidden = false;
  }

  /* ---------- backups ---------- */
  const fmtB = (b) => (b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
  const fmtName = (n) => { const m = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})(?:-(.+))?$/.exec(n); if (!m) return n; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])); return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + (m[7] ? ` · ${m[7].replace(/-/g, ' ')}` : ''); };
  function renderBackups(list) {
    const box = $('#osBackups');
    if (!list.length) { box.innerHTML = '<div class="tr-empty">Nenhum backup ainda. O primeiro é feito na primeira configuração.</div>'; return; }
    box.innerHTML = list.map((b) => `<div class="os-bk"><span><b>${esc(fmtName(b.name))}</b><small>${b.collections} coleç${b.collections === 1 ? 'ão' : 'ões'} de cenas · ${fmtB(b.bytes)}</small></span><button class="ghost small" data-n="${esc(b.name)}">Restaurar</button></div>`).join('');
    $$('button[data-n]', box).forEach((b) => (b.onclick = () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.classList.add('danger'); b.textContent = 'Confirmar (OBS fechado?)'; setTimeout(() => { if (b.dataset.armed) { b.dataset.armed = ''; b.classList.remove('danger'); b.textContent = 'Restaurar'; } }, 6000); return; }
      b.dataset.armed = ''; b.classList.remove('danger');
      busyBtn(b, async () => { const r = await api('/api/obs/setup/restore', { method: 'POST', body: JSON.stringify({ name: b.dataset.n }) }); toast(`Backup restaurado ✓ (o estado anterior ficou em ${r.safety}). Pode abrir o OBS.`); renderBackups(await api('/api/obs/setup/backups')); });
    }));
  }

  /* ---------- quando a página abre ---------- */
  const visible = () => page.classList.contains('active');
  let started = false;
  const go = () => { if (visible() && !running) load(); };
  document.addEventListener('lyzard:ready', () => { started = true; go(); });
  new MutationObserver(() => { if (started) go(); }).observe(page, { attributes: true, attributeFilter: ['class'] });
})();
