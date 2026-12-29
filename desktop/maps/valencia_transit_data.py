"""Curated Metrovalencia & EMT València network graph for LeoraMaps transit routing."""

from __future__ import annotations

import math

# Official Metrovalencia line palette & metadata
METRO_LINES: dict[str, dict] = {
    "L1": {"name": "Línea 1", "color": "#F59E0B", "corridor": "Bétera – Castelló", "freq_min": 10},
    "L2": {"name": "Línea 2", "color": "#EC4899", "corridor": "Llíria – Torrent Avinguda", "freq_min": 10},
    "L3": {"name": "Línea 3", "color": "#EF4444", "corridor": "Rafelbunyol – Aeroport", "freq_min": 7},
    "L4": {"name": "Línea 4 (Tranvía)", "color": "#2563EB", "corridor": "Mas del Rosari – Dr. Lluch", "freq_min": 9},
    "L5": {"name": "Línea 5", "color": "#10B981", "corridor": "Marítim – Aeroport", "freq_min": 7},
    "L6": {"name": "Línea 6 (Tranvía)", "color": "#8B5CF6", "corridor": "Tossal del Rei – Marítim", "freq_min": 10},
    "L7": {"name": "Línea 7", "color": "#F97316", "corridor": "Marítim – Torrent Avinguda", "freq_min": 8},
    "L8": {"name": "Línea 8 (Tranvía)", "color": "#06B6D4", "corridor": "Marítim – Neptú", "freq_min": 12},
    "L9": {"name": "Línea 9", "color": "#A16207", "corridor": "Alboraya Peris Aragó – Riba-roja", "freq_min": 12},
    "L10": {"name": "Línea 10 (Tranvía)", "color": "#84CC16", "corridor": "Alacant – Natzaret", "freq_min": 8},
}

