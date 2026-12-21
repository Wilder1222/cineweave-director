"""Blender background worker. Link versioned CW_Asset collections, keep all originals intact."""

import json
import math
import sys
from pathlib import Path

import bpy as b
from mathutils import Vector

if not b.app.background:
    raise RuntimeError("background use only")
root = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
lock = json.loads((root / "lock.json").read_text("utf8"))
cfg = lock["config"]
fx = lock.get("fx", {})
if not cfg.get("scene"):
    b.ops.wm.read_factory_settings(use_empty=True)
s = b.context.scene
if s.render.use_sequencer and s.sequence_editor and len(s.sequence_editor.strips):
    raise ValueError("Use a 3D shot scene without an active sequencer")


def has_outputs(tree, seen):
    if not tree or tree in seen:
        return False
    seen.add(tree)
    for node in tree.nodes:
        if node.type == "OUTPUT_FILE" and not node.mute:
            return True
        if node.type == "GROUP" and has_outputs(node.node_tree, seen):
            return True
    return False


if has_outputs(
    getattr(s, "compositing_node_group", None) or getattr(s, "node_tree", None), set()
):
    raise ValueError("Isolate compositor File Output paths in a working copy first")
# Factory scenes reference the bundled Grease Pencil brush even without user libraries.
brush_dir = b.utils.system_resource("DATAFILES", path="assets/brushes")
brush = Path(brush_dir) / "essentials_brushes-gp_draw.blend" if brush_dir else None
deps = [
    p
    for p in b.utils.blend_paths(absolute=True, packed=False)
    if not (brush and brush.is_file() and Path(p) == brush)
]
if deps:
    raise ValueError("Pack or localize dependencies before staging: " + str(deps[:5]))
for c in cfg.get("cast", []):
    with b.data.libraries.load(str(root / (c["id"] + ".blend")), link=True) as (
        src,
        dst,
    ):
        if "CW_Asset" not in src.collections:
            raise ValueError("No published collection")
        dst.collections = ["CW_Asset"]
    layouts = [x for x in fx.get("layouts", []) if x["source"] == c["id"]]
    if layouts:
        from mathutils import Euler, Quaternion

        base_rot = Euler(
            [math.radians(v) for v in c.get("degrees", [0] * 3)]
        ).to_quaternion()
        for item in layouts:
            for point in item["instances"]:
                obj = b.data.objects.new(point["id"], None)
                s.collection.objects.link(obj)
                obj.instance_type = "COLLECTION"
                obj.instance_collection = dst.collections[0]
                obj.location = point["location"]
                obj.rotation_mode = "QUATERNION"
                obj.rotation_quaternion = Quaternion((0, 0, 1), point["yaw"]) @ base_rot
                obj.scale = (point["scale"] * c.get("scale", 1),) * 3
        continue
    obj = b.data.objects.new(c["id"], None)
    s.collection.objects.link(obj)
    obj.instance_type = "COLLECTION"
    obj.instance_collection = dst.collections[0]
    obj.location = c.get("location", [0] * 3)
    obj.rotation_euler = [math.radians(t) for t in c.get("degrees", [0] * 3)]
    obj.scale = (c.get("scale", 1),) * 3
s.frame_start = cfg["start"]
s.frame_end = cfg["end"]
s.frame_set(cfg["start"])
s.render.fps = cfg["fps"]
s.render.fps_base = cfg.get("fps_base", 1.0)
if not cfg.get("scene"):
    points = []
    for i in b.context.evaluated_depsgraph_get().object_instances:
        if i.object.type == "MESH" and not i.object.hide_render and i.is_instance:
            points.extend(i.matrix_world @ Vector(q) for q in i.object.bound_box)
    if not points:
        raise ValueError("No visible mesh instances")
    lo, hi = (Vector(f(p[j] for p in points) for j in range(3)) for f in (min, max))
    center = (hi + lo) / 2
    size = max(hi - lo)
    if size < 1e-5:
        raise ValueError("Check scale")
    s.world = b.data.worlds.new("Review")
    s.world.color = (0.17, 0.17, 0.17)

    def aim(o, d):
        s.collection.objects.link(o)
        o.location = center + size * Vector(d)
        o.rotation_euler = (center - o.location).to_track_quat("-Z", "Y").to_euler()

    for name, d, power in [
        ("Key", (-1, -1.4, 1.6), 74),
        ("Fill", (1, -1, 0.35), 35),
        ("Rim", (0.5, 1, 1), 84),
    ]:
        light = b.data.lights.new(name, "AREA")
        light.energy = power * size**2
        light.size = size
        aim(b.data.objects.new(name, light), d)
    for name, vec in [
        ("Front", (0, -3, 0)),
        ("Left", (3, 0, 0)),
        ("Back", (0, 3, 0)),
        ("Right", (-3, 0, 0)),
    ]:
        cam = b.data.cameras.new(name)
        cam.type = "ORTHO"
        cam.ortho_scale = 1.14 * max(
            max(hi[0] - lo[0], hi[1] - lo[1]) * max(1, cfg["height"] / cfg["width"]),
            (hi.z - lo.z) * max(1, cfg["width"] / cfg["height"]),
        )
        cam.clip_start = size * 0.001
        cam.clip_end = size * 10
        aim(b.data.objects.new(name, cam), vec)
    s.camera = s.objects["Front"]
