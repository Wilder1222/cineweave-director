"""Render only missing/invalid frames for this locked scene. No saved device changes."""

import hashlib
import json
import time
from pathlib import Path

import bpy as b

if not b.app.background:
    raise RuntimeError("Use background Blender")
root = Path(b.data.filepath).parent
cfg = json.loads((root / "lock.json").read_text("utf8"))["config"]
s = b.context.scene
for lib in b.data.libraries:
    if not Path(b.path.abspath(lib.filepath)).is_file():
        raise ValueError("Missing linked library")
backend = "CPU"
names = []
s.cycles.device = "CPU"
if cfg["device"] != "CPU":
    pref = b.context.preferences.addons["cycles"].preferences
    for api in ("OPTIX", "CUDA"):
        try:
            pref.compute_device_type = api
            devices = pref.get_devices_for_type(api) or []
        except (TypeError, ValueError, RuntimeError):
            continue
        targets = [
            d
            for d in devices
            if d.type == api and cfg["device"].lower() in d.name.lower()
        ]
        if not targets:
            continue
        for d in pref.devices:
            d.use = d.type == api and d.id in {e.id for e in targets}
        names = [d.name for d in targets]
        backend = api
        s.cycles.device = "GPU"
        break
    if not names:
        raise RuntimeError("Requested GPU unavailable; no CPU fallback")
print("DEVICE", backend, names, flush=True)
fmt = cfg.get("format", "PNG")
s.render.image_settings.file_format = fmt
s.render.image_settings.color_depth = "16" if fmt == "OPEN_EXR" else "8"
ext = "exr" if fmt == "OPEN_EXR" else "png"
folder = root / "frames"
folder.mkdir(exist_ok=True)
for idx in range(cfg["start"], cfg["end"] + 1):
    p = folder / f"{idx:06d}.{ext}"
    meta = p.with_suffix(".json")
    if p.is_file() and meta.is_file():
        try:
            old = json.loads(meta.read_text("utf8"))
            if (
                old.get("backend") == backend
                and old.get("devices") == names
                and isinstance(old.get("seconds"), (int, float))
                and old.get("camera")
                and old["frame"] == idx
                and old["sha256"] == hashlib.sha256(p.read_bytes()).hexdigest()
            ):
                continue
        except (TypeError, AttributeError, KeyError, ValueError):
            pass
    s.frame_set(idx)
    for obj in s.objects:
        if obj.type == "VOLUME" and obj.get("cw_vdb"):
            vol = obj.evaluated_get(b.context.evaluated_depsgraph_get()).data
            vol.grids.load()
            if (
                not vol.grids.is_loaded
                or "density" not in vol.grids
                or vol.grids.frame != idx
            ):
                raise ValueError(
                    f"Volume frame {idx} invalid: {vol.grids.frame} {vol.grids.error_message}"
                )
    temp = folder / ("pending-" + p.name)
    s.render.filepath = str(temp)
    temp.unlink(missing_ok=True)
    start = time.perf_counter()
    if "FINISHED" not in b.ops.render.render(write_still=True) or not temp.is_file():
        raise RuntimeError("Frame failed")
    im = b.data.images.load(str(temp), check_existing=False)
    if list(im.size) != [cfg["width"], cfg["height"]]:
        raise RuntimeError("Frame size mismatch")
    b.data.images.remove(im)
    temp.replace(p)
    info = {
        "frame": idx,
        "seconds": round(time.perf_counter() - start, 3),
        "camera": s.camera.name,
        "backend": backend,
        "devices": names,
        "blender": b.app.version_string,
        "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
    }
    tmp = meta.with_suffix(".part")
    tmp.write_text(json.dumps(info, ensure_ascii=False), "utf8")
    tmp.replace(meta)
    print("CW_FRAME", info, flush=True)
