/* OSIRIS Live Telemetry Layers, OSRM Routing & Geo-Sleuth Photo Overlay for LeoraMaps */

function removeLayerSafe(lid, sid) {
  if (!map) return;
  if (map.getLayer(lid)) map.removeLayer(lid);
  if (sid && map.getSource(sid)) map.removeSource(sid);
}

function _bindOsirisPopup(layerId, htmlFn) {
  if (!map) return;
  try {
    map.on('mouseenter', layerId, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', layerId, () => { map.getCanvas().style.cursor = ''; });
    map.on('click', layerId, (ev) => {
      const f = ev.features && ev.features[0];
      if (!f) return;
      new maplibregl.Popup({ offset: 14 }).setLngLat(ev.lngLat).setHTML(htmlFn(f.properties || {})).addTo(map);
    });
  } catch (e) {}
}

function toggleLayer(name) {
  activeLayers[name] = !activeLayers[name];
  const ids = { flights: 'lyrFlights', quakes: 'lyrQuakes', radar: 'lyrRadar', events: 'lyrEvents' };
  document.getElementById(ids[name]).classList.toggle('active', activeLayers[name]);
  if (activeLayers[name]) {
    if (map) {
      const z = map.getZoom();
      if (name === 'flights' && z > 9.4) map.flyTo({ center: map.getCenter(), zoom: 8.5, pitch: 28, duration: 900 });
      else if (name === 'radar' && z > 7.4) map.flyTo({ center: map.getCenter(), zoom: 5.8, pitch: 15, duration: 900 });
      else if ((name === 'quakes' || name === 'events') && z > 4.6) map.flyTo({ center: [-10, 26], zoom: 2.3, pitch: 12, bearing: 0, duration: 1000 });
    }
    refreshLayer(name);
    if (name === 'flights' && !flightTimer) flightTimer = setInterval(() => { if (activeLayers.flights) refreshLayer('flights'); }, 22000);
  } else {
    if (name === 'flights') { removeLayerSafe('osiris-flights-lbl', null); removeLayerSafe('osiris-flights', 'osiris-flights-src'); document.getElementById('cntFlights').textContent = '—'; }
    if (name === 'quakes') { removeLayerSafe('osiris-quakes', 'osiris-quakes-src'); document.getElementById('cntQuakes').textContent = '—'; }
    if (name === 'radar') { removeLayerSafe('osiris-radar', 'osiris-radar-src'); document.getElementById('cntRadar').textContent = 'OFF'; }
    if (name === 'events') { removeLayerSafe('osiris-events', 'osiris-events-src'); document.getElementById('cntEvents').textContent = '—'; }
    setOsirisStatus('Capa desactivada.');
  }
}

function refreshLayer(name) {
  if (!map) return;
  const msgs = {
    flights: 'Consultando tráfico aéreo ADS-B en vivo…',
    quakes: 'Consultando red sísmica USGS (últimas 24h)…',
    radar: 'Cargando radar de precipitación RainViewer…',
    events: 'Consultando alertas globales NASA EONET…'
  };
  setOsirisStatus(msgs[name] || 'Actualizando capa OSIRIS…');
  const c = map.getCenter();
  try { window.webkit.messageHandlers.osiris.postMessage(JSON.stringify({ layer: name, lat: c.lat, lon: c.lng })); }
  catch (e) { setOsirisStatus('Puente OSIRIS no disponible en este visor.'); }
}

function applyOsirisLayerData(d) {
  if (!map || !d || !activeLayers[d.layer]) return;
  if (!d.ok) { setOsirisStatus('Error OSIRIS (' + d.layer + '): ' + (d.error || 'sin conexión')); return; }
  const name = d.layer;
  try {
    if (name === 'flights') {
      removeLayerSafe('osiris-flights-lbl', null); removeLayerSafe('osiris-flights', 'osiris-flights-src');
      map.addSource('osiris-flights-src', { type: 'geojson', data: d.geojson });
      map.addLayer({ id: 'osiris-flights', type: 'circle', source: 'osiris-flights-src', paint: { 'circle-radius': 6.5, 'circle-color': '#38BDF8', 'circle-stroke-width': 2, 'circle-stroke-color': '#FFFFFF' } });
      _bindOsirisPopup('osiris-flights', p => `<b>✈ ${p.callsign || 'VUELO'}</b><br/>Altitud: ${p.alt || 0} m · Velocidad: ${p.spd || 0} km/h${p.aircraft ? `<br/>Aeronave: ${p.aircraft}` : ''}`);
      document.getElementById('cntFlights').textContent = String(d.count || 0);
      setOsirisStatus(`✓ ${d.count || 0} vuelos activos en tiempo real (${d.source || 'ADS-B'}).`);
    } else if (name === 'quakes') {
      removeLayerSafe('osiris-quakes', 'osiris-quakes-src');
      map.addSource('osiris-quakes-src', { type: 'geojson', data: d.geojson });
      map.addLayer({ id: 'osiris-quakes', type: 'circle', source: 'osiris-quakes-src', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'mag'], 2.5, 6, 6.5, 20], 'circle-color': '#FF9F0A', 'circle-opacity': 0.78, 'circle-stroke-width': 2, 'circle-stroke-color': '#FF453A' } });
      _bindOsirisPopup('osiris-quakes', p => `<b>🌋 Sismo M${Number(p.mag || 0).toFixed(1)}</b><br/>${p.place || ''}${p.time_str ? `<br/>🕒 ${p.time_str}` : ''}<br/>Profundidad: ${p.depth || 0} km`);
      document.getElementById('cntQuakes').textContent = String(d.count || 0);
      setOsirisStatus(`✓ ${d.count || 0} sismos M2.5+ (USGS 24h).`);
    } else if (name === 'radar') {
      removeLayerSafe('osiris-radar', 'osiris-radar-src');
      map.addSource('osiris-radar-src', { type: 'raster', tiles: [d.tile_url], tileSize: 256 });
      map.addLayer({ id: 'osiris-radar', type: 'raster', source: 'osiris-radar-src', paint: { 'raster-opacity': 0.68 } });
      document.getElementById('cntRadar').textContent = 'LIVE';
      setOsirisStatus('✓ Radar meteorológico RainViewer activo.');
    } else if (name === 'events') {
      removeLayerSafe('osiris-events', 'osiris-events-src');
      map.addSource('osiris-events-src', { type: 'geojson', data: d.geojson });
      map.addLayer({ id: 'osiris-events', type: 'circle', source: 'osiris-events-src', paint: { 'circle-radius': 8, 'circle-color': '#FF453A', 'circle-opacity': 0.88, 'circle-stroke-width': 2, 'circle-stroke-color': '#FFFFFF' } });
      _bindOsirisPopup('osiris-events', p => `<b>🛰 ${p.title || 'Evento NASA'}</b><br/>Categoría: ${p.category || ''}${p.date ? ` · ${p.date}` : ''}`);
      document.getElementById('cntEvents').textContent = String(d.count || 0);
      setOsirisStatus(`✓ ${d.count || 0} eventos naturales activos (NASA EONET).`);
    }
  } catch (e) { setOsirisStatus('Error dibujando capa OSIRIS: ' + e); }
}

