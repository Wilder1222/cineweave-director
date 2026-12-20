"""Run only in hython against an explicitly selected trusted scene."""

import json
import math
import sys
from pathlib import Path

import hou

r = json.loads(sys.argv[1])
plan = r["plan"]
hou.hipFile.load(r["hip"], suppress_save_prompt=True)
if not math.isclose(hou.fps(), plan["fps"] / plan["fps_base"], rel_tol=1e-6):
    raise ValueError("HIP FPS differs from job")
node = hou.node(r["sop"])
if not isinstance(node, hou.SopNode):
    raise TypeError("select a VDB SOP")
folder = Path(r["folder"])
folder.mkdir(parents=True, exist_ok=False)
for i in range(plan["simulation_start"], plan["out"] + 1):
    hou.setFrame(i)
    geo = node.geometry()
    if geo is None or node.errors():
        raise RuntimeError(f"SOP failed on frame {i}: {node.errors()}")
    if i < plan["in"]:
        continue
    if not geo.findPrimAttrib("name") or not any(
        isinstance(p, hou.VDB) and p.attribValue("name") == "density"
        for p in geo.prims()
    ):
        raise ValueError(f"Missing density VDB on frame {i}")
    file = folder / r["pattern"].replace("####", f"{i:04d}")
    geo.saveToFile(str(file))
    if not file.is_file() or not file.stat().st_size:
        raise OSError(str(file))
with (folder / "export.json").open("x", encoding="utf8") as f:
    json.dump(
        {"houdini": hou.applicationVersionString(), "plan": plan, "sop": r["sop"]},
        f,
        indent=2,
    )
