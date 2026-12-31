"""按交接报告试剪已明确指定的本地候选。只支持等速、同帧率、同尺寸的硬切。"""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import wave

sys.dont_write_bytecode = True
import cw
import production
from timeline import read, frame

FORMAT = "cineweave.candidate-cut/v1"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def identifier(s):
    require(isinstance(s, str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9._-]{0,159}", s),
            "项目、镜头或候选标识无效")
    return s


def interval(values):
    require(isinstance(values, list) and len(values) == 2 and all(frame(x) for x in values)
            and values[0] < values[1], "无效的帧区间")
    return values


def layout(shots, total, lengths):
    """Check continuity again at the boundary that actually reads source frames."""
    seen, used, parts, owners = set(), set(), set(), {}
    cursor = 0
    require(frame(total, 1) and isinstance(shots, list) and shots, "空时间线")
    for shot in shots:
        key = identifier(shot["shotId"])
        start, end = interval(shot["cut"])
        require(key not in seen and frame(shot["revision"], 1) and start == cursor
                and isinstance(shot["segments"], list) and shot["segments"], "缺镜、乱序或缺少采用段")
        seen.add(key)
        for part in shot["segments"]:
            candidate = identifier(part["candidateId"])
            require(owners.setdefault(candidate,key) == key, "同一候选不能属于多镜")
            require(part["mode"] == "direct", "占位或变速须先在剪辑工具完成套底")
            a, b = interval(part["sourceWindow"])
            x, y = interval(part["timelineWindow"])
            require(x == cursor and y-x == b-a and y <= end and frame(lengths.get(candidate),1) and b <= lengths[candidate],
                    "采用段时长、源范围或连续性错误")
            sid = part["segmentId"]
            if sid is not None:
                require(isinstance(sid, str) and sid.strip() and sid not in parts, "重复或无效片段 ID")
                parts.add(sid)
            else:
                require(len(shot["segments"]) == 1, "多段采用需要准确片段 ID")
            used.add(candidate)
            cursor = y
        require(cursor == end, "采用段未铺满镜头")
        for cue in shot.get("markers",[]):
            x,y = interval(cue["timelineWindow"])
            require(start <= x < y <= end and all(isinstance(cue[k],str) and cue[k].strip()
                    for k in ("nodeId","cueId","track")), "声画提示超出本镜或缺少标识")
        require(all(frame(at,start) and at < end for at in shot.get("breathingFrames",[])), "节奏停顿超出本镜")
    require(cursor == total and used == set(lengths), "总帧数或候选清单不匹配")


def check_shared_media(rows, media):
    digests = {}
    for row in rows:
        for part in row["segments"]:
            key = part["mediaId"]
            if key is not None:
                digest = media[part["candidateId"]]["sha256"]
                require(digests.setdefault(key,digest) == digest, "同一媒体 ID 对应的本地文件内容不一致")


def selected(report):
    require(report["format"] == "cineweave-handoff-report/v1" and report["canonical"] is False
            and report["valid"] is True and report["scope"] == "plan_only" and report["errors"] == []
            and all(report[k] is False for k in ("productionReady", "mediaVerified", "providerExecution", "sourceAuthorityVerified")),
            "请提供 check-handoff 输出的有效交接报告")
    lengths, rows, seen = {}, [], set()
    for shot in report["shots"]:
        takes = {c["id"]: c for c in shot["candidates"]}
        require(len(takes) == len(shot["candidates"]) and seen.isdisjoint(takes), "重复的候选")
        seen.update(takes)
        for part in shot["segments"]:
            key = part["candidateId"]
            require(key in takes and takes[key]["mediaDeclared"] is True and frame(takes[key]["totalFrames"], 1),
                    "需要准确的候选和总帧数声明")
            require(key not in lengths or lengths[key] == takes[key]["totalFrames"], "同一候选帧长冲突")
            lengths[key] = takes[key]["totalFrames"]
        row = {k: shot[k] for k in ("shotId", "revision", "cut", "segments")}
        # Carry only planned timepoints, never dialogue, paths or approval claims.
        row["markers"] = [{k:cue[k] for k in ("nodeId","cueId","track","timelineWindow")}
                          for cue in shot.get("cues",[]) if cue["timelineWindow"] is not None]
        row["breathingFrames"] = shot.get("rhythm",{}).get("breathingFrames",[])
        rows.append(row)
    layout(rows, report["totalFrames"], lengths)
    return rows, lengths


