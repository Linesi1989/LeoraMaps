/* LeoraMaps 2.0 — Planificador de Rutas estilo Apple Maps / Google Maps (OSRM Multi-Perfil, Paradas, Alternativas, Giro a Giro y Simulación 3D) */

let routeMode = 'driving';
let routeAlternatives = [];
let selectedRouteIdx = 0;
let routeWaypoints = [];
let routeMarkers = [];
let routeStops = [];
let routePickTarget = null;
let routeSugTimer = null;
let routeSimTimer = null;
let routeHistory = [];
try { routeHistory = JSON.parse(localStorage.getItem('leoos_maps_routes') || '[]'); } catch (e) { routeHistory = []; }

const ROUTE_MODES = {
  driving: { label: 'Coche', icon: '🚗', color: '#0A84FF', url: 'https://routing.openstreetmap.de/routed-car/route/v1/driving', fb: 'https://router.project-osrm.org/route/v1/driving' },
  foot:    { label: 'A pie', icon: '🚶', color: '#30D158', url: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving', fb: 'https://router.project-osrm.org/route/v1/foot' },
  bike:    { label: 'Bici',  icon: '🚲', color: '#FF9F0A', url: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving', fb: 'https://router.project-osrm.org/route/v1/cycling' },
  transit: { label: 'Transp.', icon: '🚌', color: '#BF5AF2', url: 'https://routing.openstreetmap.de/routed-car/route/v1/driving', fb: 'https://router.project-osrm.org/route/v1/driving' },
};

function fmtDur(sec) {
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), rm = m % 60;
  return rm ? `${h} h ${rm} min` : `${h} h`;
}
function fmtDist(m) { return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`; }
function fmtEta(sec) {
  const d = new Date(Date.now() + sec * 1000);
  return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function spanishManeuver(step) {
  const mv = step.maneuver || {};
  const t = mv.type || '', mod = mv.modifier || '';
  const road = step.name ? ` por <b>${step.name}</b>` : '';
  if (t === 'depart') return { ic: '🚩', txt: `Sal${road || ' desde el origen'}` };
  if (t === 'arrive') return { ic: '🏁', txt: 'Llegas a tu destino' };
  if (t === 'roundabout' || t === 'rotary') {
    const ex = mv.exit ? `la ${mv.exit}.ª salida` : 'la salida';
    return { ic: '↻', txt: `En la rotonda, toma ${ex}${road}` };
  }
  if (t === 'merge') return { ic: '⤵', txt: `Incorpórate${road}` };
  if (t === 'fork') return { ic: '⑂', txt: `Mantente a la ${mod.includes('left') ? 'izquierda' : 'derecha'}${road}` };
  if (t === 'end of road' || t === 'turn' || t === 'new name' || t === 'continue') {
    if (mod === 'uturn') return { ic: '↶', txt: `Cambia de sentido${road}` };
    if (mod.includes('sharp left')) return { ic: '⤿', txt: `Gira cerrado a la izquierda${road}` };
    if (mod.includes('sharp right')) return { ic: '⤾', txt: `Gira cerrado a la derecha${road}` };
    if (mod.includes('slight left')) return { ic: '↖', txt: `Desvíate ligeramente a la izquierda${road}` };
    if (mod.includes('slight right')) return { ic: '↗', txt: `Desvíate ligeramente a la derecha${road}` };
    if (mod.includes('left')) return { ic: '↰', txt: `Gira a la izquierda${road}` };
    if (mod.includes('right')) return { ic: '↱', txt: `Gira a la derecha${road}` };
  }
  return { ic: '⬆', txt: step.name ? `Continúa por <b>${step.name}</b>` : 'Continúa recto' };
}

function setRouteMode(mode, autoRecalc) {
  routeMode = ROUTE_MODES[mode] ? mode : 'driving';
  ['driving', 'foot', 'bike', 'transit'].forEach(m => {
    const b = document.getElementById('rm_' + m);
    if (b) b.classList.toggle('active', m === routeMode);
  });
  if (autoRecalc !== false && document.getElementById('rFrom').value.trim() && document.getElementById('rTo').value.trim()) {
    calcRoute(routeMode);
  }
}

function hideRouteSuggest() {
  const box = document.getElementById('routeSuggest');
  if (box) box.style.display = 'none';
}

function onRouteInputType(inputEl) {
  clearTimeout(routeSugTimer);
  const q = inputEl.value.trim();
  if (q.length < 3) { hideRouteSuggest(); return; }
  routeSugTimer = setTimeout(async () => {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=es&q=${encodeURIComponent(q)}`);
      const arr = await r.json();
      const box = document.getElementById('routeSuggest');
      if (!box) return;
      box.innerHTML = '';
      if (!arr.length) { hideRouteSuggest(); return; }
      arr.forEach(item => {
        const div = document.createElement('div');
        div.className = 'sug-item';
        const shortName = (item.display_name || '').split(',').slice(0, 2).join(', ');
        div.innerHTML = `<b>${shortName}</b><small>${item.display_name}</small>`;
        div.onclick = () => {
          inputEl.value = shortName;
          inputEl.dataset.lon = item.lon;
          inputEl.dataset.lat = item.lat;
          hideRouteSuggest();
        };
        box.appendChild(div);
      });
      box.style.display = 'block';
    } catch (e) {}
  }, 300);
}

