"""CineWeave directory-local coordinator. Python 3.11+."""

import argparse
import hashlib
import importlib.util
import json
import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
import proof

HERE = Path(__file__).resolve().parent


def script(skill, file):
    return HERE.parents[1] / ("cineweave-" + skill) / "scripts" / file


def read(p):
    return json.loads(p.read_text("utf-8-sig"))


def save(p, obj):
    t = p.with_suffix(".part")
    t.write_text(json.dumps(obj, ensure_ascii=False, indent=2), "utf8")
    t.replace(p)


def sha(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def ident(v):
    if (
        not re.fullmatch(r"[a-zA-Z0-9][A-Za-z0-9_-]{0,60}", v)
        or v.lower() in ("scene", "con", "nul", "aux", "prn")
        or re.match("^(com|lpt)[0-9]$", v, re.IGNORECASE)
    ):
        raise ValueError("unsafe identifier: " + v)
    return v


def ffmpeg(folder, cfg):
    from PIL import Image

    w, h = cfg["width"], cfg["height"]
    paths = [
        folder / "frames" / f"{i:06d}.png" for i in range(cfg["start"], cfg["end"] + 1)
    ]
    for file in paths:
        with Image.open(file) as im:
            im.load()
            if im.size != (w, h):
                raise RuntimeError("invalid dimensions")
    if len(paths) == 1:
        return
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise RuntimeError("Frames retained. Install FFmpeg and ffprobe then resume.")
    path = folder / "review.part.mp4"
    from fractions import Fraction

    fps = Fraction(cfg["fps"]) / Fraction(str(cfg.get("fps_base", 1)))
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-framerate",
            str(fps),
            "-start_number",
            str(cfg["start"]),
            "-i",
            str(folder / "frames" / "%06d.png"),
            "-frames:v",
            str(len(paths)),
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(path),
        ],
        check=True,
    )
    stream = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=nb_frames,avg_frame_rate",
                "-of",
                "json",
                str(path),
            ]
        )
    )["streams"][0]
    if (
        int(stream["nb_frames"]) != len(paths)
        or Fraction(stream["avg_frame_rate"]) != fps
    ):
        raise RuntimeError("Timing mismatch")
    path.replace(folder / "review.mp4")


