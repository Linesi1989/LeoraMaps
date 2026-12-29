"""Hardware-accelerated external app-window launcher for LeoraMaps Mundos 3D.

Heavy continuous WebGL2 scenes (Grand Line 3D with 95 islands, NASA Moon/Mars 3D)
must NOT run inside WebKitGTK when WEBKIT_DISABLE_DMABUF_RENDERER=1 is active,
because software SHM frame readback over X11 saturates CPU/Xorg. Launching them
in a clean chromeless Chromium/Brave --app window uses native GPU compositing
and an isolated GPU sandbox process that cannot freeze the desktop.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import subprocess

from .worlds_catalog import get_world_by_id

_WEBGPU_TRUSTED_HOSTS = (
    "https://[*.]spawn.co,*",
    "https://[*.]bigspawn.net,*",
    "https://[*.]spawnfile.io,*",
    "https://[*.]grandline3d.vercel.app,*",
)


def _ensure_brave_webgpu_prefs(prof: Path) -> None:
    """Allow WebGPU/cross-origin workers for trusted 3D Worlds (Spawn, Grand Line) by lowering Shields for them."""
    pref_path = prof / "Default" / "Preferences"
    if not pref_path.is_file():
        return
    try:
        data = json.loads(pref_path.read_text(encoding="utf-8", errors="ignore"))
        exc = data.setdefault("profile", {}).setdefault("content_settings", {}).setdefault("exceptions", {})
        shields = exc.setdefault("braveShields", {})
        fp = exc.setdefault("fingerprintingV2", {})
        for pat in _WEBGPU_TRUSTED_HOSTS:
            shields[pat] = {"last_modified": "13442335000000000", "setting": 2}
            fp[pat] = {"last_modified": "13442335000000000", "setting": 2}
        pref_path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    except Exception:
        pass


def _flatpak_app_installed(app_id: str) -> bool:
    for base in (Path.home() / ".local/share/flatpak/app", Path("/var/lib/flatpak/app")):
        if (base / app_id).is_dir():
            return True
    return False


def _lang_flags() -> list[str]:
    lang = (os.environ.get("LANG") or os.environ.get("LANGUAGE") or "es").lower()
    return ["--lang=es"] if lang.startswith("es") else []


def _worlds_profile_dir(flatpak_app_id: str | None = None) -> Path:
    if flatpak_app_id:
        p = Path.home() / ".var/app" / flatpak_app_id / "config/leomaps-worlds"
    else:
        p = Path.home() / ".cache/leoos/leomaps-worlds-profile"
    p.mkdir(parents=True, exist_ok=True)
    return p


def build_world_launch_cmd(url: str) -> tuple[list[str], str]:
    """Return (argv, engine_label) for the best available GPU-accelerated --app window."""
    flatpak_bin = shutil.which("flatpak") or "/usr/bin/flatpak"
    has_flatpak = Path(flatpak_bin).is_file()
    lang = _lang_flags()

    webgpu_flags = [
        "--enable-unsafe-webgpu",
        "--enable-features=Vulkan",
        "--ignore-gpu-blocklist",
        "--enable-gpu-rasterization",
    ]

    if has_flatpak and _flatpak_app_installed("com.brave.Browser"):
        prof = _worlds_profile_dir("com.brave.Browser")
        _ensure_brave_webgpu_prefs(prof)
        return (
            [
                flatpak_bin, "run", "--branch=stable", "--arch=x86_64",
                "com.brave.Browser",
                "--ozone-platform=x11",
                f"--user-data-dir={prof}",
                "--class=LeoMapsWorlds",
                "--no-first-run",
                "--no-default-browser-check",
                *webgpu_flags,
                *lang,
                f"--app={url}",
                "--window-size=1280,800",
            ],
            "LeoraSafari WebGPU (Brave + Vulkan)",
        )

    if has_flatpak and _flatpak_app_installed("com.google.Chrome"):
        prof = _worlds_profile_dir("com.google.Chrome")
        return (
            [
                flatpak_bin, "run", "--branch=stable", "--arch=x86_64",
                "com.google.Chrome",
                "--ozone-platform=x11",
                f"--user-data-dir={prof}",
                "--class=LeoMapsWorlds",
                "--no-first-run",
                "--no-default-browser-check",
                *webgpu_flags,
                *lang,
                f"--app={url}",
                "--window-size=1280,800",
            ],
            "Chrome WebGPU (Vulkan)",
        )

    for binary, label in (
        ("brave-browser", "Brave WebGPU"),
        ("google-chrome", "Chrome WebGPU"),
        ("chromium", "Chromium WebGPU"),
        ("chromium-browser", "Chromium WebGPU"),
    ):
        resolved = shutil.which(binary)
        if resolved:
            prof = _worlds_profile_dir()
            return (
                [
                    resolved,
                    f"--user-data-dir={prof}",
                    "--no-first-run",
                    "--no-default-browser-check",
                    *webgpu_flags,
                    *lang,
                    f"--app={url}",
                    "--window-size=1280,800",
                ],
                label,
            )

    firefox = shutil.which("firefox")
    if firefox:
        return ([firefox, "--new-window", url], "Firefox GPU")

    xdg_open = shutil.which("xdg-open") or "/usr/bin/xdg-open"
    return ([xdg_open, url], "Navegador del sistema")


def launch_world_window(world_id: str) -> dict:
    """Launch a 3D World in a detached, hardware-accelerated standalone window."""
    item = get_world_by_id(world_id)
    if item is None:
        return {"ok": False, "id": str(world_id or ""), "error": "Mundo 3D no encontrado."}

    cmd, engine = build_world_launch_cmd(item["url"])
    try:
        subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
        )
        return {
            "ok": True,
            "id": item["id"],
            "name": item["name"],
            "icon": item["icon"],
            "url": item["url"],
            "credit": item["credit"],
            "engine": engine,
        }
    except Exception as exc:
        return {"ok": False, "id": item["id"], "name": item["name"], "error": str(exc)}