if cfg.get("camera"):
    cam = s.objects.get(cfg["camera"])
    if not cam or cam.type != "CAMERA":
        raise ValueError("Unknown camera " + cfg["camera"])
    s.camera = cam
    for marker in s.timeline_markers:
        if marker.camera:
            marker.camera = None
if not s.camera:
    raise ValueError("No active camera")
for layer in fx.get("caches", []):
    folder = root / "fx" / layer["id"]
    if layer["type"] == "abc":
        previous = set(b.data.objects)
        result = b.ops.wm.alembic_import(
            filepath=str(folder / "mesh.abc"),
            relative_path=False,
            set_frame_range=False,
            as_background_job=False,
            validate_meshes=True,
            always_add_cache_reader=True,
        )
        new = set(b.data.objects) - previous
        if (
            "FINISHED" not in result
            or not any(o.type == "MESH" for o in new)
            or any(o.type not in {"MESH", "EMPTY"} for o in new)
        ):
            raise ValueError("expected geometry only in Alembic layer " + layer["id"])
        for o in new:
            o["cw_layer"] = layer["id"]
    else:
        import openvdb

        for file in layer["files"]:
            grids = openvdb.readAllGridMetadata(str(folder / file))
            if not any(
                g.name == "density" and isinstance(g, openvdb.FloatGrid) for g in grids
            ):
                raise ValueError("expected FloatGrid density in " + file)
        vol = b.data.volumes.new(layer["id"])
        vol.filepath = str(folder / f"density_{cfg['start']:06d}.vdb")
        vol.is_sequence = True
        vol.frame_start = cfg["start"]
        vol.frame_duration = cfg["end"] - cfg["start"] + 1
        vol.frame_offset = cfg["start"] - 1
        vol.sequence_mode = "CLIP"
        obj = b.data.objects.new(layer["id"], vol)
        s.collection.objects.link(obj)
        obj["cw_vdb"] = True
        if layer["up"] == "Y":
            obj.rotation_euler.x = math.pi / 2
        mat = b.data.materials.new(layer["id"] + "_preview")
        mat.use_nodes = True
        tree = mat.node_tree
        tree.nodes.clear()
        output = tree.nodes.new("ShaderNodeOutputMaterial")
        volume = tree.nodes.new("ShaderNodeVolumePrincipled")
        volume.inputs["Density"].default_value = 1.0
        volume.inputs["Density Attribute"].default_value = "density"
        tree.links.new(volume.outputs["Volume"], output.inputs["Volume"])
        vol.materials.append(mat)
s.frame_set(cfg["start"])
s.render.engine = "CYCLES"
s.cycles.samples = cfg["samples"]
s.cycles.use_denoising = True
s.render.resolution_x = cfg["width"]
s.render.resolution_y = cfg["height"]
s.render.resolution_percentage = 100
s.render.use_border = False
s.render.use_sequencer = False
s.render.filepath = "//manual/"
b.context.preferences.filepaths.save_version = 0
out = root / "scene.blend"
if out.exists():
    raise FileExistsError(out)
b.ops.wm.save_as_mainfile(filepath=str(out), compress=True, relative_remap=True)
if cfg.get("cast") or fx.get("caches"):
    b.ops.file.make_paths_relative()
    b.ops.wm.save_as_mainfile(filepath=str(out), compress=True)
print("CW_SCENE", s.camera.name, s.render.engine, len(s.objects), flush=True)
