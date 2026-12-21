---
name: cineweave-3d
description: "将 CineWeave 分镜、Houdini 特效、Tripo、Humanoit、Blender 和工作站渲染串联为可复跑的三维制作流程。用于导演简报落地、资产入镜、预演查漏、同机位试帧与返修复验。纯剧本文案留给导演。"
---

# CineWeave 三维制片

先确认用户要的实物、影片目录、权威版本和可变范围。沿用已有 workId、shotId、角色版本与素材授权，不跨片混用同名模型。已有镜头可以从试渲开始。单项检查直接做，不要求用户先填表。

## 选择入口

- 故事、人物设计和镜头卡已有 CineWeave 导演稿时继承原稿。需补创意且有 `$cineweave-director` 时仅交接所缺的创作段。保留摄影意图、声音切点和动作连续性，交回镜号、帧段、实物位置、偏差和建议。导演设计通过与成片验收分别记录。
- 有 G5 工作簿用 `scripts/cw.py timeline` 核对 G5、G7、预演清单及已存在影片。先读 [交接和命令](references/jobs.md)。仅有文字分镜时据原镜号建立试镜任务，声明推定帧率和镜头范围。
- 查现有资产和损坏项读 [资产库](../cineweave-asset-library/SKILL.md)。需重建、分件或找回历史任务才读 [Tripo](../cineweave-tripo/SKILL.md)。角色拟合与导出读 [Humanoit](../cineweave-humanoit/SKILL.md)。人体、车辆、道具各取自己的参考。
- 触发帧和模拟分层交给 [特效](../cineweave-fx/SKILL.md)，重复构件沿线铺设读 [程序化布局](../cineweave-procedural/SKILL.md)。已有 ABC、VDB 或需要后台求值时读 [Houdini](../cineweave-houdini/SKILL.md)。三者共享同一个镜头作业，按需使用。
- [Blender](../cineweave-blender/SKILL.md) 负责几何、材质、装配、绑定和镜头；[渲染](../cineweave-render/SKILL.md) 负责设备、试帧、序列、返修与交付。按需读相邻 Skill 即可，当前代理执行，不要求用户手动逐个调用。
- `scripts/cw.py` 运行本地任务。它不会提交云端任务。付费、上传、发布分别按已获授权执行。为调研、演示或排错优先使用现有资产和 `assets/probe.json`。

流程设计、应用案例和扩展条件见 [设计依据](references/design.md)。工作站需复制九个同级目录。

## 开工与验收

1. 从原镜头卡提炼一句简报。观众先看到什么，什么动作或尺度参照让变化可读，镜头最后揭示什么。附镜号、参考职责、画幅与帧率、可变项、交付物、已知时间或算力预算。先选最可能推翻方案的一镜。已有可用底场就继承，按原工程与交付目标[选择工具和分工](references/design.md)。
2. 按[审阅方法](references/review.md)选当前检查层与失败条件。先用 [试帧命令](references/jobs.md#同机位试帧)验证高风险时刻。打开实际画面独立审阅，再对照制作说明。返修只动获准变量，另版同帧复测，核对已通过部分是否退化。需要还原参考时直接嵌入同机位图，标明仍有差异的部位。
3. 有充分证据再扩大到连续片段和正式输出。交回可编辑工程、重建入口、实物与未决项。仅做诊断时止于诊断。没有实物时保留待审，安装情况不能证明 MCP 配对、GPU 可用或远端授权。

## 离线审片页

用 `python -X utf8 <本目录>/scripts/board.py <作业根目录> --catalog <清单.json> --timeline <时间线.json> --out <新页面.html>`。目录也可指定单个镜头或版本。两个输入清单均可省略。网页为一次性快照，重跑后输出新版。与素材同盘时使用相对路径，Windows 跨盘链接会包含本机绝对路径，仅供本机查看。需移交时把页面与素材放在同一目录树内重新生成。资产清单的异常应剔除出候选，勿删原件。
