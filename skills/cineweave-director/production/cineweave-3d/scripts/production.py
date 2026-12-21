"""Local, sequential production runner for trusted CineWeave shot files."""
import argparse
import hashlib
import json
import math
import os
from fractions import Fraction
from pathlib import Path
import subprocess
import sys
import wave

sys.dont_write_bytecode = True
import cw
import proof


def fingerprint(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, allow_nan=False).encode()).hexdigest()


def prepare(args):
    doc = cw.read(args.manifest)
    base = args.manifest.resolve().parent
    if (doc["format"] != "cineweave.production-job/v1"
            or set(doc) - {"format", "workId", "jobId", "shots", "audio", "proofs"}
            or not isinstance(doc["shots"], list) or not doc["shots"]):
        raise ValueError("Expected production-job/v1 with ordered shots")
    work, job = cw.ident(doc["workId"]), cw.ident(doc["jobId"])
    root = args.out.resolve() / work
    folder = root / "jobs" / job
    if args.out.resolve() not in folder.resolve().parents:
        raise ValueError("Output escapes root")
    modes = doc.get("proofs", [])
    if not isinstance(modes, list) or not set(modes) <= set(proof.MODES):
        raise ValueError("Unknown proof modes")
    tools = {}
    for tool in ("ffmpeg", "ffprobe"):
        tools[tool] = subprocess.check_output([tool, "-version"], text=True, errors="replace").splitlines()[0]
    shots, ids, cursor = [], set(), 0
    for name in doc["shots"]:
        if not isinstance(name, str) or not name:
            raise ValueError("Shot must be a job JSON path")
        item = argparse.Namespace(job=base / name, out=root / "shots", blender=args.blender,
                                  plan=True, proof=None, at=None, stage=False)
        lock = cw.run(item)
        c = lock["config"]
        key = c["id"]
        if key.lower() in ids or c.get("format", "PNG") != "PNG":
            raise ValueError("Unique shot IDs and PNG required")
        ids.add(key.lower())
        fps = Fraction(c["fps"]) / Fraction(str(c.get("fps_base", 1)))
        spec = (str(fps), c["width"], c["height"])
        if shots and spec != common:
            raise ValueError("Mismatched frame rate or dimensions")
        common = spec
        end = cursor + c["end"] - c["start"] + 1
        row = dict(shot=key, version=c["version"], start=cursor, end=end,
                   source_start=c["start"], engine="Blender Cycles", blender=lock["blender"],
                   device=c["device"], lock=fingerprint(lock), inputs=lock["inputs"])
        shots.append((item, row))
        cursor = end
    audio = []
    if not isinstance(doc.get("audio", []), list):
        raise ValueError("audio must be a list")
    for cue in doc.get("audio", []):
        if set(cue) - {"file", "shot", "frame", "gain"}:
            raise ValueError("Unknown audio field")
        shot = next((r for _, r in shots if r["shot"] == cue["shot"]), None)
        frame, gain = cue["frame"], cue.get("gain", 1)
        if (not shot or type(frame) is not int or type(gain) not in (float, int)
                or not math.isfinite(gain) or not 0 <= gain <= 4):
            raise ValueError("Invalid cue shot, frame or gain")
        offset = shot["start"] + frame - shot["source_start"]
        if not shot["start"] <= offset < shot["end"]:
            raise ValueError("Audio cue outside shot")
        path = (base / cue["file"]).resolve()
        with wave.open(str(path), "rb") as wav:
            if not wav.getnframes() or wav.getnchannels() not in (1, 2):
                raise ValueError("Use nonempty mono/stereo PCM WAV")
        audio.append((path, dict(shot=cue["shot"], frame=frame, gain=gain,
                                 sample=round(offset * 48000 / fps), sha256=cw.sha(path))))
    plan = dict(format=doc["format"], workId=work, jobId=job, fps=str(fps), frames=cursor,
                width=common[1], height=common[2], proofs=modes, tools=tools,
                shots=[r for _, r in shots], audio=[r for _, r in audio],
                runner=cw.sha(Path(__file__)))
    return folder, shots, audio, plan


def assemble(folder, paths, audio, plan):
    fps = Fraction(plan["fps"])
    samples = round(len(paths) * 48000 / fps)
    tmp = folder / "pending.mp4"
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(fps),
           "-vcodec", "png", "-i", "pipe:0"]
    filters = []
    for i, (path, cue) in enumerate(audio, 1):
        if cw.sha(path) != cue["sha256"]:
            raise ValueError("Audio changed during production")
        cmd += ["-f", "wav", "-i", str(path)]
        filters.append(f"[{i}:a]aresample=48000,volume={cue['gain']},adelay={cue['sample']}S:all=1[a{i}]")
    cmd += ["-map", "0:v", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-c:v", "libx264", "-pix_fmt", "yuv420p"]
    if audio:
        inputs = "".join(f"[a{i+1}]" for i in range(len(audio)))
        filters.append(f"{inputs}amix=inputs={len(audio)}:normalize=0,apad,atrim=end_sample={samples}[mix]")
        cmd += ["-filter_complex", ";".join(filters), "-map", "[mix]", "-c:a", "aac", "-ar", "48000"]
    with subprocess.Popen([*cmd, "-movflags", "+faststart", str(tmp)], stdin=subprocess.PIPE) as proc:
        with proc.stdin:
            for path, digest in paths:
                data = path.read_bytes()
                if hashlib.sha256(data).hexdigest() != digest:
                    raise ValueError("Frame changed during assembly")
                proc.stdin.write(data)
        if proc.wait():
            raise ValueError("FFmpeg assembly failed")
    streams = json.loads(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(tmp)]))["streams"]
    video = next(s for s in streams if s["codec_type"] == "video")
    sound = [s for s in streams if s["codec_type"] == "audio"]
    if (int(video["nb_frames"]) != len(paths) or Fraction(video["avg_frame_rate"]) != fps
            or len(sound) != int(bool(audio))
            or (sound and abs(float(sound[0]["duration"]) - samples / 48000) > 0.024)):
        raise ValueError("Assembled timing mismatch")
    movie = folder / "review.mp4"
    tmp.replace(movie)
    return dict(file=movie.name, sha256=cw.sha(movie), audio_tracks=len(sound))


