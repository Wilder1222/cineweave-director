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
import candidate_cut
from timeline import read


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


def inspect_candidates(folder):
    receipt = read(folder / "candidate-cut.json")
    plan = receipt["plan"]
    require(plan["format"] == candidate_cut.FORMAT and receipt["verdict"] == "needs_visual_review"
            and receipt["fingerprint"] == production.fingerprint(plan)
            and candidate_cut.identifier(plan["workId"]) and cw.ident(plan["jobId"])
            and Fraction(plan["fps"]) > 0 and plan["audioMode"] in ("source", "mix", "mute", "silent"),
            "Invalid candidate plan")
    candidate_cut.layout(plan["shots"], plan["frames"], {k: v["frames"] for k, v in plan["media"].items()})
    candidate_cut.check_shared_media(plan["shots"],plan["media"])
    movie = folder / "review.mp4"
    require(movie.resolve().parent == folder and receipt["movie"]["sha256"] == cw.sha(movie), "Movie mismatch")
    frames = folder / "frames"
    require(frames.resolve().parent == folder, "Frame folder outside cut")
    paths = []
    for i in range(plan["frames"]):
        p = frames / f"{i:06d}.png"
        require(p.resolve().parent == frames, "Frame outside cut")
        paths.append((p,cw.sha(p)))
    require(receipt["sequence"] == production.fingerprint([h for _,h in paths]), "Frame mismatch")
    rows, flags, pixels, status, clips, cues = [], [], {}, [], [], []
    for source in plan["shots"]:
        key, parts = source["shotId"], source["segments"]
        start, end = source["cut"]
        boundaries = sorted({v-start for p in parts for v in
                             (p["timelineWindow"][0], p["timelineWindow"][1]-1)})
        row = dict(shot=key, version=f"v{source['revision']:03d}", start=start, end=end,
                   first=0, last=end-start-1, review=boundaries, segments=parts)
        for cue in source.get("markers",[]):
            cues.append(dict(shot=key, frame=cue["timelineWindow"][0]-start, **cue))
        for at in source.get("breathingFrames",[]):
            cues.append(dict(shot=key, frame=at-start, track="breathing", timelineWindow=[at,at+1]))
        rows.append(row)
        pixels[key], findings = scan(paths[start:end], dict(shot=key, source_start=0), (plan["width"],plan["height"]))
        flags.extend(findings)
        status.append(dict(sequence=production.fingerprint(pixels[key])))
        clips.append(dict(shot=key, version=row["version"], lock=production.fingerprint(parts)))
    identity = dict(workId=plan["workId"], jobId=plan["jobId"], plan=receipt["fingerprint"],
                    movie=receipt["movie"]["sha256"], evidence=receipt["sequence"])
    report = dict(cut=identity, fps=plan["fps"], frames=plan["frames"], shots=rows, candidates=flags,
                  proofs=[], cues=cues, audioMode=plan["audioMode"], pending=plan["pending"],
                  verdict="needs_visual_review", mediaVerified=False, productionReady=False)
    return report, {**plan, "proofs": [], "shots": clips}, {"shots": status}, pixels


def inspect(folder):
    folder = folder.resolve()
    if (folder / "candidate-cut.json").is_file():
        require(not (folder / "progress.json").exists(), "Ambiguous cut")
        return inspect_candidates(folder)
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


def segment_at(row, frame):
    timeline = frame + row["start"] - row["first"]
    return next(p for p in row["segments"] if p["timelineWindow"][0] <= timeline < p["timelineWindow"][1])


def origin(row, frame):
    part = segment_at(row, frame)
    return dict(candidateId=part["candidateId"], segmentId=part["segmentId"], revision=int(row["version"][1:]),
                sourceFrame=part["sourceWindow"][0]+row["start"]+frame-part["timelineWindow"][0])


