---
name: cineweave-houdini
description: "用于 CineWeave 镜头的 Houdini 环境检测、HOM 与 hython 导出、Alembic 和 OpenVDB 缓存交接、Blender 回读及缺帧排查。"
---

# Houdini 模拟与缓存交接

从已有 [镜头作业](../cineweave-3d/references/jobs.md) 继承版本、镜号、相机、米制尺度、帧率与整镜帧段。只要方案读 [特效时点](../cineweave-fx/SKILL.md)。程序化构件读 [布局](../cineweave-procedural/SKILL.md)。

1. 在项目根执行 `python -X utf8 .agents/skills/cineweave-3d/scripts/cw.py houdini doctor`。查不到 hython 时仍可处理已有缓存、制作时点表、运行合成检查。发现程序只能确认路径。实际启动可能占用许可证。先确认授权用途和 HIP 来源。
2. 按 [交接实操与依据](references/transfer.md) 选择已准备好的 SOP 或 Alembic 输出。以低成本代理验证碰撞物、单位、Y/Z 朝向、世界空间、首个接触点和预热。固定动作与碰撞输入版本后再算全段。保存 HIP 工作件，内部缓存与交付缓存分开。
3. 将每层写进 fx.caches。在全新版本先 --plan，再 --stage。核对可见物、遮挡、速度、密度和范围。缓存哈希与帧号无法证明求解、光照或动画正确。检查相邻帧和全速回放。将证据交给 [渲染](../cineweave-render/SKILL.md)。
4. 区分时点方案、已导出、已回读、已渲染、已审定。记录实际求解器与版本。合成测试件不能作为真实 Houdini 或影片特效验收。
