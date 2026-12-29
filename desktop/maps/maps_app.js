const PLACES = [
  { name: "Puente de las Flores", sub: "Jardín del Turia · València", lon: -0.3658, lat: 39.4712, zoom: 16.5, pitch: 58, bearing: -25 },
  { name: "Ciudad de las Artes y las Ciencias", sub: "Puente de l'Assut de l'Or · València", lon: -0.3515, lat: 39.4549, zoom: 15.8, pitch: 60, bearing: -35 },
  { name: "Torres y Puente de los Serranos", sub: "Ciutat Vella · València", lon: -0.3759, lat: 39.4793, zoom: 16.4, pitch: 54, bearing: -15 },
  { name: "Playa de la Malvarrosa", sub: "Paseo Marítimo · Mediterráneo", lon: -0.3235, lat: 39.4765, zoom: 14.8, pitch: 45, bearing: 0 },
  { name: "Puente de la Exposición", sub: "Santiago Calatrava · València", lon: -0.3676, lat: 39.4730, zoom: 16.5, pitch: 56, bearing: 20 },
  { name: "Aeropuerto de València (VLC)", sub: "Tráfico aéreo ADS-B en vivo", lon: -0.4816, lat: 39.4893, zoom: 10.6, pitch: 35, bearing: 0 }
];

let favorites = [];
try { favorites = JSON.parse(localStorage.getItem('leoos_maps_favs') || '[]'); } catch (e) { favorites = []; }
function saveFavs() {
  try { localStorage.setItem('leoos_maps_favs', JSON.stringify(favorites)); } catch (e) {}
  if (typeof syncFavoritesToHost === 'function') syncFavoritesToHost(favorites);
}
function isFav(name) { return favorites.some(f => f.name === name); }
function toggleFav(place) {
  if (isFav(place.name)) favorites = favorites.filter(f => f.name !== place.name);
  else favorites.unshift({
    name: place.name,
    sub: place.sub || `${place.lat.toFixed(3)}, ${place.lon.toFixed(3)}`,
    category: place.category || 'star',
    lon: place.lon,
    lat: place.lat,
    zoom: place.zoom || 15.8,
    pitch: place.pitch || 52,
    bearing: place.bearing || 0,
  });
  saveFavs(); renderPlaces();
}

function makePlaceCard(p) {
  const d = document.createElement('div');
  d.className = 'place-card';
  const info = document.createElement('div');
  info.style.flex = '1';
  const catBadge = p.category && typeof favCatIcon === 'function' ? `${favCatIcon(p.category)} ` : '';
  info.innerHTML = `<b>${catBadge}${p.name}</b><span>${p.sub || ''}</span>`;
  info.onclick = () => flyToPlace(p);
  const goBtn = document.createElement('button');
  goBtn.className = 'fav-go-btn';
  goBtn.textContent = '🧭';
  goBtn.title = 'Cómo llegar aquí';
  goBtn.onclick = (ev) => {
    ev.stopPropagation();
    const t = document.getElementById('rTo');
    t.value = p.name; t.dataset.lon = String(p.lon); t.dataset.lat = String(p.lat);
    switchTab('routes'); calcRoute(routeMode || 'driving');
  };
  const star = document.createElement('button');
  star.className = 'fav-star' + (isFav(p.name) ? ' on' : '');
  star.textContent = isFav(p.name) ? '★' : '☆';
  star.title = 'Guardar en Favoritos';
  star.onclick = (ev) => { ev.stopPropagation(); toggleFav(p); };
  d.appendChild(info); d.appendChild(goBtn); d.appendChild(star);
  return d;
}

function renderPlaces() {
  const fSec = document.getElementById('favSec'), fEl = document.getElementById('favList'), gEl = document.getElementById('guides');
  fEl.innerHTML = ''; gEl.innerHTML = '';
  fSec.style.display = favorites.length ? 'block' : 'none';
  favorites.forEach(p => fEl.appendChild(makePlaceCard(p)));
  PLACES.forEach(p => gEl.appendChild(makePlaceCard(p)));
}
renderPlaces();

