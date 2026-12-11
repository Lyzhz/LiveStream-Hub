/* Assistente de primeira configuração: nome, visual, OBS e plataformas — grava o .env pelo servidor local. */
(() => {
  'use strict';
  const D = () => window.LyzardDash;
  const L = window.Lyzard;
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const B = (t) => el('b', null, t);
  const C = (t) => el('code', null, t);
  let env = null; let step = 0; const pending = {};

  const PLATFORMS = [
    { key: 'TWITCH', name: 'Twitch', redirect: 'twitch', url: 'https://dev.twitch.tv/console/apps', guide: ['Em dev.twitch.tv/console/apps clique em “Registrar seu aplicativo” (categoria Broadcaster Suite, cliente Confidencial).', 'Em URLs de redirecionamento OAuth, cole o endereço abaixo.', 'Gere o segredo e cole ID e segredo aqui.'] },
    { key: 'YOUTUBE', name: 'YouTube', redirect: 'youtube', url: 'https://console.cloud.google.com/apis/credentials', guide: ['No Google Cloud, ative a YouTube Data API v3.', 'Em Google Auth Platform → Clientes, crie um cliente do tipo “App para computador”.', 'Em Público-alvo, adicione o e-mail do canal como usuário de teste.', 'Cole o ID e a chave secreta aqui.'] },
    { key: 'KICK', name: 'Kick', redirect: 'kick', url: 'https://kick.com/settings/developer', guide: ['Em kick.com/settings/developer crie um aplicativo.', 'Em Redirect URL cole o endereço abaixo e marque: ler usuário, ler canal, inscrever-se em eventos.', 'Cole Client ID e Client Secret aqui. O webhook é configurado depois, com o endereço do túnel.'] },
    { key: 'LIVEPIX', name: 'LivePix (opcional)', url: 'https://livepix.gg', guide: ['Em livepix.gg → Configurações da conta → Aplicações, crie um aplicativo com permissão de mensagens e webhooks.', 'Cole Client ID e Client Secret aqui. O Lyzard registra o webhook sozinho.'] },
  ];
  const STEPS = ['marca', 'visual', 'obs', ...PLATFORMS.map((p) => p.key), 'fim'];

  function modal() {
    let m = document.getElementById('wizard');
    if (m) return m;
    m = el('div', 'wizard'); m.id = 'wizard';
    m.innerHTML = '<div class="wz-box"><div class="wz-head"><div class="wz-dots"></div><button class="ghost mini wz-close" title="Fechar">Fechar</button></div><div class="wz-body"></div><div class="wz-foot"><button class="ghost wz-back">Voltar</button><div class="row"><button class="ghost wz-skip">Pular</button><button class="primary wz-next">Continuar</button></div></div></div>';
    document.body.appendChild(m);
    m.querySelector('.wz-close').onclick = () => { try { localStorage.setItem('lyzard.wizardDismissed', '1'); } catch {} close(); };
    m.querySelector('.wz-back').onclick = () => go(step - 1);
    m.querySelector('.wz-skip').onclick = () => go(step + 1);
    m.querySelector('.wz-next').onclick = next;
    return m;
  }
  function close() { const m = document.getElementById('wizard'); if (m) m.remove(); }

  function field(label, key, { type = 'text', placeholder = '' } = {}) {
    const l = el('label', null, label); const i = el('input'); i.type = type; i.placeholder = placeholder; i.autocomplete = 'off'; i.spellcheck = false;
    i.value = pending[key] || '';
    const st = env.keys[key];
    if (st && st.set && !i.value) i.placeholder = type === 'password' ? '•••••••• (já preenchido — deixe vazio para manter)' : `${st.hint || 'já preenchido'} (deixe vazio para manter)`;
    i.oninput = () => { pending[key] = i.value.trim(); };
    l.appendChild(i); return l;
  }
  function copyRow(value) { const r = el('div', 'copy'); r.appendChild(C(value)); const b = el('button', 'mini', 'Copiar'); b.onclick = () => navigator.clipboard.writeText(value).then(() => D().toast('Copiado')); r.appendChild(b); return r; }

  function render() {
    const m = modal(); const body = m.querySelector('.wz-body'); body.textContent = '';
    const id = STEPS[step];
    const dots = m.querySelector('.wz-dots'); dots.textContent = ''; STEPS.forEach((_, i) => dots.appendChild(el('i', i === step ? 'on' : i < step ? 'done' : '')));
    m.querySelector('.wz-back').style.visibility = step ? 'visible' : 'hidden';
    m.querySelector('.wz-skip').hidden = !PLATFORMS.some((p) => p.key === id) && id !== 'obs';
    m.querySelector('.wz-next').textContent = id === 'fim' ? (env.canRestart ? 'Salvar e reiniciar' : 'Salvar') : 'Continuar';
    const S = D().S;

    if (id === 'marca') {
      body.append(el('h2', null, 'Bem-vindo! Vamos deixar tudo com a sua cara'), el('p', 'lead', 'Leva uns minutos. Dá para mudar tudo depois em Aparência e Conexões.'));
      const f = el('div', 'fields');
      const n = el('label', null, 'Nome do canal'); const ni = el('input'); ni.type = 'text'; ni.maxLength = 24; ni.value = S.brand.name; ni.oninput = () => (pending.__name = ni.value); n.appendChild(ni);
      const t = el('label', null, 'Frase curta (opcional)'); const ti = el('input'); ti.type = 'text'; ti.maxLength = 40; ti.value = S.brand.tagline; ti.oninput = () => (pending.__tagline = ti.value); t.appendChild(ti);
      const lg = el('div', 'row'); const box = el('div', 'logo-box'); box.innerHTML = L.markSVG({ size: 56, blink: false });
      const up = el('label', 'btn', 'Enviar logo…'); const fi = el('input'); fi.type = 'file'; fi.hidden = true; fi.accept = 'image/png,image/webp,image/jpeg,image/svg+xml'; up.appendChild(fi);
      fi.onchange = async () => { const file = fi.files[0]; if (!file) return; const r = await fetch('/api/brand/logo', { method: 'POST', headers: { 'X-Lyzard': '1', 'Content-Type': 'application/octet-stream' }, body: file }); const j = await r.json(); if (!r.ok) return D().toast(j.error, true); await D().reloadSettings(); box.innerHTML = L.markSVG({ size: 56, blink: false }); };
      lg.append(box, up, el('span', 'muted small', 'Opcional. Sem logo, usa o símbolo padrão.'));
      f.append(n, t, lg); body.appendChild(f);
    } else if (id === 'visual') {
      body.append(el('h2', null, 'Escolha o visual'), el('p', 'lead', 'Cores, fontes e textura de todos os overlays. Os textos também podem ser neutros (sem o tema “toca do lagarto”).'));
      const grid = el('div', 'presets');
      for (const [k, p] of Object.entries(window.LyzardPresets || {})) {
        const b = el('button', 'preset' + ((pending.__preset || S.theme.preset) === k ? ' on' : '')); b.type = 'button';
        const sw = el('div', 'sw'); [p.surface, p.primary, p.accent, p.cool].forEach((c) => { const i = el('i'); i.style.background = c; sw.appendChild(i); });
        const nm = el('div', 'nm', p.name); nm.style.fontFamily = `'${p.fontDisplay}'`; b.append(sw, nm);
        b.onclick = () => { pending.__preset = k; render(); };
        grid.appendChild(b);
      }
      const tx = el('label', 'switch', 'Usar textos neutros nas cenas e alertas'); const ci = el('input'); ci.type = 'checkbox'; ci.checked = !!pending.__neutral; ci.onchange = () => (pending.__neutral = ci.checked); tx.appendChild(ci);
      body.append(grid, tx);
    } else if (id === 'obs') {
      body.append(el('h2', null, 'OBS Studio'), el('p', 'lead', 'No OBS: Ferramentas → Configurações do Servidor WebSocket → ative e copie a senha.'));
      const f = el('div', 'fields');
      f.append(field('Endereço (normalmente não muda)', 'OBS_WS_URL', { placeholder: 'ws://127.0.0.1:4455' }), field('Senha do WebSocket', 'OBS_WS_PASSWORD', { type: 'password' }));
      const row = el('div', 'row'); const tb = el('button', null, 'Testar conexão'); const out = el('span', 'muted small');
      tb.onclick = async () => { out.textContent = 'Testando…'; const r = await D().api('/api/setup/obs-test', { method: 'POST', body: JSON.stringify({ url: pending.OBS_WS_URL || '', password: pending.OBS_WS_PASSWORD || '' }) }); out.textContent = r.ok ? `Conectado ✓ (WebSocket ${r.version})` : r.error; out.className = r.ok ? 'ok-text small' : 'small'; out.style.color = r.ok ? '' : '#FF9A93'; };
      row.append(tb, out); f.appendChild(row); body.appendChild(f);
    } else if (id === 'fim') {
      const filled = Object.entries(pending).filter(([k, v]) => !k.startsWith('__') && v).map(([k]) => k);
      body.append(el('h2', null, 'Tudo pronto para salvar'), el('p', 'lead', env.canRestart ? 'As chaves vão para o Server/.env (com cópia de segurança) e o servidor reinicia sozinho. Depois, em Conexões, clique em “Conectar” em cada plataforma.' : 'As chaves vão para o Server/.env (com cópia de segurança). Depois feche e abra o servidor pelo Iniciar-Lyzard-Streaming.bat.'));
      const ul = el('ul', 'wz-list');
      ul.appendChild(el('li', null, `Nome: ${pending.__name ?? S.brand.name}`));
      if (pending.__preset) ul.appendChild(el('li', null, `Visual: ${(window.LyzardPresets[pending.__preset] || {}).name}`));
      if (pending.__neutral) ul.appendChild(el('li', null, 'Textos neutros'));
      ul.appendChild(el('li', null, filled.length ? `Chaves preenchidas agora: ${filled.length}` : 'Nenhuma chave nova (as atuais são mantidas)'));
      body.appendChild(ul);
    } else {
      const p = PLATFORMS.find((x) => x.key === id);
      body.append(el('h2', null, p.name));
      const ol = el('ol', 'guide'); p.guide.forEach((g) => ol.appendChild(el('li', null, g))); body.appendChild(ol);
      const open = el('a', 'btn', 'Abrir o site'); open.href = p.url; open.target = '_blank'; open.rel = 'noopener';
      const f = el('div', 'fields'); f.style.marginTop = '14px';
      if (p.redirect) { const l = el('label', null, 'Endereço de redirecionamento'); l.appendChild(copyRow(env.redirectUris[p.redirect])); f.appendChild(l); }
      f.append(field('Client ID', `${p.key}_CLIENT_ID`), field('Client Secret', `${p.key}_CLIENT_SECRET`, { type: 'password' }));
      const r = el('div', 'row'); r.appendChild(open); f.appendChild(r);
      body.appendChild(f);
    }
    const first = body.querySelector('input'); if (first) setTimeout(() => first.focus(), 30);
  }

  function go(i) { step = Math.max(0, Math.min(STEPS.length - 1, i)); render(); }
  async function next() {
    if (STEPS[step] !== 'fim') return go(step + 1);
    const btn = document.querySelector('#wizard .wz-next'); btn.disabled = true;
    try {
      const values = {}; for (const [k, v] of Object.entries(pending)) if (!k.startsWith('__') && v) values[k] = v;
      const patch = { setup: { done: true }, brand: {} };
      if (pending.__name !== undefined) patch.brand.name = pending.__name.trim() || 'LYZARD';
      if (pending.__tagline !== undefined) patch.brand.tagline = pending.__tagline.trim();
      if (pending.__preset && window.LyzardPresets[pending.__preset]) { const { name, ...t } = window.LyzardPresets[pending.__preset]; patch.theme = { ...t, preset: pending.__preset }; }
      await D().api('/api/settings', { method: 'PUT', body: JSON.stringify(patch) });
      if (pending.__neutral) document.getElementById('textsNeutral')?.click();
      const r = await D().api('/api/setup/env', { method: 'POST', body: JSON.stringify({ values }) });
      Object.keys(pending).forEach((k) => delete pending[k]);
      close();
      if (r.saved.length && env.canRestart) { D().toast('Salvo. Reiniciando o servidor…'); D().restartNow(); }
      else { await D().reloadSettings(); D().toast(r.saved.length ? 'Salvo. Feche e abra o servidor pelo .bat para aplicar as chaves.' : 'Configurações salvas ✓'); }
    } catch (e) { D().toast(e.message, true); btn.disabled = false; }
  }

  async function open(startAt = 0) { env = await D().api('/api/setup/env'); step = startAt; render(); }
  window.LyzardWizard = { open };
  document.addEventListener('lyzard:ready', async (e) => {
    const S = e.detail; const st = await D().api('/api/setup/env').catch(() => null);
    const anyPlatform = st && ['TWITCH_CLIENT_ID', 'YOUTUBE_CLIENT_ID', 'KICK_CLIENT_ID'].some((k) => st.keys[k].set);
    let dismissed = false; try { dismissed = localStorage.getItem('lyzard.wizardDismissed') === '1'; } catch {}
    if (!S.setup.done && !anyPlatform && !dismissed) open(0);
  });
  const b = document.getElementById('wizardBtn'); if (b) b.onclick = () => open(0);
})();
