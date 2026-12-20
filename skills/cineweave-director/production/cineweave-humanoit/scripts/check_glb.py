"""Run inside Blender background mode. Imports only into a fresh process. No overwrite."""

import argparse
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

arg = argparse.ArgumentParser()
arg.add_argument("glb", type=Path)
arg.add_argument("--out", type=Path)
arg.add_argument("--probe", action="store_true")
arg.add_argument("--fps", type=int, default=24)
arg.add_argument("--fps-base", type=float, default=1.0)
arg.add_argument("--static", action="store_true")
a = arg.parse_args(sys.argv[sys.argv.index("--") + 1 :])
if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Start a fresh background process using --factory-startup")
if not a.glb.is_file() or a.glb.suffix.lower() != ".glb":
    raise ValueError("Expected GLB file")
if a.out and (a.out.suffix.lower() != ".blend" or a.out.exists()):
    raise ValueError("Choose a new .blend path")
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.render.fps = a.fps
s.render.fps_base = a.fps_base
s.unit_settings.system = "METRIC"
s.unit_settings.scale_length = 1
if "FINISHED" not in bpy.ops.import_scene.gltf(filepath=str(a.glb.resolve())):
    raise RuntimeError("Import failed")
meshes = [
    o for o in s.objects if o.type == "MESH" and not o.hide_render and o.visible_get()
]
rigs = [o for o in s.objects if o.type == "ARMATURE"]


def extents(frame):
    s.frame_set(frame)
    dg = bpy.context.evaluated_depsgraph_get()
    points = []
    for obj in meshes:
        ev = obj.evaluated_get(dg)
        points.extend(ev.matrix_world @ Vector(c) for c in ev.bound_box)
    return [[round(f(p[i] for p in points), 5) for f in (min, max)] for i in range(3)]


skinned = [
    o for o in meshes if any(m.type == "ARMATURE" and m.object for m in o.modifiers)
]
weights = [0, 0, 0]
for o in skinned:
    bound = [m.object for m in o.modifiers if m.type == "ARMATURE" and m.object]
    groups = {
        g.index for g in o.vertex_groups if any(g.name in r.data.bones for r in bound)
    }
    for v in o.data.vertices:
        w = sum(x.weight for x in v.groups if x.group in groups)
        weights[0] += 1
        weights[1] += int(w < 1e-6)
        weights[2] += int(abs(w - 1) > 1e-3)
if not meshes:
    raise RuntimeError("No mesh")
start = extents(0)
report = {
    "file": a.glb.name,
    "version": bpy.app.version_string,
    "meshes": len(meshes),
    "bones": sum(len(r.data.bones) for r in rigs),
    "skinned": len(skinned),
    "vertices": weights[0],
    "zero_weight": weights[1],
    "non_unit_weight": weights[2],
    "shape_keys": sum(
        len(o.data.shape_keys.key_blocks) - 1 for o in meshes if o.data.shape_keys
    ),
    "actions": {ac.name: list(ac.frame_range) for ac in bpy.data.actions},
    "bounds_frame0_m": start,
    "materials": len(bpy.data.materials),
    "images": len(bpy.data.images),
}
report.update(
    missing_uv_meshes=sum(not len(o.data.uv_layers) for o in meshes),
    negative_scale_meshes=sum(
        o.matrix_world.to_3x3().determinant() < 0 for o in meshes
    ),
    triangles=sum(sum(p.loop_total - 2 for p in o.data.polygons) for o in meshes),
)
if a.probe:
    if a.fps != 24 or a.fps_base != 1:
        raise ValueError("Probe requires 24 fps")
    mid = extents(12)
    delta = abs(start[0][0] - mid[0][0])
    report["frame12_xmin_delta_m"] = round(delta, 5)
    assert (
        report["bones"] == 3
        and report["shape_keys"] == 1
        and report["actions"]
        and weights[0]
        and not any(weights[1:])
        and abs(start[2][1] - start[2][0] - 1.8) < 0.001
        and delta > 0.2
    ), report
    s.frame_start = 0
    s.frame_end = 24
    s.frame_set(0)
print("GLB_REPORT", json.dumps(report, ensure_ascii=False), flush=True)
if not a.static and (
    not skinned or not rigs or not weights[0] or weights[1] == weights[0]
):
    raise RuntimeError("Expected a weighted character rig")
if a.out:
    with a.out.with_suffix(".audit.json").open("x", encoding="utf8") as fh:
        json.dump(report, fh, indent=2, ensure_ascii=False)
    assets = bpy.data.collections.new("CW_Asset")
    s.collection.children.link(assets)
    members = set(meshes + rigs)
    for obj in tuple(members):
        parent = obj.parent
        while parent:
            members.add(parent)
            parent = parent.parent
    for obj in sorted(members, key=lambda x: x.name):
        assets.objects.link(obj)
    for obj in list(assets.objects):
        for col in list(obj.users_collection):
            if col != assets:
                col.objects.unlink(obj)
    assets.asset_mark()
    bpy.ops.file.pack_all()
    if list(bpy.utils.blend_paths(absolute=True, packed=False)):
        raise RuntimeError("Unpacked references")
    bpy.ops.wm.save_as_mainfile(filepath=str(a.out.resolve()), compress=True)
