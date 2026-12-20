"""Isolated project-skill checks. Set CW_BLENDER to also test the real renderer."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

SKILL = Path(__file__).resolve().parents[1] / ".agents/skills/cineweave-3d"
CLI = SKILL / "scripts/cw.py"
PROBE = SKILL / "assets/probe.json"


def read(p):
    return json.loads(p.read_text("utf8"))


class Pipeline(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "三维 test"
        self.root.mkdir()

    def cli(self, *args, code=0):
        r = subprocess.run(
            [sys.executable, "-X", "utf8", CLI, *args],
            cwd=self.root,
            encoding="utf8",
            capture_output=True,
            check=False,
        )
        self.assertEqual(r.returncode, code, r.stdout + r.stderr)
        return r.stdout + r.stderr

    def write(self, path, data):
        (self.root / path).write_text(json.dumps(data), "utf8")

    def job(self, **updates):
        cfg = read(PROBE)
        cfg["cast"][0]["file"] = str(SKILL / "assets/Probe.glb")
        self.write("job.json", cfg | updates)

    def test_plan_and_budget(self):
        # --plan only queries the executable's version. No Blender or network required.
        self.job()
        plan = json.loads(self.cli("job.json", "--plan", "--blender", sys.executable))
        self.assertGreater(plan["total_glb_triangles"], 0)
        self.job(max_glb_triangles=1)
        self.assertIn(
            "budget exceeded",
            self.cli("job.json", "--plan", "--blender", sys.executable, code=1),
        )
        self.job(review_frames=[-1])
        self.assertIn("review_frames", self.cli("job.json", "--plan", code=1))
        self.assertFalse((self.root / ".cw3d").exists())

    def test_catalog(self):
        src = (SKILL / "assets/Probe.glb").read_bytes()
        for f in ("model.glb", "copy.glb"):
            (self.root / f).write_bytes(src)
        self.write(
            "task.json",
            {"type": "test", "token": "DO_NOT_COPY", "input": {"url": "DO_NOT_COPY"}},
        )
        (self.root / "bad.glb").write_bytes(src[:-2])
        self.cli("catalog", ".", "out.json", code=2)
        report = read(self.root / "out.json")
        self.assertEqual(
            (report["files"], report["errors"], report["unique"]), (3, 1, 2)
        )
        self.assertEqual(sum("duplicate_of" in r for r in report["assets"]), 1)
        self.assertNotIn("DO_NOT_COPY", str(report))

    def test_timeline(self):
        self.write(
            "cut.json",
            {
                "format": "cineweave-video-workbook/v1",
                "workId": "test",
                "frameRate": {"numerator": 24, "denominator": 1},
                "nodes": [
                    {"shotId": "A", "startFrame": 0, "endFrame": 24},
                    {
                        "shotId": "B",
                        "mode": "static_title",
                        "startFrame": 24,
                        "endFrame": 48,
                    },
                ],
            },
        )
        (self.root / "A").mkdir()
        Image.new("RGB", (16, 16)).save(self.root / "A/1.png")
        self.write("prev.json", [{"shotId": "A", "duration": 1, "frames": 1}])
        self.cli("timeline", "cut.json", "out.json", "--manifest", "prev.json")
        a, b = read(self.root / "out.json")["shots"]
        self.assertEqual(
            (a["blender_in"], a["blender_out"], b["route"]), (1, 24, "editorial")
        )
        self.write(
            "g7.json",
            {
                "shotIds": ["A", "B"],
                "reviews": [
                    {"shotId": "A", "status": "fail"},
                    {"shotId": "B", "status": "pass"},
                ],
            },
        )
        self.cli("timeline", "cut.json", "blocked.json", "--review", "g7.json", code=2)
        self.assertIn("unresolved", str(read(self.root / "blocked.json")["issues"]))

    def test_tripo_offline(self):
        for name in ("right", "front", "left", "back"):
            Image.new("RGB", (8, 8), len(name) + ord(name[0])).save(
                self.root / (name + ".png")
            )
        self.cli("tripo", "views", ".", "--record", "plan.json", "--out", "remote")
        plan = read(self.root / "plan.json")
        self.assertEqual(
            [Path(i).stem for i in plan["argv"][3:7]],
            ["front", "left", "back", "right"],
        )
        self.assertTrue(plan["may_spend"])
        self.assertFalse((self.root / "remote").exists())

    @unittest.skipUnless(
        os.environ.get("CW_BLENDER")
        and shutil.which("ffmpeg")
        and shutil.which("ffprobe"),
        "requires Blender + FFmpeg",
    )
    def test_render_resume(self):
        Image.new("RGB", (10, 12)).save(self.root / "ref.png")
        self.job(reference="ref.png", end=2, review_frames=[1], samples=1)
        self.cli("job.json")
        base = self.root / ".cw3d/PROBE/v001"
        self.assertEqual(read(base / "review.json")["frames"], [0, 1, 2])
        self.assertEqual(read(base / "test.audit.json")["bones"], 3)
        self.cli("job.json", "--stage")
        self.assertEqual(read(base / "status.json")["phase"], "rendered")
        keep = base / "frames/000000.png"
        before = keep.stat().st_mtime_ns
        broken = base / "frames/000001.png"
        broken.write_bytes(b"bad")
        self.cli("job.json")
        with Image.open(broken) as im:
            im.verify()
        self.assertEqual(keep.stat().st_mtime_ns, before)
        self.assertEqual((base / "render.log").read_bytes().count(b"CW_FRAME"), 1)
        self.cli("board", ".cw3d", "--out", "index.html")
        page = (self.root / "index.html").read_text("utf8")
        for item in ("reference.png", "000001.png", "review.mp4"):
            self.assertIn(item, page)
        self.job(samples=2)
        self.assertIn("new version", self.cli("job.json", code=1))


if __name__ == "__main__":
    unittest.main(verbosity=2)
