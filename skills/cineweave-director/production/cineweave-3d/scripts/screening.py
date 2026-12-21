"""Inspect a finished local cut, export an offline player and check a revision."""
import argparse
from fractions import Fraction
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import quote

from PIL import Image

sys.dont_write_bytecode = True
import cw
import production
import proof


def require(condition, message):
    if not condition:
        raise ValueError(message)


def scan(paths, row, size):
    """Compare decoded pixels, ignoring PNG metadata. Never mark a take approved."""
    pixels, flags = [], []
    runs = {}
    for offset, (path, _) in enumerate(paths):
        frame = row["source_start"] + offset
        with Image.open(path) as image:
            require(image.format == "PNG" and image.size == size, "Wrong frame dimensions or type")
            rgb = image.convert("RGB")
            digest = hashlib.sha256(rgb.tobytes()).hexdigest()
            low, high = rgb.convert("L").getextrema()
        for kind, active in (("black", high <= 4), ("white", low >= 251),
                             ("hold", bool(pixels) and pixels[-1] == digest)):
            if active:
                runs.setdefault(kind, frame - int(kind == "hold"))
            elif kind in runs:
                flags.append((kind, runs.pop(kind), frame - 1))
        pixels.append(digest)
    flags.extend((kind, start, frame) for kind, start in runs.items())
    return pixels, [dict(kind=k, shot=row["shot"], frame=a, last=b) for k, a, b in flags
                    if k != "hold" or b - a >= 2]


def inspect(folder):
    folder = folder.resolve()
    plan = cw.read(folder / "plan.json")
    state = cw.read(folder / "progress.json")
    require(not (folder / "busy").exists() and state["phase"] == "needs_visual_review",
            "Expected an idle finished cut")
    require(plan["format"] == "cineweave.production-job/v1"
            and production.fingerprint(plan) == state["plan"]
            and all(cw.ident(plan[k]) == state[k] for k in ("workId", "jobId"))
            and plan["shots"] and len(plan["shots"]) == len(state["shots"])
            and set(plan["proofs"]) <= set(proof.MODES)
            and Fraction(plan["fps"]) > 0, "Invalid production plan")
    movie = folder / "review.mp4"
    require(state["movie"]["file"] == movie.name and cw.sha(movie) == state["movie"]["sha256"],
            "Movie mismatch")
    root = folder.parent.parent / "shots"
    rows, flags, pixels = [], [], {}
    cursor = 0
    for row, status in zip(plan["shots"], state["shots"]):
        key, version = cw.ident(row["shot"]), row["version"]
        require(key not in pixels and key == status["shot"]
                and re.fullmatch(r"v[0-9]{3,}", version)
                and status["phase"] == "needs_visual_review"
                and row["start"] == cursor < row["end"], "Invalid shot or timeline")
        dest = root / key / version
        require(folder.parent.parent in dest.resolve().parents, "Shot outside work")
        paths = production.inspect_shot(dest, row)
        config = cw.read(dest / "lock.json")["config"]
        first = row["source_start"]
        last = first + len(paths) - 1
        require((config["id"], config["version"], config["start"], config["end"])
                == (key, version, first, last)
                and production.fingerprint([h for _, h in paths]) == status["sequence"],
                "Sequence mismatch")
        require(status["review_frames"] == cw.read(dest / "review.json")["frames"]
                and {first, last} <= set(status["review_frames"]), "Missing review frames")
        proofs = {}
        for frame in status["review_frames"]:
            require(type(frame) is int and first <= frame <= last, "Invalid review frame")
            for mode in plan["proofs"]:
                proof.verify(dest, mode, frame)
                name = f"{mode}/{frame:06d}"
                proofs[name] = cw.sha(dest / "proofs" / (name + ".png"))
        require(proofs == status.get("proofs", {}), "Proof mismatch")
        pixels[key], findings = scan(paths, row, (plan["width"], plan["height"]))
        flags.extend(findings)
        rows.append(dict(shot=key, version=version, start=cursor, end=row["end"],
                         first=first, last=last, review=status["review_frames"]))
        cursor = row["end"]
    require(cursor == plan["frames"] and not (folder / "busy").exists()
            and state == cw.read(folder / "progress.json"), "Incomplete or changing cut")
    identity = dict(workId=plan["workId"], jobId=plan["jobId"], plan=state["plan"],
                    movie=state["movie"]["sha256"], evidence=production.fingerprint(state["shots"]))
    report = dict(cut=identity, fps=plan["fps"], frames=cursor, shots=rows, candidates=flags,
                  proofs=plan["proofs"],
                  cues=[{k: c[k] for k in ("shot", "frame", "sample")} for c in plan["audio"]],
                  verdict="needs_visual_review")
    return report, plan, state, pixels


