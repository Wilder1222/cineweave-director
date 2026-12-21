"""Build offline inspection page from local run receipts, catalog and timeline."""

import argparse
import html
import json
import os
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import quote

sys.dont_write_bytecode = True
import proof

p = argparse.ArgumentParser()
p.add_argument("folder", type=Path)
p.add_argument("--catalog", type=Path)
p.add_argument("--timeline", type=Path)
p.add_argument("--out", type=Path, required=True)
a = p.parse_args()


def read(f):
    return json.loads(f.read_text("utf8"))


def e(s):
    return html.escape(str(s))


def url(f):
    # Windows has no relative paths between volumes or different UNC shares.
    if os.name == "nt" and f.absolute().drive.casefold() != a.out.absolute().drive.casefold():
        return f.absolute().as_uri()
    return quote(Path(os.path.relpath(f, a.out.parent)).as_posix(), safe="/")


def link(f, label):
    return f'<a href="{url(f)}">{e(label)}</a>'


cards = []
issues = []
tables = []
stats = []
receipts = next(
    (
        paths
        for pattern in ("status.json", "*/status.json", "*/*/status.json")
        if (paths := sorted(a.folder.glob(pattern)))
    ),
    [],
)
if not receipts and not (a.catalog or a.timeline):
    p.error("No shot status.json found. Use a version, shot or run directory.")
for f in receipts:
    dr = f.parent
    st = read(f)
    lock = read(dr / "lock.json")
    c = lock["config"]
    checks = ""
    if st["phase"] == "rendered" and (dr / "review.json").is_file():
        qa = read(dr / "review.json")
        issues.extend(e(c["id"] + " · " + w) for w in qa["warnings"])
        gallery = []
        if lock.get("reference_file") in (
            "reference.png",
            "reference.jpeg",
            "reference.webp",
        ):
            ref = dr / lock["reference_file"]
            gallery.append(
                f'<a href="{url(ref)}"><img src="{url(ref)}" alt="原始参考">原始参考</a>'
            )
        for num in qa["frames"]:
            ext = "exr" if c.get("format") == "OPEN_EXR" else "png"
            src = dr / "frames" / f"{num:06d}.{ext}"
            if not src.exists():
                issues.append(e(c["id"]) + f" 缺帧 {num}")
                continue
            tag = f'<img src="{url(src)}" alt="帧 {num}">' if ext == "png" else ""
            gallery.append(f'<a href="{url(src)}">{tag}第 {num} 帧 · {ext.upper()}</a>')
        checks = f'<p>GLB 三角面 {lock["total_glb_triangles"]:,} · 待目审　{link(dr / "review.json", "检查记录")}</p><div class="gallery">{"".join(gallery)}</div>'

        if "fx" in qa:
            fx = qa["fx"]
            layers = "、".join(
                f"{e(l['id'])} ({e(l['type'])} × {e(l['files'])})" for l in fx["layers"]
            )
            events = " · ".join(
                f"{e(v['id'])} {e(v['at'])}–{e(v['last'])}" for v in fx["events"]
            )
            checks += (
                f"<p>布局实例 {e(fx['instances'])} · 特效缓存 {layers or '无'}</p>"
            )
            if events:
                checks += f"<p>设计时点　{events}</p>"

    rows = {}
    for mode in proof.MODES:
        for src in sorted((dr / "proofs" / mode).glob("*.png")):
            if not src.stem.isdecimal():
                continue
            num = int(src.stem)
            try:
                capture = proof.verify(dr, mode, num)
            except (OSError, ValueError, KeyError, TypeError):
                issues.append(e(f"{c['id']} {c['version']} · {mode} {num} 试帧或回执异常"))
                continue
            name = {"wireframe": "线框", "clay": "灰模", "final": "原材质",
                    "depth": "相机深度", "normal": "世界法线", "object_id": "物体分色"}[mode]
            label = e(f"{name} · {capture['camera']}")
            rows.setdefault(num, []).append(
                f'<div><a href="{url(src)}"><img loading="lazy" src="{url(src)}" alt="{label}">{label}</a>'
                f' · {link(src.with_suffix(".json"), "参数")}</div>'
            )
    if rows:
        checks += "<h4>独立试帧 · 待目审</h4>" + "".join(
            f'<p>第 {num} 帧</p><div class="gallery">{"".join(rows[num])}</div>'
            for num in sorted(rows)
        )
    file = dr / "frames" / f"{c['start']:06d}.png"
    visual = '<div class="exr">EXR</div>' if c.get("format") == "OPEN_EXR" else ""
    if (
        st["phase"] == "rendered"
        and file.exists()
        and (not checks or st.get("review_video"))
    ):
        visual = f'<a href="{url(file)}"><img alt="{e(c["id"])}" src="{url(file)}"></a>'
        if st.get("review_video"):
            visual = f'<video muted loop controls preload="metadata" poster="{url(file)}" src="{url(dr / "review.mp4")}"></video>'
    if st["phase"] != "rendered" and not (rows and st["phase"] == "staged"):
        issues.append(e(c["id"]) + " · " + e(st["phase"]))
    summary = [st["phase"], f"{c['width']} × {c['height']}"]
    if rows:
        summary.append(f"试帧 {len(rows)} 帧 / {sum(map(len, rows.values()))} 张")
    if "frames" in st:
        summary.append(f"序列 {st['frames']} 帧")
    if st.get("backend"):
        summary.append("/".join(st["backend"]))
    cards.append(
        f"<article>{visual}<h3>{e(c['id'])} <small>{e(c['version'])}</small></h3>"
        f"<p>{e(' · '.join(summary))}</p>{link(f, '回执')}　"
        f"{link(dr / 'scene.blend', '工程') if (dr / 'scene.blend').is_file() else ''}{checks}</article>"
    )