function switchTab(t) {
  ['explore', 'routes', 'osiris', 'worlds'].forEach(k => {
    const cap = k[0].toUpperCase() + k.slice(1);
    const tb = document.getElementById('tab' + cap);
    const pn = document.getElementById('pane' + cap);
    if (tb) tb.classList.toggle('active', k === t);
    if (pn) pn.classList.toggle('active', k === t);
  });
}

function toggleSidebar(collapse) {
  const sb = document.getElementById('sidebar'), btn = document.getElementById('reopenSidebarBtn');
  sb.classList.toggle('collapsed', collapse);
  btn.classList.toggle('show', collapse);
  document.body.classList.toggle('sb-collapsed', collapse);
}

function applyThemeFromHost(isDark) {
  document.body.classList.toggle('light', !isDark);
  if (currentMode === 'dark' || currentMode === 'light' || currentMode === 'explore') {
    setStyleMode(isDark ? 'dark' : 'explore');
  }
}

let map = null, marker = null, activeMarker = null, is3D = true, isGlobe = false;
let currentMode = document.body.classList.contains('light') ? 'explore' : 'dark';
const activeLayers = { flights: false, quakes: false, radar: false, events: false };
let lastRouteGeo = null, flightTimer = null, sugTimer = null;

function rasterStyle(tiles, attr, overlayTiles) {
  const sources = { basemap: { type: 'raster', tiles: tiles, tileSize: 256, attribution: attr } };
  const layers = [{ id: 'basemap', type: 'raster', source: 'basemap' }];
  if (overlayTiles) {
    sources.labels = { type: 'raster', tiles: overlayTiles, tileSize: 256 };
    layers.push({ id: 'labels', type: 'raster', source: 'labels', paint: { 'raster-opacity': 0.88 } });
  }
  return { version: 8, sources, layers };
}
const FALLBACK_STYLES = {
  dark: rasterStyle(
    ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    'Esri Dark Gray',
    ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}']
  ),
  tactical: rasterStyle(
    ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    'OSIRIS Tactical'
  ),
  light: rasterStyle(
    ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    'Esri Light Gray',
    ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}']
  ),
  explore: rasterStyle(
    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
    'Esri Street Map'
  ),
  satellite: rasterStyle(
    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    'Esri World Imagery',
    ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}']
  )
};
const STYLES = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  tactical: 'https://tiles.openfreemap.org/styles/fiord',
  light: 'https://tiles.openfreemap.org/styles/positron',
  explore: 'https://tiles.openfreemap.org/styles/liberty',
  satellite: FALLBACK_STYLES.satellite
};
let usedFallbackStyle = false;

function applyGlobeProjection() {
  if (!map || typeof map.setProjection !== 'function') return;
  try {
    map.setProjection({ type: isGlobe ? 'globe' : 'mercator' });
  } catch (e) {}
  try {
    if (typeof map.setSky === 'function') {
      const darkSky = (currentMode === 'dark' || currentMode === 'tactical' || currentMode === 'satellite');
      map.setSky(isGlobe ? {
        'sky-color': darkSky ? '#070D1D' : '#1E3A5F',
        'horizon-color': darkSky ? '#15294D' : '#60A5FA',
        'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0]
      } : undefined);
    }
  } catch (e) {}
  const lbl = document.getElementById('hudProj');
  if (lbl) lbl.textContent = isGlobe ? 'GLOBO' : 'PLANO';
  const btn = document.getElementById('btnGlobe');
  if (btn) btn.classList.toggle('on', isGlobe);
}

function toggleGlobe() {
  isGlobe = !isGlobe;
  applyGlobeProjection();
  if (map && isGlobe && map.getZoom() > 6) {
    map.flyTo({ center: map.getCenter(), zoom: 2.3, pitch: 18, bearing: 0, duration: 1300 });
  }
}

function viewEarthGlobe() {
  isGlobe = true;
  if (currentMode !== 'satellite') setStyleMode('satellite');
  else applyGlobeProjection();
  if (map) {
    map.flyTo({ center: [-10, 24], zoom: 1.9, pitch: 16, bearing: 0, duration: 1500 });
  }
}

