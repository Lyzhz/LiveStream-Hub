/* Página "Aparência": temas prontos, marca, pacotes de texto e perfis por jogo. */
(() => {
  'use strict';
  const L = window.Lyzard;
  const D = () => window.LyzardDash;
  const $ = (s, r = document) => r.querySelector(s);
  if (!$('#p-aparencia')) return;

  const FONTS = ['Chakra Petch', 'Barlow SC', 'Orbitron', 'Rajdhani', 'Inter', 'Pixelify Sans', 'Fredoka'];
  const PRESETS = {
    lyzard: { name: 'Lyzard', primary: '#34E39B', accent: '#F2C14E', cool: '#6FD3E4', surface: '#08110D', text: '#EEF7F2', fontDisplay: 'Chakra Petch', fontBody: 'Barlow SC', texture: 'scales' },
    neon: { name: 'Neon', primary: '#22D3EE', accent: '#F472B6', cool: '#A78BFA', surface: '#0B0820', text: '#F5F3FF', fontDisplay: 'Orbitron', fontBody: 'Rajdhani', texture: 'hex' },
    minimal: { name: 'Minimal', primary: '#E9EDF2', accent: '#FF5A5F', cool: '#8AB4F8', surface: '#0E0F12', text: '#FAFAFA', fontDisplay: 'Inter', fontBody: 'Inter', texture: 'none' },
    retro: { name: 'Retrô', primary: '#FF9F1C', accent: '#FFD23F', cool: '#2EC4B6', surface: '#1A1423', text: '#FFF8E7', fontDisplay: 'Pixelify Sans', fontBody: 'Rajdhani', texture: 'dots' },
    pastel: { name: 'Pastel', primary: '#F9A8D4', accent: '#FDE68A', cool: '#A5B4FC', surface: '#1E1B2E', text: '#FFF7FB', fontDisplay: 'Fredoka', fontBody: 'Fredoka', texture: 'dots' },
    carmesim: { name: 'Carmesim', primary: '#EF4444', accent: '#F59E0B', cool: '#94A3B8', surface: '#120909', text: '#FDF2F2', fontDisplay: 'Rajdhani', fontBody: 'Barlow SC', texture: 'lines' },
  };
  window.LyzardPresets = PRESETS;

  /* ---------------- Fontes nos selects ---------------- */
  document.querySelectorAll('.font-select').forEach((sel) => FONTS.forEach((f) => { const o = document.createElement('option'); o.value = f; o.textContent = f; o.style.fontFamily = `'${f}'`; sel.appendChild(o); }));

  /* ---------------- Temas prontos ---------------- */
  function renderPresets() {
    const host = $('#presets'); host.textContent = '';
    const cur = D().S.theme;
    for (const [key, p] of Object.entries(PRESETS)) {
      const b = document.createElement('button'); b.type = 'button';
      const same = ['primary', 'accent', 'cool', 'surface', 'text', 'fontDisplay', 'fontBody', 'texture'].every((k) => String(cur[k]).toLowerCase() === String(p[k]).toLowerCase());
      b.className = 'preset' + (same ? ' on' : '');
      const sw = document.createElement('div'); sw.className = 'sw';
      [p.surface, p.primary, p.accent, p.cool].forEach((c) => { const i = document.createElement('i'); i.style.background = c; sw.appendChild(i); });
      const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = p.name; nm.style.fontFamily = `'${p.fontDisplay}'`;
      const ft = document.createElement('div'); ft.className = 'ft'; ft.textContent = `${p.fontDisplay} • ${({ scales: 'escamas', hex: 'hexágonos', dots: 'pontos', lines: 'linhas', none: 'liso' })[p.texture]}`;
      b.append(sw, nm, ft);
      b.onclick = async () => { const { name, ...theme } = p; await D().save('theme', { ...theme, preset: key }); D().bind($('#p-aparencia')); renderPresets(); };
      host.appendChild(b);
    }
  }

  /* ---------------- Marca ---------------- */
  function renderLogo() { $('#logoBox').innerHTML = L.markSVG({ size: 64, blink: false }); }
  $('#logoFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const r = await fetch('/api/brand/logo', { method: 'POST', headers: { 'X-Lyzard': '1', 'Content-Type': 'application/octet-stream' }, body: f });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText);
      await D().reloadSettings(); D().toast('Logo atualizada em todos os overlays ✓');
    } catch (err) { D().toast(err.message, true); }
  };
  $('#logoRemove').onclick = async () => { try { await D().api('/api/brand/logo', { method: 'DELETE' }); await D().reloadSettings(); D().toast('Voltou ao símbolo padrão'); } catch (e) { D().toast(e.message, true); } };

  /* ---------------- Pacotes de texto ---------------- */
  const NEUTRAL = {
    alerts: { types: {
      follow: { headline: 'Novo seguidor!', detail: '{user} começou a seguir' },
      sub: { headline: '{user} se inscreveu!', detail: 'Obrigado pela inscrição {tier}' },
      resub: { headline: '{user} renovou a inscrição!', detail: '{months} meses de inscrição' },
      giftsub: { headline: '{user} presenteou {count} inscrições!', detail: 'Valeu pela generosidade' },
      raid: { headline: 'Raid de {user}!', detail: '{viewers} pessoas chegando' },
      yt_subscriber: { headline: 'Novo inscrito no YouTube!', detail: '{user} se inscreveu no canal' },
      member_gift: { detail: 'Valeu pela generosidade' },
    } },
    scenes: {
      startingSoon: { subtitle: 'Pegue sua água e se ajeite.' }, brb: { subtitle: 'Já volto, não sai daí.' }, justChatting: { title: 'Bate-papo' },
      ending: { subtitle: 'Até a próxima!' }, offline: { title: 'Fora do ar', subtitle: 'Volte no próximo horário de live.' },
    },
    brand: { tagline: '' },
  };
  async function applyPack(pack, label) {
    try { await D().api('/api/settings', { method: 'PUT', body: JSON.stringify(pack) }); await D().reloadSettings(); D().toast(label); } catch (e) { D().toast(e.message, true); }
  }
  $('#textsNeutral').onclick = () => applyPack(NEUTRAL, 'Textos neutros aplicados ✓');
  $('#textsLyzard').onclick = async () => {
    const def = await D().api('/api/settings/defaults');
    const types = {}; for (const [k, v] of Object.entries(def.alerts.types)) types[k] = { headline: v.headline, detail: v.detail };
    applyPack({ alerts: { types }, scenes: def.scenes, brand: { tagline: def.brand.tagline } }, 'Textos Lyzard de volta ✓');
  };

  /* ---------------- Perfis por jogo ---------------- */
  let profiles = [];
  let saveT = null;
  const saveProfiles = () => { clearTimeout(saveT); saveT = setTimeout(() => D().save('gameProfiles', profiles.filter((p) => p.game.trim())), 500); };
  const currentGame = () => { const c = D().ST?.nowPlaying?.current; return c ? (c.visible ? c.game : (c.upcoming || '')) : ''; };
  function renderProfiles() {
    const host = $('#profiles'); host.textContent = '';
    const active = L.matchProfile({ gameProfiles: profiles }, D().ST?.nowPlaying);
    if (!profiles.length) { const e = document.createElement('div'); e.className = 'muted small'; e.textContent = 'Nenhum perfil ainda. Ex.: um para cada jogo que você joga com frequência.'; host.appendChild(e); return; }
    profiles.forEach((p, i) => {
      const row = document.createElement('div'); row.className = 'profile' + (active === p ? ' active' : '');
      const field = (label, input) => { const l = document.createElement('label'); l.append(label, input); return l; };
      const txt = (val, ph, on) => { const x = document.createElement('input'); x.type = 'text'; x.value = val || ''; x.placeholder = ph; x.oninput = () => { on(x.value); saveProfiles(); }; return x; };
      const color = (val, fallback, on) => { const x = document.createElement('input'); x.type = 'color'; x.value = val || fallback; x.onchange = () => { on(x.value); saveProfiles(); }; return x; };
      const g = txt(p.game, 'Nome do jogo (ou parte dele)', (v) => (p.game = v));
      const gl = field('Jogo', g);
      const t = D().S.theme;
      gl.appendChild(Object.assign(document.createElement('span'), { className: 'muted small', textContent: active === p ? 'Ativo agora' : '' }));
      row.append(gl,
        field('Principal', color(p.primary, t.primary, (v) => (p.primary = v))),
        field('Destaque', color(p.accent, t.accent, (v) => (p.accent = v))),
        field('Rótulo “Jogando agora”', txt(p.nowPlayingLabel, 'Ex.: ZERANDO', (v) => (p.nowPlayingLabel = v))),
        field('Rótulo do episódio (thumbs)', txt(p.episodeLabel, 'Ex.: EP. / DIA', (v) => (p.episodeLabel = v))));
      const del = document.createElement('button'); del.className = 'ghost'; del.textContent = 'Remover'; del.onclick = () => { profiles.splice(i, 1); saveProfiles(); renderProfiles(); };
      row.appendChild(del);
      const ex = document.createElement('textarea'); ex.rows = 2; ex.value = (p.tickerExtra || []).join('\n'); ex.placeholder = 'Mensagens extras no rodapé só para este jogo (uma por linha, “Rótulo | texto”)';
      ex.oninput = () => { p.tickerExtra = ex.value.split('\n').map((x) => x.trim()).filter(Boolean); saveProfiles(); };
      const exl = field('Mensagens extras', ex); exl.className = 'extra'; row.appendChild(exl);
      host.appendChild(row);
    });
  }
  $('#profileAdd').onclick = () => { profiles.push({ enabled: true, game: currentGame(), primary: '', accent: '', nowPlayingLabel: '', episodeLabel: '', tickerExtra: [] }); renderProfiles(); saveProfiles(); };

  /* ---------------- Prévia ---------------- */
  $('#appearTest').onclick = () => D().testAlert('follow');
  $('#appearTestEpic').onclick = () => D().testAlert('giftsub', undefined, true);

  /* ---------------- Ciclo ---------------- */
  function refresh() { renderPresets(); renderLogo(); profiles = JSON.parse(JSON.stringify(D().S.gameProfiles || [])); renderProfiles(); }
  document.addEventListener('lyzard:ready', refresh);
  document.addEventListener('lyzard:settings', () => { renderPresets(); renderLogo(); });
  window.LyzardAppearance = { renderProfiles };
})();
