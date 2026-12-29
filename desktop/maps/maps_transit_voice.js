/* LeoraMaps 2.1 — Voz en Español (TTS nativo), Favoritos Persistentes y Transporte Público València (Metrovalencia + EMT) */

let _svcReqSeq = 1;
const _svcPending = new Map();

function callMapsService(payload) {
  return new Promise((resolve) => {
    const reqId = _svcReqSeq++;
    const msg = Object.assign({}, payload, { req_id: reqId });
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.services) {
        const timer = setTimeout(() => {
          if (_svcPending.has(reqId)) {
            _svcPending.delete(reqId);
            resolve({ ok: false, error: 'timeout' });
          }
        }, 6000);
        _svcPending.set(reqId, (res) => { clearTimeout(timer); resolve(res); });
        window.webkit.messageHandlers.services.postMessage(JSON.stringify(msg));
        return;
      }
    } catch (e) {}
    resolve({ ok: false, bridge: 'unavailable' });
  });
}

window.onMapsServiceReply = function (res) {
  if (!res || res.req_id == null) return;
  const cb = _svcPending.get(res.req_id);
  if (cb) {
    _svcPending.delete(res.req_id);
    cb(res);
  }
};

/* ---------- 1. GUÍA POR VOZ EN ESPAÑOL (NATIVA spd-say + FALLBACK WEB SPEECH) ---------- */

let voiceEnabled = true;
try { voiceEnabled = localStorage.getItem('leoos_maps_voice') !== '0'; } catch (e) { voiceEnabled = true; }
let _lastSimStepSpoken = -1;

