(function () {
  const native = window.LeoraMapsNative || null;
  const $ = (id) => document.getElementById(id);

  const METRO_STATIONS = [
    { name: "Xàtiva", lat: 39.4671, lon: -0.3769, lines: ["L3", "L5", "L9"] },
    { name: "Colón", lat: 39.4702, lon: -0.3709, lines: ["L3", "L5", "L7", "L9"] },
    { name: "Àngel Guimerà", lat: 39.4699, lon: -0.3853, lines: ["L1", "L2", "L3", "L5", "L9"] },
    { name: "Pl. Espanya", lat: 39.4660, lon: -0.3812, lines: ["L1", "L2"] },
    { name: "Alameda", lat: 39.4737, lon: -0.3666, lines: ["L3", "L5", "L7", "L9"] },
    { name: "Benimaclet", lat: 39.4847, lon: -0.3596, lines: ["L3", "L4", "L6", "L9"] },
    { name: "Marítim", lat: 39.4646, lon: -0.3360, lines: ["L5", "L6", "L7", "L8"] },
    { name: "Ciutat Arts i Ciències", lat: 39.4549, lon: -0.3547, lines: ["L10"] },
    { name: "Aeroport de València", lat: 39.4918, lon: -0.4748, lines: ["L3", "L5"] },
    { name: "Jesús", lat: 39.4596, lon: -0.3834, lines: ["L1", "L2", "L7"] },
  ];

  // 100% Free, zero-API-key tile styles (Esri ArcGIS Public Services + OSM)
  const STYLES = [
    {
      name: "Explorar",
      base: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      ref: null,
      attr: "Esri · OpenStreetMap",
    },
    {
      name: "Nocturno",
      base: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      ref: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
      attr: "Esri Dark · OSM",
    },
    {
      name: "Satélite",
      base: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ref: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      attr: "Esri Imagery",
    },
    {
      name: "Estándar OSM",
      base: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      ref: null,
      attr: "OpenStreetMap",
    },
  ];

  let myPos = { lat: 39.4699, lon: -0.3763, real: false };
  let mode = "driving";
  let voiceOn = true;
  let styleIdx = 0;
  let baseLayer = null;
  let refLayer = null;
  let routeLine = null;
  let destMarker = null;
  let meMarker = null;

  const map = L.map("map", { zoomControl: false, attributionControl: true }).setView([myPos.lat, myPos.lon], 14);

  function applyStyle(idx) {
    styleIdx = idx % STYLES.length;
    const cfg = STYLES[styleIdx];
    if (baseLayer) map.removeLayer(baseLayer);
    if (refLayer) { map.removeLayer(refLayer); refLayer = null; }
    let errCount = 0;
    baseLayer = L.tileLayer(cfg.base, { maxZoom: 19, maxNativeZoom: 17, attribution: cfg.attr }).addTo(map);
    baseLayer.on("tileerror", () => {
      errCount++;
      if (errCount >= 4 && styleIdx !== 3) applyStyle(3);
    });
    if (cfg.ref) {
      refLayer = L.tileLayer(cfg.ref, { maxZoom: 19, maxNativeZoom: 16 }).addTo(map);
    }
    const badge = $("layer-badge");
    if (badge) badge.textContent = cfg.name;
  }
  applyStyle(0);

  function speak(txt) {
    if (!voiceOn || !txt) return;
    if (native) native.speak(txt);
  }

  function updateMeMarker() {
    const icon = L.divIcon({ className: "", html: '<div class="user-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
    if (meMarker) meMarker.setLatLng([myPos.lat, myPos.lon]);
    else meMarker = L.marker([myPos.lat, myPos.lon], { icon, zIndexOffset: 600 }).addTo(map);
  }

  window.__onGpsFix = (lat, lon, speedKmh, bearing) => {
    const first = !myPos.real;
    myPos = { lat, lon, real: true, speed: speedKmh || 0, bearing: bearing || 0 };
    updateMeMarker();
    if (first) map.setView([lat, lon], 15);
    if (window.LeoraLiveNav && window.LeoraLiveNav.isActive()) {
      window.LeoraLiveNav.onGpsUpdate(lat, lon, speedKmh || 0);
    }
  };

  window.__onPcSyncStatus = (pcIp) => {
    const chip = $("chip-pc-sync");
    if (chip && pcIp) chip.textContent = `PC ${pcIp}`;
  };

  window.__onDesktopRoute = async (routeObj) => {
    if (!routeObj || !routeObj.destination) return;
    const dest = routeObj.destination;
    const orig = (routeObj.origin && routeObj.origin.lat) ? routeObj.origin : myPos;
    if (routeObj.mode) {
      mode = routeObj.mode;
      document.querySelectorAll(".mbtn").forEach((x) => x.classList.toggle("on", x.dataset.m === mode));
    }
    const label = dest.label || "Destino desde LeoraOS";
    $("dest-in").value = label;
    $("q").value = label;
    await computeRoute(myPos.real ? myPos : orig, { lat: dest.lat, lon: dest.lon }, label);
    const banner = $("pc-handoff");
    if (banner) {
      $("pc-handoff-txt").textContent = `📱 Ruta desde LeoraOS: ${label}`;
      banner.classList.remove("hidden");
      $("pc-handoff-go").onclick = () => {
        banner.classList.add("hidden");
        if (window.LeoraLiveNav) window.LeoraLiveNav.start(false);
      };
    }
    speak(`Ruta recibida desde LeoraOS hacia ${label}. Pulsa iniciar para la guía en vivo.`);
  };

  if (native) {
    try {
      const g = JSON.parse(native.getGps() || "{}");
      if (g.ok) window.__onGpsFix(g.lat, g.lon);
    } catch (_) {}
  }

  async function geocode(q) {
    const clean = (q || "").trim();
    if (!clean) return [];
    try {
      const r = await fetch(`https://photon.komoot.io/api/?limit=5&lat=${myPos.lat}&lon=${myPos.lon}&q=${encodeURIComponent(clean)}`);
      const d = await r.json();
      const feats = d.features || [];
      if (feats.length) {
        return feats.map((f) => ({
          name: [f.properties.name, f.properties.street, f.properties.city, f.properties.country].filter(Boolean).join(", "),
          lat: f.geometry.coordinates[1],
          lon: f.geometry.coordinates[0],
        }));
      }
    } catch (_) {}
    try {
      const r2 = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=es&q=${encodeURIComponent(clean)}`);
      const d2 = await r2.json();
      if (Array.isArray(d2)) {
        return d2.map((x) => ({ name: x.display_name, lat: Number(x.lat), lon: Number(x.lon) }));
      }
    } catch (_) {}
    return [];
  }

  function haversineKm(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  function nearestMetro(pt) {
    let best = null, dist = 999;
    METRO_STATIONS.forEach((st) => {
      const d = haversineKm(pt, st);
      if (d < dist) { dist = d; best = st; }
    });
    return { station: best, km: dist };
  }

  async function computeRoute(origPt, destPt, destLabel) {
    $("sheet").classList.remove("compact");
    $("r-out").innerHTML = `<div class="r-head"><span class="r-big">Calculando ruta…</span><span class="badge">${STYLES[styleIdx].name}</span></div>`;
    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
    if (destMarker) { map.removeLayer(destMarker); destMarker = null; }

    const pinIcon = L.divIcon({ className: "", html: '<div class="dest-pin"></div>', iconSize: [28, 28], iconAnchor: [14, 28] });
    destMarker = L.marker([destPt.lat, destPt.lon], { icon: pinIcon }).addTo(map).bindPopup(destLabel).openPopup();

    const profile = mode === "walking" ? "foot" : (mode === "cycling" ? "bike" : "driving");
    try {
      const url = `https://router.project-osrm.org/route/v1/${profile}/${origPt.lon},${origPt.lat};${destPt.lon},${destPt.lat}?overview=full&geometries=geojson&steps=true`;
      const data = await (await fetch(url)).json();
      const rt = data.routes && data.routes[0];
      if (!rt) throw new Error("Sin ruta");
      const coords = rt.geometry.coordinates.map((c) => [c[1], c[0]]);
      const col = mode === "transit" ? "#30d158" : (mode === "walking" ? "#ff9f0a" : "#0a84ff");
      routeLine = L.polyline(coords, { color: col, weight: 6, opacity: 0.94, lineCap: "round" }).addTo(map);
      map.fitBounds(routeLine.getBounds(), { padding: [70, 95] });

      const km = (rt.distance / 1000).toFixed(1);
      let mins = Math.max(1, Math.round(rt.duration / 60));
      let extraHtml = "";
      let spoken = `Ruta hacia ${destLabel}. Distancia ${km} kilómetros, tiempo estimado ${mins} minutos.`;

      if (mode === "transit") {
        const m1 = nearestMetro(origPt), m2 = nearestMetro(destPt);
        if (m1.km < 6 && m2.km < 6 && m1.station && m2.station) {
          const shared = m1.station.lines.filter((l) => m2.station.lines.includes(l));
          mins = Math.max(6, Math.round(Number(km) * 3.2 + 7));
          const lineTxt = shared.length ? `Línea directa ${shared.join("/")}` : `${m1.station.lines[0]} con transbordo a ${m2.station.lines[0]}`;
          extraHtml = `<div class="step"><b>Metro:</b> Sube en <b>${m1.station.name}</b> (${lineTxt}) hasta <b>${m2.station.name}</b>.</div>`;
          spoken = `En transporte público hacia ${destLabel}, toma el metro desde ${m1.station.name} hasta ${m2.station.name}. Tiempo aproximado ${mins} minutos.`;
        } else {
          mins = Math.max(10, Math.round(Number(km) * 1.45 + 10));
          extraHtml = `<div class="step"><b>Transporte público:</b> trayecto estimado ${km} km (${mins} min).</div>`;
        }
      }

      if (window.LeoraLiveNav) {
        window.LeoraLiveNav.setActiveRoute(rt, destPt, destLabel);
      }
      const steps = ((rt.legs && rt.legs[0] && rt.legs[0].steps) || []).slice(0, 8);
      const stepsHtml = steps.map((st, i) => {
        const mv = window.LeoraLiveNav ? window.LeoraLiveNav.maneuverEs(st) : { ic: "⬆", txt: st.name || "Continúa recto" };
        return `<div class="step">${mv.ic} ${i + 1}. ${mv.txt} · ${Math.round(st.distance)} m</div>`;
      }).join("");
      const navBtns = `<div class="nav-start-row"><button id="btn-start-live-nav" class="nav-go-btn" type="button">▶ Iniciar guía en vivo</button><button id="btn-start-sim-nav" class="nav-sim-btn" type="button">Simular</button></div>`;
      $("r-out").innerHTML = `<div class="r-head"><span class="r-big">${mins} min · ${km} km</span><span class="badge">${destLabel}</span></div>${navBtns}${extraHtml}${stepsHtml}`;
      const bNav = $("btn-start-live-nav");
      if (bNav) bNav.onclick = () => window.LeoraLiveNav && window.LeoraLiveNav.start(false);
      const bSim = $("btn-start-sim-nav");
      if (bSim) bSim.onclick = () => window.LeoraLiveNav && window.LeoraLiveNav.start(true);
      speak(spoken);
    } catch (_) {
      const straight = haversineKm(origPt, destPt).toFixed(1);
      routeLine = L.polyline([[origPt.lat, origPt.lon], [destPt.lat, destPt.lon]], { color: "#ff9f0a", weight: 4, dashArray: "8 8" }).addTo(map);
      map.fitBounds(routeLine.getBounds(), { padding: [70, 95] });
      $("r-out").innerHTML = `<div class="r-head"><span class="r-big">~${straight} km</span><span class="badge">Línea directa</span></div><div class="r-sub">Destino marcado: ${destLabel}.</div>`;
    }
  }

  async function searchAndGo(query) {
    const clean = (query || "").trim();
    if (!clean) return;
    const res = await geocode(clean);
    if (!res.length) {
      $("r-out").innerHTML = `<div class="r-head"><span class="r-big">Sin resultados</span></div><div class="r-sub">No se encontraron coincidencias para «${clean}».</div>`;
      return;
    }
    const p = res[0];
    const shortName = p.name.split(",")[0];
    $("dest-in").value = shortName;
    computeRoute(myPos, p, shortName);
  }

  let typeTimer = null;
  $("q").oninput = () => {
    const val = $("q").value.trim();
    $("btn-clear").classList.toggle("hidden", !val);
    clearTimeout(typeTimer);
    if (val.length < 3) { $("suggest").classList.add("hidden"); return; }
    typeTimer = setTimeout(async () => {
      const list = await geocode(val);
      const box = $("suggest");
      if (!list.length) { box.classList.add("hidden"); return; }
      box.innerHTML = "";
      list.forEach((it) => {
        const d = document.createElement("div");
        d.className = "sg-it";
        const parts = it.name.split(",");
        d.innerHTML = `${parts[0]}<small>${parts.slice(1, 3).join(",")}</small>`;
        d.onclick = () => {
          box.classList.add("hidden");
          $("q").value = parts[0];
          $("dest-in").value = parts[0];
          computeRoute(myPos, it, parts[0]);
        };
        box.appendChild(d);
      });
      box.classList.remove("hidden");
    }, 340);
  };

  $("q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { $("suggest").classList.add("hidden"); searchAndGo($("q").value); }
  });
  $("btn-clear").onclick = () => {
    $("q").value = "";
    $("btn-clear").classList.add("hidden");
    $("suggest").classList.add("hidden");
  };
  $("btn-go").onclick = () => { $("suggest").classList.add("hidden"); searchAndGo($("q").value); };
  $("btn-route-toggle").onclick = () => {
    $("sheet").classList.remove("compact");
    $("route-inputs").classList.toggle("hidden");
  };
  $("sheet-toggle").onclick = () => $("sheet").classList.toggle("compact");

  $("btn-calc").onclick = async () => {
    const oq = $("orig-in").value.trim();
    const dq = $("dest-in").value.trim() || $("q").value.trim();
    if (!dq) return;
    const orig = oq ? ((await geocode(oq))[0] || myPos) : myPos;
    const dest = (await geocode(dq))[0];
    if (dest) computeRoute(orig, dest, dq);
  };

  document.querySelectorAll(".mbtn").forEach((b) => {
    b.onclick = () => {
      mode = b.dataset.m;
      document.querySelectorAll(".mbtn").forEach((x) => x.classList.toggle("on", x === b));
      if ($("dest-in").value.trim()) $("btn-calc").click();
    };
  });

  document.querySelectorAll(".chip[data-q]").forEach((c) => {
    c.onclick = () => { $("q").value = c.dataset.q; $("btn-clear").classList.remove("hidden"); searchAndGo(c.dataset.q); };
  });

  $("chip-save-fav").onclick = () => {
    const c = map.getCenter();
    const favs = JSON.parse(localStorage.getItem("lm_favs") || "[]");
    favs.unshift({ lat: c.lat, lon: c.lng, at: new Date().toLocaleTimeString() });
    localStorage.setItem("lm_favs", JSON.stringify(favs.slice(0, 20)));
    $("r-out").innerHTML = `<div class="r-head"><span class="r-big">Ubicación guardada</span><span class="badge">${favs.length} favoritos</span></div><div class="r-sub">${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}</div>`;
  };

  $("btn-layer").onclick = () => applyStyle(styleIdx + 1);
  $("btn-gps").onclick = () => {
    if (native) native.requestGps();
    map.flyTo([myPos.lat, myPos.lon], 16, { duration: 0.65 });
    updateMeMarker();
  };

  $("btn-voice").onclick = () => {
    voiceOn = !voiceOn;
    $("btn-voice").classList.toggle("on", voiceOn);
    $("ic-voice-on").classList.toggle("hidden", !voiceOn);
    $("ic-voice-off").classList.toggle("hidden", voiceOn);
    if (!voiceOn && native) native.stopSpeak();
  };

  const chipPc = $("chip-pc-sync");
  if (chipPc) {
    chipPc.onclick = () => {
      if (native) native.syncDesktopNow();
      const ip = native ? native.getPcIp() : "";
      $("r-out").innerHTML = `<div class="r-head"><span class="r-big">Sincronización LeoraOS</span><span class="badge">${ip || "Buscando…"}</span></div><div class="r-sub">Envía cualquier ruta desde LeoraMaps en tu PC («📱 Al móvil») y aparecerá aquí al instante.</div>`;
    };
  }

  if (window.LeoraLiveNav) {
    window.LeoraLiveNav.bind({
      map,
      native,
      speak,
      getPos: () => myPos,
      setSimPos: (lat, lon) => { myPos.lat = lat; myPos.lon = lon; updateMeMarker(); },
      recalcFrom: (o, d, lbl) => computeRoute(o, d, lbl),
    });
  }

  updateMeMarker();
})();