function renderRouteStops() {
  const wrap = document.getElementById('routeStopsWrap');
  if (!wrap) return;
  wrap.innerHTML = '';
  routeStops.forEach((val, idx) => {
    const row = document.createElement('div');
    row.className = 'route-row';
    const dot = document.createElement('span');
    dot.className = 'r-dot stop'; dot.textContent = String(idx + 1);
    const inp = document.createElement('input');
    inp.className = 'sbox'; inp.placeholder = `Parada ${idx + 1}…`; inp.value = val.text || '';
    if (val.lon != null) { inp.dataset.lon = val.lon; inp.dataset.lat = val.lat; }
    inp.oninput = () => { routeStops[idx] = { text: inp.value }; delete inp.dataset.lon; onRouteInputType(inp); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { hideRouteSuggest(); calcRoute(); } };
    const rm = document.createElement('button');
    rm.className = 'icon-btn'; rm.textContent = '✕'; rm.title = 'Quitar parada';
    rm.onclick = () => { routeStops.splice(idx, 1); renderRouteStops(); };
    row.append(dot, inp, rm);
    wrap.appendChild(row);
  });
}

function addRouteStop(initialText, lon, lat) {
  if (routeStops.length >= 4) { showWorldToast('Máximo 4 paradas intermedias.', true); return; }
  routeStops.push({ text: initialText || '', lon, lat });
  renderRouteStops();
}

async function useMyLocationAsOrigin() {
  const inp = document.getElementById('rFrom');
  inp.value = 'Localizando tu posición…';
  try {
    const d = await (await fetch('https://ipwho.is/')).json();
    if (d && d.success && d.latitude && d.longitude) {
      inp.value = `Mi ubicación (${d.city || 'Actual'})`;
      inp.dataset.lon = String(d.longitude);
      inp.dataset.lat = String(d.latitude);
      showWorldToast('◎ Origen fijado en tu ubicación actual', false);
      return;
    }
  } catch (e) {}
  inp.value = 'Puente de las Flores, Valencia';
  delete inp.dataset.lon;
}

function startMapPick(target) {
  routePickTarget = target;
  showWorldToast(target === 'from' ? '📍 Haz clic en el mapa para elegir ORIGEN' : (target === 'to' ? '📍 Haz clic en el mapa para elegir DESTINO' : '📍 Haz clic en el mapa para añadir PARADA'), false);
  if (map) map.getCanvas().style.cursor = 'crosshair';
}