def local(name):
    # Only command-line filenames are opened. No automatic URL or locator resolution.
    require(name and not name.startswith(("//", "\\\\")) and "://" not in name, "只接受本地文件")
    path = Path(name).resolve(strict=True)
    require(path.is_file() and not str(path).startswith(("//", "\\\\")), "需要本地普通文件")
    return path


def stream_args(path):
    kind = {".mp4": "mov", ".mov": "mov", ".mkv": "matroska", ".webm": "matroska"}.get(path.suffix.lower())
    require(kind, "输入仅支持 MP4、MOV、MKV、WebM")
    return ["-protocol_whitelist", "file", "-f", kind, "-i", str(path)]


def probe(path, fps, length, source_audio):
    args = ["ffprobe", "-v", "error", *stream_args(path), "-of", "json"]
    streams = json.loads(subprocess.check_output([*args, "-show_streams"]))["streams"]
    video = [s for s in streams if s["codec_type"] == "video"]
    sound = [s for s in streams if s["codec_type"] == "audio"]
    require(len(video) == 1 and (not source_audio or len(sound) <= 1), "请先选定单条画面和声音轨")
    v = video[0]
    require(not any(side.get("rotation") for side in v.get("side_data_list", []))
            and v.get("sample_aspect_ratio", "1:1") in ("N/A", "1:1"),
            "请先统一旋转与像素宽高比")
    timestamps = json.loads(subprocess.check_output(
        [*args, "-select_streams", "v:0", "-show_entries", "frame=best_effort_timestamp"]))["frames"]
    require(len(timestamps) == length, "源片实际帧数与候选声明不符")
    unit = Fraction(v["time_base"])
    start = int(timestamps[0]["best_effort_timestamp"])
    require(Fraction(v["avg_frame_rate"]) == fps and
            all(abs((int(item["best_effort_timestamp"])-start)*unit - i/fps) < min(unit, 1/(2*fps))
                for i, item in enumerate(timestamps)), "源片须先转为交付所用的恒定帧率")
    if sound and source_audio:
        require(abs(Fraction(sound[0]["start_time"])-start*unit) <= Fraction(1,48000),
                "声画起始时间不同，请提供已对齐混音或明确静音")
    return (v["width"], v["height"]), bool(sound)


def decode(folder, row, sources, fps, audio_mode, audio):
    for part in row["segments"]:
        path, has_audio = sources[part["candidateId"]]
        a, b = part["sourceWindow"]
        x, y = part["timelineWindow"]
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-xerror", *stream_args(path)]
        subprocess.run([*cmd, "-map", "0:v:0", "-vf", f"trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS",
                        "-fps_mode", "passthrough", "-frames:v", str(y-x), "-start_number", str(x),
                        "-pix_fmt", "rgb24", str(folder / "frames" / "%06d.png")], check=True)
        if not has_audio or audio_mode != "source":
            continue
        # Round global boundaries once. Per-segment rounding drifts at fractional fps.
        first = round(a*48000/fps)
        offset = round(x*48000/fps)
        samples = round(y*48000/fps)-offset
        sound = folder / f"source-{x}.wav"
        filters = f"aresample=48000,atrim=start_sample={first}:end_sample={first+samples},asetpts=PTS-STARTPTS"
        subprocess.run([*cmd, "-map", "0:a:0", "-af", filters, "-ac", "2", "-c:a", "pcm_s16le", str(sound)], check=True)
        with wave.open(str(sound), "rb") as stream:
            require(stream.getnframes() == samples, "源声轨未覆盖采用段，请提供混音或明确静音")
        audio.append((sound, dict(sample=offset, gain=1, sha256=cw.sha(sound))))


