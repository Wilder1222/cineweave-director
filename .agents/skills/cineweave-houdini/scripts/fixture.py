"""Synthetic interchange test only, run in background Blender. No Houdini required."""

import json
import shutil
import sys
from pathlib import Path

import bpy
import openvdb

if not bpy.app.background:
    raise RuntimeError("use Blender background mode")
root = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
root.mkdir(parents=True, exist_ok=False)
skills = Path(__file__).resolve().parents[2]
job = json.loads((skills / "cineweave-fx/assets/shot.json").read_text("utf8"))
shutil.copyfile(skills / "cineweave-3d/assets/Probe.glb", root / "Probe.glb")
job["cast"][0]["file"] = "Probe.glb"
job["fx"]["caches"] = [
    {"id": "Chip", "file": "chip.abc"},
    {"id": "Mist", "file": "mist.####.vdb", "up": "Z"},
]
scene = bpy.context.scene
scene.render.fps = job["fps"]
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.14)
o = bpy.context.object
for i in range(job["start"], job["end"] + 1):
    t = (i - job["start"]) / (job["end"] - job["start"])
    o.location = (-0.8 + t * 1.6, -0.22, 0.65 + 0.5 * 4 * t * (1 - t))
    o.keyframe_insert(data_path="location", frame=i)
    grid = openvdb.FloatGrid()
    grid.name = "density"
    grid.transform = openvdb.createLinearTransform(voxelSize=0.045)
    grid.fill((-4, -7, 3), (4, -3, 5 + i), 2.0)
    openvdb.write(str(root / f"mist.{i:04d}.vdb"), grids=[grid])
bpy.ops.object.select_all(action="DESELECT")
o.select_set(True)
bpy.ops.wm.alembic_export(
    filepath=str(root / "chip.abc"),
    start=job["start"],
    end=job["end"],
    selected=True,
    as_background_job=False,
)
(root / "job.json").write_text(json.dumps(job, indent=2), "utf8")
print("CW_SYNTHETIC_CACHE", root, flush=True)
