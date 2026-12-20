"""Read-only source catalog. Only whitelisted job fields are copied."""

import argparse
import hashlib
import json
import os
import struct
from pathlib import Path


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def inspect(p):
    with p.open("rb") as f:
        magic, v, size, n, typ = struct.unpack("<4s4I", f.read(20))
        if (
            magic != b"glTF"
            or v != 2
            or size != p.stat().st_size
            or typ != 0x4E4F534A
            or n > 64000000
        ):
            raise ValueError("Invalid GLB 2 header or oversized JSON")
        if n % 4 or n + 20 > size:
            raise ValueError("Bad JSON chunk length")
        d = json.loads(f.read(n))
        if d.get("asset", {}).get("version") != "2.0":
            raise ValueError("Expected glTF 2.0")
        binary = 0
        while f.tell() < size:
            length, chunk = struct.unpack("<II", f.read(8))
            if length % 4 or f.tell() + length > size:
                raise ValueError("Truncated GLB chunk")
            if chunk == 0x004E4942:
                binary = length
            f.seek(length, 1)
        buffers = d.get("buffers", [])
        if (
            buffers
            and "uri" not in buffers[0]
            and not 0 <= binary - buffers[0]["byteLength"] <= 3
        ):
            raise ValueError("Missing or truncated embedded buffer")
        for v in d.get("bufferViews", []):
            if (
                v.get("byteOffset", 0) + v["byteLength"]
                > buffers[v["buffer"]]["byteLength"]
            ):
                raise ValueError("Buffer view outside declared limits")
    ps = [q for m in d.get("meshes", []) for q in m["primitives"]]

    def count(q):
        return d["accessors"][
            q["indices"] if "indices" in q else q["attributes"]["POSITION"]
        ]["count"]

    return dict(
        **{
            k: len(d.get(k, []))
            for k in ("meshes", "skins", "animations", "materials", "images")
        },
        primitives=len(ps),
        triangles=sum(count(q) // 3 for q in ps if q.get("mode", 4) == 4),
        other_modes=sum(q.get("mode", 4) != 4 for q in ps),
        external=any(
            v.get("uri") and not v["uri"].startswith("data:")
            for k in ("buffers", "images")
            for v in d.get(k, [])
        ),
    )


def inventory(root):
    entries = []
    seen = {}
    for folder, dirs, files in os.walk(root):
        dirs[:] = sorted(
            k
            for k in dirs
            if k
            not in (
                ".agents",
                ".git",
                ".tripo",
                ".cw3d",
                ".build",
                "node_modules",
                "__pycache__",
                "_refine",
                "_work",
            )
            and not (Path(folder) / k).is_symlink()
        )
        if "lock.json" in files and "status.json" in files:
            dirs.clear()
            continue
        for name in sorted(files):
            p = Path(folder) / name
            if (
                p.suffix.lower() not in (".glb", ".blend", ".humanoit")
                or p.is_symlink()
            ):
                continue
            r = {
                "file": p.relative_to(root).as_posix(),
                "visual_review": "unknown",
                "rights": "unverified",
            }
            entries.append(r)
            try:
                h = digest(p)
                r.update(sha256=h, bytes=p.stat().st_size)
                if h in seen:
                    r["duplicate_of"] = seen[h]
                else:
                    seen[h] = r["file"]
                if p.suffix.lower() == ".glb":
                    r.update(inspect(p))
                t = p.with_name("task.json")
                if t.is_file() and name == "model.glb":
                    j = json.loads(t.read_text("utf-8-sig"))
                    r["task"] = {
                        k: j[k]
                        for k in ("type", "status", "task_id", "credits_consumed")
                        if k in j
                    }
                    r["task"]["version"] = (j.get("input") or {}).get("model_version")
            except (
                OSError,
                ValueError,
                KeyError,
                IndexError,
                TypeError,
                AttributeError,
                struct.error,
            ) as e:
                r["error"] = str(e)[:180]
    return {
        "files": len(entries),
        "unique": len(seen),
        "errors": sum("error" in r for r in entries),
        "assets": entries,
    }


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("root", type=Path)
    a.add_argument("out", type=Path)
    x = a.parse_args()
    if not x.root.is_dir():
        a.error("root directory missing")
    data = inventory(x.root.resolve())
    x.out.parent.mkdir(parents=True, exist_ok=True)
    with x.out.open("x", encoding="utf8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    print({k: v for k, v in data.items() if k != "assets"})
    if data["errors"]:
        raise SystemExit(2)
