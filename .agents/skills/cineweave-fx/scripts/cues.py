"""Compile artistic cues in the same inclusive timeline as cw.py. No simulation."""

import argparse
import json
import math
import re
from pathlib import Path


def compile_cues(job):
    start, end, fps = job["start"], job["end"], job["fps"]
    base = job.get("fps_base", 1)
    fx = job["fx"]
    if (
        not isinstance(fx, dict)
        or not fx
        or set(fx) - {"cues", "preroll", "caches", "layouts"}
    ):
        raise ValueError("invalid fx keys")
    for k in ("caches", "layouts", "cues"):
        if k in fx and not isinstance(fx[k], list):
            raise ValueError("expected array for " + k)
    warm = fx.get("preroll", 0)
    if (
        any(type(n) != int for n in (start, end, fps, warm))
        or not 0 <= start <= end
        or fps < 1
        or warm < 0
        or type(base) not in (float, int)
        or not math.isfinite(base)
        or base <= 0
    ):
        raise ValueError("invalid shot timing")
    events = []
    checks = {start, end, (start + end) // 2}
    ids = set()
    for cue in fx.get("cues", []):
        if set(cue) != {"id", "at", "duration", "kind"} or cue["kind"] not in (
            "contact",
            "pyro",
            "rbd",
            "particles",
            "fluid",
            "hold",
        ):
            raise ValueError("invalid cue")
        if (
            not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,60}", cue["id"])
            or cue["id"].lower() in ids
        ):
            raise ValueError("cue identifier must be unique")
        ids.add(cue["id"].lower())
        at, duration = cue["at"], cue["duration"]
        if (
            type(at) != int
            or type(duration) != int
            or duration < 1
            or not start <= at <= at + duration - 1 <= end
        ):
            raise ValueError("cue outside shot")
        last = at + duration - 1
        checks.update(
            i for i in (at - 1, at, at + 1, last, last + 1) if start <= i <= end
        )
        events.append(
            {**cue, "last": last, "seconds_from_in": (at - start) * base / fps}
        )
    return {
        "shot": job["id"],
        "simulation_start": start - warm,
        "in": start,
        "out": end,
        "fps": fps,
        "fps_base": base,
        "events": sorted(events, key=lambda x: x["at"]),
        "checks": sorted(checks),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("job", type=Path)
    p.add_argument("--out", type=Path)
    a = p.parse_args()
    doc = json.dumps(
        compile_cues(json.loads(a.job.read_text("utf-8-sig"))),
        indent=2,
        ensure_ascii=False,
    )
    if a.out:
        with a.out.open("x", encoding="utf8") as f:
            f.write(doc)
    else:
        print(doc)
