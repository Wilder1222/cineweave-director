"""Plan only. No network or subprocess. Pass reviewed argv directly to the installed CLI."""

import argparse
import hashlib
import json
import re
import uuid
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("kind", choices=["image", "views", "segment", "recover"])
p.add_argument(
    "source",
    help="image path, directory with four named views, model path or task UUID",
)
p.add_argument("--model")
p.add_argument("--out", type=Path, required=True)
p.add_argument("--record", type=Path, required=True)
a = p.parse_args()
if a.out.exists():
    p.error("reuse existing output or choose an unused directory")
if a.model and not re.fullmatch(r"[A-Za-z0-9][\w.-]*", a.model):
    p.error("invalid model identifier")
if a.record.resolve().is_relative_to(a.out.resolve()):
    p.error("keep plan outside result directory")
files = []
meta = {}
if a.kind == "views":
    from PIL import Image

    for name in ["front", "left", "back", "right"]:
        found = [
            f
            for f in Path(a.source).iterdir()
            if f.stem.lower() == name
            and f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")
        ]
        if len(found) != 1:
            p.error("expected one " + name + " image")
        files.append(found[0])
    cmd = ["generate", "multiview-to-model"]
elif a.kind == "image":
    files = [Path(a.source)]
    cmd = ["generate", "image-to-model"]
elif a.kind == "recover":
    if a.model:
        p.error("no model override when recovering")
    cmd = ["task", "watch", str(uuid.UUID(a.source)), "--download"]
else:
    cmd = ["mesh", "segment"]
    try:
        cmd.append(str(uuid.UUID(a.source)))
    except ValueError:
        if Path(a.source).suffix.lower() != ".glb":
            p.error("expected task ID or GLB")
        files.append(Path(a.source))
for f in files:
    if not f.is_file():
        p.error("missing " + str(f))
    with f.open("rb") as fh:
        checksum = hashlib.file_digest(fh, "sha256").hexdigest()
    if checksum in meta.values():
        p.error("duplicate view")
    meta[f.name] = checksum
    if a.kind in ("image", "views"):
        from PIL import Image

        with Image.open(f) as im:
            im.verify()
    cmd.append(str(f.resolve()))
if a.model:
    cmd += ["--model", a.model]
cmd += ["--json", "--no-open", "--out", str(a.out.resolve())]
report = {
    "mode": "offline_plan",
    "operation": a.kind,
    "may_spend": a.kind != "recover",
    "inputs": meta,
    "argv": ["tripo", *cmd],
}
a.record.parent.mkdir(parents=True, exist_ok=True)
with a.record.open("x", encoding="utf8") as fh:
    json.dump(report, fh, indent=2, ensure_ascii=False)
print("Saved local plan only:", a.record)