async function reverseLabel(lon, lat) {
  try {
    const d = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&accept-language=es&lat=${lat}&lon=${lon}`)).json();
    if (d && d.display_name) return d.display_name.split(',').slice(0, 2).join(', ');
  } catch (e) {}
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

async function setRoutePointFromMap(target, lon, lat) {
  const label = await reverseLabel(lon, lat);
  switchTab('routes');
  if (target === 'from') {
    const el = document.getElementById('rFrom');
    el.value = label; el.dataset.lon = String(lon); el.dataset.lat = String(lat);
  } else if (target === 'to') {
    const el = document.getElementById('rTo');
    el.value = label; el.dataset.lon = String(lon); el.dataset.lat = String(lat);
  } else {
    addRouteStop(label, String(lon), String(lat));
  }
  if (document.getElementById('rFrom').value.trim() && document.getElementById('rTo').value.trim()) {
    calcRoute(routeMode);
  }
}

function bindRouteMapContext() {
  if (!map) return;
  map.on('click', (ev) => {
    hideRouteSuggest();
    if (routePickTarget) {
      const tgt = routePickTarget; routePickTarget = null;
      map.getCanvas().style.cursor = '';
      setRoutePointFromMap(tgt, ev.lngLat.lng, ev.lngLat.lat);
    }
  });
  map.on('contextmenu', (ev) => {
    const lon = ev.lngLat.lng, lat = ev.lngLat.lat;
    new maplibregl.Popup({ offset: 8 }).setLngLat(ev.lngLat).setHTML(
      `<div style="font-weight:700;margin-bottom:6px">🧭 Planear ruta desde este punto</div>`
      + `<div style="display:flex;flex-direction:column;gap:5px">`
      + `<button class="gbtn primary" style="font-size:11px;padding:5px 9px" onclick="setRoutePointFromMap('to',${lon},${lat})">📍 Ir hasta aquí (Destino)</button>`
      + `<button class="gbtn" style="font-size:11px;padding:5px 9px" onclick="setRoutePointFromMap('from',${lon},${lat})">🚩 Salir desde aquí (Origen)</button>`
      + `<button class="gbtn" style="font-size:11px;padding:5px 9px" onclick="setRoutePointFromMap('stop',${lon},${lat})">➕ Añadir como parada</button>`
      + `</div>`
    ).addTo(map);
  });
}

function clearRouteMarkers() {
  routeMarkers.forEach(m => { try { m.remove(); } catch (e) {} });
  routeMarkers = [];
}

function stopRouteSim() {
  if (routeSimTimer) { clearInterval(routeSimTimer); routeSimTimer = null; }
  if (typeof resetSimVoice === 'function') resetSimVoice();
  const btn = document.getElementById('btnSimRoute');
  if (btn) btn.textContent = '▶ Simular';
}

function clearRoute() {
  stopRouteSim();
  if (typeof stopVoiceEs === 'function') stopVoiceEs();
  if (typeof clearValenciaTransitState === 'function') clearValenciaTransitState();
  lastRouteGeo = null; routeAlternatives = []; routeWaypoints = []; selectedRouteIdx = 0;
  clearRouteMarkers();
  for (let i = 0; i < 4; i++) {
    removeLayerSafe(`route-alt-${i}`, `route-alt-src-${i}`);
  }
  removeLayerSafe('route-line', null);
  removeLayerSafe('route-casing', 'route-src');
  document.getElementById('routeInfo').textContent = 'Listo para planear tu ruta.';
  document.getElementById('routeAlts').innerHTML = '';
  document.getElementById('routeSteps').innerHTML = '';
}

function redrawActiveRoutes() {
  if (!map || !routeAlternatives.length) return;
  const col = (ROUTE_MODES[routeMode] || ROUTE_MODES.driving).color;
  for (let i = 0; i < 4; i++) removeLayerSafe(`route-alt-${i}`, `route-alt-src-${i}`);
  removeLayerSafe('route-line', null);
  removeLayerSafe('route-casing', 'route-src');

  // Draw inactive alternatives first in clickable translucent slate
  routeAlternatives.forEach((rt, idx) => {
    if (idx === selectedRouteIdx) return;
    const sid = `route-alt-src-${idx}`, lid = `route-alt-${idx}`;
    map.addSource(sid, { type: 'geojson', data: { type: 'Feature', geometry: rt.geometry } });
    map.addLayer({
      id: lid, type: 'line', source: sid,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#94A3B8', 'line-width': 5, 'line-opacity': 0.58, 'line-dasharray': [2, 1.5] }
    });
    map.on('click', lid, () => selectRouteAlternative(idx));
    map.on('mouseenter', lid, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', lid, () => { map.getCanvas().style.cursor = ''; });
  });

  // Draw selected primary route with crisp white casing + vibrant Apple Maps blue/green/orange/purple
  const activeRt = routeAlternatives[selectedRouteIdx];
  lastRouteGeo = activeRt.geometry;
  map.addSource('route-src', { type: 'geojson', data: { type: 'Feature', geometry: activeRt.geometry } });
  map.addLayer({
    id: 'route-casing', type: 'line', source: 'route-src',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#FFFFFF', 'line-width': 9, 'line-opacity': 0.9 }
  });
  map.addLayer({
    id: 'route-line', type: 'line', source: 'route-src',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': col, 'line-width': 6, 'line-opacity': 0.96 }
  });

  // Place A / 1..N / B markers
  clearRouteMarkers();
  routeWaypoints.forEach((wp, i) => {
    const isStart = i === 0, isEnd = i === routeWaypoints.length - 1;
    const el = document.createElement('div');
    el.className = 'r-pin ' + (isStart ? 'start' : (isEnd ? 'end' : 'stop'));
    el.textContent = isStart ? 'A' : (isEnd ? 'B' : String(i));
    const mk = new maplibregl.Marker({ element: el }).setLngLat([wp.lon, wp.lat])
      .setPopup(new maplibregl.Popup({ offset: 18 }).setHTML(`<b>${isStart ? '🚩 Origen' : (isEnd ? '🏁 Destino' : `📍 Parada ${i}`)}</b><br/>${wp.label}`))
      .addTo(map);
    routeMarkers.push(mk);
  });
}

function selectRouteAlternative(idx) {
  if (!routeAlternatives[idx]) return;
  selectedRouteIdx = idx;
  redrawActiveRoutes();
  renderRouteDetails();
}

function renderRouteDetails() {
  const rt = routeAlternatives[selectedRouteIdx];
  if (!rt) return;
  const cfg = ROUTE_MODES[routeMode] || ROUTE_MODES.driving;
  const dur = routeMode === 'transit' ? Math.round(rt.duration * 1.45 + 360) : rt.duration;
  const info = document.getElementById('routeInfo');
  const extraSched = typeof getRouteScheduleSummary === 'function' ? getRouteScheduleSummary(dur) : '';
  info.innerHTML = `${cfg.icon} <b>${fmtDur(dur)}</b> · ${fmtDist(rt.distance)} · Llegada <b>${fmtEta(dur)}</b>${extraSched}`
    + (routeMode === 'transit' ? '<div style="font-size:10.5px;color:var(--muted);font-weight:500">Estimación combinada bus/metro + espera</div>' : '');

  const altsEl = document.getElementById('routeAlts');
  altsEl.innerHTML = '';
  routeAlternatives.forEach((r, idx) => {
    const d = routeMode === 'transit' ? Math.round(r.duration * 1.45 + 360) : r.duration;
    const b = document.createElement('button');
    b.className = 'alt-chip' + (idx === selectedRouteIdx ? ' active' : '');
    const via = (r.legs && r.legs[0] && r.legs[0].summary) ? `vía ${r.legs[0].summary}` : (idx === 0 ? 'Más rápida' : `Alternativa ${idx + 1}`);
    b.innerHTML = `<b>${fmtDur(d)}</b><span>${fmtDist(r.distance)} · ${via}</span>`;
    b.onclick = () => selectRouteAlternative(idx);
    altsEl.appendChild(b);
  });

  const stepsEl = document.getElementById('routeSteps');
  stepsEl.innerHTML = '';
  const allSteps = (rt.legs || []).flatMap(l => l.steps || []);
  allSteps.forEach((st) => {
    const m = spanishManeuver(st);
    const row = document.createElement('div');
    row.className = 'step-row clickable';
    row.innerHTML = `<span class="st-ic">${m.ic}</span><div class="st-tx">${m.txt}</div><span class="st-d">${fmtDist(st.distance || 0)}</span>`;
    const loc = st.maneuver && st.maneuver.location;
    row.onclick = () => {
      if (loc && map) map.flyTo({ center: loc, zoom: 17.2, pitch: is3D ? 60 : 0, duration: 750 });
      if (typeof speakEs === 'function') speakEs(m.txt);
    };
    stepsEl.appendChild(row);
  });
  if (typeof speakRouteSummary === 'function') speakRouteSummary(rt, dur);
}

function toggleSimulateRoute() {
  if (routeSimTimer) { stopRouteSim(); return; }
  const rt = routeAlternatives[selectedRouteIdx];
  const coords = rt && rt.geometry && rt.geometry.coordinates;
  if (!map || !coords || coords.length < 2) return;
  const btn = document.getElementById('btnSimRoute');
  if (btn) btn.textContent = '⏹ Detener';
  const stepN = Math.max(1, Math.floor(coords.length / 45));
  let i = 0;
  if (typeof resetSimVoice === 'function') resetSimVoice();
  if (typeof speakEs === 'function') speakEs('Iniciando simulación de navegación.');
  routeSimTimer = setInterval(() => {
    if (i >= coords.length) {
      if (typeof speakEs === 'function') speakEs('Has llegado a tu destino.');
      stopRouteSim();
      return;
    }
    const cur = coords[i], nxt = coords[Math.min(coords.length - 1, i + stepN)];
    const brg = Math.atan2(nxt[0] - cur[0], nxt[1] - cur[1]) * (180 / Math.PI);
    map.easeTo({ center: cur, zoom: 16.6, pitch: 62, bearing: brg, duration: 360 });
    if (typeof announceSimProgress === 'function') announceSimProgress(rt, i / coords.length);
    i += stepN;
  }, 380);
}

function saveRouteHistory(fromLbl, toLbl) {
  routeHistory = routeHistory.filter(h => !(h.from === fromLbl && h.to === toLbl));
  routeHistory.unshift({ from: fromLbl, to: toLbl, mode: routeMode });
  routeHistory = routeHistory.slice(0, 5);
  try { localStorage.setItem('leoos_maps_routes', JSON.stringify(routeHistory)); } catch (e) {}
  renderRouteHistory();
}

function renderRouteHistory() {
  const el = document.getElementById('routeRecent');
  if (!el) return;
  el.innerHTML = '';
  if (!routeHistory.length) return;
  const hdr = document.createElement('div');
  hdr.className = 'sec-lbl'; hdr.textContent = 'Rutas recientes';
  el.appendChild(hdr);
  routeHistory.forEach(h => {
    const c = document.createElement('div');
    c.className = 'place-card'; c.style.padding = '7px 10px';
    c.innerHTML = `<div><b>${h.to}</b><span>Desde ${h.from}</span></div><span>${(ROUTE_MODES[h.mode] || ROUTE_MODES.driving).icon}</span>`;
    c.onclick = () => {
      const f = document.getElementById('rFrom'), t = document.getElementById('rTo');
      f.value = h.from; delete f.dataset.lon;
      t.value = h.to; delete t.dataset.lon;
      setRouteMode(h.mode, false);
      calcRoute(h.mode);
    };
    el.appendChild(c);
  });
}

async function resolveInputPoint(inp) {
  if (inp.dataset.lon && inp.dataset.lat) {
    return { lon: parseFloat(inp.dataset.lon), lat: parseFloat(inp.dataset.lat), label: inp.value.trim() };
  }
  const q = inp.value.trim();
  if (!q) return null;
  const p = await geocode(q);
  if (!p) return null;
  return { lon: p.lon, lat: p.lat, label: q };
}

async function calcRoute(profile) {
  stopRouteSim();
  if (profile) { routeMode = ROUTE_MODES[profile] ? profile : routeMode; setRouteMode(routeMode, false); }
  const fInp = document.getElementById('rFrom'), tInp = document.getElementById('rTo');
  const info = document.getElementById('routeInfo');
  info.textContent = 'Calculando mejores rutas en tiempo real…';
  document.getElementById('routeAlts').innerHTML = '';
  document.getElementById('routeSteps').innerHTML = '';

  try {
    const pts = [];
    const pFrom = await resolveInputPoint(fInp);
    if (!pFrom) { info.textContent = 'No se encontró el origen. Prueba con ciudad o calle.'; return; }
    pts.push(pFrom);

    const stopInputs = document.querySelectorAll('#routeStopsWrap input.sbox');
    for (const sInp of stopInputs) {
      if (!sInp.value.trim()) continue;
      const ps = await resolveInputPoint(sInp);
      if (ps) pts.push(ps);
    }
    const pTo = await resolveInputPoint(tInp);
    if (!pTo) { info.textContent = 'No se encontró el destino. Prueba con ciudad o calle.'; return; }
    pts.push(pTo);

    if (routeMode === 'transit' && pts.length === 2 && typeof tryValenciaTransitRoute === 'function') {
      const handled = await tryValenciaTransitRoute(pFrom, pTo);
      if (handled) {
        saveRouteHistory(pFrom.label, pTo.label);
        return;
      }
    } else if (typeof clearValenciaTransitState === 'function') {
      clearValenciaTransitState();
    }

    if (typeof checkDistantTripPlan === 'function') checkDistantTripPlan(pFrom, pTo);
    const coordsStr = pts.map(p => `${p.lon},${p.lat}`).join(';');
    const cfg = ROUTE_MODES[routeMode] || ROUTE_MODES.driving;
    const optEx = typeof getRouteOptionsQs === 'function' ? getRouteOptionsQs() : '';
    const qs = `?overview=full&geometries=geojson&steps=true&alternatives=${pts.length === 2 ? '3' : 'false'}${optEx}`;

    let res = null;
    try {
      const r1 = await fetch(`${cfg.url}/${coordsStr}${qs}`);
      if (r1.ok) res = await r1.json();
    } catch (e) {}
    if (!res || !res.routes || !res.routes.length) {
      const r2 = await fetch(`${cfg.fb}/${coordsStr}${qs}`);
      res = await r2.json();
    }
    if (!res || !res.routes || !res.routes.length) { info.textContent = 'No se encontró una ruta disponible.'; return; }

    routeWaypoints = pts;
    routeAlternatives = res.routes.slice(0, 3);
    selectedRouteIdx = 0;
    redrawActiveRoutes();
    renderRouteDetails();
    saveRouteHistory(pFrom.label, pTo.label);

    // Fit full route bounds smoothly like Apple Maps / Google Maps
    if (map) {
      const coords = routeAlternatives[0].geometry.coordinates;
      const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
      coords.forEach(c => b.extend(c));
      map.fitBounds(b, { padding: { top: 80, bottom: 80, left: 380, right: 80 }, pitch: is3D ? 45 : 0, duration: 1100 });
    }
  } catch (e) {
    info.textContent = 'Sin conexión para calcular la ruta ahora mismo.';
  }
}

async function sendActiveRouteToMobile() {
  const info = document.getElementById('routeInfo');
  const rt = routeAlternatives[selectedRouteIdx];
  if (!rt || !routeWaypoints || routeWaypoints.length < 2) {
    if (info) info.textContent = 'Calcula una ruta primero para enviarla al móvil.';
    return;
  }
  const orig = routeWaypoints[0];
  const dest = routeWaypoints[routeWaypoints.length - 1];
  const steps = ((rt.legs || []).flatMap(l => l.steps || [])).slice(0, 40).map(st => {
    const m = spanishManeuver(st);
    const loc = (st.maneuver && st.maneuver.location) || [0, 0];
    return {
      icon: m.ic,
      text: m.txt.replace(/<[^>]+>/g, ''),
      distance: Math.round(st.distance || 0),
      lat: loc[1],
      lon: loc[0],
      name: st.name || '',
    };
  });
  const modeMap = { driving: 'driving', foot: 'walking', bike: 'cycling', transit: 'transit' };
  const payload = {
    action: 'send_route_mobile',
    origin: { lat: orig.lat, lon: orig.lon, label: orig.label || 'Origen' },
    destination: { lat: dest.lat, lon: dest.lon, label: dest.label || 'Destino' },
    mode: modeMap[routeMode] || 'driving',
    distance_m: rt.distance || 0,
    duration_s: rt.duration || 0,
    steps,
  };
  try {
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.services) {
      window.webkit.messageHandlers.services.postMessage(JSON.stringify(payload));
      if (info) info.textContent = `📱 Ruta hacia «${dest.label}» enviada a LeoraMaps móvil (Wi-Fi LAN :8766).`;
      if (typeof speakEs === 'function') speakEs(`Ruta hacia ${dest.label} enviada a tu móvil.`);
    }
  } catch (e) {
    if (info) info.textContent = 'No se pudo enviar la ruta al móvil.';
  }
}

setTimeout(renderRouteHistory, 60);
