---
name: cineweave-review
description: "CineWeave 内部评审与修复能力。适用于文稿审阅、原生音视频试片评审、连续性检查与单变量最小修订；输出有证据的问题与复查点，不反写上游硬锁或批准定稿。"
---

# CineWeave 评审与修复

本能力是 `$cineweave-director` 统一入口的内部步骤，只拥有 `ControlBenchmark`、`ControlBenchmarkReview`、`CreativeReview`、`RepairPlan`。按[评审路由](references/routes/review-repair.md)检查声明范围，输出证据支持的问题、保留项、单变量修订稿与复查点后返回导演入口。

## 双轨评审模式（适配 GPT-6.3 Astra 原生音视频理解）

- **Track A（真实媒体原生直审）**：当用户提供实际图像、视频或音频且宿主具备原生音视频理解能力时：
  - **音频听审**：直接听审原音轨的语气转折、停顿、底噪、口白节奏与突发声，输出带 `mm:ss` 时间戳与原话的观察（音轨波形或纯转写不能替代听审）。
  - **视频审片**：先结合音频线索锁定问题区间，再对关键秒段逐帧核查动作接触、脚部/手部物理连续性、服装道具一致性、口型与切点；单帧不代表整段运动通过。
- **Track B（无媒体／文稿评审与条件诊断）**：仅有文稿、预期描述或缺失元数据时，直接完成文稿完整性、时序、台词与交接评审，对不可观察的媒体维度保持 `unknown` 并给出可区分根因的试片检查法，绝不伪称已看过或听过媒体。

## 按范围检查与自动化校验闭环

- **故事／剧本正文**：按[文字自身的评审](references/routes/story.md#文字自身的评审)逐场审读空间、知情时序、人物自主性与准确台词，不强套六视角镜头表。
- **人物表演提示词**：按[逐节拍完整性](references/optional/video-performance-direction.md#逐节拍完整性)核对情绪、微表情、语气、动作、运镜与声音是否真正进入复制稿。
- **正式叙事镜头组与综合定稿**：按[群像与逐镜评审](references/optional/ensemble-direction-and-review.md)覆盖六视角 × 声明镜头（含 `cinematography` 摄影语言审查）。采用工作表且 Node 可用时，**直接运行随包只读检查器**（`scripts/check-shot-review.mjs`、`scripts/check-video-plan.mjs`、`scripts/check-delivery.mjs`）核对 `valid`、`coverageComplete`、`reviewComplete` 与未决项，记录真实结果。
- **高约束场次**：按[高约束场次](references/optional/scene-directing-pipeline.md#高约束场次从导演母稿到逐镜验收)核对候选版本、镜号与时间点，区分本地替代预演与目标模型成片。
- **局部换段与跨表复查**　已有项目与交付表时按[跨表交接](references/optional/project-workflow.md#跨表交接)核对源帧、成片帧和相邻切点。逐镜检查 `exemptShotIds` 与未决项。整镜豁免、缺来源正文或只有技术对账均不能记作媒体通过。

## 创作约定

1. **结论分级**：状态采用 `pass`、`warn`、`fail`、`unknown`、`not applicable`，严重性分为 `advisory`、`important`、`blocking`；阻断项单列，不被整体美感平均。
2. **单变量最小修订**：按[诊断索引](references/optional/generation-diagnostics.md#诊断索引)定位根因，每次修复只改一个领域内的单一根因变量，保留已通过部分与准确台词，列出下游重编译影响与相邻连续性复查点；创建新候选版本，不原地覆盖已批准版本。
3. **责任回流与真实边界**：上游硬锁、平台投射或参考职责问题分别回流导演、`$cineweave-platform` 或 `$cineweave-reference`；不调用供应商、不自动批准定稿、不把结构检查当作媒体通过。默认简体中文，保留专有名称与机器字段。

## 可选规范交接

仅在要求规范 JSON 时从[契约索引](resources/contracts/index.json)读取本能力四类 schema 与示例；权威冲突与跨稿影响按需读[产物控制](references/core/artifact-control-and-precedence.md)、[连续性](references/core/visual-bible-and-continuity.md)与[变更影响](references/optional/drafts-and-change-impact.md)。
