"""Native LeoraMaps services: Spanish TTS guidance, persistent favorites & València transit planner."""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import subprocess
import threading

from .valencia_transit_data import (
    EMT_CORRIDORS,
    METRO_LINES,
    METRO_STATIONS,
    build_valencia_network_geojson,
    haversine_m,
    is_valencia_area,
)

FAVS_PATH = Path(os.environ.get("XDG_CONFIG_HOME", str(Path.home() / ".config"))) / "leoos/leomaps_favorites.json"

_TTS_LOCK = threading.Lock()
_TTS_PROC: subprocess.Popen | None = None
_TTS_CANCEL_EV = threading.Event()


def stop_voice() -> None:
    """Stop any currently playing Spanish navigation utterance."""
    global _TTS_PROC
    _TTS_CANCEL_EV.set()
    with _TTS_LOCK:
        if _TTS_PROC is not None and _TTS_PROC.poll() is None:
            try:
                _TTS_PROC.terminate()
            except Exception:
                pass
        _TTS_PROC = None
    spd = shutil.which("spd-say")
    if spd:
        try:
            subprocess.run([spd, "-C"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=1.0, check=False)
        except Exception:
            pass


def _try_aitana_neural_tts(clean: str) -> bool:
    """Use Aitana's local neural Spanish TTS (Piper/Kokoro) asynchronously when available."""
    import sys
    for src_dir in ("/opt/leoos/jarvis/src", str(Path.home() / "Aitana/src")):
        if Path(src_dir).is_dir() and src_dir not in sys.path:
            sys.path.insert(0, src_dir)
    try:
        import voice as aitana_voice
        import voice_profiles as vp
    except Exception:
        return False

    cancel_ev = threading.Event()
    global _TTS_CANCEL_EV
    _TTS_CANCEL_EV = cancel_ev
    try:
        persona = vp.load_persona()
        spec = vp.resolve_voice_spec(persona.get("voice_id") or vp.default_voice_id())
        spec["speed"] = float(persona.get("voice_speed", 1.15) or 1.15)
    except Exception:
        spec = None

    def _run():
        try:
            aitana_voice.speak(clean, cancel=cancel_ev.is_set, voice_override=spec)
        except Exception:
            pass

    threading.Thread(target=_run, daemon=True).start()
    return True


def speak_spanish(text: str) -> dict:
    """Speak a Spanish navigation instruction asynchronously via Aitana Neural TTS or native Linux TTS."""
    global _TTS_PROC
    clean = " ".join(str(text or "").strip().split())
    if not clean:
        return {"ok": True, "engine": "none"}

    stop_voice()
    if os.environ.get("LEOMAPS_FORCE_BASIC_TTS") != "1" and _try_aitana_neural_tts(clean):
        return {"ok": True, "engine": "aitana-neural", "text": clean}

    cmd = None
    engine = "none"
    if shutil.which("spd-say"):
        cmd = ["spd-say", "-l", "es", "-r", "8", "-t", "female1", clean]
        engine = "spd-say"
    elif shutil.which("espeak-ng"):
        cmd = ["espeak-ng", "-v", "es", "-s", "162", clean]
        engine = "espeak-ng"
    elif shutil.which("espeak"):
        cmd = ["espeak", "-v", "es", "-s", "162", clean]
        engine = "espeak"

    if not cmd:
        return {"ok": False, "engine": "unavailable", "text": clean}

    try:
        with _TTS_LOCK:
            _TTS_PROC = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"ok": True, "engine": engine, "text": clean}
    except Exception as exc:
        return {"ok": False, "engine": engine, "error": str(exc)}


