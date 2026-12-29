/* LeoraMaps 2.7 (macOS 27 Golden Gate + Earth Explorer) — Flyover 3D Orbital, Planificar Viaje, Opciones de Ruta, Guías en Vivo y Deep-Links */

let _flyoverRaf = null;
let _flyoverLastTs = 0;

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toggleRouteOptionsPanel() {
  const panel = document.getElementById('routeOptsPanel');
  const btn = document.getElementById('btnRouteOpts');
  if (!panel) return;
  const open = panel.style.display === 'none' || !panel.style.display;
  panel.style.display = open ? 'flex' : 'none';
  if (btn) btn.classList.toggle('primary', open);
}

function getRouteOptionsQs() {
  if (typeof routeMode !== 'undefined' && routeMode !== 'driving') return '';
  const ex = [];
  if (document.getElementById('optNoTolls')?.checked) ex.push('toll');
  if (document.getElementById('optNoHighways')?.checked) ex.push('motorway');
  if (document.getElementById('optNoFerries')?.checked) ex.push('ferry');
  return ex.length ? `&exclude=${ex.join(',')}` : '';
}

function getRouteScheduleSummary(durSec) {
  const kind = document.getElementById('optTimeKind')?.value || 'now';
  const tVal = (document.getElementById('optTimeVal')?.value || '').trim();
  const flags = [];
  if (document.getElementById('optNoTolls')?.checked) flags.push('sin peajes');
  if (document.getElementById('optNoHighways')?.checked) flags.push('sin autopistas');
  if (document.getElementById('optNoFerries')?.checked) flags.push('sin ferris');
  const note = flags.length ? ` · <i>${flags.join(', ')}</i>` : '';
  if (kind === 'now' || !tVal || !/^\d{2}:\d{2}$/.test(tVal)) return note;

  const [hh, mm] = tVal.split(':').map(Number);
  const ref = new Date();
  ref.setHours(hh, mm, 0, 0);
  if (kind === 'depart') {
    const arr = new Date(ref.getTime() + durSec * 1000);
    const arrStr = arr.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    return ` · Salida <b>${tVal}</b> → Llegada <b>${arrStr}</b>${note}`;
  }
  const dep = new Date(ref.getTime() - durSec * 1000);
  const depStr = dep.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return ` · Sal a las <b>${depStr}</b> para llegar <b>${tVal}</b>${note}`;
}

function checkDistantTripPlan(pFrom, pTo) {
  const banner = document.getElementById('planTripBanner');
  if (!banner) return;
  const distKm = haversineKm(pFrom.lat, pFrom.lon, pTo.lat, pTo.lon);
  if (distKm >= 220) {
    banner.style.display = 'flex';
    banner.innerHTML = `<div><b>✈ Planificar viaje (${Math.round(distKm)} km)</b><br/>`
      + `Este destino está lejos de <b>${pFrom.label.split(',')[0]}</b>. Puedes cambiar el punto de partida o ajustar hora y peajes.</div>`
      + `<button class="gbtn" style="font-size:11px;padding:5px 8px;white-space:nowrap" onclick="focusCustomOrigin()">Cambiar origen</button>`;
  } else {
    banner.style.display = 'none';
  }
}

function focusCustomOrigin() {
  const f = document.getElementById('rFrom');
  if (!f) return;
  f.value = '';
  delete f.dataset.lon;
  delete f.dataset.lat;
  f.focus();
  showWorldToast('Escribe tu ciudad o punto de partida para planificar el viaje.', false);
}

/* ---------- MODO FLYOVER 3D ORBITAL (ESTILO MACOS 27 GOLDEN GATE) ---------- */

function stopFlyover3D() {
  if (_flyoverRaf) { cancelAnimationFrame(_flyoverRaf); _flyoverRaf = null; }
  const b1 = document.getElementById('btnFlyoverPill');
  const b2 = document.getElementById('btnFlyoverFab');
  if (b1) b1.classList.remove('active');
  if (b2) b2.classList.remove('on');
}

function toggleFlyoverHere(forceStart) {
  if (_flyoverRaf && !forceStart) {
    stopFlyover3D();
    showWorldToast('✈ Flyover 3D detenido.', false);
    return;
  }
  if (!map) return;
  stopFlyover3D();
  if (typeof setStyleMode === 'function' && typeof currentMode !== 'undefined' && currentMode !== 'satellite') {
    setStyleMode('satellite');
  }
  if (typeof is3D !== 'undefined' && !is3D && typeof toggle3D === 'function') {
    toggle3D();
  }
  const b1 = document.getElementById('btnFlyoverPill');
  const b2 = document.getElementById('btnFlyoverFab');
  if (b1) b1.classList.add('active');
  if (b2) b2.classList.add('on');

  const curZoom = Math.max(15.2, Math.min(17.2, map.getZoom()));
  map.easeTo({ zoom: curZoom, pitch: 64, duration: 900 });
  showWorldToast('✈ Flyover 3D activo · toca el mapa o pulsa ✈ para detener', false);

  _flyoverLastTs = performance.now();
  const step = (now) => {
    if (!_flyoverRaf) return;
    const dt = Math.min(0.08, (now - _flyoverLastTs) / 1000);
    _flyoverLastTs = now;
    try {
      const brg = (map.getBearing() + dt * 7.5) % 360;
      map.setBearing(brg);
    } catch (e) { stopFlyover3D(); return; }
    _flyoverRaf = requestAnimationFrame(step);
  };
  _flyoverRaf = requestAnimationFrame(step);
}

