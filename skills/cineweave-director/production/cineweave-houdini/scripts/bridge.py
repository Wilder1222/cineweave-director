"""Houdini discovery and explicit SOP export. Cache planning runs in stock Python."""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path


def caches(job, base, ident, sha):
    layers = []
    used = set()
    for c in job["fx"].get("caches", []):
        name = ident(c["id"])
        if name.lower() in used:
            raise ValueError("duplicate cache layer")
        used.add(name.lower())
        path = Path(c["file"])
        if (
            path.is_absolute()
            or path.drive
            or ".." in path.parts
            or "#" in str(path.parent)
        ):
            raise ValueError("cache must be below job directory")
        layer = {"id": name, "files": {}}
        if path.suffix == ".abc" and "#" not in path.name and set(c) == {"id", "file"}:
            layer["type"] = "abc"
            files = [(path, "mesh.abc")]
            magic = b"Ogawa"
        elif (
            re.fullmatch(r"[^#]*####\.vdb", path.name)
            and set(c) == {"id", "file", "up"}
            and c["up"] in ("Z", "Y")
        ):
            layer.update(type="vdb", up=c["up"])
            files = (
                (
                    path.with_name(path.name.replace("####", f"{i:04d}")),
                    f"density_{i:06d}.vdb",
                )
                for i in range(job["start"], job["end"] + 1)
            )
            magic = b" BDV"
        else:
            raise ValueError("use Ogawa .abc or ####.vdb with up Y or Z")
        for src, target in files:
            file = (base / src).resolve()
            if not file.is_relative_to(base) or not file.is_file():
                raise ValueError("missing or external cache: " + str(src))
            with file.open("rb") as f:
                if f.read(len(magic)) != magic or file.stat().st_size < 64:
                    raise ValueError("invalid cache header: " + str(src))
            layer["files"][target] = {
                "source": src.as_posix(),
                "sha256": sha(file),
                "bytes": file.stat().st_size,
            }
        layers.append(layer)
    return layers


def localize(layers, base, dest, sha, staged):
    for c in layers:
        folder = dest / "fx" / c["id"]
        if folder.resolve() != folder:
            raise ValueError("redirected cache output")
        folder.mkdir(parents=True, exist_ok=True)
        for target, item in c["files"].items():
            file = folder / target
            if file.is_symlink():
                raise ValueError("redirected cache file")
            if not file.exists() and not staged:
                src = (base / item["source"]).resolve()
                if not src.is_relative_to(base):
                    raise ValueError("cache escaped project")
                with src.open("rb") as inp, file.open("xb") as out:
                    shutil.copyfileobj(inp, out)
            if not file.is_file() or sha(file) != item["sha256"]:
                raise ValueError("staged cache missing or changed: " + str(file))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("action", choices=["doctor", "vdb"])
    p.add_argument("job", type=Path, nargs="?")
    p.add_argument("--hip", type=Path)
    p.add_argument("--sop")
    p.add_argument("--layer")
    p.add_argument("--execute", action="store_true")
    a = p.parse_args()
    hython = shutil.which(os.getenv("CW_HYTHON") or "hython")
    if a.action == "doctor":
        print(
            json.dumps(
                {
                    "hython": hython,
                    "license": "not_checked",
                    "blender": shutil.which(os.getenv("CW_BLENDER") or "blender"),
                }
            )
        )
        return
    if not (
        a.job
        and a.hip
        and a.hip.is_file()
        and a.hip.suffix.lower() in (".hip", ".hiplc", ".hipnc")
        and a.sop
        and a.sop.startswith("/obj/")
        and a.layer
    ):
        p.error("vdb requires job --hip trusted.hip --sop /obj/.../OUT --layer id")
    sys.dont_write_bytecode = True
    sys.path.insert(
        0, str(Path(__file__).resolve().parents[2] / "cineweave-fx" / "scripts")
    )
    from cues import compile_cues

    job = json.loads(a.job.read_text("utf-8-sig"))
    plan = compile_cues(job)
    matches = [x for x in job["fx"].get("caches", []) if x["id"] == a.layer]
    if len(matches) != 1 or matches[0].get("up") not in ("Y", "Z"):
        p.error("select a single volume layer")
    path = Path(matches[0]["file"])
    if (
        path.drive
        or path.is_absolute()
        or ".." in path.parts
        or not re.fullmatch(r"[^#]*####\.vdb", path.name)
        or path.parent == Path(".")
        or "#" in str(path.parent)
    ):
        p.error("use new-subfolder/smoke.####.vdb")
    base = a.job.resolve().parent
    folder = (base / path.parent).resolve()
    if not folder.is_relative_to(base) or folder.exists():
        p.error("select a new cache directory within the shot")
    request = {
        "hip": str(a.hip.resolve()),
        "sop": a.sop,
        "plan": plan,
        "folder": str(folder),
        "pattern": path.name,
    }
    print(
        json.dumps({"hython": hython, "execute": a.execute, **request}, indent=2),
        flush=True,
    )
    if a.execute:
        if not hython:
            p.error("set CW_HYTHON to a licensed hython executable")
        subprocess.run(
            [hython, Path(__file__).with_name("export_vdb.py"), json.dumps(request)],
            check=True,
        )


if __name__ == "__main__":
    main()