/* Route planning & OSRM multi-profile rendering live in maps_routing.js */

function pickGeoSleuthPhoto() {
  switchTab('osiris');
  const box = document.getElementById('geoSleuthStatus');
  if (box) box.textContent = 'Selecciona una fotografía para analizar con Geo-Sleuth…';
  try { window.webkit.messageHandlers.geosleuth.postMessage('pick'); }
  catch (e) { if (box) box.textContent = 'Puente nativo Geo-Sleuth no disponible en este visor.'; }
}

function applyGeoSleuthResult(res) {
  switchTab('osiris');
  const box = document.getElementById('geoSleuthStatus');
  if (!res) return;
  if (res.loading) { if (box) box.textContent = res.message || 'Analizando EXIF, OCR y OpenStreetMap…'; return; }
  const confMap = { high: 'ALTA', medium: 'MEDIA', low: 'BAJA', none: 'SIN COINCIDENCIA' };
  const conf = confMap[res.confidence] || String(res.confidence || '').toUpperCase();
  const evHtml = (res.evidence || []).slice(0, 5).map(e => `<div style="margin-top:3px">• ${e.replace(/</g, '&lt;')}</div>`).join('');
  if (res.found && res.lat != null && res.lon != null) {
    if (box) {
      box.innerHTML = `<div style="color:var(--green);font-weight:700">✓ Ubicación estimada · Confianza ${conf}</div>`
        + `<div style="color:var(--text);margin-top:3px;font-weight:600">${String(res.label || '').replace(/</g, '&lt;')}</div>`
        + `<div style="margin-top:2px">Lat ${res.lat.toFixed(5)} · Lon ${res.lon.toFixed(5)}${res.error_radius_m ? ` · ±${res.error_radius_m} m` : ''}</div>` + evHtml;
    }
    if (map) {
      removeLayerSafe('geosleuth-ring', 'geosleuth-src');
      map.addSource('geosleuth-src', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Point', coordinates: [res.lon, res.lat] }, properties: {} } });
      map.addLayer({ id: 'geosleuth-ring', type: 'circle', source: 'geosleuth-src', paint: { 'circle-radius': res.confidence === 'high' ? 16 : 28, 'circle-color': '#38BDF8', 'circle-opacity': 0.28, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#38BDF8' } });
      map.flyTo({ center: [res.lon, res.lat], zoom: res.zoom || 15.5, pitch: is3D ? 54 : 0, bearing: res.heading_deg != null ? res.heading_deg : 0, duration: 1400 });
      if (activeMarker) { try { activeMarker.remove(); } catch (e) {} }
      try {
        activeMarker = new maplibregl.Marker({ color: '#38BDF8' }).setLngLat([res.lon, res.lat])
          .setPopup(new maplibregl.Popup({ offset: 22 }).setHTML(`<b>📸 Geo-Sleuth (${conf})</b><br/>${String(res.label || '').replace(/</g, '&lt;')}`))
          .addTo(map).togglePopup();
      } catch (e) {}
    }
  } else if (box) {
    box.innerHTML = `<div style="color:var(--orange);font-weight:700">Sin coordenadas confirmadas</div>` + evHtml;
  }
}
