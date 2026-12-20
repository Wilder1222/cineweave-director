"""Read the CineWeave G5 workbook without updating editorial or approval state."""

import argparse
import json
import subprocess
from fractions import Fraction
from pathlib import Path

from PIL import Image


def read(p):
    return json.loads(p.read_text("utf-8-sig"))


def index(rows, key):
    result = {}
    for r in rows:
        k = r[key]
        if k in result:
            raise ValueError("duplicate " + k)
        result[k] = r
    return result


def check(a):
    w = read(a.workbook)
    rate = w["frameRate"]
    fps = Fraction(rate["numerator"], rate["denominator"])
    if w.get("format") != "cineweave-video-workbook/v1" or fps <= 0:
        raise ValueError("unsupported workbook or fps")
    plan = index([x for x in w["nodes"] if "shotId" in x], "shotId")
    if not plan:
        raise ValueError("empty workbook")
    prev = index(read(a.manifest), "shotId") if a.manifest else {}
    reviews = read(a.review) if a.review else {}
    delivery = read(a.delivery) if a.delivery else {}
    cuts = index(delivery.get("shots", []), "id")
    rows = []
    issues = []
    cursor = 0
    for sid, v in plan.items():
        if not sid or Path(sid).name != sid or sid in (".", ".."):
            raise ValueError("bad shot ID")
        start, end = v["startFrame"], v["endFrame"]
        if type(start) != int or type(end) != int:
            raise ValueError("Frame numbers must be integers")
        if start != cursor or end <= start:
            issues.append(sid + " invalid cut or gap")
        cursor = end
        if a.delivery and (
            sid not in cuts
            or (start, end) != (cuts[sid]["startFrame"], cuts[sid]["endFrame"])
        ):
            issues.append(sid + " cut mismatch")
        editorial = v.get("mode") in ("static_title", "title", "credits")
        r = {
            "shot": sid,
            "source_mode": v.get("mode"),
            "purpose": v.get("purpose"),
            "start": start,
            "end_exclusive": end,
            "blender_in": start + 1,
            "blender_out": end,
            "seconds": float((end - start) / fps),
            "route": "editorial" if editorial else "previs",
            "design_reviews": sum(
                m["shotId"] == sid for m in reviews.get("reviews", [])
            ),
            "visual_review": "pending",
        }
        if a.review and (sid not in reviews["shotIds"] or not r["design_reviews"]):
            issues.append(sid + " missing review")
        if a.review:
            unresolved = [
                m.get("status")
                for m in reviews.get("reviews", [])
                if m["shotId"] == sid and m.get("status") != "pass"
            ]
            if unresolved:
                issues.append(sid + " unresolved review: " + str(unresolved))
        if a.manifest and not editorial:
            if sid not in prev:
                issues.append(sid + " missing from manifest")
            else:
                p = prev[sid]
                folder = a.manifest.parent / sid
                frames = [
                    f
                    for f in folder.glob("*")
                    if f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")
                ]
                r["previs_images"] = len(frames)
                if len(frames) != p["frames"] or not frames:
                    issues.append(sid + " image count")
                if abs(r["seconds"] - p["duration"]) > 0.5 / float(fps):
                    issues.append(sid + " duration")
                for f in frames:
                    try:
                        with Image.open(f) as im:
                            im.load()
                    except OSError:
                        issues.append(sid + " unreadable " + f.name)
        rows.append(r)
    if a.delivery and (
        delivery["totalFrames"] != cursor
        or delivery["frameRate"] != rate
        or set(cuts) != set(plan)
    ):
        issues.append("delivery mismatch")
    if set(prev) - set(plan):
        issues.append("unplanned preview shots")
    report = {
        "work": w["workId"],
        "fps": str(fps),
        "total_frames": cursor,
        "seconds": float(cursor / fps),
        "shots": rows,
        "issues": issues,
    }
    if a.movie:
        raw = subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=duration,nb_frames,avg_frame_rate",
                "-of",
                "json",
                str(a.movie),
            ]
        )
        stream = json.loads(raw)["streams"][0]
        report["movie"] = stream
        if (
            Fraction(stream["avg_frame_rate"]) != fps
            or abs(float(stream["duration"]) - report["seconds"]) > 0.5 / float(fps)
            or int(stream.get("nb_frames", cursor)) != cursor
        ):
            issues.append("movie timing")
    a.out.parent.mkdir(parents=True, exist_ok=True)
    with a.out.open("x", encoding="utf8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(
        "shots",
        len(rows),
        "editorial",
        sum(r["route"] == "editorial" for r in rows),
        "issues",
        issues,
    )
    return 2 if issues else 0


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("workbook", type=Path)
    p.add_argument("out", type=Path)
    for k in ("manifest", "delivery", "review", "movie"):
        p.add_argument("--" + k, type=Path)
    raise SystemExit(check(p.parse_args()))