def notes_for(report, path):
    if not path:
        return []
    doc = read(path)
    require(doc["format"] == "cineweave.screening-notes/v1" and doc["cut"] == report["cut"]
            and isinstance(doc["issues"], list), "Stale or invalid notes")
    shots = {s["shot"]: s for s in report["shots"]}
    issues = []
    for note in doc["issues"]:
        row = shots.get(note["shot"])
        frame = note["frame"]
        fields = {"shot", "frame", "kind", "text"}
        if "audioMode" in report:
            fields.add("origin")
        require(set(note) == fields
                and row and type(frame) is int and row["first"] <= frame <= row["last"]
                and note["kind"] in ("picture", "audio")
                and isinstance(note["text"], str) and 0 < len(note["text"].strip()) <= 1000,
                "Invalid issue or source frame")
        first, last = row["first"], row["last"]
        extra = {}
        if "segments" in row:
            expected = origin(row,frame)
            require(production.fingerprint(note["origin"]) == production.fingerprint(expected), "Stale candidate or source frame")
            start, end = segment_at(row,frame)["timelineWindow"]
            first, last = start-row["start"], end-row["start"]-1
            extra["origin"] = expected
        issues.append(dict(shot=row["shot"], frame=frame, kind=note["kind"], text=note["text"].strip(),
                           timeline=row["start"] + frame - row["first"],
                           check=[max(first, frame - 2), min(last, frame + 2)], **extra))
    return issues


def compare_segments(report, other, before, after, issues):
    """Compare pixels in original segment coordinates even when the new split moves."""
    targets = {(n["shot"],n["origin"]["segmentId"]) for n in issues if n["kind"]=="picture"}
    changed, outside = [], []
    for old, new in zip(report["shots"],other["shots"]):
        shot = old["shot"]
        j = 0
        for part in old["segments"]:
            lo,hi = part["timelineWindow"]
            dirty, run = False, None
            for t in range(lo,hi):
                while t >= new["segments"][j]["timelineWindow"][1]:
                    j += 1
                updated = new["segments"][j]
                i = t-old["start"]
                if before[shot][i] != after[shot][i]:
                    dirty = True
                    if run is None:
                        run = [t,t+1]
                        changed.append(dict(shot=shot, segmentId=part["segmentId"], timelineWindow=run))
                    else:
                        run[1] = t+1
                else:
                    run = None
                dirty |= (part["candidateId"] != updated["candidateId"] or
                          part["sourceWindow"][0]-lo != updated["sourceWindow"][0]-updated["timelineWindow"][0])
            if dirty and (shot,part["segmentId"]) not in targets:
                outside.append(dict(shot=shot,segmentId=part["segmentId"],timelineWindow=[lo,hi]))
    return dict(changedFrameRanges=changed, unexpectedSegments=outside)


def compare(original, revision, issues):
    report, plan, state, pixels = original
    other, new, progress, updated = revision
    clips = "audioMode" in report
    ignore = {"version", "segments", "review"} if clips else {"version"}
    require(clips == ("audioMode" in other) and plan["jobId"] != new["jobId"]
            and all(plan[k] == new[k] for k in ("workId", "fps", "frames", "width", "height", "proofs"))
            and [{k: v for k, v in row.items() if k not in ignore} for row in report["shots"]]
            == [{k: v for k, v in row.items() if k not in ignore} for row in other["shots"]],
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
        if key in targets and (not clips or before["lock"] == after["lock"]) and int(after["version"][1:]) <= int(before["version"][1:]):
            pending.append(key)
    for note in issues:
        if clips:
            row = next(s for s in other["shots"] if s["shot"] == note["shot"])
            note["revisionOrigin"] = origin(row,note["frame"])
        if note["kind"] == "picture":
            key = note["shot"]
            index = note["frame"] - next(r["first"] for r in report["shots"] if r["shot"] == key)
            note["pixels_changed"] = pixels[key][index] != updated[key][index]
    sound = plan["audio"] != new["audio"] or plan.get("audioMode") != new.get("audioMode")
    if sound and not any(n["kind"] == "audio" for n in issues):
        unexpected.append("audio mix")
    detail = compare_segments(report,other,pixels,updated,issues) if clips else {}
    for part in detail.get("unexpectedSegments",[]):
        if part["shot"] in targets:
            unexpected.append(part["shot"]+"/"+str(part["segmentId"]))
    return dict(cut=other["cut"], shots=other["shots"], changed=changed, unchanged=unchanged,
                unexpected=unexpected, version_not_advanced=pending, audio_plan_changed=sound,
                candidates=other["candidates"], cues=other["cues"], **detail,
                **({"audioMode": other["audioMode"], "pending": other["pending"]} if clips else {}))


def media(folder, output):
    def url(path):
        return quote(Path(os.path.relpath(path.resolve(), output.parent.resolve())).as_posix())
    return dict(movie=url(folder / "review.mp4"), shots=url(folder / "frames" if
                (folder / "candidate-cut.json").is_file() else folder.parent.parent / "shots"))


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
    except (OSError, ValueError, KeyError, TypeError, IndexError, ZeroDivisionError) as error:
        sys.exit(str(error))