function stripHtmlForVoice(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[🚶🚇🚌🔄🏁🚩⬆↰↱↖↗⤿⤾↻⤵⑂↶]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function syncVoiceUi() {
  const btn = document.getElementById('btnVoiceToggle');
  if (!btn) return;
  btn.textContent = voiceEnabled ? '🔊 Voz ES' : '🔇 Silencio';
  btn.classList.toggle('primary', voiceEnabled);
}

function stopVoiceEs() {
  callMapsService({ action: 'stop_speak' });
  try {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  } catch (e) {}
}

async function speakEs(text, force) {
  if (!voiceEnabled && !force) return;
  const clean = stripHtmlForVoice(text);
  if (!clean) return;
  const res = await callMapsService({ action: 'speak', text: clean });
  if (res && res.ok) return;
  try {
    if (window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = 'es-ES';
      u.rate = 1.02;
      window.speechSynthesis.speak(u);
    }
  } catch (e) {}
}

function toggleVoiceGuidance() {
  voiceEnabled = !voiceEnabled;
  try { localStorage.setItem('leoos_maps_voice', voiceEnabled ? '1' : '0'); } catch (e) {}
  syncVoiceUi();
  if (voiceEnabled) {
    showWorldToast('🔊 Guía por voz en español activada', false);
    speakEs('Guía por voz en español activada.', true);
  } else {
    stopVoiceEs();
    showWorldToast('🔇 Guía por voz silenciada', false);
  }
}

function speakRouteSummary(rt, durSec) {
  if (!voiceEnabled || !rt) return;
  if (Date.now() < (window.__leoraSuppressRouteVoiceUntil || 0)) return;
  const cfg = (typeof ROUTE_MODES !== 'undefined' && ROUTE_MODES[routeMode]) || { label: 'coche' };
  const distTxt = typeof fmtDist === 'function' ? fmtDist(rt.distance || 0).replace(' km', ' kilómetros').replace(' m', ' metros') : '';
  const durTxt = typeof fmtDur === 'function' ? fmtDur(durSec || rt.duration || 0).replace(' min', ' minutos').replace(' h', ' horas') : '';
  const etaTxt = typeof fmtEta === 'function' ? fmtEta(durSec || rt.duration || 0) : '';
  speakEs(`Ruta en ${cfg.label.toLowerCase()} calculada. Duración aproximada ${durTxt}, distancia ${distTxt}. Llegada prevista a las ${etaTxt}.`);
}

function speakActiveRouteSteps() {
  if (valenciaTransitOptions.length && valenciaTransitOptions[selectedValTransitIdx]) {
    const opt = valenciaTransitOptions[selectedValTransitIdx];
    const text = `Ruta en ${opt.operator}, ${opt.total_min} minutos. ` + (opt.steps || []).join(' ');
    speakEs(text, true);
    return;
  }
  const rt = (typeof routeAlternatives !== 'undefined' && routeAlternatives[selectedRouteIdx]) || null;
  if (!rt) {
    showWorldToast('Calcula primero una ruta para leer indicaciones.', true);
    return;
  }
  const allSteps = (rt.legs || []).flatMap(l => l.steps || []).slice(0, 6);
  const parts = allSteps.map(st => stripHtmlForVoice(spanishManeuver(st).txt));
  if (parts.length) speakEs(parts.join('. '), true);
}

function resetSimVoice() {
  _lastSimStepSpoken = -1;
}

function announceSimProgress(rt, ratio) {
  if (!voiceEnabled || !rt) return;
  const steps = (rt.legs || []).flatMap(l => l.steps || []);
  if (!steps.length) return;
  const idx = Math.min(steps.length - 1, Math.floor(ratio * steps.length));
  if (idx !== _lastSimStepSpoken) {
    _lastSimStepSpoken = idx;
    const m = spanishManeuver(steps[idx]);
    speakEs(m.txt);
  }
}

/* ---------- 2. FAVORITOS PERSISTENTES EN DISCO + CATEGORÍAS ---------- */

const FAV_CAT_ICONS = { star: '⭐', home: '🏠', work: '💼' };

function favCatIcon(cat) {
  return FAV_CAT_ICONS[cat] || '⭐';
}

function syncFavoritesToHost(list) {
  callMapsService({ action: 'favs_save', favorites: Array.isArray(list) ? list : [] });
}

async function initPersistentFavorites() {
  const res = await callMapsService({ action: 'favs_load' });
  if (!res || !res.ok || !Array.isArray(res.favorites)) return;
  const merged = [];
  const seen = new Set();
  const pushUnique = (item) => {
    if (!item || !item.name) return;
    const key = String(item.name).trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    merged.push(Object.assign({ category: 'star', zoom: 15.8, pitch: 52, bearing: 0 }, item));
  };
  res.favorites.forEach(pushUnique);
  if (Array.isArray(favorites)) favorites.forEach(pushUnique);
  favorites = merged;
  try { localStorage.setItem('leoos_maps_favs', JSON.stringify(favorites)); } catch (e) {}
  if (typeof renderPlaces === 'function') renderPlaces();
  if (merged.length !== res.favorites.length) syncFavoritesToHost(merged);
}

async function saveCurrentCenterAsFav() {
  if (!map) return;
  const c = map.getCenter();
  const catEl = document.getElementById('favCatSelect');
  const cat = (catEl && catEl.value) || 'star';
  const nameEl = document.getElementById('favNameInput');
  let customName = (nameEl && nameEl.value.trim()) || '';
  if (!customName) {
    if (cat === 'home') customName = 'Casa';
    else if (cat === 'work') customName = 'Trabajo';
    else if (typeof reverseLabel === 'function') customName = await reverseLabel(c.lng, c.lat);
    else customName = `Punto ${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`;
  }
  favorites = favorites.filter(f => f.name.toLowerCase() !== customName.toLowerCase());
  favorites.unshift({
    name: customName,
    sub: `${favCatIcon(cat)} ${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`,
    category: cat,
    lon: Number(c.lng.toFixed(6)),
    lat: Number(c.lat.toFixed(6)),
    zoom: Number(map.getZoom().toFixed(2)),
    pitch: Math.round(map.getPitch()),
    bearing: Math.round(map.getBearing()),
  });
  if (nameEl) nameEl.value = '';
  if (typeof saveFavs === 'function') saveFavs();
  if (typeof renderPlaces === 'function') renderPlaces();
  showWorldToast(`${favCatIcon(cat)} Guardado en Favoritos: ${customName}`, false);
}

/* ---------- 3. TRANSPORTE PÚBLICO VALÈNCIA (METROVALENCIA + EMT) ---------- */

let valenciaTransitOptions = [];
let selectedValTransitIdx = 0;
let valTransitOverlayOn = false;
let valTransitGeoJson = null;

function clearValenciaTransitState() {
  valenciaTransitOptions = [];
  selectedValTransitIdx = 0;
}

function drawValenciaTransitOption(idx) {
  const opt = valenciaTransitOptions[idx];
  if (!opt || !map) return;
  selectedValTransitIdx = idx;
  for (let i = 0; i < 4; i++) removeLayerSafe(`route-alt-${i}`, `route-alt-src-${i}`);
  removeLayerSafe('route-line', null);
  removeLayerSafe('route-casing', 'route-src');

  const coords = opt.coords || [];
  if (coords.length >= 2) {
    const geom = { type: 'LineString', coordinates: coords };
    lastRouteGeo = geom;
    const primaryCol = (opt.badges && opt.badges[0] && opt.badges[0].color) || '#BF5AF2';
    map.addSource('route-src', { type: 'geojson', data: { type: 'Feature', geometry: geom } });
    map.addLayer({
      id: 'route-casing', type: 'line', source: 'route-src',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#FFFFFF', 'line-width': 9, 'line-opacity': 0.92 }
    });
    map.addLayer({
      id: 'route-line', type: 'line', source: 'route-src',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': primaryCol, 'line-width': 6, 'line-opacity': 0.96 }
    });

    const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
    coords.forEach(c => b.extend(c));
    map.fitBounds(b, { padding: { top: 80, bottom: 80, left: 380, right: 80 }, pitch: is3D ? 45 : 0, duration: 950 });
  }

  clearRouteMarkers();
  if (routeWaypoints.length >= 2) {
    [routeWaypoints[0], routeWaypoints[routeWaypoints.length - 1]].forEach((wp, i) => {
      const el = document.createElement('div');
      el.className = 'r-pin ' + (i === 0 ? 'start' : 'end');
      el.textContent = i === 0 ? 'A' : 'B';
      routeMarkers.push(
        new maplibregl.Marker({ element: el }).setLngLat([wp.lon, wp.lat])
          .setPopup(new maplibregl.Popup({ offset: 18 }).setHTML(`<b>${i === 0 ? '🚩 Origen' : '🏁 Destino'}</b><br/>${wp.label}`))
          .addTo(map)
      );
    });
  }
  renderValenciaTransitDetails();
}

function renderValenciaTransitDetails() {
  const opt = valenciaTransitOptions[selectedValTransitIdx];
  if (!opt) return;
  const info = document.getElementById('routeInfo');
  const eta = fmtEta(opt.total_min * 60);
  const badgeHtml = (opt.badges || []).map(
    b => `<span class="transit-pill" style="background:${b.color}">${b.code}</span>`
  ).join(' ');
  info.innerHTML = `${badgeHtml} <b>${opt.total_min} min</b> · ${opt.operator} · Llegada <b>${eta}</b>`
    + `<div style="font-size:10.5px;color:var(--muted);font-weight:500">${opt.summary} · ${opt.walk_m} m a pie</div>`;

  const altsEl = document.getElementById('routeAlts');
  altsEl.innerHTML = '';
  valenciaTransitOptions.forEach((o, idx) => {
    const b = document.createElement('button');
    b.className = 'alt-chip' + (idx === selectedValTransitIdx ? ' active' : '');
    const pills = (o.badges || []).map(x => `<span class="transit-pill" style="background:${x.color}">${x.code}</span>`).join(' ');
    b.innerHTML = `<div style="display:flex;align-items:center;gap:6px">${pills}<b>${o.total_min} min · ${o.operator}</b></div><span>${o.summary}</span>`;
    b.onclick = () => {
      drawValenciaTransitOption(idx);
      speakEs(`${o.operator}, ${o.total_min} minutos. ${o.summary}.`);
    };
    altsEl.appendChild(b);
  });

  const stepsEl = document.getElementById('routeSteps');
  stepsEl.innerHTML = '';
  (opt.steps || []).forEach((st) => {
    const row = document.createElement('div');
    row.className = 'step-row clickable';
    row.innerHTML = `<span class="st-ic">🚇</span><div class="st-tx">${st}</div>`;
    row.onclick = () => speakEs(st, true);
    stepsEl.appendChild(row);
  });
}

async function tryValenciaTransitRoute(pFrom, pTo) {
  const res = await callMapsService({
    action: 'valencia_transit',
    from_lat: pFrom.lat,
    from_lon: pFrom.lon,
    to_lat: pTo.lat,
    to_lon: pTo.lon,
  });
  if (!res || !res.ok || !res.in_valencia || !Array.isArray(res.options) || !res.options.length) {
    clearValenciaTransitState();
    return false;
  }
  routeWaypoints = [pFrom, pTo];
  routeAlternatives = [];
  valenciaTransitOptions = res.options;
  selectedValTransitIdx = 0;
  drawValenciaTransitOption(0);
  const top = res.options[0];
  speakEs(`Ruta en ${top.operator} calculada. ${top.total_min} minutos. ${top.steps.join(' ')}`);
  if (!valTransitOverlayOn) toggleValenciaTransitOverlay(true);
  return true;
}

function redrawValenciaTransitLayer() {
  if (!map) return;
  removeLayerSafe('val-metro-labels', null);
  removeLayerSafe('val-metro-stations', null);
  removeLayerSafe('val-metro-lines', 'val-metro-src');
  if (!valTransitOverlayOn || !valTransitGeoJson) return;

  map.addSource('val-metro-src', { type: 'geojson', data: valTransitGeoJson });
  map.addLayer({
    id: 'val-metro-lines',
    type: 'line',
    source: 'val-metro-src',
    filter: ['==', ['get', 'kind'], 'line'],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.85 }
  });
  map.addLayer({
    id: 'val-metro-stations',
    type: 'circle',
    source: 'val-metro-src',
    filter: ['==', ['get', 'kind'], 'station'],
    paint: {
      'circle-radius': 6,
      'circle-color': ['get', 'color'],
      'circle-stroke-color': '#FFFFFF',
      'circle-stroke-width': 2
    }
  });
  map.addLayer({
    id: 'val-metro-labels',
    type: 'symbol',
    source: 'val-metro-src',
    filter: ['==', ['get', 'kind'], 'station'],
    minzoom: 12.2,
    layout: {
      'text-field': ['get', 'name'],
      'text-size': 11,
      'text-offset': [0, 1.15],
      'text-anchor': 'top'
    },
    paint: { 'text-color': '#F8FAFC', 'text-halo-color': '#0F172A', 'text-halo-width': 1.4 }
  });

  map.on('click', 'val-metro-stations', (e) => {
    const f = e.features && e.features[0];
    if (!f) return;
    const p = f.properties || {};
    const c = f.geometry.coordinates;
    new maplibregl.Popup({ offset: 10 }).setLngLat(c).setHTML(
      `<b>🚇 ${p.name}</b><br/><span style="opacity:.82">Metrovalencia: ${p.lines}</span>`
      + `<div style="margin-top:7px;display:flex;gap:5px">`
      + `<button class="gbtn primary" style="font-size:11px;padding:4px 8px" onclick="setRoutePointFromMap('to',${c[0]},${c[1]})">Ir aquí</button>`
      + `<button class="gbtn" style="font-size:11px;padding:4px 8px" onclick="setRoutePointFromMap('from',${c[0]},${c[1]})">Salir</button>`
      + `</div>`
    ).addTo(map);
  });
  map.on('mouseenter', 'val-metro-stations', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'val-metro-stations', () => { map.getCanvas().style.cursor = ''; });
}

