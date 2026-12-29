/* LeoraMaps 2.2 — Modo Coche / CarPlay (inspirado en StradaOS: Mapa Despejado + Próximo Giro + Control de Música) */

let carModeActive = false;
let _carMusicTimer = null;

async function refreshCarMusic() {
  if (!carModeActive || typeof callMapsService !== 'function') return;
  const res = await callMapsService({ action: 'media_now' });
  const titleEl = document.getElementById('carMusicTitle');
  if (!titleEl) return;
  if (res && res.ok && res.track && res.track.title) {
    titleEl.textContent = res.track.artist ? `${res.track.title} · ${res.track.artist}` : res.track.title;
  } else {
    titleEl.textContent = 'Leora Música lista · Pulsa ▶';
  }
}

async function carMediaCmd(cmd) {
  if (typeof callMapsService !== 'function') return;
  await callMapsService({ action: 'media_cmd', cmd });
  setTimeout(refreshCarMusic, 350);
}

function updateCarBannerStep() {
  const navEl = document.getElementById('carNextStep');
  if (!navEl) return;
  if (typeof valenciaTransitOptions !== 'undefined' && valenciaTransitOptions.length) {
    const opt = valenciaTransitOptions[selectedValTransitIdx] || valenciaTransitOptions[0];
    navEl.textContent = `${opt.operator} · ${opt.total_min} min · ${opt.summary}`;
    return;
  }
  if (typeof routeAlternatives !== 'undefined' && routeAlternatives.length) {
    const rt = routeAlternatives[selectedRouteIdx] || routeAlternatives[0];
    const firstStep = (rt.legs && rt.legs[0] && rt.legs[0].steps && rt.legs[0].steps[1]) || (rt.legs && rt.legs[0] && rt.legs[0].steps && rt.legs[0].steps[0]);
    const infoTxt = firstStep && typeof spanishManeuver === 'function' ? stripHtmlForVoice(spanishManeuver(firstStep).txt) : 'Sigue la ruta marcada';
    navEl.textContent = `${fmtDur(rt.duration)} (${fmtDist(rt.distance)}) · ${infoTxt}`;
    return;
  }
  navEl.textContent = 'Modo Coche activo · Elige un destino o pulsa ▶ Simular';
}

function toggleCarMode(forceState) {
  carModeActive = typeof forceState === 'boolean' ? forceState : !carModeActive;
  document.body.classList.toggle('car-mode', carModeActive);
  const pill = document.getElementById('btnCarModePill');
  const dock = document.getElementById('carModeDock');
  if (pill) pill.classList.toggle('active', carModeActive);
  if (dock) dock.classList.toggle('show', carModeActive);

  if (carModeActive) {
    if (typeof toggleSidebar === 'function') toggleSidebar(true);
    if (map) map.easeTo({ pitch: 64, zoom: Math.max(map.getZoom(), 16.0), duration: 700 });
    updateCarBannerStep();
    refreshCarMusic();
    clearInterval(_carMusicTimer);
    _carMusicTimer = setInterval(() => { updateCarBannerStep(); refreshCarMusic(); }, 5000);
    if (typeof speakEs === 'function') speakEs('Modo coche activado.');
    showWorldToast('🚗 Modo Coche activado (Mapa 3D + Música + Voz ES)', false);
  } else {
    clearInterval(_carMusicTimer);
    _carMusicTimer = null;
    if (typeof toggleSidebar === 'function') toggleSidebar(false);
    showWorldToast('Modo Coche desactivado', false);
  }
}
