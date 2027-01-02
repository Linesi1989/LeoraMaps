/* LeoraMaps Mobile — Live Turn-by-Turn GPS Guidance & Desktop Handoff Engine */
(function () {
  const $ = (id) => document.getElementById(id);

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function maneuverEs(step) {
    const mv = (step && step.maneuver) || {};
    const t = mv.type || "", mod = mv.modifier || "";
    const road = step && step.name ? ` en ${step.name}` : "";
    if (t === "depart") return { ic: "🚩", txt: `Sal${road || " hacia la ruta"}` };
    if (t === "arrive") return { ic: "🏁", txt: "Llegarás a tu destino" };
    if (t === "roundabout" || t === "rotary") {
      const ex = mv.exit ? `la ${mv.exit}.ª salida` : "la salida";
      return { ic: "↻", txt: `En la rotonda, toma ${ex}${road}` };
    }
    if (t === "merge") return { ic: "⤵", txt: `Incorpórate${road}` };
    if (t === "fork") return { ic: "⑂", txt: `Mantente a la ${mod.includes("left") ? "izquierda" : "derecha"}${road}` };
    if (mod === "uturn") return { ic: "↶", txt: `Cambia de sentido${road}` };
    if (mod.includes("sharp left")) return { ic: "⤿", txt: `Gira cerrado a la izquierda${road}` };
    if (mod.includes("sharp right")) return { ic: "⤾", txt: `Gira cerrado a la derecha${road}` };
    if (mod.includes("slight left")) return { ic: "↖", txt: `Desvíate a la izquierda${road}` };
    if (mod.includes("slight right")) return { ic: "↗", txt: `Desvíate a la derecha${road}` };
    if (mod.includes("left")) return { ic: "↰", txt: `Gira a la izquierda${road}` };
    if (mod.includes("right")) return { ic: "↱", txt: `Gira a la derecha${road}` };
    return { ic: "⬆", txt: step && step.name ? `Continúa por ${step.name}` : "Continúa recto" };
  }

  function fmtM(m) {
    if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
    if (m >= 100) return `${Math.round(m / 10) * 10} m`;
    return `${Math.max(5, Math.round(m / 5) * 5)} m`;
  }

  const state = {
    active: false,
    simTimer: null,
    steps: [],
    coords: [],
    destPt: null,
    destLabel: "",
    stepIdx: 0,
    spoken250: -1,
    spoken50: -1,
    totalDistM: 0,
    totalDurS: 0,
    lastRerouteAt: 0,
    hooks: null,
  };

  function bind(hooks) {
    state.hooks = hooks;
    const stopBtn = $("nav-stop");
    if (stopBtn) stopBtn.onclick = stop;
    const simBtn = $("nav-sim-toggle");
    if (simBtn) simBtn.onclick = toggleSim;
  }

  function setActiveRoute(rt, destPt, destLabel) {
    const rawSteps = (rt && rt.legs && rt.legs[0] && rt.legs[0].steps) || [];
    state.steps = rawSteps.map((st) => {
      const m = maneuverEs(st);
      const loc = (st.maneuver && st.maneuver.location) || [destPt.lon, destPt.lat];
      return {
        ic: m.ic,
        txt: m.txt,
        road: st.name || destLabel,
        dist: st.distance || 0,
        dur: st.duration || 0,
        lat: loc[1],
        lon: loc[0],
      };
    });
    state.coords = (rt && rt.geometry && rt.geometry.coordinates) || [];
    state.destPt = destPt;
    state.destLabel = destLabel;
    state.totalDistM = rt.distance || 0;
    state.totalDurS = rt.duration || 0;
    state.stepIdx = 0;
    state.spoken250 = -1;
    state.spoken50 = -1;
  }

  function renderHud(curLat, curLon, speedKmh) {
    const hud = $("nav-hud");
    if (!hud) return;
    if (!state.active || !state.steps.length) {
      hud.classList.add("hidden");
      return;
    }
    hud.classList.remove("hidden");
    const step = state.steps[Math.min(state.stepIdx, state.steps.length - 1)];
    const distToTurn = haversineM(curLat, curLon, step.lat, step.lon);
    let remM = distToTurn;
    let remS = 0;
    for (let i = state.stepIdx + 1; i < state.steps.length; i++) {
      remM += state.steps[i].dist;
      remS += state.steps[i].dur;
    }
    remS += Math.max(15, distToTurn / 10);
    const eta = new Date(Date.now() + remS * 1000).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    $("nav-ic").textContent = step.ic;
    $("nav-dist").textContent = distToTurn < 25 ? "Ahora" : `En ${fmtM(distToTurn)}`;
    $("nav-txt").textContent = step.txt;
    $("nav-eta").textContent = `${Math.max(1, Math.round(remS / 60))} min · ${fmtM(remM)} · Llegada ${eta}`;
    $("nav-speed").textContent = `${Math.max(0, Math.round(speedKmh || 0))} km/h`;
  }

  function start(simMode) {
    if (!state.steps.length || !state.hooks) return;
    stopSim();
    state.active = true;
    state.stepIdx = state.steps.length > 1 ? 1 : 0;
    state.spoken250 = -1;
    state.spoken50 = -1;
    if (state.hooks.native) state.hooks.native.setNavigationMode(true);
    document.body.classList.add("navigating");
    $("sheet").classList.add("compact");
    const first = state.steps[state.stepIdx] || state.steps[0];
    state.hooks.speak(`Iniciando navegación hacia ${state.destLabel}. ${first.txt}.`);
    const p = state.hooks.getPos();
    renderHud(p.lat, p.lon, 0);
    state.hooks.map.flyTo([p.lat, p.lon], 17, { duration: 0.6 });
    if (simMode) startSim();
  }

  function stopSim() {
    if (state.simTimer) {
      clearInterval(state.simTimer);
      state.simTimer = null;
    }
    const simBtn = $("nav-sim-toggle");
    if (simBtn) simBtn.textContent = "Simular";
  }

  function startSim() {
    stopSim();
    if (!state.coords.length) return;
    const simBtn = $("nav-sim-toggle");
    if (simBtn) simBtn.textContent = "Pausar sim";
    let idx = 0;
    const jump = Math.max(1, Math.floor(state.coords.length / 45));
    state.simTimer = setInterval(() => {
      if (!state.active || idx >= state.coords.length) {
        stopSim();
        return;
      }
      const [lon, lat] = state.coords[idx];
      onGpsUpdate(lat, lon, 38, 0);
      if (state.hooks && state.hooks.setSimPos) state.hooks.setSimPos(lat, lon);
      idx += jump;
    }, 900);
  }

  function toggleSim() {
    if (state.simTimer) stopSim();
    else startSim();
  }

  function stop() {
    stopSim();
    state.active = false;
    document.body.classList.remove("navigating");
    const hud = $("nav-hud");
    if (hud) hud.classList.add("hidden");
    $("sheet").classList.remove("compact");
    if (state.hooks && state.hooks.native) {
      state.hooks.native.setNavigationMode(false);
      state.hooks.native.stopSpeak();
    }
  }

  function onGpsUpdate(lat, lon, speedKmh) {
    if (!state.active || !state.steps.length || !state.hooks) return;
    state.hooks.map.panTo([lat, lon], { animate: true, duration: 0.45 });

    const destDist = state.destPt ? haversineM(lat, lon, state.destPt.lat, state.destPt.lon) : 9999;
    if (destDist < 30) {
      state.hooks.speak(`Has llegado a ${state.destLabel}.`);
      stop();
      return;
    }

    const cur = state.steps[Math.min(state.stepIdx, state.steps.length - 1)];
    const dTurn = haversineM(lat, lon, cur.lat, cur.lon);
    if (dTurn < 28 && state.stepIdx < state.steps.length - 1) {
      state.stepIdx++;
      const nxt = state.steps[state.stepIdx];
      state.hooks.speak(`Luego, ${nxt.txt}.`);
    } else if (dTurn <= 55 && state.spoken50 !== state.stepIdx) {
      state.spoken50 = state.stepIdx;
      state.hooks.speak(`Ahora, ${cur.txt}.`);
    } else if (dTurn <= 260 && dTurn > 90 && state.spoken250 !== state.stepIdx) {
      state.spoken250 = state.stepIdx;
      state.hooks.speak(`En ${fmtM(dTurn)}, ${cur.txt}.`);
    }

    // Off-route auto-recalculate (>85m from all polyline points, max every 12s)
    if (!state.simTimer && state.coords.length > 2 && Date.now() - state.lastRerouteAt > 12000) {
      let minD = 99999;
      for (let i = 0; i < state.coords.length; i += 2) {
        const d = haversineM(lat, lon, state.coords[i][1], state.coords[i][0]);
        if (d < minD) minD = d;
      }
      if (minD > 85 && state.destPt) {
        state.lastRerouteAt = Date.now();
        state.hooks.speak("Recalculando ruta.");
        state.hooks.recalcFrom({ lat, lon }, state.destPt, state.destLabel);
      }
    }
    renderHud(lat, lon, speedKmh);
  }

  window.LeoraLiveNav = { bind, setActiveRoute, start, stop, onGpsUpdate, maneuverEs, isActive: () => state.active };
})();
