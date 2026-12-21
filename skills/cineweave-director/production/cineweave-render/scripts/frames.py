"""Render only missing/invalid frames for this locked scene. No saved device changes."""

import hashlib
import json
import sys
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
args = sys.argv[sys.argv.index("--") + 1:]
proof = bool(args)
if proof:
    modes, indices = json.loads(args[0])
else:
    modes, indices = ["final"], range(cfg["start"], cfg["end"] + 1)
fmt = "PNG" if proof else cfg.get("format", "PNG")
s.render.image_settings.file_format = fmt
s.render.image_settings.color_depth = "16" if fmt == "OPEN_EXR" else "8"
ext = "exr" if fmt == "OPEN_EXR" else "png"


def diagnostic(mode):
    mat = b.data.materials.new("CW_" + mode)
    if mat.node_tree is None:
        mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    if mode == "clay":
        shader = nodes.new("ShaderNodeBsdfDiffuse")
        shader.inputs["Color"].default_value = (0.5, 0.5, 0.5, 1)
    elif mode in ("depth", "normal", "object_id"):
        shader = nodes.new("ShaderNodeEmission")
        if mode == "normal":
            scale = nodes.new("ShaderNodeVectorMath")
            scale.operation = "MULTIPLY_ADD"
            links.new(nodes.new("ShaderNodeNewGeometry").outputs["Normal"], scale.inputs[0])
            scale.inputs[1].default_value = (0.5,) * 3
            scale.inputs[2].default_value = (0.5,) * 3
            color = scale.outputs[0]
        elif mode == "depth":
            # Near-white inverse depth keeps distant geometry out of the highlight rolloff.
            z = nodes.new("ShaderNodeCameraData").outputs["View Z Depth"]
            plus = nodes.new("ShaderNodeMath")
            plus.operation = "ADD"
            plus.inputs[1].default_value = 1
            links.new(z, plus.inputs[0])
            ratio = nodes.new("ShaderNodeMath")
            ratio.operation = "DIVIDE"
            ratio.inputs[0].default_value = 1
            links.new(plus.outputs[0], ratio.inputs[1])
            color = ratio.outputs[0]
        else:
            ramp = nodes.new("ShaderNodeValToRGB")
            ramp.color_ramp.elements[0].color = (1, 0.04, 0.1, 1)
            ramp.color_ramp.elements[1].color = (0.02, 0.3, 1, 1)
            ramp.color_ramp.elements.new(0.5).color = (0.1, 1, 0.05, 1)
            links.new(nodes.new("ShaderNodeObjectInfo").outputs["Random"], ramp.inputs[0])
            color = ramp.outputs[0]
        links.new(color, shader.inputs["Color"])
    else:
        # Denoising destroys the one-pixel edges we want to inspect.
        s.cycles.use_denoising = False
        s.cycles.pixel_filter_type = "BOX"
        wire = nodes.new("ShaderNodeWireframe")
        wire.use_pixel_size = True
        wire.inputs["Size"].default_value = 1
        shader = nodes.new("ShaderNodeEmission")
        links.new(wire.outputs[0], shader.inputs["Color"])
    links.new(shader.outputs[0], out.inputs["Surface"])
    return mat


def transform(obj):
    return [round(v, 6) for row in obj.matrix_world for v in row]


def capture_settings():
    graph = b.context.evaluated_depsgraph_get()
    cam = s.camera.evaluated_get(graph)
    lens, view = cam.data, s.view_settings
    lights = {}
    for inst in graph.object_instances:
        o = inst.object
        if o.type == "LIGHT" and not o.hide_render:
            light = o.data
            lights.setdefault(o.name, []).append([
                transform(inst), light.type, light.energy, list(light.color),
                getattr(light, "size", None), getattr(light, "angle", None),
                getattr(light, "shadow_soft_size", None),
            ])
    return {
        "camera": cam.name, "matrix": transform(cam), "projection": lens.type,
        "lens": lens.lens, "ortho_scale": lens.ortho_scale,
        "sensor": [lens.sensor_fit, lens.sensor_width, lens.sensor_height],
        "shift": [lens.shift_x, lens.shift_y],
        "clip": [lens.clip_start, lens.clip_end],
        "resolution": [s.render.resolution_x, s.render.resolution_y],
        "aspect": [s.render.pixel_aspect_x, s.render.pixel_aspect_y],
        "fps": [s.render.fps, s.render.fps_base],
        "exposure": view.exposure, "display": [view.view_transform, view.look, view.gamma],
        "lights": lights, "world_color": list(s.world.color) if s.world else None,
        "seed": s.cycles.seed, "animated_seed": s.cycles.use_animated_seed,
        "samples": s.cycles.samples, "denoise": s.cycles.use_denoising,
        "backend": backend, "devices": names,
        "blender": b.app.version_string,
    }


def render(folder, idx, mode):
    p = folder / f"{idx:06d}.{ext}"
    meta = p.with_suffix(".json")
    if not proof and p.is_file() and meta.is_file():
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
                return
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
    if "seed" in cfg:
        s.cycles.seed = cfg["seed"]
        s.cycles.use_animated_seed = False
    if proof:
        settings = capture_settings()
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
    if proof:
        info.update(mode=mode, capture=settings, verdict="needs_visual_review")
    tmp = meta.with_suffix(".part")
    tmp.write_text(json.dumps(info, ensure_ascii=False), "utf8")
    tmp.replace(meta)
    print("CW_FRAME", info if not proof else (idx, mode, info["sha256"]), flush=True)


# Session-only overrides. Render the original look before changing any layer.
for mode in sorted(modes, key=lambda m: (m != "final", m == "wireframe")):
    folder = root / "proofs" / mode if proof else root / "frames"
    folder.mkdir(parents=True, exist_ok=True)
    if mode != "final":
        s.render.use_compositing = False
        mat = diagnostic(mode)
        for layer in s.view_layers:
            layer.material_override = mat
    if mode in ("depth", "normal", "object_id"):
        s.cycles.use_denoising = False
    for idx in indices:
        render(folder, idx, mode)