async function toggleValenciaTransitOverlay(forceOn) {
  valTransitOverlayOn = typeof forceOn === 'boolean' ? forceOn : !valTransitOverlayOn;
  const pill = document.getElementById('btnValTransitPill');
  const chip = document.getElementById('lyrValTransit');
  const cnt = document.getElementById('cntValTransit');
  if (pill) pill.classList.toggle('active', valTransitOverlayOn);
  if (chip) chip.classList.toggle('active', valTransitOverlayOn);

  if (!valTransitOverlayOn) {
    if (cnt) cnt.textContent = 'OFF';
    redrawValenciaTransitLayer();
    return;
  }
  if (!valTransitGeoJson) {
    const res = await callMapsService({ action: 'valencia_network' });
    if (res && res.ok && res.geojson) valTransitGeoJson = res.geojson;
  }
  if (valTransitGeoJson) {
    const stCount = (valTransitGeoJson.features || []).filter(f => f.properties && f.properties.kind === 'station').length;
    if (cnt) cnt.textContent = `${stCount} est.`;
    redrawValenciaTransitLayer();
    showWorldToast('🚇 Red Metrovalencia + EMT València activada en el mapa', false);
  }
}

setTimeout(() => {
  syncVoiceUi();
  initPersistentFavorites();
}, 120);