# Core Metrovalencia stations across València metropolitan area
METRO_STATIONS: tuple[dict, ...] = (
    {"id": "xativa", "name": "Xàtiva", "lat": 39.4671, "lon": -0.3769, "lines": ("L3", "L5", "L9")},
    {"id": "colon", "name": "Colón", "lat": 39.4702, "lon": -0.3709, "lines": ("L3", "L5", "L7", "L9")},
    {"id": "alameda", "name": "Alameda", "lat": 39.4737, "lon": -0.3666, "lines": ("L3", "L5", "L7", "L9")},
    {"id": "angel_guimera", "name": "Àngel Guimerà", "lat": 39.4699, "lon": -0.3853, "lines": ("L1", "L2", "L3", "L5", "L9")},
    {"id": "pl_espanya", "name": "Pl. Espanya", "lat": 39.4660, "lon": -0.3812, "lines": ("L1", "L2")},
    {"id": "jesus", "name": "Jesús", "lat": 39.4596, "lon": -0.3834, "lines": ("L1", "L2", "L7")},
    {"id": "bailen", "name": "Bailén", "lat": 39.4638, "lon": -0.3792, "lines": ("L7",)},
    {"id": "alacant", "name": "Alacant", "lat": 39.4648, "lon": -0.3755, "lines": ("L10",)},
    {"id": "russafa", "name": "Russafa", "lat": 39.4614, "lon": -0.3721, "lines": ("L10",)},
    {"id": "amado_granell", "name": "Amado Granell - Montolivet", "lat": 39.4573, "lon": -0.3652, "lines": ("L10",)},
    {"id": "quatre_carreres", "name": "Quatre Carreres", "lat": 39.4547, "lon": -0.3601, "lines": ("L10",)},
    {"id": "ciutat_artes", "name": "Ciutat Arts i Ciències - Justícia", "lat": 39.4549, "lon": -0.3547, "lines": ("L10",)},
    {"id": "oceanografic", "name": "Oceanogràfic", "lat": 39.4533, "lon": -0.3472, "lines": ("L10",)},
    {"id": "moreres", "name": "Moreres", "lat": 39.4526, "lon": -0.3401, "lines": ("L10",)},
    {"id": "natzaret", "name": "Natzaret", "lat": 39.4488, "lon": -0.3358, "lines": ("L10",)},
    {"id": "facultats", "name": "Facultats - Manuel Broseta", "lat": 39.4785, "lon": -0.3617, "lines": ("L3", "L9")},
    {"id": "benimaclet", "name": "Benimaclet", "lat": 39.4847, "lon": -0.3596, "lines": ("L3", "L4", "L6", "L9")},
    {"id": "machado", "name": "Machado", "lat": 39.4896, "lon": -0.3578, "lines": ("L3", "L9")},
    {"id": "aragon", "name": "Aragó", "lat": 39.4706, "lon": -0.3563, "lines": ("L5", "L7")},
    {"id": "amistat", "name": "Amistat", "lat": 39.4705, "lon": -0.3476, "lines": ("L5", "L7")},
    {"id": "ayora", "name": "Ayora", "lat": 39.4666, "lon": -0.3419, "lines": ("L5", "L7")},
    {"id": "maritim", "name": "Marítim", "lat": 39.4646, "lon": -0.3360, "lines": ("L5", "L6", "L7", "L8")},
    {"id": "neptu", "name": "Neptú (Marina / Malvarrosa)", "lat": 39.4631, "lon": -0.3237, "lines": ("L8",)},
    {"id": "cabanyal", "name": "Les Arenes / Cabanyal", "lat": 39.4694, "lon": -0.3248, "lines": ("L4", "L6")},
    {"id": "eugenia_vines", "name": "Platja Malva-rosa (Eugènia Viñes)", "lat": 39.4762, "lon": -0.3246, "lines": ("L4", "L6")},
    {"id": "tarongers", "name": "Tarongers - Ernest Lluch", "lat": 39.4793, "lon": -0.3413, "lines": ("L4", "L6")},
    {"id": "pont_fusta", "name": "Pont de Fusta (Torres Serranos)", "lat": 39.4816, "lon": -0.3748, "lines": ("L4",)},
    {"id": "turia", "name": "Túria", "lat": 39.4785, "lon": -0.3911, "lines": ("L1", "L2")},
    {"id": "campanar", "name": "Campanar", "lat": 39.4822, "lon": -0.3963, "lines": ("L1", "L2")},
    {"id": "beniferri", "name": "Beniferri", "lat": 39.4892, "lon": -0.4021, "lines": ("L1", "L2")},
    {"id": "empalme", "name": "Empalme", "lat": 39.4998, "lon": -0.4022, "lines": ("L1", "L2", "L4")},
    {"id": "av_cid", "name": "Av. del Cid", "lat": 39.4695, "lon": -0.3962, "lines": ("L3", "L5", "L9")},
    {"id": "nou_octubre", "name": "Nou d'Octubre", "lat": 39.4698, "lon": -0.4071, "lines": ("L3", "L5", "L9")},
    {"id": "mislata", "name": "Mislata", "lat": 39.4743, "lon": -0.4152, "lines": ("L3", "L5", "L9")},
    {"id": "aeroport", "name": "Aeroport de València (VLC)", "lat": 39.4918, "lon": -0.4748, "lines": ("L3", "L5")},
    {"id": "patraix", "name": "Patraix", "lat": 39.4579, "lon": -0.3905, "lines": ("L1", "L2", "L7")},
    {"id": "safranar", "name": "Safranar", "lat": 39.4557, "lon": -0.3982, "lines": ("L1", "L2", "L7")},
)

