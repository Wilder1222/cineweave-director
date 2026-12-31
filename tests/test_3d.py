"""Director production checks. Set CW_BLENDER to Blender 5.3 for render tests."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import wave
from pathlib import Path

from PIL import Image

SKILL = (
    Path(__file__).resolve().parents[1] / "skills/cineweave-director/production/cineweave-3d"
)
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

    def cli(self, *args, code=0, script=CLI):
        r = subprocess.run(
            [sys.executable, "-X", "utf8", script, *args],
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

    def test_empty_version_probe(self):
        import runpy
        from unittest.mock import patch

        self.job()
        with patch.object(sys, "path", [str(CLI.parent), *sys.path]), patch.object(
            sys, "argv", [str(CLI), str(self.root / "job.json"), "--plan",
                          "--blender", sys.executable]
        ), patch.object(sys, "dont_write_bytecode", True), patch.object(
            subprocess, "check_output", side_effect=[" ", ""]
        ) as probe:
            with self.assertRaisesRegex(ValueError, "No version output"):
                runpy.run_path(str(CLI), run_name="__main__")
            self.assertEqual(probe.call_count, 2)
            self.assertFalse((self.root / ".cw3d").exists())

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

    def test_fx_and_layout(self):
        spec = read(SKILL.parent / "cineweave-fx/assets/shot.json")
        self.write("fx.json", spec)
        plan = json.loads(self.cli("fx", "fx.json"))
        self.assertEqual(plan["simulation_start"], -3)
        self.assertEqual(plan["events"][0]["last"], 7)
        self.assertIn(8, plan["checks"])
        spec["fx"]["cues"][0]["duration"] = 14
        self.write("fx.json", spec)
        self.assertIn("outside shot", self.cli("fx", "fx.json", code=1))
        sample = SKILL.parent / "cineweave-procedural/assets/path.json"
        result = self.cli("procedural", sample)
        self.assertEqual(result, self.cli("procedural", sample))
        pts = json.loads(result)["instances"]
        self.assertEqual(len(pts), 8)
        self.assertEqual(pts[4]["location"], [4, 0, 0])
        self.assertAlmostEqual(pts[4]["yaw"], 1.57079633)
        self.write("bad.json", read(sample) | {"spacing": 0})
        self.assertIn("spacing", self.cli("procedural", "bad.json", code=1))

    def test_houdini_plan(self):
        self.assertEqual(
            json.loads(self.cli("houdini", "doctor"))["license"], "not_checked"
        )
        (self.root / "test.hip").touch()
        layer = {"id": "Fog", "file": "export/mist.####.vdb", "up": "Y"}
        self.job(fx={"caches": [layer]})
        plan = json.loads(
            self.cli(
                "houdini",
                "vdb",
                "job.json",
                "--hip",
                "test.hip",
                "--layer",
                "Fog",
                "--sop",
                "/obj/fog/OUT",
            )
        )
        self.assertFalse(plan["execute"])
        self.assertFalse((self.root / "export").exists())
        for name, issue in (
            ("export/mist.####.vdb", "missing"),
            ("../mist.####.vdb", "below job"),
            ("mist.$F.vdb", "####.vdb"),
        ):
            self.job(fx={"caches": [layer | {"file": name}]})
            self.assertIn(
                issue,
                self.cli("job.json", "--plan", "--blender", sys.executable, code=1),
            )
        (self.root / "bad.abc").write_bytes(b"not an archive")
        self.job(fx={"caches": [{"id": "Foo", "file": "bad.abc"}]})
        self.assertIn(
            "invalid cache header",
            self.cli("job.json", "--plan", "--blender", sys.executable, code=1),
        )

    @unittest.skipUnless(
        os.environ.get("CW_BLENDER")
        and shutil.which("ffmpeg")
        and shutil.which("ffprobe"),
        "requires Blender and FFmpeg",
    )
    def test_fx_roundtrip(self):
        b = [
            os.environ["CW_BLENDER"],
            "-b",
            "--factory-startup",
            "-Y",
            "--python-exit-code",
            "1",
        ]

        def blender(*args):
            run = subprocess.run(
                [*b, *args], cwd=self.root, capture_output=True, check=False
            )
            self.assertEqual(run.returncode, 0, run.stdout[-900:] + run.stderr[-900:])

        blender(
            "-P", SKILL.parent / "cineweave-houdini/scripts/fixture.py", "--", "sample"
        )
        job = "sample/job.json"
        cfg = read(self.root / job)
        self.write(
            job,
            cfg
            | {
                "start": 7,
                "end": 9,
                "fx": cfg["fx"]
                | {"cues": [{"id": "hit", "at": 8, "duration": 1, "kind": "rbd"}]},
            },
        )
        self.cli(job)
        folder = self.root / ".cw3d/FX_CHECK/v001"
        report = read(folder / "review.json")
        self.assertEqual(report["fx"]["instances"], 5)
        self.assertEqual([c["files"] for c in report["fx"]["layers"]], [1, 3])
        self.cli("board", ".cw3d", "--out", "board.html")
        self.assertIn("Mist", (self.root / "board.html").read_text("utf8"))
        self.cli("board", str(folder), "--out", "single.html")
        self.assertIn("Mist", (self.root / "single.html").read_text("utf8"))
        self.assertIn(
            "No shot", self.cli("board", "sample", "--out", "empty.html", code=2)
        )
        copied = shutil.copytree(folder, self.root / "portable")
        (folder / "fx/Chip/mesh.abc").write_bytes(b"bad")
        self.assertIn("staged cache", self.cli(job, code=1))
        (self.root / "sample/mist.0008.vdb").rename(self.root / "held.vdb")
        self.assertIn("missing", self.cli(job, "--plan", code=1))
        blender(
            str(copied / "scene.blend"),
            "--python-expr",
            "import bpy as b, pathlib; paths=list(b.utils.blend_paths(absolute=True,packed=False)); root=pathlib.Path(b.data.filepath).parent; assert len(paths)>=3 and all(pathlib.Path(p).resolve().is_relative_to(root) and pathlib.Path(p).is_file() for p in paths),paths",
        )
        blender(
            "--python-expr",
            "import openvdb as v;g=v.FloatGrid();g.name='other';g.fill((0,0,0),(2,2,2),1);v.write('sample/mist.0008.vdb',grids=[g])",
        )
        self.assertIn(
            "FloatGrid density", self.cli(job, "--stage", "--out", "wrong-grid", code=1)
        )

    @unittest.skipUnless(os.environ.get("CW_BLENDER"), "requires Blender")
    def test_factory_scene_dependencies(self):
        Image.new("RGB", (4, 4)).save(self.root / "missing.png")
        subprocess.run(
            [
                os.environ["CW_BLENDER"],
                "-b",
                "--factory-startup",
                "-Y",
                "--python-exit-code",
                "1",
                "--python-expr",
                (
                    "import bpy as b, os; b.ops.wm.save_as_mainfile(filepath=os.path.abspath('clean.blend')); "
                    "im=b.data.images.load(os.path.abspath('missing.png')); im.use_fake_user=True; "
                    "b.ops.wm.save_as_mainfile(filepath=os.path.abspath('linked.blend'))"
                ),
            ],
            cwd=self.root,
            capture_output=True,
            check=True,
        )
        (self.root / "missing.png").unlink()
        self.job(scene="clean.blend", cast=[], max_glb_triangles=1)
        cfg = read(self.root / "job.json")
        del cfg["max_glb_triangles"]
        self.write("job.json", cfg)
        self.cli("job.json", "--stage")
        self.write("job.json", cfg | {"scene": "linked.blend", "version": "v002"})
        self.assertIn(
            "Pack or localize dependencies", self.cli("job.json", "--stage", code=1)
        )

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

    def test_proof_arguments(self):
        self.job(seed=True)
        self.assertIn("seed", self.cli("job.json", "--plan", code=1))
        self.job()
        self.assertIn("--at", self.cli("job.json", "--at", "6", code=1))
        self.assertIn("--at", self.cli("job.json", "--proof", "clay", "--at", "25", code=1))
        self.cli("job.json", "--stage", "--proof", "final", code=2)
        self.assertFalse((self.root / ".cw3d").exists())

    @unittest.skipUnless(os.environ.get("CW_BLENDER"), "requires Blender")
    def test_proof_compare(self):
        cfg = dict(
            start=1, end=5, review_frames=[2], samples=1, seed=17,
            fx={"cues": [{"id": "hit", "at": 5, "duration": 1, "kind": "contact"}]},
        )
        self.job(**cfg)
        modes = ("wireframe", "final", "clay", "depth", "normal", "object_id")
        self.cli("job.json", "--proof", *modes, "--at", "2")
        shot = self.root / ".cw3d/PROBE"
        first = shot / "v001"
        self.assertFalse((first / "frames").exists())
        self.assertFalse((first / "review.mp4").exists())
        self.assertEqual(read(first / "status.json")["phase"], "staged")
        images = list(first.glob("proofs/*/*.png"))
        self.assertEqual(len(images), len(modes))
        pixels = set()
        for path in images:
            receipt = read(path.with_suffix(".json"))
            self.assertEqual(receipt["frame"], 2)
            self.assertEqual(receipt["capture"]["seed"], 17)
            with Image.open(path) as im:
                pixels.add(im.convert("RGB").tobytes())
        self.assertEqual(len(pixels), len(modes))
        self.cli("board", ".cw3d", "--out", "index.html")
        page = (self.root / "index.html").read_text("utf8")
        for mode in modes:
            self.assertIn(f"proofs/{mode}/000002.png", page)

        self.job(**cfg, version="v002")
        self.cli("job.json", "--proof", "clay")
        self.assertEqual(
            sorted(p.stem for p in shot.glob("v002/proofs/clay/*.png")),
            ["000001", "000002", "000003", "000004", "000005"],
        )
        args = ["--frame", "2", "--mode", "clay"]
        report = json.loads(self.cli("compare", first, shot / "v002", *args))
        self.assertEqual(report["capture_changes"], {})
        self.assertEqual(report["verdict"], "needs_visual_review")
        self.job(**cfg, version="v003", camera="Left")
        self.cli("job.json", "--proof", "clay", "--at", "2")
        diff = json.loads(self.cli("compare", first, shot / "v003", *args, code=2))
        self.assertIn("matrix", diff["capture_changes"])
        self.assertEqual(diff["capture_changes"]["camera"], ["Front", "Left"])
        (first / "proofs/clay/000002.png").write_bytes(b"bad")
        self.assertIn("Invalid proof", self.cli("compare", first, shot / "v002", *args, code=2))

    @unittest.skipUnless(os.environ.get("CW_BLENDER") and shutil.which("ffmpeg")
                         and shutil.which("ffprobe"), "requires Blender and FFmpeg")
    def test_production(self):
        for shot in ("A", "B"):
            self.job(id=shot, start=6, end=8, review_frames=[], samples=1)
            self.write(shot + ".json", read(self.root / "job.json"))
        with wave.open(str(self.root / "hit.wav"), "wb") as w:
            w.setparams((1, 2, 48000, 0, "NONE", "PCM"))
            w.writeframes(b"\x00\x20" * 1200)
        doc = dict(format="cineweave.production-job/v1", workId="Film", jobId="Cut1",
                   shots=["A.json", "B.json"],
                   audio=[dict(shot="B", frame=7, file="hit.wav")])
        self.write("cut.json", doc)
        plan = json.loads(self.cli("produce", "cut.json", "--plan"))
        self.assertEqual(plan["audio"][0]["sample"], 8000)
        self.assertFalse((self.root / ".cw3d").exists())
        self.cli("produce", "cut.json")
        base = self.root / ".cw3d/Film"
        folder = base / "jobs/Cut1"
        result = read(folder / "progress.json")
        self.assertEqual(result["phase"], "needs_visual_review")
        self.assertEqual(result["movie"]["audio_tracks"], 1)
        pcm = subprocess.check_output(["ffmpeg", "-v", "error", "-i", folder / "review.mp4",
                                       "-f", "s16le", "-ac", "1", "-"])
        import array
        samples = array.array("h", pcm)
        self.assertLess(max(map(abs, samples[:7500])), 100)
        self.assertGreater(max(map(abs, samples[8100:9000])), 1000)

        def screen(*args, code=0):
            return self.cli(folder, *args, code=code, script=CLI.with_name("screening.py"))

        report = json.loads(screen("--html", "初审.html"))
        self.assertEqual(report["shots"][1]["start"], 3)
        self.assertEqual(report["shots"][1]["first"], 6)
        self.assertEqual(report["verdict"], "needs_visual_review")
        self.assertNotIn(str(self.root), (self.root / "初审.html").read_text("utf8"))
        screen("--html", "初审.html", code=1)
        issue = dict(shot="B", frame=7, kind="audio", text="延迟一帧 </script>")
        notes = dict(format="cineweave.screening-notes/v1", cut=report["cut"], issues=[issue])
        self.write("notes.json", notes)
        args = ["--notes", "notes.json"]
        checked = json.loads(screen(*args, "--html", "批注.html"))
        self.assertEqual(checked["issues"][0]["timeline"], 4)
        self.assertEqual(checked["issues"][0]["check"], [6, 8])
        self.assertNotIn(issue["text"], (self.root / "批注.html").read_text("utf8"))
        self.write("notes.json", notes | {"cut": report["cut"] | {"jobId": "Cut0"}})
        self.assertIn("Stale", screen(*args, code=1))
        self.write("notes.json", notes | {"issues": [issue | {"frame": 9}]})
        self.assertIn("source frame", screen(*args, code=1))
        self.assertEqual(read(folder / "progress.json"), result)
        keep = base / "shots/A/v001/frames/000006.png"
        before = keep.stat().st_mtime_ns
        bad = base / "shots/B/v001/frames/000007.png"
        bad.write_bytes(b"bad")
        self.assertIn("Frame mismatch", screen(code=1))
        self.cli("produce", "cut.json")
        with Image.open(bad) as im:
            im.verify()
        self.assertEqual(keep.stat().st_mtime_ns, before)
        doc["audio"][0]["frame"] = 8
        self.write("cut.json", doc)
        self.assertIn("new jobId", self.cli("produce", "cut.json", code=1))
        doc["jobId"] = "Cut2"
        self.write("cut.json", doc)
        self.cli("produce", "cut.json")
        # A repaired PNG may have new metadata. Bind the review to the recovered cut.
        notes["cut"] = json.loads(screen())["cut"]
        self.write("notes.json", notes)
        args.extend(["--against", base / "jobs/Cut2"])
        revised = json.loads(screen(*args))["revision"]
        self.assertTrue(revised["audio_plan_changed"])
        self.assertEqual(revised["unchanged"], ["A", "B"])
        self.assertEqual(revised["unexpected"], [])
        issue["kind"] = "picture"
        self.write("notes.json", notes)
        review = json.loads(screen(*args))
        self.assertEqual(review["revision"]["unexpected"], ["audio mix"])
        self.assertEqual(review["revision"]["version_not_advanced"], ["B"])
        self.assertFalse(review["issues"][0]["pixels_changed"])
        doc["audio"][0]["frame"] = 9
        self.write("cut.json", doc)
        self.assertIn("outside shot", self.cli("produce", "cut.json", "--plan", code=1))

    def test_screening_candidates(self):
        from PIL.PngImagePlugin import PngInfo
        paths = []
        for i, gray in enumerate([0, 4, 10, 10, 10, 251, 255]):
            path = self.root / f"{i}.png"
            meta = PngInfo()
            meta.add_text("frame", str(i))
            Image.new("RGB", (4, 4), (gray,) * 3).save(path, pnginfo=meta)
            paths.append(str(path))
        script = (
            "import screening,json,sys; "
            "print(json.dumps(screening.scan([(p,None) for p in sys.argv[1:]], "
            "dict(shot='A',source_start=11),(4,4))[1]))"
        )
        data = subprocess.check_output([sys.executable, "-B", "-c", script, *paths], cwd=CLI.parent)
        self.assertEqual([(f["kind"], f["frame"], f["last"]) for f in json.loads(data)],
                         [("black", 11, 12), ("hold", 13, 15), ("white", 16, 17)])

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
        status = read(base / "status.json")
        self.cli("job.json", "--proof", "wireframe", "--at", "0")
        self.assertEqual(status, read(base / "status.json"))
        self.assertEqual(keep.stat().st_mtime_ns, before)
        self.cli("board", ".cw3d", "--out", "index.html")
        page = (self.root / "index.html").read_text("utf8")
        for item in ("reference.png", "000001.png", "review.mp4"):
            self.assertIn(item, page)
        self.job(samples=2)
        self.assertIn("new version", self.cli("job.json", code=1))


if __name__ == "__main__":
    unittest.main(verbosity=2)