def load_favorites() -> list[dict]:
    """Load saved LeoraMaps favorites from persistent XDG JSON config."""
    try:
        if FAVS_PATH.is_file():
            data = json.loads(FAVS_PATH.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return data
    except Exception:
        pass
    return []


def save_favorites(items: list[dict]) -> list[dict]:
    """Persist LeoraMaps favorites cleanly to disk."""
    clean: list[dict] = []
    seen: set[str] = set()
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        name = str(it.get("name") or "").strip()
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        try:
            lon = float(it.get("lon"))
            lat = float(it.get("lat"))
        except (TypeError, ValueError):
            continue
        clean.append({
            "name": name,
            "sub": str(it.get("sub") or f"{lat:.4f}, {lon:.4f}"),
            "category": str(it.get("category") or "star"),
            "lon": lon,
            "lat": lat,
            "zoom": float(it.get("zoom") or 15.8),
            "pitch": float(it.get("pitch") or 52),
            "bearing": float(it.get("bearing") or 0),
        })
    try:
        FAVS_PATH.parent.mkdir(parents=True, exist_ok=True)
        FAVS_PATH.write_text(json.dumps(clean[:60], ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass
    return clean


def _nearest_stations(lat: float, lon: float, limit: int = 3) -> list[tuple[float, dict]]:
    scored = [(haversine_m(lat, lon, s["lat"], s["lon"]), s) for s in METRO_STATIONS]
    scored.sort(key=lambda x: x[0])
    return scored[:limit]


def _metro_ride_min(a: dict, b: dict) -> int:
    dist_km = haversine_m(a["lat"], a["lon"], b["lat"], b["lon"]) / 1000.0
    return max(3, int(round(dist_km / 0.42 + 2.5)))


def _walk_min(dist_m: float) -> int:
    return max(1, int(round(dist_m / 75.0)))


def plan_valencia_transit(from_lat: float, from_lon: float, to_lat: float, to_lon: float) -> dict:
    """Compute Metrovalencia & EMT València itineraries between two coordinates."""
    if not (is_valencia_area(from_lat, from_lon) and is_valencia_area(to_lat, to_lon)):
        return {"ok": True, "in_valencia": False, "options": []}

    options: list[dict] = []
    near_a = _nearest_stations(from_lat, from_lon, limit=3)
    near_b = _nearest_stations(to_lat, to_lon, limit=3)

    # 1. Direct Metrovalencia line options
    seen_sig: set[str] = set()
    for da, sa in near_a:
        for db, sb in near_b:
            if sa["id"] == sb["id"]:
                continue
            shared = [ln for ln in sa["lines"] if ln in sb["lines"]]
            if not shared:
                continue
            line_code = shared[0]
            sig = f"metro:{line_code}:{sa['id']}:{sb['id']}"
            if sig in seen_sig:
                continue
            seen_sig.add(sig)
            meta = METRO_LINES[line_code]
            walk_a = _walk_min(da)
            walk_b = _walk_min(db)
            wait = max(3, meta["freq_min"] // 2)
            ride = _metro_ride_min(sa, sb)
            total = walk_a + wait + ride + walk_b
            options.append({
                "operator": "Metrovalencia",
                "total_min": total,
                "walk_m": int(round(da + db)),
                "badges": [{"code": line_code, "color": meta["color"]}],
                "summary": f"{sa['name']} → {sb['name']} (directo)",
                "steps": [
                    f"🚶 Camina {int(round(da))} m ({walk_a} min) hasta estación {sa['name']}.",
                    f"🚇 Toma Metrovalencia {line_code} ({meta['corridor']}) · espera ~{wait} min, trayecto ~{ride} min.",
                    f"🏁 Baja en {sb['name']} y camina {int(round(db))} m ({walk_b} min) al destino.",
                ],
                "coords": [[from_lon, from_lat], [sa["lon"], sa["lat"]], [sb["lon"], sb["lat"]], [to_lon, to_lat]],
            })

    # 2. One-transfer Metrovalencia via central hubs (Colón, Xàtiva, Àngel Guimerà, Alameda, Bailén, Marítim, Benimaclet)
    if not options and near_a and near_b:
        da, sa = near_a[0]
        db, sb = near_b[0]
        hubs = [s for s in METRO_STATIONS if len(s["lines"]) >= 2]
        best_transfer = None
        for hub in hubs:
            if hub["id"] in (sa["id"], sb["id"]):
                continue
            l1 = [ln for ln in sa["lines"] if ln in hub["lines"]]
            l2 = [ln for ln in hub["lines"] if ln in sb["lines"]]
            if not (l1 and l2):
                continue
            m1, m2 = METRO_LINES[l1[0]], METRO_LINES[l2[0]]
            total = _walk_min(da) + 4 + _metro_ride_min(sa, hub) + 5 + _metro_ride_min(hub, sb) + _walk_min(db)
            cand = {
                "operator": "Metrovalencia",
                "total_min": total,
                "walk_m": int(round(da + db)),
                "badges": [{"code": l1[0], "color": m1["color"]}, {"code": l2[0], "color": m2["color"]}],
                "summary": f"{sa['name']} → transbordo en {hub['name']} → {sb['name']}",
                "steps": [
                    f"🚶 Camina {int(round(da))} m hasta {sa['name']}.",
                    f"🚇 Toma {l1[0]} hasta {hub['name']} (~{_metro_ride_min(sa, hub)} min).",
                    f"🔄 Transbordo en {hub['name']} a {l2[0]} hasta {sb['name']} (~{_metro_ride_min(hub, sb)} min).",
                    f"🏁 Camina {int(round(db))} m desde {sb['name']} al destino.",
                ],
                "coords": [[from_lon, from_lat], [sa["lon"], sa["lat"]], [hub["lon"], hub["lat"]], [sb["lon"], sb["lat"]], [to_lon, to_lat]],
            }
            if best_transfer is None or total < best_transfer["total_min"]:
                best_transfer = cand
        if best_transfer:
            options.append(best_transfer)

    # 3. Direct EMT València bus lines
    for bus in EMT_CORRIDORS:
        s_a = min(bus["stops"], key=lambda st: haversine_m(from_lat, from_lon, st[0], st[1]))
        s_b = min(bus["stops"], key=lambda st: haversine_m(to_lat, to_lon, st[0], st[1]))
        if s_a[2] == s_b[2]:
            continue
        da = haversine_m(from_lat, from_lon, s_a[0], s_a[1])
        db = haversine_m(to_lat, to_lon, s_b[0], s_b[1])
        if da <= 1100 and db <= 1100:
            ride = max(4, int(round(haversine_m(s_a[0], s_a[1], s_b[0], s_b[1]) / 260.0 + 3)))
            wait = max(3, bus["freq_min"] // 2)
            total = _walk_min(da) + wait + ride + _walk_min(db)
            options.append({
                "operator": "EMT València",
                "total_min": total,
                "walk_m": int(round(da + db)),
                "badges": [{"code": bus["code"], "color": bus["color"]}],
                "summary": f"{s_a[2]} → {s_b[2]} ({bus['name']})",
                "steps": [
                    f"🚶 Camina {int(round(da))} m a parada EMT {s_a[2]}.",
                    f"🚌 Sube a {bus['code']} ({bus['name']}) · frecuencia cada {bus['freq_min']} min, trayecto ~{ride} min.",
                    f"🏁 Baja en {s_b[2]} y camina {int(round(db))} m al destino.",
                ],
                "coords": [[from_lon, from_lat], [s_a[1], s_a[0]], [s_b[1], s_b[0]], [to_lon, to_lat]],
            })

    options.sort(key=lambda o: o["total_min"])
    return {"ok": True, "in_valencia": True, "options": options[:4]}


def publish_route_to_mobile(req: dict) -> dict:
    """Publish active Desktop LeoraMaps route to LAN handoff file for instant mobile live navigation."""
    import time as _t
    import urllib.parse as _up
    handoff_path = Path(os.environ.get("XDG_CONFIG_HOME", str(Path.home() / ".config"))) / "leoos/maps_mobile_handoff.json"
    try:
        from ui_v6.cast_native import get_lan_ip
        lan_ip = get_lan_ip()
    except Exception:
        lan_ip = "127.0.0.1"
    orig = req.get("origin") or {}
    dest = req.get("destination") or {}
    mode = str(req.get("mode") or "driving")
    dest_label = str(dest.get("label") or req.get("dest_label") or "Destino")[:120]
    orig_label = str(orig.get("label") or req.get("orig_label") or "Origen")[:120]
    payload = {
        "ok": True,
        "ts": int(_t.time() * 1000),
        "origin": {"lat": float(orig.get("lat") or 0), "lon": float(orig.get("lon") or 0), "label": orig_label},
        "destination": {"lat": float(dest.get("lat") or 0), "lon": float(dest.get("lon") or 0), "label": dest_label},
        "mode": mode,
        "distance_m": float(req.get("distance_m") or 0),
        "duration_s": float(req.get("duration_s") or 0),
        "steps": (req.get("steps") or [])[:40],
        "lan_ip": lan_ip,
        "port": 8766,
    }
    qs = _up.urlencode({
        "olat": f"{payload['origin']['lat']:.6f}",
        "olon": f"{payload['origin']['lon']:.6f}",
        "dlat": f"{payload['destination']['lat']:.6f}",
        "dlon": f"{payload['destination']['lon']:.6f}",
        "dest": dest_label,
        "mode": mode,
    })
    payload["deep_link"] = f"leoramaps://route?{qs}"
    try:
        handoff_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = handoff_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp.replace(handoff_path)
        return {"action": "send_route_mobile", "ok": True, "lan_ip": lan_ip, "port": 8766, "deep_link": payload["deep_link"], "dest": dest_label}
    except Exception as exc:
        return {"action": "send_route_mobile", "ok": False, "error": str(exc)}


def handle_maps_service_request(req: dict) -> dict:
    """Dispatch a LeoraMaps native bridge request (voice, favorites, València transit)."""
    action = str(req.get("action") or "").strip()
    if action == "speak":
        return {"action": "speak", **speak_spanish(str(req.get("text") or ""))}
    if action == "stop_speak":
        stop_voice()
        return {"action": "stop_speak", "ok": True}
    if action == "favs_load":
        return {"action": "favs_load", "ok": True, "favorites": load_favorites()}
    if action == "favs_save":
        saved = save_favorites(req.get("favorites") or [])
        return {"action": "favs_save", "ok": True, "favorites": saved}
    if action == "valencia_transit":
        return {
            "action": "valencia_transit",
            **plan_valencia_transit(
                float(req.get("from_lat") or 39.4712),
                float(req.get("from_lon") or -0.3658),
                float(req.get("to_lat") or 39.4549),
                float(req.get("to_lon") or -0.3515),
            ),
        }
    if action == "valencia_network":
        return {"action": "valencia_network", "ok": True, "geojson": build_valencia_network_geojson()}
    if action == "media_now":
        try:
            from ui_v6.leodeck_media import get_mpris_now_playing
            tr = get_mpris_now_playing() or {"title": "Leora Música en pausa", "artist": ""}
            return {"action": "media_now", "ok": True, "track": tr}
        except Exception:
            return {"action": "media_now", "ok": False, "track": {"title": "Leora Música", "artist": ""}}
    if action == "send_route_mobile":
        return publish_route_to_mobile(req)
    if action == "media_cmd":
        try:
            from ui_v6.leodeck_media import send_media_command
            return {"action": "media_cmd", **send_media_command(str(req.get("cmd") or "play_pause"))}
        except Exception as exc:
            return {"action": "media_cmd", "ok": False, "error": str(exc)}
    return {"action": action, "ok": False, "error": f"Unknown action: {action}"}
