"""Catalog of interactive 3D worlds and HTML assembler for LeoMaps."""

from __future__ import annotations

from pathlib import Path

_MAPS_DIR = Path(__file__).resolve().parent

WORLDS_CATALOG: tuple[dict, ...] = (
    {
        "id": "earth-modded",
        "name": "Earth 3D Explorer",
        "badge": "Spawn · Mundo Abierto",
        "icon": "🌍",
        "subtitle": "Explora cualquier ciudad de la Tierra en 3D a pie, en coche o volando con GPS real y vehículos.",
        "url": "https://www.spawn.co/@spawn/earth-modded",
        "credit": "Spawn Earth (Modded) · spawn.co/@spawn/earth-modded",
        "accent": "#0EA5E9",
    },
    {
        "id": "grandline",
        "name": "Grand Line 3D",
        "badge": "One Piece",
        "icon": "🏴‍☠️",
        "subtitle": "Planeta 3D y Atlas con 95 islas canónicas, ruta de los Sombrero de Paja y filtro anti-spoilers.",
        "url": "https://grandline3d.vercel.app/",
        "credit": "Creado por u/juanfeis · grandline3d.vercel.app",
        "accent": "#E11D48",
    },
    {
        "id": "moon",
        "name": "Luna 3D",
        "badge": "NASA Trek",
        "icon": "🌕",
        "subtitle": "Globo lunar 3D oficial de la NASA con cráteres, altimetría láser y zonas Apolo.",
        "url": "https://trek.nasa.gov/moon/",
        "credit": "NASA Solar System Treks · trek.nasa.gov/moon",
        "accent": "#94A3B8",
    },
    {
        "id": "mars",
        "name": "Marte 3D",
        "badge": "NASA Trek",
        "icon": "🔴",
        "subtitle": "Planeta rojo en 3D con Monte Olimpo, Valles Marineris y ubicaciones de rovers.",
        "url": "https://trek.nasa.gov/mars/",
        "credit": "NASA Solar System Treks · trek.nasa.gov/mars",
        "accent": "#EA580C",
    },
)


def get_world_by_id(world_id: str) -> dict | None:
    wid = str(world_id or "").strip().lower()
    for item in WORLDS_CATALOG:
        if item["id"] == wid:
            return item
    return None


def render_earth_html(is_dark: bool) -> str:
    """Assemble Earth MapLibre 5.x HTML from modular CSS, HTML template, and JS files."""
    tpl = (_MAPS_DIR / "maps_template.html").read_text(encoding="utf-8")
    css = (_MAPS_DIR / "maps_styles.css").read_text(encoding="utf-8")
    js_layers = (_MAPS_DIR / "maps_layers.js").read_text(encoding="utf-8")
    js_routing = (_MAPS_DIR / "maps_routing.js").read_text(encoding="utf-8")
    js_app = (_MAPS_DIR / "maps_app.js").read_text(encoding="utf-8")
    js_tv = (_MAPS_DIR / "maps_transit_voice.js").read_text(encoding="utf-8")
    js_car = (_MAPS_DIR / "maps_car_mode.js").read_text(encoding="utf-8")
    js_pro = (_MAPS_DIR / "maps_pro_27.js").read_text(encoding="utf-8")
    body_cls = "" if is_dark else "light"
    return (
        tpl.replace("__BODY_CLASS__", body_cls)
        .replace("/*__MAPS_CSS__*/", css)
        .replace("/*__MAPS_JS__*/", js_layers + "\n" + js_routing + "\n" + js_app + "\n" + js_tv + "\n" + js_car + "\n" + js_pro)
    )