def notes_for(report, path):
    if not path:
        return []
    doc = cw.read(path)
    require(doc["format"] == "cineweave.screening-notes/v1" and doc["cut"] == report["cut"]
            and isinstance(doc["issues"], list), "Stale or invalid notes")
    shots = {s["shot"]: s for s in report["shots"]}
    issues = []
    for note in doc["issues"]:
        row = shots.get(note["shot"])
        frame = note["frame"]
        require(set(note) == {"shot", "frame", "kind", "text"}
                and row and type(frame) is int and row["first"] <= frame <= row["last"]
                and note["kind"] in ("picture", "audio")
                and isinstance(note["text"], str) and 0 < len(note["text"].strip()) <= 1000,
                "Invalid issue or source frame")
        issues.append(dict(shot=row["shot"], frame=frame, kind=note["kind"], text=note["text"].strip(),
                           timeline=row["start"] + frame - row["first"],
                           check=[max(row["first"], frame - 2), min(row["last"], frame + 2)]))
    return issues


def compare(original, revision, issues):
    report, plan, state, pixels = original
    other, new, progress, updated = revision
    require(plan["jobId"] != new["jobId"]
            and all(plan[k] == new[k] for k in ("workId", "fps", "frames", "width", "height", "proofs"))
            and [{k: v for k, v in row.items() if k != "version"} for row in report["shots"]]
            == [{k: v for k, v in row.items() if k != "version"} for row in other["shots"]],
            "Expected a new cut with matching timeline and review frames")
    targets = {n["shot"] for n in issues if n["kind"] == "picture"}
    changed, unchanged, unexpected, pending = [], [], [], []
    for i, (before, after) in enumerate(zip(plan["shots"], new["shots"])):
        key = before["shot"]
        differs = before["lock"] != after["lock"] or any(
            state["shots"][i].get(k) != progress["shots"][i].get(k) for k in ("sequence", "proofs"))
        (changed if differs else unchanged).append(key)
        if differs and key not in targets:
            unexpected.append(key)
        if key in targets and int(after["version"][1:]) <= int(before["version"][1:]):
            pending.append(key)
    for note in issues:
        if note["kind"] == "picture":
            key = note["shot"]
            index = note["frame"] - next(r["first"] for r in report["shots"] if r["shot"] == key)
            note["pixels_changed"] = pixels[key][index] != updated[key][index]
    sound = plan["audio"] != new["audio"]
    if sound and not any(n["kind"] == "audio" for n in issues):
        unexpected.append("audio mix")
    return dict(cut=other["cut"], shots=other["shots"], changed=changed, unchanged=unchanged,
                unexpected=unexpected, version_not_advanced=pending, audio_plan_changed=sound,
                candidates=other["candidates"], cues=other["cues"])


def media(folder, output):
    def url(path):
        return quote(Path(os.path.relpath(path.resolve(), output.parent.resolve())).as_posix())
    return dict(movie=url(folder / "review.mp4"), shots=url(folder.parent.parent / "shots"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    parser.add_argument("--notes", type=Path)
    parser.add_argument("--against", type=Path)
    parser.add_argument("--html", type=Path)
    args = parser.parse_args()
    original = inspect(args.job)
    report = original[0]
    report["issues"] = notes_for(report, args.notes)
    if args.against:
        require(report["issues"], "Comparison requires notes")
        report["revision"] = compare(original, inspect(args.against), report["issues"])
    if args.html:
        sources = [media(args.job, args.html)]
        if args.against:
            sources.append(media(args.against, args.html))
        page = Path(__file__).with_suffix(".html").read_text("utf8")
        data = json.dumps(dict(report=report, sources=sources), ensure_ascii=False).replace("<", "\\u003c")
        with args.html.open("x", encoding="utf8") as out:
            out.write(page.replace("/*SCREENING_DATA*/", data))
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, ZeroDivisionError) as error:
        sys.exit(str(error))
