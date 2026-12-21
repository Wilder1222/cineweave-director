"""Read-only check of selected proof files and recorded capture conditions."""

import argparse
import hashlib
import json
from pathlib import Path

MODES = ("wireframe", "clay", "final", "depth", "normal", "object_id")


def read(path):
    return json.loads(path.read_text("utf8"))


def verify(root, mode, frame):
    path = root / "proofs" / mode / f"{frame:06d}.png"
    receipt = read(path.with_suffix(".json"))
    with path.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    if (
        receipt["mode"] != mode
        or receipt["frame"] != frame
        or receipt["sha256"] != digest
        or not isinstance(receipt["capture"], dict)
        or not {"camera", "matrix", "projection", "lens", "resolution", "lights",
                "seed", "exposure", "fps"} <= receipt["capture"].keys()
    ):
        raise ValueError(f"Invalid proof: {path}")
    return receipt["capture"]


def changed(left, right):
    return sorted(k for k in left.keys() | right.keys()
                  if k not in left or k not in right or left[k] != right[k])


def compare(a):
    roots = [a.before.resolve(), a.after.resolve()]
    if roots[0] == roots[1] or any((p / "busy").exists() for p in roots):
        raise ValueError("Choose two distinct, idle job directories")
    locks = [read(p / "lock.json") for p in roots]
    configs = [lock["config"] for lock in locks]
    if configs[0]["id"] != configs[1]["id"]:
        raise ValueError("Shot ID mismatch")
    if any(not c["start"] <= a.frame <= c["end"] for c in configs):
        raise ValueError("Frame outside shot")
    settings = [verify(p, a.mode, a.frame) for p in roots]
    differences = changed(*settings)
    return {
        "shot": configs[0]["id"], "frame": a.frame, "mode": a.mode,
        "images": [str(p / "proofs" / a.mode / f"{a.frame:06d}.png") for p in roots],
        "capture_changes": {k: [s.get(k) for s in settings] for k in differences},
        "input_changes": changed(*(lock["inputs"] for lock in locks)),
        "config_changes": changed(*configs),
        "tool_changes": changed(*(lock["tools"] for lock in locks)),
        "verdict": "needs_visual_review",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--mode", choices=MODES, required=True)
    parser.add_argument("--frame", type=int, required=True)
    try:
        report = compare(parser.parse_args())
    except (OSError, ValueError, KeyError, TypeError) as err:
        parser.error(str(err))
    print(json.dumps(report, ensure_ascii=False, indent=2))
    raise SystemExit(2 if report["capture_changes"] or report["tool_changes"] else 0)