def prepare(args):
    report = read(args.handoff)
    rows, lengths = selected(report)
    project, job = identifier(report["projectId"]), cw.ident(args.job_id)
    n, d = (report["frameRate"][key] for key in ("numerator", "denominator"))
    require(frame(n, 1) and frame(d, 1), "无效帧率")
    fps, total = Fraction(n, d), report["totalFrames"]
    files = {}
    for pair in args.media:
        key, separator, name = pair.partition("=")
        require(separator and key in lengths and key not in files, "请为每个采用候选提供一次 ID=本地路径")
        files[key] = local(name)
    require(files.keys() == lengths.keys(), "未提供所有采用候选")
    require(not args.out.exists() and not args.out.is_symlink(), "输出目录已存在，请使用新的目录")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    mode = "mix" if args.mix else "mute" if args.mute else "source"
    sizes, sources, media = set(), {}, {}
    for key, path in files.items():
        digest = cw.sha(path)
        size, sound = probe(path, fps, lengths[key], mode == "source")
        sizes.add(size)
        sources[key] = (path, sound)
        media[key] = dict(sha256=digest, frames=lengths[key], audio=sound)
    require(len(sizes) == 1, "候选尺寸不同，请先统一画幅")
    check_shared_media(rows,media)
    width, height = sizes.pop()
    audio = []
    if args.mix:
        mix = local(args.mix)
        with wave.open(str(mix), "rb") as stream:
            require(stream.getnframes() == round(total*stream.getframerate()/fps), "WAV 混音时长须与成片一致")
        audio.append((mix, dict(sample=0, gain=1, sha256=cw.sha(mix))))
    with tempfile.TemporaryDirectory(dir=args.out.parent, prefix=".cw-cut-") as temporary:
        folder = Path(temporary) / "cut"
        (folder / "frames").mkdir(parents=True)
        for row in rows:
            decode(folder, row, sources, fps, mode, audio)
        if not audio and mode == "source":
            mode = "silent"
        plan = dict(format=FORMAT, workId=project, jobId=job, fps=str(fps), frames=total, width=width,
                    height=height, media=media, shots=rows, audioMode=mode, audio=[c for _,c in audio],
                    handoff=production.fingerprint(report), pending=sorted({item["code"] for item in report["needsReview"]}))
        paths = [(folder / "frames" / f"{i:06d}.png", None) for i in range(total)]
        paths = [(p, cw.sha(p)) for p, _ in paths]
        movie = production.assemble(folder, paths, audio, plan)
        require(all(cw.sha(path) == media[key]["sha256"] for key,path in files.items()), "试剪期间源片已改变")
        require(all(cw.sha(path) == cue["sha256"] for path,cue in audio), "试剪期间声音已改变")
        for sound, _ in audio:
            if mode == "source":
                sound.unlink()
        receipt = dict(plan=plan, fingerprint=production.fingerprint(plan), movie=movie,
                       sequence=production.fingerprint([h for _,h in paths]), verdict="needs_visual_review")
        cw.save(folder / "candidate-cut.json", receipt)
        require(not args.out.exists(), "输出目录已存在")
        folder.rename(args.out)
    return dict(jobId=job, frames=total, audioMode=mode, verdict="needs_visual_review",
                pending=plan["pending"], mediaVerified=False, productionReady=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("handoff", type=Path, help="check-handoff.mjs 输出的 JSON 报告")
    parser.add_argument("--media", action="append", required=True, help="每个采用候选给一次 ID=本地路径")
    parser.add_argument("--job-id", required=True, help="本次试剪标识")
    parser.add_argument("--out", required=True, type=Path, help="新建的试剪目录")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--mix", help="对齐全片的本地 WAV，替代原声")
    mode.add_argument("--mute", action="store_true", help="明确放弃原声，制作静音预览")
    try:
        print(json.dumps(prepare(parser.parse_args()), ensure_ascii=False))
    except (OSError, ValueError, TypeError, KeyError, IndexError, ZeroDivisionError, wave.Error,
            EOFError, subprocess.CalledProcessError) as error:
        sys.exit("未生成试剪。"+str(error))


if __name__ == "__main__":
    main()
