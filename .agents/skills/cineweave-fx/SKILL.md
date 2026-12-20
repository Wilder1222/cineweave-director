---
name: cineweave-fx
description: "用于 CineWeave 的镜头特效设计、打击接触与爆点时序、装甲破碎、尾焰蒸汽、尘雾火星、流体分层和关键帧复核。"
---

# 特效设计与时点

继承 G3 动作、G4 摄影、G5 剪辑和声音指示，保留人物、接触点与锁定的节奏。先定原因、接触、响应和消散，再分配模拟层。简单发光与手调动画可直接用 Blender。需要传播、碰撞或多层相互作用时读 [Houdini 交接](../cineweave-houdini/SKILL.md)。

在 [示例作业](assets/shot.json) 的 fx.cues 中，每项含唯一 id、kind、绝对起始帧 at、持续整数帧 duration。使用 Blender 闭区间。保持 6 帧从 F 到 F+5，下个动作从 F+6 开始。preroll 用于预热。跨镜事件按剪辑拆分，继承前镜的损伤与余烟。

运行 `python -X utf8 .agents/skills/cineweave-3d/scripts/cw.py fx .agents/skills/cineweave-fx/assets/shot.json`，可选 --out 新文件.json。作业复核帧自动加入触发前后、事件尾帧与次帧。时点表用于指导制作，不自动触发 HIP 节点。缺缓存的时点会在审片页提示。

| kind | 制作与复核 |
|---|---|
| contact / hold | 从相机和侧视核实首次接触、实压、滞留与分离。保留动作与声音的刻意错位。 |
| rbd | 按材质分片和约束。[RBD Bullet](https://www.sidefx.com/docs/houdini/nodes/sop/rbdbulletsolver.html) 先看碰撞代理、锚点及断裂传播，再叠细屑。完好区须留在原位。 |
| pyro | [Pyro Solver](https://www.sidefx.com/docs/houdini/nodes/sop/pyrosolver.html) 先对齐喷口速度和碰撞，再看浮力、边界与消散。白焰核心、散射烟和热折射分开。 |
| particles | 按相对速度和法线发射，固定种子。核对火星反弹、衰减和快门拖尾。需要 Alembic 时先将点转换为几何。 |
| fluid | 按比例检查碰撞厚度、排水量与飞溅方向。主体网格和雾滴分开试算。 |

同机位对比无特效底图和分层试片，检查火光反射、轮廓遮挡、缓存漂移与闪烁。按 [审片规范](../cineweave-3d/references/review.md) 汇报镜号、事件、证据帧及返修层。