def run(a):
    cfg = read(a.job)
    base = a.job.resolve().parent
    allowed = {
        "id",
        "version",
        "scene",
        "cast",
        "camera",
        "start",
        "end",
        "fps",
        "fps_base",
        "width",
        "height",
        "samples",
        "device",
        "format",
        "editorial",
        "description",
        "reference",
        "rights",
        "max_glb_triangles",
        "review_frames",
        "fx",
        "seed",
    }
    if set(cfg) - allowed:
        raise ValueError("Unknown keys: " + str(set(cfg) - allowed))
    if not re.fullmatch("v[0-9]{3,}", cfg["version"]) or int(cfg["version"][1:]) < 1:
        raise ValueError("use v001 or higher")
    key = ident(cfg["id"]) + "/" + cfg["version"]
    if not (cfg.get("scene") or cfg.get("cast")):
        raise ValueError("empty shot")
    if cfg.get("format", "PNG") not in ("PNG", "OPEN_EXR"):
        raise ValueError("PNG or OPEN_EXR")
    if not isinstance(cfg["device"], str) or not cfg["device"].strip():
        raise ValueError("name a device")
    for k in ["width", "height", "fps", "samples", "start", "end"]:
        if type(cfg[k]) != int or cfg[k] < (0 if k == "start" else 1):
            raise ValueError("bad " + k)
    if cfg["start"] > cfg["end"] or cfg.get("fps_base", 1) <= 0:
        raise ValueError("bad range")
    if not isinstance(cfg.get("cast", []), list):
        raise TypeError("cast must be an array")
    if not math.isfinite(cfg.get("fps_base", 1)):
        raise ValueError("bad fps base")
    if "max_glb_triangles" in cfg and (
        type(cfg["max_glb_triangles"]) != int or cfg["max_glb_triangles"] < 1
    ):
        raise ValueError("max_glb_triangles must be a positive integer")
    samples = cfg.get("review_frames", [])
    if not isinstance(samples, list) or any(
        type(i) != int or not cfg["start"] <= i <= cfg["end"] for i in samples
    ):
        raise ValueError("review_frames must be within the shot")
    if "seed" in cfg and (type(cfg["seed"]) != int or not 0 <= cfg["seed"] <= 2147483647):
        raise ValueError("seed must be a nonnegative 32-bit signed integer")
    if a.at and (not a.proof or any(not cfg["start"] <= i <= cfg["end"] for i in a.at)):
        raise ValueError("--at requires --proof and frame numbers within the shot")
    blender = a.blender or os.getenv("CW_BLENDER") or shutil.which("blender")
    if not blender:
        raise ValueError("Set CW_BLENDER to blender executable")
    # A launcher can return success without forwarding the version banner.
    # Retry just the read-only probe. Never stage a job with an empty lock.
    for _ in range(2):
        banner = subprocess.check_output(
            [blender, "--version"], text=True, encoding="utf8", errors="replace"
        ).strip()
        if banner:
            version = banner.splitlines()[0]
            break
    else:
        raise ValueError(f"No version output from {blender} --version")
    lock = {"config": cfg, "blender": version, "inputs": {}, "tools": {}}

    def pin(k, file):
        p = (base / file).resolve()
        lock["inputs"][k] = sha(p)
        return p

    if "reference" in cfg:
        ref = pin("reference", cfg["reference"])
        from PIL import Image

        with Image.open(ref) as im:
            if im.format not in ("JPEG", "PNG", "WEBP"):
                raise ValueError("Use PNG/JPEG/WebP reference")
            im.verify()
            lock["reference_file"] = "reference." + im.format.lower()
    if "editorial" in cfg:
        cut = read(pin("editorial", cfg["editorial"]))
        from fractions import Fraction

        if cut["issues"] or Fraction(cut["fps"]) != Fraction(cfg["fps"]) / Fraction(
            str(cfg.get("fps_base", 1))
        ):
            raise ValueError("editorial timing unresolved")
        row = next((r for r in cut["shots"] if r["shot"] == cfg["id"]), None)
        if (
            not row
            or row["route"] != "previs"
            or (cfg["start"], cfg["end"]) != (row["blender_in"], row["blender_out"])
        ):
            raise ValueError("shot timing or route mismatch")
    scene = pin("scene", cfg["scene"]) if cfg.get("scene") else None
    if scene and scene.suffix.lower() != ".blend":
        raise ValueError("scene must be .blend")
    checker = script("humanoit", "check_glb.py")
    build = script("blender", "assemble.py")
    frames = script("render", "frames.py")
    cat = script("asset-library", "catalog.py")
    spec = importlib.util.spec_from_file_location("cw_catalog", cat)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    for p in (checker, build, frames, cat, Path(__file__), Path(proof.__file__)):
        lock["tools"][p.name] = sha(p)
    names = set()
    jobs = []
    lock["glb"] = {}
    for c in cfg.get("cast", []):
        name = ident(c["id"])
        if name.lower() in names:
            raise ValueError("duplicate cast ID")
        names.add(name.lower())
        model = pin("model/" + name, c["file"])
        kind = c["type"]
        if (
            kind not in ("static", "character", "probe")
            or model.suffix.lower() != ".glb"
        ):
            raise ValueError("invalid cast")
        if (
            set(c) - {"id", "file", "type", "scale", "location", "degrees"}
            or c.get("scale", 1) <= 0
        ):
            raise ValueError("cast settings")
        if not math.isfinite(c.get("scale", 1)):
            raise ValueError("non-finite scale")
        for attr in ("location", "degrees"):
            values = c.get(attr, [0, 0, 0])
            if (
                not isinstance(values, list)
                or len(values) != 3
                or not all(type(v) in (int, float) and math.isfinite(v) for v in values)
            ):
                raise ValueError("Expected XYZ for " + attr)
        glb = module.inspect(model)
        lock["glb"][name] = glb
        if glb["external"] or not glb["meshes"]:
            raise ValueError("Use a self-contained mesh GLB")
        if kind != "static" and not glb["skins"]:
            raise ValueError("No skin for " + name)
        jobs.append(
            (
                name,
                model,
                {"character": [], "probe": ["--probe"], "static": ["--static"]}[kind],
            )
        )
    lock["total_glb_triangles"] = sum(x["triangles"] for x in lock["glb"].values())
    if "max_glb_triangles" in cfg:
        if not jobs or any(x["other_modes"] for x in lock["glb"].values()):
            raise ValueError("GLB budget requires triangle meshes")
        if lock["total_glb_triangles"] > cfg["max_glb_triangles"]:
            raise ValueError("GLB triangle budget exceeded")
    if "fx" in cfg:

        def load_tool(skill, filename):
            path = script(skill, filename)
            lock["tools"][filename] = sha(path)
            spec = importlib.util.spec_from_file_location("cw_" + skill, path)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            return mod

        plan = load_tool("fx", "cues.py").compile_cues(cfg)
        samples = [*samples, *plan["checks"]]
        layout = load_tool("procedural", "layout.py").layout
        bridge = load_tool("houdini", "bridge.py")
        layouts = [layout(x) for x in cfg["fx"].get("layouts", [])]
        if len({x["id"].lower() for x in layouts}) != len(layouts):
            raise ValueError("duplicate layout")
        for item in layouts:
            if not any(
                c["id"] == item["source"]
                and c["type"] == "static"
                and not c.get("location")
                for c in cfg.get("cast", [])
            ):
                raise ValueError("layout requires a static cast source at origin")
        lock["fx"] = {
            "plan": plan,
            "layouts": layouts,
            "caches": bridge.caches(cfg, base, ident, sha),
        }
    checks = sorted(
        {cfg["start"], (cfg["start"] + cfg["end"]) // 2, cfg["end"], *samples}
    )
    dest = a.out.resolve() / key
    if a.out.resolve() not in dest.resolve().parents:
        raise ValueError("Output escapes root")
    if dest.exists() and (
        not (dest / "lock.json").is_file() or read(dest / "lock.json") != lock
    ):
        raise ValueError("Inputs, software or settings changed. Use a new version.")
    if a.plan:
        return lock
    dest.mkdir(parents=True, exist_ok=True)
    token = dest / "busy"
    with token.open("x") as f:
        f.write(str(os.getpid()))

    def launch(tag, file, args=(), source=None):
        cmd = [blender, "-b", "--factory-startup", "-Y"]
        if source:
            cmd.append(source)
        cmd += ["--python-exit-code", "1", "-P", file, "--", *args]
        log = dest / (tag + ".log")
        with log.open("wb") as f:
            r = subprocess.run(cmd, check=False, stdout=f, stderr=subprocess.STDOUT)
        if r.returncode:
            raise RuntimeError(
                "Blender error: "
                + str(log)
                + "\n"
                + log.read_bytes()[-900:].decode("utf8", "replace")
            )

    proof_running = False
    try:
        if (dest / "lock.json").exists() and read(dest / "lock.json") != lock:
            raise ValueError("Concurrent change to inputs")
        save(dest / "lock.json", lock)
        if "reference_file" in lock:
            target = dest / lock["reference_file"]
            if not target.exists():
                shutil.copyfile(ref, target)
            if sha(target) != lock["inputs"]["reference"]:
                raise ValueError("Reference changed")
        status = dest / "status.json"
        outputs = [
            n + suffix for n, _, _ in jobs for suffix in (".blend", ".audit.json")
        ] + ["scene.blend"]
        staged = dest / "staged.json"
        if "fx" in lock:
            bridge.localize(lock["fx"]["caches"], base, dest, sha, staged.exists())
        if staged.exists():
            if read(staged) != {x: sha(dest / x) for x in outputs}:
                raise ValueError("staged blend changed; make a new version")
        else:
            save(status, {"phase": "staging", "approval": "unreviewed"})
            if any((dest / k).exists() for k in outputs):
                raise ValueError("incomplete staging; preserve and use a new version")
            for name, p, opts in jobs:
                launch(
                    "import-" + name,
                    checker,
                    [
                        p,
                        "--out",
                        dest / (name + ".blend"),
                        "--fps",
                        str(cfg["fps"]),
                        "--fps-base",
                        str(cfg.get("fps_base", 1)),
                        *opts,
                    ],
                )
            launch("assemble", build, [dest], scene)
            save(staged, {x: sha(dest / x) for x in outputs})
            save(status, {"phase": "staged", "approval": "unreviewed"})
        if a.proof:
            # Diagnostic captures never change full-sequence status or frame files.
            proof_running = True
            indices = sorted(set(a.at or checks))
            modes = sorted(set(a.proof))
            launch("proof", frames, [json.dumps([modes, indices])], dest / "scene.blend")
            for idx in indices:
                for mode in modes:
                    proof.verify(dest, mode, idx)
            print(dest / "proofs", modes, indices, "needs_visual_review")
            return
        if a.stage:
            if status.is_file() and read(status)["phase"] == "rendered":
                print("Staging already complete", dest)
                return
            save(
                status,
                {
                    "phase": "staged",
                    "approval": "unreviewed",
                    "prior_frames_present": (dest / "frames").exists(),
                },
            )
            print(dest)
            return
        save(status, {"phase": "rendering", "approval": "unreviewed"})
        launch("render", frames, source=dest / "scene.blend")
        ext = "exr" if cfg.get("format") == "OPEN_EXR" else "png"
        receipts = []
        for i in range(cfg["start"], cfg["end"] + 1):
            p = dest / "frames" / f"{i:06d}.{ext}"
            m = read(p.with_suffix(".json"))
            if m["sha256"] != sha(p) or m["frame"] != i:
                raise ValueError("bad frame " + str(i))
            receipts.append(m)
        if ext == "png":
            ffmpeg(dest, cfg)
        qa = {
            "frames": checks,
            "warnings": [],
            "verdict": "needs_visual_review",
            "rights": "unverified",
            "assets": {},
        }
        if "fx" in lock:
            fx = lock["fx"]
            qa["fx"] = {
                "events": fx["plan"]["events"],
                "layers": [
                    {"id": c["id"], "type": c["type"], "files": len(c["files"])}
                    for c in fx["caches"]
                ],
                "instances": sum(len(l["instances"]) for l in fx["layouts"]),
            }
            if fx["plan"]["events"] and not fx["caches"]:
                qa["warnings"].append("FX cues only: no simulation cache supplied")
        for name, _, _ in jobs:
            data = read(dest / (name + ".audit.json"))
            qa["assets"][name] = data
            if data["actions"] and not any(
                lo <= cfg["end"] and hi >= cfg["start"]
                for lo, hi in data["actions"].values()
            ):
                qa["warnings"].append(
                    f"{name}: no action overlaps the shot; check NLA timing"
                )
            for metric in (
                "zero_weight",
                "non_unit_weight",
                "missing_uv_meshes",
                "negative_scale_meshes",
            ):
                if data[metric]:
                    qa["warnings"].append(f"{name}: {metric}={data[metric]}")
        if len(receipts) > 1 and len({r["sha256"] for r in receipts}) == 1:
            qa["warnings"].append(
                "Identical sequence: check intended hold or missing animation"
            )
        save(dest / "review.json", qa)
        report = {
            "phase": "rendered",
            "approval": "unreviewed",
            "frames": len(receipts),
            "backend": sorted({m["backend"] for m in receipts}),
            "render_seconds": round(sum(m["seconds"] for m in receipts), 2),
            "review_video": (dest / "review.mp4").exists(),
        }
        save(status, report)
        print(dest, report)
    except Exception as e:
        if proof_running:
            raise
        save(
            dest / "status.json",
            {"phase": "error", "reason": str(e)[:260], "approval": "unreviewed"},
        )
        raise
    finally:
        token.unlink(missing_ok=True)


if __name__ == "__main__":
    paths = {
        "houdini": script("houdini", "bridge.py"),
        "fx": script("fx", "cues.py"),
        "procedural": script("procedural", "layout.py"),
        "board": HERE / "board.py",
        "compare": HERE / "proof.py",
        "produce": HERE / "production.py",
        "roughcut": HERE / "candidate_cut.py",
        "screen": HERE / "screening.py",
        "timeline": HERE / "timeline.py",
        "catalog": script("asset-library", "catalog.py"),
        "tripo": script("tripo", "plan.py"),
    }
    if len(sys.argv) > 1 and sys.argv[1] in paths:
        raise SystemExit(
            subprocess.call(
                [sys.executable, "-X", "utf8", paths[sys.argv[1]], *sys.argv[2:]]
            )
        )
    parser = argparse.ArgumentParser(
        description="Run a locked 3D shot. Also: cw.py {produce,roughcut,screen,catalog,timeline,tripo,board,compare,houdini,fx,procedural} --help"
    )
    parser.add_argument("job", type=Path)
    parser.add_argument("--out", type=Path, default=Path(".cw3d"))
    parser.add_argument("--blender")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--plan", action="store_true")
    action.add_argument("--stage", action="store_true")
    action.add_argument("--proof", nargs="+", choices=proof.MODES, help="Capture PNG diagnostics only")
    parser.add_argument("--at", nargs="+", type=int, help="Exact proof frames (default: review set)")
    args = parser.parse_args()
    result = run(args)
    if args.plan:
        print(json.dumps(result, indent=2, ensure_ascii=False))