/* ---------- GUÍAS DE LUGARES Y RESTAURANTES EN VIVO (EXPLORAR) ---------- */

const NEARBY_CATS = {
  restaurant:  { label: 'Restaurantes',  icon: '🍽', q: 'restaurant' },
  cafe:        { label: 'Cafeterías',    icon: '☕', q: 'cafe' },
  monument:    { label: 'Monumentos',    icon: '🏛', q: 'museum monument attraction' },
  park:        { label: 'Parques',       icon: '🌳', q: 'park garden' },
  hotel:       { label: 'Hoteles',       icon: '🏨', q: 'hotel' },
  pharmacy:    { label: 'Farmacias',     icon: '💊', q: 'pharmacy farmacia' },
  hospital:    { label: 'Hospitales',    icon: '🏥', q: 'hospital clinic' },
  gas:         { label: 'Gasolineras',   icon: '⛽', q: 'fuel gasolinera' },
  supermarket: { label: 'Supermercados', icon: '🛒', q: 'supermarket supermercado' },
  atm:         { label: 'Cajeros/Bancos',icon: '🏧', q: 'atm bank' },
  parking:     { label: 'Parkings',      icon: '🅿', q: 'parking' },
  gym:         { label: 'Gimnasios',     icon: '🏋', q: 'fitness gym' },
};

let _nearbyMarkers = [];
function _clearNearbyMarkers() {
  _nearbyMarkers.forEach(m => { try { m.remove(); } catch (e) {} });
  _nearbyMarkers = [];
}

