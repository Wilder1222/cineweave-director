"""Read the CineWeave G5 workbook without updating editorial or approval state."""

import argparse
import json
import subprocess
from fractions import Fraction
from pathlib import Path

from PIL import Image


def read(p):
    def unique(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError("duplicate JSON key")
        return result
    def reject(value):
        raise ValueError("invalid JSON number: " + value)
    return json.loads(p.read_text("utf-8-sig"), object_pairs_hook=unique, parse_constant=reject)


def frame(value, minimum=0):
    return type(value) is int and minimum <= value <= 2**53 - 1


def source_window(node, issues, pending):
    """Same half-open source and cut coordinates as check-video-plan.mjs."""
    sid, timing = node["shotId"], node.get("timing")
    if "timing" not in node and "editMapping" not in node:
        return None  # Existing cut-only G5 worksheets do not describe generation.
    if (not isinstance(timing, dict) or not frame(timing.get("editFrames"), 1)
            or not frame(timing.get("headFrames")) or not frame(timing.get("tailFrames"))):
        issues.append(sid + " TIMING_FIELDS")
        return None
    start = timing["headFrames"]
    end = start + timing["editFrames"]
    if not frame(end + timing["tailFrames"]):
        issues.append(sid + " ARITHMETIC_RANGE")
        return None
    mode = "direct"
    if "editMapping" in node:
        mapping = node["editMapping"]
        source = mapping.get("sourceRange") if isinstance(mapping, dict) else None
        if (not isinstance(source, dict) or set(mapping) != {"mode", "sourceRange"}
                or mapping["mode"] not in ("trim", "retime")
                or set(source) != {"startFrame", "durationFrames"}
                or not frame(source["startFrame"], start) or not frame(source["durationFrames"], 1)
                or source["startFrame"] + source["durationFrames"] > end):
            issues.append(sid + " EDIT_MAPPING")
            return None
        start = source["startFrame"]
        end = start + source["durationFrames"]
        mode = mapping["mode"]
    if mode == "retime":
        pending.append(sid + " RETIME_REVIEW")
    elif end - start != node["endFrame"] - node["startFrame"]:
        issues.append(sid + " EDIT_DURATION_MISMATCH")
    cues = node.get("cues", [])
    if not isinstance(cues,list):
        issues.append(sid + " CUES")
        return [start,end]
    for cue in cues:
        if (not isinstance(cue, dict) or not frame(cue.get("startFrame"))
                or not frame(cue.get("endFrame"), cue["startFrame"] + 1)):
            issues.append(sid + " CUE_SHAPE")
        elif cue["startFrame"] < start or cue["endFrame"] > end:
            if cue.get("allowHandle") is True:
                pending.append(sid + " HANDLE_REVIEW " + str(cue.get("id")))
            else:
                issues.append(sid + " CUE_OUTSIDE_CUT " + str(cue.get("id")))
    return [start, end]


def index(rows, key):
    result = {}
    for r in rows:
        k = r[key]
        if k in result:
            raise ValueError("duplicate " + k)
        result[k] = r
    return result


def shot_groups(nodes):
    """Several adjacent video nodes can share one delivery shot and manifest."""
    plan, ids, last = {}, set(), None
    for node in nodes:
        if "shotId" not in node or str(node.get("type","")).startswith("image_"):
            continue
        sid = node["shotId"]
        if sid in plan and sid != last:
            raise ValueError("non-contiguous shot " + str(sid))
        if "id" in node:
            key = node["id"]
            if not isinstance(key,str) or not key.strip() or key in ids:
                raise ValueError("invalid or duplicate video node ID")
            ids.add(key)
        plan.setdefault(sid,[]).append(node)
        last = sid
    for group in plan.values():
        if len(group)>1 and not all("id" in n and "timing" in n and str(n.get("type","")).startswith("video_")
                                    for n in group):
            raise ValueError("duplicate shotId without distinct timed video nodes")
    return plan


def timebase(rate):
    if not frame(rate["numerator"], 1) or not frame(rate["denominator"], 1):
        raise ValueError("invalid frame rate")
    return Fraction(rate["numerator"], rate["denominator"])


def check(a):
    w = read(a.workbook)
    fps = timebase(w["frameRate"])
    if w.get("format") != "cineweave-video-workbook/v1" or fps <= 0:
        raise ValueError("unsupported workbook or fps")
    plan = shot_groups(w["nodes"])
    if not plan:
        raise ValueError("empty workbook")
    prev = index(read(a.manifest), "shotId") if a.manifest else {}
    reviews = read(a.review) if a.review else {}
    delivery = read(a.delivery) if a.delivery else {}
    cuts = index(delivery.get("shots", []), "id")
    rows = []
    issues = []
    pending = []
    cursor = 0
    for sid, nodes in plan.items():
        if not sid or Path(sid).name != sid or sid in (".", ".."):
            raise ValueError("bad shot ID")
        v = nodes[0]
        start, end = v["startFrame"], nodes[-1]["endFrame"]
        segments = []
        for node in nodes:
            a0, b0 = node["startFrame"], node["endFrame"]
            if not frame(a0) or not frame(b0, 1):
                raise ValueError("CUT_RANGE: frame numbers must be nonnegative safe integers")
            if a0 != cursor or b0 <= a0:
                issues.append(sid + " invalid cut or gap")
            cursor = b0
            segments.append(dict(node=node.get("id"), start=a0, end_exclusive=b0,
                                 source_window=source_window(node, issues, pending)))
        if a.delivery and (
            sid not in cuts
            or not frame(cuts[sid]["startFrame"]) or not frame(cuts[sid]["endFrame"],1)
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
            "source_window": segments[0]["source_window"] if len(segments) == 1 else None,
            "segments": segments,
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
            checks = [m for m in reviews.get("reviews", []) if m["shotId"] == sid]
            unresolved = [m.get("status") for m in checks if m.get("status") != "pass"
                          and not (m.get("status") == "not_applicable"
                                   and isinstance(m.get("observation"), str) and m["observation"].strip())]
            if checks and not any(m.get("status") == "pass" for m in checks):
                unresolved.append("no applicable pass")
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
        not frame(delivery["totalFrames"],1) or delivery["totalFrames"] != cursor
        or timebase(delivery["frameRate"]) != fps
        or list(cuts) != list(plan)
    ):
        issues.append("delivery mismatch")
    if set(prev) - set(plan):
        issues.append("unplanned preview shots")
    if a.review and (reviews["shotIds"] != list(plan)
                     or any(m["shotId"] not in plan for m in reviews["reviews"])):
        issues.append("review shot scope mismatch")
    report = {
        "work": w.get("workId"),
        "fps": str(fps),
        "total_frames": cursor,
        "seconds": float(cursor / fps),
        "shots": rows,
        "issues": issues,
        "pending": pending,
        "mediaVerified": False,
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
        "issues", issues, "pending", pending,
    )
    return 2 if issues else 0


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("workbook", type=Path)
    p.add_argument("out", type=Path)
    for k in ("manifest", "delivery", "review", "movie"):
        p.add_argument("--" + k, type=Path)
    try:
        raise SystemExit(check(p.parse_args()))
    except (KeyError, TypeError, ValueError, IndexError, OSError, ZeroDivisionError, subprocess.CalledProcessError) as error:
        p.exit(1, "无法核对时间线。" + str(error) + "\n")