# Trunk EMT València bus lines (for direct surface recommendations)
EMT_CORRIDORS: tuple[dict, ...] = (
    {
        "code": "EMT C1", "color": "#DC2626", "name": "Centro Histórico Circular",
        "freq_min": 6,
        "stops": ((39.4702, -0.3709, "Colón"), (39.4744, -0.3756, "Pl. Reina"), (39.4793, -0.3759, "Torres Serranos"), (39.4671, -0.3769, "Estació Nord")),
    },
    {
        "code": "EMT 95", "color": "#DC2626", "name": "Jardín del Turia · Bioparc – Ciutat Arts – Marina",
        "freq_min": 8,
        "stops": ((39.4783, -0.4074, "Bioparc"), (39.4793, -0.3759, "Serranos"), (39.4712, -0.3658, "Puente Flores"), (39.4549, -0.3515, "Ciutat Arts"), (39.4631, -0.3237, "Marina")),
    },
    {
        "code": "EMT 19", "color": "#DC2626", "name": "Estació del Nord – Ciutat Arts – Malvarrosa",
        "freq_min": 9,
        "stops": ((39.4671, -0.3769, "Estació Nord"), (39.4702, -0.3709, "Colón"), (39.4549, -0.3515, "Ciutat Arts"), (39.4765, -0.3235, "Playa Malvarrosa")),
    },
    {
        "code": "EMT 35", "color": "#DC2626", "name": "Pl. Ajuntament – Ciutat Arts i Ciències – Illes Canàries",
        "freq_min": 8,
        "stops": ((39.4698, -0.3763, "Pl. Ajuntament"), (39.4712, -0.3658, "Puente Flores"), (39.4549, -0.3515, "Ciutat Arts"), (39.4638, -0.3360, "Marítim")),
    },
    {
        "code": "EMT 99", "color": "#DC2626", "name": "Palau Congressos – Estació Cabanyal – Malvarrosa",
        "freq_min": 9,
        "stops": ((39.4932, -0.4024, "Palau Congressos"), (39.4670, -0.3910, "Av. Tres Forques"), (39.4549, -0.3515, "Ciutat Arts"), (39.4765, -0.3235, "Malvarrosa")),
    },
    {
        "code": "EMT 25", "color": "#DC2626", "name": "Porta de la Mar – El Saler – El Palmar (Albufera)",
        "freq_min": 20,
        "stops": ((39.4722, -0.3679, "Porta de la Mar"), (39.4549, -0.3515, "Ciutat Arts"), (39.3832, -0.3316, "El Saler"), (39.3175, -0.3178, "El Palmar")),
    },
)

# Simplified GeoJSON polylines per Metrovalencia line for map overlay
METRO_LINE_SEQUENCES: dict[str, tuple[str, ...]] = {
    "L1": ("empalme", "beniferri", "campanar", "turia", "angel_guimera", "pl_espanya", "jesus", "patraix", "safranar"),
    "L3": ("machado", "benimaclet", "facultats", "alameda", "colon", "xativa", "angel_guimera", "av_cid", "nou_octubre", "mislata", "aeroport"),
    "L4": ("empalme", "pont_fusta", "benimaclet", "tarongers", "eugenia_vines", "cabanyal"),
    "L5": ("maritim", "ayora", "amistat", "aragon", "alameda", "colon", "xativa", "angel_guimera", "av_cid", "nou_octubre", "mislata", "aeroport"),
    "L7": ("maritim", "ayora", "amistat", "aragon", "alameda", "colon", "bailen", "jesus", "patraix", "safranar"),
    "L8": ("maritim", "neptu"),
    "L10": ("alacant", "russafa", "amado_granell", "quatre_carreres", "ciutat_artes", "oceanografic", "moreres", "natzaret"),
}


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in meters."""
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def is_valencia_area(lat: float, lon: float) -> bool:
    """Return True if coordinates are inside València metropolitan area."""
    return 39.25 <= lat <= 39.62 and -0.58 <= lon <= -0.22


def build_valencia_network_geojson() -> dict:
    """Build GeoJSON FeatureCollection for Metrovalencia lines and stations."""
    by_id = {s["id"]: s for s in METRO_STATIONS}
    features: list[dict] = []
    for code, seq in METRO_LINE_SEQUENCES.items():
        meta = METRO_LINES[code]
        coords = [[by_id[sid]["lon"], by_id[sid]["lat"]] for sid in seq if sid in by_id]
        if len(coords) >= 2:
            features.append({
                "type": "Feature",
                "properties": {"kind": "line", "code": code, "name": meta["name"], "color": meta["color"], "corridor": meta["corridor"]},
                "geometry": {"type": "LineString", "coordinates": coords},
            })
    for st in METRO_STATIONS:
        primary_col = METRO_LINES[st["lines"][0]]["color"]
        features.append({
            "type": "Feature",
            "properties": {
                "kind": "station",
                "id": st["id"],
                "name": st["name"],
                "lines": ", ".join(st["lines"]),
                "color": primary_col,
            },
            "geometry": {"type": "Point", "coordinates": [st["lon"], st["lat"]]},
        })
    return {"type": "FeatureCollection", "features": features}