def inspect_shot(dest, row):
    if (dest / "busy").exists() or fingerprint(cw.read(dest / "lock.json")) != row["lock"]:
        raise ValueError("Busy or changed shot")
    paths = []
    for i in range(row["source_start"], row["source_start"] + row["end"] - row["start"]):
        p = dest / "frames" / f"{i:06d}.png"
        receipt = cw.read(p.with_suffix(".json"))
        if receipt["frame"] != i or cw.sha(p) != receipt["sha256"]:
            raise ValueError("Frame mismatch")
        paths.append((p, receipt["sha256"]))
    return paths


def ensure_shot(item, dest, row, modes):
    item.plan = False
    frames = None
    if (dest / "status.json").is_file() and cw.read(dest / "status.json")["phase"] == "rendered":
        item.stage = True
        cw.run(item)
        item.stage = False
        try:
            frames = inspect_shot(dest, row)
        except (OSError, KeyError, ValueError, TypeError):
            pass
    if frames is None or not (dest / "review.json").is_file():
        cw.run(item)
        frames = inspect_shot(dest, row)
    qa = cw.read(dest / "review.json")
    missing = set()
    for mode in modes:
        for frame in qa["frames"]:
            try:
                proof.verify(dest, mode, frame)
            except (OSError, KeyError, ValueError, TypeError):
                missing.add(mode)
                break
    return frames, qa, sorted(missing)


def execute(folder, shots, audio, plan):
    lock = folder / "plan.json"
    if lock.exists() and cw.read(lock) != plan:
        raise ValueError("Production changed. Use a new jobId.")
    cw.save(lock, plan)
    status = folder / "progress.json"
    state = dict(workId=plan["workId"], jobId=plan["jobId"], plan=fingerprint(plan),
                 shots=[dict(shot=r["shot"], phase="queued") for _, r in shots],
                 approval="unreviewed")
    paths = []
    try:
        for (item, row), progress in zip(shots, state["shots"]):
            dest = item.out / row["shot"] / row["version"]
            progress["phase"] = "rendering"
            state["phase"] = "running"
            cw.save(status, state)
            frames, qa, missing = ensure_shot(item, dest, row, plan["proofs"])
            paths.extend(frames)
            progress.update(sequence=fingerprint([h for _, h in frames]),
                            warnings=qa["warnings"], review_frames=qa["frames"])
            if missing:
                progress["phase"] = "proofs"
                cw.save(status, state)
                item.proof = missing
                cw.run(item)
            if plan["proofs"]:
                progress["proofs"] = {
                    f"{mode}/{i:06d}": cw.sha(dest / "proofs" / mode / f"{i:06d}.png")
                    for mode in plan["proofs"] for i in qa["frames"]
                }
            progress["phase"] = "needs_visual_review"
            cw.save(status, state)
        state["phase"] = "assembling"
        cw.save(status, state)
        state["movie"] = assemble(folder, paths, audio, plan)
        state["phase"] = "needs_visual_review"
    except (Exception, KeyboardInterrupt) as err:
        for entry in state["shots"]:
            if entry["phase"] in ("rendering", "proofs"):
                entry["phase"] = "failed"
        state.update(phase="failed", error=type(err).__name__, reason=str(err)[:300])
        raise
    finally:
        cw.save(status, state)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--out", type=Path, default=Path(".cw3d"))
    parser.add_argument("--blender")
    parser.add_argument("--plan", action="store_true")
    args = parser.parse_args()
    folder, shots, audio, plan = prepare(args)
    if (folder / "plan.json").exists() and cw.read(folder / "plan.json") != plan:
        raise ValueError("Production changed. Use a new jobId.")
    if args.plan:
        print(json.dumps(plan, ensure_ascii=False, indent=2))
        return
    folder.mkdir(parents=True, exist_ok=True)
    token = folder / "busy"
    with token.open("x") as stream:
        stream.write(str(os.getpid()))
    try:
        execute(folder, shots, audio, plan)
        print(folder / "progress.json")
    finally:
        token.unlink()


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, RuntimeError, wave.Error, subprocess.SubprocessError) as exc:
        sys.exit(str(exc))
