---
name: cineweave-procedural
description: "用于 CineWeave 沿路径生成护栏、路灯、建筑模组和机械重复件的稳定布局，向 Blender 实例或 Houdini Copy to Points 交接。"
---

# 程序化构件

检查英雄资产轮廓、可见范围、构件基准点和实物尺度。重复部分使用实例。曲面贴合、铰链运动与避碰需要单独求解。

1. 按 [路径样例](assets/path.json) 填入米制世界坐标 points。Z 向上，开放折线按三维弧长取样，局部 +X 对齐水平切线，转角朝下一段。竖直段、零长度与闭环另做。spacing 为正间距，seed 固定，variation 为 [0,1) 均匀比例扰动幅度。单路径最多一万实例。核对拐角碰撞、遮挡和端点余量。
2. 运行 `python -X utf8 .agents/skills/cineweave-3d/scripts/cw.py procedural .agents/skills/cineweave-procedural/assets/path.json --out points.json`。输出 location、弧度 yaw、scale 和稳定顺序 ID。编辑路径后按新版复测，勿用数组序号继承破损状态。
3. Blender 直接将路径样例对象放入作业 fx.layouts 数组，source 对应 cast 中省略 location 的 static 条目。原件只提供集合。degrees 校正原件朝向，scale 与每点比例相乘。见 [整镜例子](../cineweave-fx/assets/shot.json)。
4. Houdini 在 Python SOP 中读取 points.json，接入 [Copy to Points](https://www.sidefx.com/docs/houdini/nodes/sop/copytopoints.html)。将原件前向校正到 +Z 以匹配 N，Y 为上。先用单件和标记物验证比例，再做大范围生成。

```python
import json, math, hou
from pathlib import Path

geo = hou.pwd().geometry()
geo.clear()
geo.addAttrib(hou.attribType.Point, "N", (1.0, 0.0, 0.0))
geo.addAttrib(hou.attribType.Point, "up", (0.0, 1.0, 0.0))
geo.addAttrib(hou.attribType.Point, "pscale", 1.0)
geo.addAttrib(hou.attribType.Point, "name", "")
for item in json.loads(Path(hou.expandString("$HIP/points.json")).read_text("utf8"))[
    "instances"
]:
    x, y, z = item["location"]
    a = item["yaw"]
    p = geo.createPoint()
    p.setPosition((x, z, -y))
    p.setAttribValue("N", (math.cos(a), 0.0, -math.sin(a)))
    p.setAttribValue("pscale", float(item["scale"]))
    p.setAttribValue("name", item["id"])
```
