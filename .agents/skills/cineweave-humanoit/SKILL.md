---
name: cineweave-humanoit
description: "使用 Humanoit Companion 或已有角色 GLB 做人物拟合、角色导出、蒙皮与动画验证，并交接至 Blender。用于头身、服装与表演资产。"
---

# 人物拟合与交接

已有 GLB 可以直接验收。新建人物先确认人物授权、真实尺寸、服装版本、表演需要和目标机位。Humanoit 的 MIT 代码不覆盖所有角色数据，按 [授权表](https://github.com/azakhary/humanoit/blob/main/LICENSES.md) 逐项检查。参赛或商业制作避开仅限内部非商业研究的 SAFE-Hair 数据流程。

1. 需要在线编辑时核对 Chrome/Edge、同机 Companion、角色包及 [MCP 配对权限](https://github.com/azakhary/humanoit/blob/main/docs/browser-and-mcp.md)。先检查可读性。只读、可编辑、可取图、可保存分别核对。没有有效连接则继续处理本地授权文件，不声称操作了编辑器。
2. 用正侧面原图锁定脸型、眼线、下颌、颈肩、身高与服装。可用已授权 [Tripo 扫描](https://github.com/azakhary/humanoit/blob/main/skills/humanoit-tripo/SKILL.md) 约束深度。检查标志点与留出视角，不用距离换算相似率。先保存 .humanoit，衣服、毛发和表情分别留可修订状态。
3. 造型静帧用 Rigged model，其当前姿态为绑定姿态。做动作使用 Animation rig 的中性绑定与选定片段，优先四权重。确认实时衣料、发丝、皮肤响应和面部驱动在目标软件中实际保留的范围。
4. 本地运行 `blender -b --factory-startup -Y --python-exit-code 1 -P <本目录>/scripts/check_glb.py -- <角色.glb> --out <新角色.blend>`，或在 [镜头作业](../cineweave-3d/references/jobs.md) 里选 character。核对 GLB_REPORT 的米制包围盒、动作范围、形态键和权重。零权重与非单位权重需定位原因，身份不匹配或变形错误不能直接批准。
5. 各试转头、眨眼、屈肘、坐姿和手握道具。检查肩颈、腋下、衣物穿模、眼球与口型。保存实际测试帧。probe 只为合成测试件，不能代替真人验收。

检查输出工程同名的 .audit.json。负缩放、缺 UV 与部分失重须逐项确认，静态配件不强加蒙皮。注意骨骼数量只表示导入结构，不能证明绑定可用。