stats.append((len(cards), "测试作业"))
if a.catalog:
    d = read(a.catalog)
    dup = [x for x in d["assets"] if "duplicate_of" in x]
    stats.extend(
        [(d["files"], "文件"), (len(dup), "重复副本"), (d["errors"], "异常文件")]
    )
    for r in d["assets"]:
        if "error" in r:
            issues.append(e(r["file"]) + " · " + e(r["error"]))
    rows = "".join(
        "<tr><td>" + e(k) + "</td><td>" + e(n) + "</td></tr>"
        for k, n in Counter(x["file"].split("/")[0] for x in d["assets"]).items()
    )
    tables.append(
        "<h2>资产来源　"
        + link(a.catalog, "完整清单")
        + "</h2><table><tr><th>目录</th><th>文件数</th></tr>"
        + rows
        + "</table><details><summary>重复文件对照</summary>"
        + "".join(
            "<p>" + e(x["file"]) + "<br>↳ " + e(x["duplicate_of"]) + "</p>" for x in dup
        )
        + "</details>"
    )
if a.timeline:
    t = read(a.timeline)
    issues.extend(e(i) for i in t["issues"])
    stats.extend(
        [(len(t["shots"]), "镜头"), (("{:g}".format(t["seconds"])) + "s", "时长")]
    )
    rows = "".join(
        f"<tr><td>{e(v['shot'])}</td><td>{e(v['purpose'])}</td><td>{e(v['blender_in'])} – {e(v['blender_out'])}</td><td>{v['seconds']:g}s</td><td>"
        + ("剪辑" if v["route"] == "editorial" else "预演")
        + f"</td><td>{v.get('previs_images', '—')}</td><td>{v['design_reviews']}</td></tr>"
        for v in t["shots"]
    )
    tables.append(
        "<h2>"
        + e(t["work"])
        + "　"
        + link(a.timeline, "时间线")
        + '</h2><div class="scroll"><table><tr><th>镜号</th><th>目的</th><th>Blender 帧段</th><th>时长</th><th>工序</th><th>预演图</th><th>设计评审数</th></tr>'
        + rows
        + "</table></div>"
    )
page = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CineWeave · 三维制作核验</title>
<style>*{box-sizing:border-box}body{background:#101719;color:#f3f5ee;font:15px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;margin:4% auto;max-width:1280px;padding:0 4%}h1{font-size:clamp(28px,5vw,46px);margin:8px 0}h2{font-size:22px;margin-top:38px}h3{font-size:19px;margin:10px 0}a,b{color:#91dfcd;text-decoration:none}a:hover{text-decoration:underline}small,p{color:#a5bbba}section,header,.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:14px}.gallery{grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));font-size:13px}.gallery img{height:155px}header{grid-template-columns:repeat(auto-fit,minmax(120px,1fr));margin:26px 0}strong{display:block;font:32px/1.4 Consolas,monospace}article,header div,details,aside{background:#1b2629;padding:16px;border-radius:8px;overflow-wrap:anywhere}img,video,.exr{display:block;width:100%;height:214px;object-fit:contain;background:#0c1114}.exr{font:42px/214px Consolas;text-align:center;color:#839ba2}aside{border-left:3px solid #ffc476;color:#ffce90}table{border-collapse:collapse;width:100%}th,td{padding:10px;text-align:left;border-bottom:1px solid #344445}tr:hover{background:#1b2629}th{color:#92c4b9;white-space:nowrap}summary{cursor:pointer}.scroll{overflow-x:auto}details{margin-top:14px}h2 a{font-size:14px}</style>
<b>CINEWEAVE　 /　 3D</b><h1>三维制作核验</h1><p>技术检查记录 · 视觉选版与素材授权需另行确认</p><header>"""
page += (
    "".join(f"<div><strong>{e(n)}</strong>{e(k)}</div>" for n, k in stats) + "</header>"
)
if issues:
    page += "<aside>" + "<br>".join(issues) + "</aside>"
page += (
    "<h2>渲染与导入测试</h2><section>"
    + "".join(cards)
    + "</section>"
    + "".join(tables)
    + "</html>"
)
with a.out.open("x", encoding="utf8") as f:
    f.write(page)
