---
name: cineweave-render
description: "为 CineWeave 的 Blender 工程执行同帧线框、灰模与原材质对照，CPU 或 A4500 OptiX 试帧、序列续渲、EXR 输出、FFmpeg 审片和交付检查。"
---

# 渲染与审片

按 [作业说明](../cineweave-3d/references/jobs.md) 调用统一入口。`scripts/frames.py` 由入口调度。试帧使用低采样和独立版本。用户指定 A4500 时把 device 写成 A4500，先查 OptiX，设备枚举不到再查 CUDA，无匹配就明确报错。核实 frames 内回执的 backend、devices 和日志，不能拿本机 CPU 时间推定工作站速度。

1. 先检查首、中、尾与高风险接触帧。测试镜头关注构图、角色身份、材质可读性、视线、物理接触。冷暖关系与关键光向随戏剧要求变化。做四视图还原时固定中性光和相同焦距；电影布光另存。
2. 预演用 PNG 序列，自动生成无声 MP4。调色用 16 位线性 OPEN_EXR。多层通道、运动矢量、Cryptomatte、外部模拟和音轨在专用工作件里配置并单独验收。不得把静态模型重复帧描述成动画，亦不可将代理预演当成品。
3. 中断后同配置重跑。脚本校验每帧校验和并跳过完好帧。输出问题看 render.log、status.json、逐帧回执；因配置或软件变化另开版本。检查动态穿模、跳帧、噪点闪烁、镜头方向及声音同步。用 ffprobe 检验成片时长、帧率、音轨；按 G5 镜号回写评审建议，保持原 G7 审阅结论。
4. 单机直接用序列。确有多机时再考虑 [Flamenco](https://flamenco.blender.org/usage/shared-storage/)，先验证各机相对路径、版本、缓存和渲染设备。统一入口不负责农场调度。

只需诊断时用 [同机位试帧](../cineweave-3d/references/jobs.md#同机位试帧) 的 `--proof` 和 `--at`。单写 review_frames 仍会渲染全段。试帧核对 proof.log 和 proofs 下的逐帧参数，返修用 compare 检查记录的条件，再按 [审阅方法](../cineweave-3d/references/review.md) 看实际画面。每帧成本参照本次设备和实测耗时，另计启动、缓存与合片，勿把试帧速度当作全片承诺。

渲染时逐帧检查体积读取。区分缺少模拟输入、缓存版本变化和渲染文件损坏。审片时对照特效时点、缓存和画面，确认真实触发与动作接触一致。见 [缓存交接](../cineweave-houdini/references/transfer.md)。