async function exploreNearbyCategory(catKey, customQuery) {
  const cat = NEARBY_CATS[catKey] || { label: customQuery || 'Lugares', icon: '📍', q: customQuery || catKey };
  const box = document.getElementById('nearbyResults');
  if (!cat || !box || !map) return;
  document.querySelectorAll('.cat-chip').forEach(b => b.classList.toggle('active', b.dataset.cat === catKey));
  box.style.display = 'flex';
  box.innerHTML = `<div style="font-size:11.5px;color:var(--muted);padding:4px 2px">${cat.icon} Buscando ${cat.label.toLowerCase()} en esta zona…</div>`;
  _clearNearbyMarkers();
  try {
    const b = map.getBounds();
    const viewbox = `${b.getWest().toFixed(4)},${b.getNorth().toFixed(4)},${b.getEast().toFixed(4)},${b.getSouth().toFixed(4)}`;
    const qUse = (customQuery && customQuery !== catKey) ? customQuery : cat.q;
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=8&bounded=1&viewbox=${viewbox}&accept-language=es&q=${encodeURIComponent(qUse)}`;
    const items = await (await fetch(url)).json();
    box.innerHTML = '';
    if (!Array.isArray(items) || !items.length) {
      box.innerHTML = `<div style="font-size:11.5px;color:var(--muted);padding:4px 2px">No se hallaron ${cat.label.toLowerCase()} aquí. Aleja un poco el zoom e inténtalo de nuevo.</div>`;
      return;
    }
    items.slice(0, 6).forEach((it) => {
      const name = (it.display_name || '').split(',')[0].trim() || cat.label;
      const sub = (it.display_name || '').split(',').slice(1, 3).join(', ').trim();
      const lon = parseFloat(it.lon), lat = parseFloat(it.lat);
      const place = { name, sub: `${cat.icon} ${sub}`, lon, lat, zoom: 16.4, pitch: 58 };
      if (typeof makePlaceCard === 'function') {
        box.appendChild(makePlaceCard(place));
      }
      if (typeof maplibregl !== 'undefined') {
        const safeName = name.replace(/'/g, "\\'");
        const mk = new maplibregl.Marker({ color: '#30D158', scale: 0.85 })
          .setLngLat([lon, lat])
          .setPopup(new maplibregl.Popup({ offset: 20 }).setHTML(
            `<b>${cat.icon} ${name}</b><br><span style="opacity:.75">${sub}</span>`
            + `<div style="margin-top:6px"><button class="gbtn primary" style="padding:3px 8px;font-size:11px" onclick="routeToPlace('${safeName}')">Cómo llegar</button></div>`
          ))
          .addTo(map);
        _nearbyMarkers.push(mk);
      }
    });
  } catch (e) {
    box.innerHTML = `<div style="font-size:11.5px;color:var(--muted);padding:4px 2px">Sin conexión para consultar guías en vivo.</div>`;
  }
}

/* ---------- HUD RUMBO + ALTITUD ESTILO EARTH EXPLORER + DEEP-LINKS AITANA ---------- */

function _compassDir(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function updateEarthExplorerHud() {
  if (!map) return;
  const brg = ((Math.round(map.getBearing()) % 360) + 360) % 360;
  const bEl = document.getElementById('hudBearing');
  if (bEl) bEl.textContent = `${brg}° ${_compassDir(brg)}`;
  const z = map.getZoom();
  const altM = Math.max(40, Math.round(40075000 / Math.pow(2, z + 8)));
  const aEl = document.getElementById('hudAlt');
  if (aEl) aEl.textContent = altM >= 1000 ? `${(altM / 1000).toFixed(1)} km` : `${altM} m`;
}

window.leoraMapsDeepLink = async function (req, _attempt) {
  if (!req) return;
  const tries = Number(_attempt || 0);
  if ((!map || (typeof map.isStyleLoaded === 'function' && !map.isStyleLoaded())) && tries < 32) {
    setTimeout(() => window.leoraMapsDeepLink(req, tries + 1), 250);
    return;
  }
  if (!map) return;
  const action = String(req.action || '').toLowerCase();
  if (action === 'world' && req.world) {
    if (typeof openWorld === 'function') openWorld(req.world);
    return;
  }
  if (action === 'tab' && req.tab) {
    if (typeof switchTab === 'function') switchTab(req.tab);
    return;
  }
  if (action === 'style' && req.style) {
    if (req.style === 'globe' && typeof viewEarthGlobe === 'function') {
      viewEarthGlobe();
    } else if (typeof setStyleMode === 'function') {
      setStyleMode(req.style);
    }
    return;
  }
  if (action === 'locate') {
    const lat = parseFloat(req.lat), lon = parseFloat(req.lon);
    if (typeof switchTab === 'function') switchTab('explore');
    const qi = document.getElementById('qInput');
    if (qi && req.query) qi.value = req.query;
    if (!isNaN(lat) && !isNaN(lon) && typeof flyToPlace === 'function') {
      flyToPlace({ name: req.query || 'Ubicación', sub: req.sub || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lon, lat, zoom: 16.0, pitch: 54 });
      return;
    }
    if (req.query && typeof searchPlace === 'function') await searchPlace();
    return;
  }
  if (action === 'nearby') {
    if (typeof switchTab === 'function') switchTab('explore');
    const lat = parseFloat(req.lat), lon = parseFloat(req.lon);
    if (!isNaN(lat) && !isNaN(lon)) {
      map.jumpTo({ center: [lon, lat], zoom: 14.3, pitch: is3D ? 45 : 0 });
    }
    setTimeout(() => exploreNearbyCategory(req.category || 'restaurant', req.query || ''), 280);
    return;
  }
  if (action === 'search' && req.query) {
    const qi = document.getElementById('qInput');
    if (qi) qi.value = req.query;
    if (typeof switchTab === 'function') switchTab('explore');
    if (typeof searchPlace === 'function') await searchPlace();
    return;
  }
  if (action === 'flyover' && req.query) {
    const qi = document.getElementById('qInput');
    if (qi) qi.value = req.query;
    if (typeof searchPlace === 'function') await searchPlace();
    setTimeout(() => toggleFlyoverHere(true), 1300);
    return;
  }
  if (action === 'route' && req.to) {
    const f = document.getElementById('rFrom'), t = document.getElementById('rTo');
    if (f) {
      if (req.from) {
        f.value = req.from;
        delete f.dataset.lon; delete f.dataset.lat;
      } else if (!f.value.trim()) {
        f.value = 'Puente de las Flores, València, España';
        delete f.dataset.lon; delete f.dataset.lat;
      }
    }
    if (t) { t.value = req.to; delete t.dataset.lon; delete t.dataset.lat; }
    if (req.silent_voice) {
      window.__leoraSuppressRouteVoiceUntil = Date.now() + 9000;
    }
    if (typeof switchTab === 'function') switchTab('routes');
    if (typeof setRouteMode === 'function') setRouteMode(req.mode || 'driving', false);
    if (typeof calcRoute === 'function') await calcRoute(req.mode || 'driving');
  }
};

function _wirePro27Hooks() {
  if (!map) { setTimeout(_wirePro27Hooks, 250); return; }
  map.on('move', updateEarthExplorerHud);
  map.on('dragstart', stopFlyover3D);
  map.on('wheel', stopFlyover3D);
  updateEarthExplorerHud();
}

setTimeout(_wirePro27Hooks, 220);