let _toastTimer = null;
function showWorldToast(msg, isErr) {
  const el = document.getElementById('worldToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('err', !!isErr);
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 3800);
}

function onWorldLaunched(res) {
  if (res && res.ok) {
    showWorldToast(`${res.icon || '🌐'} Abriendo ${res.name} en ventana GPU (${res.engine || 'acelerada'})…`, false);
  } else {
    showWorldToast(`No se pudo abrir el mundo 3D: ${(res && res.error) || 'error desconocido'}`, true);
  }
}

function openWorld(worldId) {
  showWorldToast('Abriendo Mundo 3D con aceleración GPU…', false);
  try {
    window.webkit.messageHandlers.worlds.postMessage(JSON.stringify({ action: 'open', id: worldId }));
  } catch (e) {
    showWorldToast('Puente nativo Mundos 3D no disponible en este visor.', true);
  }
}

function ensure3DBuildings() {
  if (!map) return;
  try {
    if (!map.getSource('openmaptiles')) return;
    if (map.getLayer('building-3d') || map.getLayer('leoos-3d-buildings')) return;
    const isDarkStyle = (currentMode === 'dark' || currentMode === 'tactical');
    const layers = (map.getStyle() && map.getStyle().layers) || [];
    let labelLayerId = undefined;
    for (const l of layers) {
      if (l.type === 'symbol' && l.layout && l.layout['text-field']) {
        labelLayerId = l.id;
        break;
      }
    }
    map.addLayer({
      id: 'leoos-3d-buildings',
      source: 'openmaptiles',
      'source-layer': 'building',
      type: 'fill-extrusion',
      minzoom: 14,
      paint: {
        'fill-extrusion-color': isDarkStyle ? '#25324B' : '#D5DCE6',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': isDarkStyle ? 0.72 : 0.68
      }
    }, labelLayerId);
  } catch (e) {}
}

function setOsirisStatus(msg) { document.getElementById('osirisStatus').textContent = msg; }
function updateHud() {
  if (!map) return;
  const c = map.getCenter();
  document.getElementById('hudLat').textContent = c.lat.toFixed(4);
  document.getElementById('hudLon').textContent = c.lng.toFixed(4);
  document.getElementById('hudZoom').textContent = map.getZoom().toFixed(1);
  document.getElementById('hudPitch').textContent = Math.round(map.getPitch()) + '°';
}

function initMap() {
  if (typeof maplibregl === 'undefined') {
    document.getElementById('offlineBanner').style.display = 'flex';
    return;
  }
  map = new maplibregl.Map({
    container: 'map', style: STYLES[currentMode],
    center: [-0.3658, 39.4712], zoom: 15.6, pitch: 52, bearing: -22,
    antialias: false, fadeDuration: 0, maxTileCacheSize: 64, refreshExpiredTiles: false,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 1.25)
  });
  map.on('move', updateHud);
  map.on('load', () => { updateHud(); syncModePills(); });
  map.on('style.load', () => {
    if (isGlobe) applyGlobeProjection();
    else {
      const lbl = document.getElementById('hudProj');
      if (lbl) lbl.textContent = 'PLANO';
      const btn = document.getElementById('btnGlobe');
      if (btn) btn.classList.remove('on');
    }
    ensure3DBuildings();
    if (typeof redrawActiveRoutes === 'function') redrawActiveRoutes();
    if (typeof redrawValenciaTransitLayer === 'function') redrawValenciaTransitLayer();
    Object.keys(activeLayers).forEach(k => { if (activeLayers[k]) refreshLayer(k); });
  });
  if (typeof bindRouteMapContext === 'function') bindRouteMapContext();
  map.on('error', (ev) => {
    if (!usedFallbackStyle && ev && ev.error && String(ev.error.message || '').match(/Failed to fetch|403|404|style/i)) {
      usedFallbackStyle = true;
      if (FALLBACK_STYLES[currentMode]) map.setStyle(FALLBACK_STYLES[currentMode]);
    }
  });
  map.on('click', () => hideSuggest());
}

