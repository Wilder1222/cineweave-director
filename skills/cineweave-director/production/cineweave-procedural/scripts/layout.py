"""Sample a metric, Z-up open path. No DCC or third-party dependency."""

import argparse
import json
import math
import random
import re
from itertools import pairwise
from pathlib import Path


def layout(spec):
    if set(spec) - {"id", "source", "points", "spacing", "seed", "variation"}:
        raise ValueError("unknown layout setting")
    for k in ("id", "source"):
        if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,60}", spec[k]):
            raise ValueError("layout identifier")
    points = spec["points"]
    step = spec["spacing"]
    var = spec.get("variation", 0)
    seed = spec.get("seed", 0)

    def number(n):
        return type(n) in (int, float) and math.isfinite(n)

    if (
        not number(step)
        or step <= 0
        or not number(var)
        or not 0 <= var < 1
        or type(seed) != int
    ):
        raise ValueError("invalid spacing, seed or variation")
    if (
        not isinstance(points, list)
        or len(points) < 2
        or any(
            not isinstance(p, list) or len(p) != 3 or not all(number(x) for x in p)
            for p in points
        )
        or points[0] == points[-1]
    ):
        raise ValueError("use an open XYZ path")
    instances = []
    rng = random.Random(seed)
    distance = 0.0
    for i, (a, b) in enumerate(pairwise(points)):
        dx, dy, dz = [y - x for x, y in zip(a, b)]
        length = math.dist(a, b)
        if not math.isfinite(length) or math.hypot(dx, dy) < 1e-8:
            raise ValueError("vertical or degenerate segment")
        # An exact corner belongs to the outgoing segment.
        while True:
            pos = len(instances) * step - distance
            if pos >= length and not (
                i == len(points) - 2 and math.isclose(pos, length, rel_tol=1e-12)
            ):
                break
            if len(instances) >= 10000:
                raise ValueError("layout exceeds 10000 instances")
            t = min(1, max(0, pos / length))
            instances.append(
                {
                    "id": f"{spec['id']}_{len(instances):05d}",
                    "location": [x + d * t for x, d in zip(a, (dx, dy, dz))],
                    "yaw": math.atan2(dy, dx),
                    "scale": rng.uniform(1 - var, 1 + var),
                }
            )
        distance += length
    return {"source": spec["source"], "id": spec["id"], "instances": instances}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("spec", type=Path)
    parser.add_argument("--out", type=Path)
    a = parser.parse_args()
    data = json.dumps(
        layout(json.loads(a.spec.read_text("utf-8-sig"))), indent=2, allow_nan=False
    )
    if a.out:
        with a.out.open("x", encoding="utf8") as f:
            f.write(data)
    else:
        print(data)
