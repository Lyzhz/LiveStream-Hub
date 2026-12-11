/* Camada das cenas de gameplay: só o essencial (marca + "Jogando agora") no canto oposto à webcam.
   O jogo é o protagonista: nada além disso fica permanentemente na tela. */
(function () {
  'use strict';
  const { stage, connect, el, markSVG } = window.Lyzard;
  const cam = document.body.dataset.cam; // tl | tr | bl | br
  const OPPOSITE = { tl: 'top-right', tr: 'top-left', bl: 'top-right', br: 'top-left' };
  const root = document.getElementById('stage');
  stage(root, 1920, 1080);

  const slot = el('div', 'gp-slot');
  root.appendChild(slot);
  const np = window.LyzardComponents.NowPlaying(slot);

  // Quando não há jogo detectado (fora do ar / sem integração), mostra só a assinatura da marca.
  const brand = el('div', 'gp-brand plate');
  brand.insertAdjacentHTML('beforeend', markSVG({ size: 26 }));
  const bn = el('span', 'gp-brand-name', Lyzard.brand.name); bn.dataset.brandName = ''; brand.appendChild(bn);
  slot.appendChild(brand);

  let settings = null, current = null;
  function layout() {
    if (!settings) return;
    const pos = settings.nowPlaying.position === 'auto' ? OPPOSITE[cam] : settings.nowPlaying.position;
    slot.dataset.pos = pos;
    const showGame = !!(current && current.visible && settings.nowPlaying.enabled);
    brand.classList.toggle('off', showGame || !settings.gameplay.showBrandTag);
  }
  connect({
    settings: (s) => { settings = s; np.setSettings(s); layout(); },
    nowPlaying: (p) => { current = p; np.set(p); layout(); },
  });
})();