function syncModePills() {
  const ids = { explore: 'mExplore', satellite: 'mSat', dark: 'mDark', tactical: 'mTactical', light: 'mLight' };
  Object.entries(ids).forEach(([k, id]) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', k === currentMode);
  });
}

function setStyleMode(mode) {
  currentMode = mode;
  usedFallbackStyle = false;
  syncModePills();
  if (map && STYLES[mode]) map.setStyle(STYLES[mode]);
}

function toggle3D() {
  is3D = !is3D;
  document.getElementById('btn3d').classList.toggle('on', is3D);
  if (map) map.easeTo({ pitch: is3D ? 56 : 0, duration: 600 });
}

function flyToPlace(p) {
  if (!map) return;
  map.flyTo({ center: [p.lon, p.lat], zoom: p.zoom || 15.5, pitch: is3D ? (p.pitch || 54) : 0, bearing: p.bearing || 0, duration: 1200 });
  if (marker) marker.remove();
  const safeName = (p.name || '').replace(/'/g, "\\'");
  marker = new maplibregl.Marker({ color: '#0A84FF' })
    .setLngLat([p.lon, p.lat])
    .setPopup(new maplibregl.Popup({ offset: 24 }).setHTML(
      `<b>${p.name}</b><br><span style="opacity:.75">${p.sub || ''}</span>`
      + `<div style="margin-top:8px;display:flex;gap:6px">`
      + `<button class="gbtn primary" style="padding:4px 9px;font-size:11px" onclick="routeToPlace('${safeName}')">Cómo llegar</button>`
      + `<button class="gbtn" style="padding:4px 9px;font-size:11px" onclick="toggleFav({name:'${safeName}',lon:${p.lon},lat:${p.lat}})">★ Fav</button>`
      + `</div>`
    ))
    .addTo(map);
  marker.togglePopup();
}

function routeToPlace(name) {
  const t = document.getElementById('rTo');
  t.value = name; delete t.dataset.lon;
  switchTab('routes'); calcRoute(routeMode || 'driving');
}
function swapRoute() {
  const a = document.getElementById('rFrom'), b = document.getElementById('rTo');
  const tv = a.value, tlon = a.dataset.lon, tlat = a.dataset.lat;
  a.value = b.value;
  if (b.dataset.lon) { a.dataset.lon = b.dataset.lon; a.dataset.lat = b.dataset.lat; } else { delete a.dataset.lon; delete a.dataset.lat; }
  b.value = tv;
  if (tlon) { b.dataset.lon = tlon; b.dataset.lat = tlat; } else { delete b.dataset.lon; delete b.dataset.lat; }
  if (routeAlternatives && routeAlternatives.length) calcRoute(routeMode);
}

async function locateMe() {
  try {
    const r = await fetch('https://ipwho.is/');
    const d = await r.json();
    if (d && d.success && d.latitude && d.longitude) {
      flyToPlace({ name: `Tu ubicación (${d.city || 'Actual'})`, sub: `${d.region || ''} · ${d.country || ''}`, lon: d.longitude, lat: d.latitude, zoom: 13.8, pitch: 45 });
      return;
    }
  } catch (e) {}
  flyToPlace(PLACES[0]);
}

function flyoverTuria() {
  if (!map) return;
  let i = 0;
  const seq = [PLACES[0], PLACES[1], PLACES[2], PLACES[3]];
  function next() { if (i >= seq.length) return; flyToPlace(seq[i++]); setTimeout(next, 2400); }
  next();
}

function globalOsirisView() {
  if (!map) return;
  isGlobe = true;
  setStyleMode('tactical');
  map.flyTo({ center: [-10, 24], zoom: 2.2, pitch: 18, bearing: 0, duration: 1400 });
  if (!activeLayers.quakes) toggleLayer('quakes');
  if (!activeLayers.events) toggleLayer('events');
}

function hideSuggest() { document.getElementById('suggestList').style.display = 'none'; }
function onSearchType() {
  clearTimeout(sugTimer);
  const q = document.getElementById('qInput').value.trim();
  if (q.length < 3) { hideSuggest(); return; }
  sugTimer = setTimeout(async () => {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=es&q=${encodeURIComponent(q)}`);
      const arr = await r.json();
      const box = document.getElementById('suggestList');
      box.innerHTML = '';
      if (!arr.length) { hideSuggest(); return; }
      arr.forEach(item => {
        const div = document.createElement('div');
        div.className = 'sug-item';
        const shortName = (item.display_name || '').split(',')[0];
        div.innerHTML = `<b>${shortName}</b><small>${item.display_name}</small>`;
        div.onclick = () => {
          document.getElementById('qInput').value = shortName;
          hideSuggest();
          flyToPlace({ name: shortName, sub: item.display_name, lon: parseFloat(item.lon), lat: parseFloat(item.lat), zoom: 15.2, pitch: 52 });
        };
        box.appendChild(div);
      });
      box.style.display = 'block';
    } catch (e) {}
  }, 320);
}

async function geocode(q) {
  const raw = String(q || '').trim();
  if (!raw) return null;
  const stripped = raw.replace(/^(?:los|las|el|la|al|del)\s+/i, '').trim();
  const isGlobal = /\b(?:francia|paris|eiffel|londres|italia|roma|alemania|berlin|portugal|lisboa|nueva\s+york|new\s+york|miami|colombia|bogota|medellin|mexico|argentina|chile|peru|brasil|japon|tokio|tokyo|china|madrid|barcelona|sevilla|bilbao|malaga|granada|alicante|castellon)\b/i.test(raw);
  const attempts = [];
  if (!isGlobal && !/espa[ñn]a|spain/i.test(raw)) {
    attempts.push(`format=json&limit=1&accept-language=es&bounded=1&viewbox=-0.5500,39.6200,-0.2500,39.3200&q=${encodeURIComponent(stripped || raw)}`);
    attempts.push(`format=json&limit=1&accept-language=es&q=${encodeURIComponent((stripped || raw) + ', València, España')}`);
    attempts.push(`format=json&limit=1&accept-language=es&countrycodes=es&q=${encodeURIComponent(stripped || raw)}`);
  }
  attempts.push(`format=json&limit=1&accept-language=es&q=${encodeURIComponent(raw)}`);
  if (stripped && stripped.toLowerCase() !== raw.toLowerCase()) {
    attempts.push(`format=json&limit=1&accept-language=es&q=${encodeURIComponent(stripped)}`);
  }
  for (const qs of attempts) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?${qs}`);
      if (r.ok) {
        const arr = await r.json();
        if (arr && arr.length) {
          return { lon: parseFloat(arr[0].lon), lat: parseFloat(arr[0].lat), name: arr[0].display_name };
        }
      }
    } catch (e) {}
  }
  // Fallback: Photon geocoder if Nominatim rate-limits or misses a local name
  try {
    const bias = isGlobal ? '' : '&lat=39.4699&lon=-0.3763';
    const r2 = await fetch(`https://photon.komoot.io/api/?limit=1${bias}&q=${encodeURIComponent(stripped || raw)}`);
    if (r2.ok) {
      const data = await r2.json();
      const f = data && data.features && data.features[0];
      if (f && f.geometry && f.geometry.coordinates) {
        const p = f.properties || {};
        return {
          lon: parseFloat(f.geometry.coordinates[0]),
          lat: parseFloat(f.geometry.coordinates[1]),
          name: [p.name, p.city, p.country].filter(Boolean).join(', ') || raw,
        };
      }
    }
  } catch (e) {}
  return null;
}

async function searchPlace() {
  const q = document.getElementById('qInput').value.trim();
  if (!q) return;
  if (/one\s*piece|grand\s*line|wano|alabasta|elbaph|egghead|water\s*7/i.test(q)) { openWorld('grandline'); return; }
  if (/^marte$|^mars$/i.test(q)) { openWorld('mars'); return; }
  if (/^luna$|^moon$/i.test(q)) { openWorld('moon'); return; }
  try {
    const p = await geocode(q);
    if (p) flyToPlace({ name: p.name.split(',')[0], sub: p.name, lon: p.lon, lat: p.lat, zoom: 15.2, pitch: 52 });
  } catch (e) {}
}

initMap();
