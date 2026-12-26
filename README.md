<p align="center"><img src="assets/cineweave-director-logo.png" alt="CineWeave 导演标志" width="160"></p>
<h1 align="center">CineWeave 导演</h1>
<p align="center">中文短片创作、三维预演与审片。</p>

从 `$cineweave-director` 开始，直接说明需要的结果。可以只写一条提示词，也可以从剧本走到镜头预演与审片。

| 工作流能力 | 何时执行 | 返回入口的结果 |
| --- | --- | --- |
| 导演创作 | 需要需求分析、新母稿、人物场景、动作或分镜 | 当前所需的完整创作稿 |
| 参考分析 | 需要分析实际素材或整理已声明的参考用途 | 观察、迁移／排除范围、绑定与未决项 |
| 平台适配 | 已有母稿且需要指定平台的投射 | 忠实复制稿、实际控件及待核对项 |
| 评审修复 | 请求检查、正式评审或处理明确问题 | 有依据的问题、最小修订责任与复查 |
| 三维制作 | 请求建模、预演、特效或渲染时 | [资产、镜头与审片](skills/cineweave-director/production/cineweave-3d/guide.md) |

三维步骤随导演插件提供。按原镜号接入 Blender 5.3，按需读取 Houdini 缓存，再将试帧和视频交回评审。普通创作无需三维软件。需要检查局部修订时，可[按帧试渲并比较两个版本](skills/cineweave-director/production/cineweave-3d/references/jobs.md#同机位试帧)。

例如，要求“沿用现有分镜，用 Blender 预演机甲落地，触地后保持 6 帧再点火，给我接触帧和整段视频”。导演按镜号复用资产、核对剪辑时点，读取已有缓存，交付试片并标注未完成的效果。

多镜头可按[多镜有声审片](skills/cineweave-director/production/cineweave-3d/references/jobs.md#多镜有声审片)顺排本地 PNG 镜头，在指定帧放置 WAV 音效。先用 `cw.py produce cut.json --plan` 核对时间，再执行渲染与合片。

成片可用 [离线审片台](skills/cineweave-director/production/cineweave-3d/references/jobs.md#逐帧批注与返修) 播放、逐帧查看源图、导出批注。返修后并排查看同帧，核对未指定的镜头和声音计划。

## 开始创作

要完整交付，可直接提出“开发一部短片并生成全套提示词”。[短片创作流程](skills/cineweave-director/references/optional/short-film-creation.md)统一叙事、视觉开发、导演摄影、配音和剪辑；[完整样例《图尽》](skills/cineweave-director/references/optional/adaptation-example.md)展示每项可复制稿，不用自行补齐被省略的镜头。

支持文字单镜／多镜、单首帧、首尾帧、全能参考及分镜板视频规划；按任务选择路径，不要求所有任务先制首尾帧。完整方案统一空间、摄影、灯光、声音与剪辑，模型和界面支持另行核验。

```text
使用 $cineweave-director。为原创纸灯节写一条海报提示词，
竖版，画面中央留出标题区域，细节由你设计。
```

```text
使用 $cineweave-director。把“信使归还一把钥匙”写成 12 秒无声短片。
给出角色资产、三个镜头、每镜首帧与视频运动提示词，保持空间连续。
```

```text
使用 $cineweave-director。先设计一张九宫格分镜参考图，再写整板参考的视频提示词。
明确每格对应镜头或动作阶段、阅读顺序和时长；整板参考，不必逐镜制作首尾帧。
```

```text
使用 $cineweave-director。保留这张角色图的脸与服装，
设计她把灯笼递向镜头的图生视频提示词，包含表情、运镜和剪辑余量。
```

默认简体中文，指定台词、字幕、标题和专有名称保留原文。提示词充分展开与画面有关的人物、场景、摄影及动作细节，使用专业术语并落实到可见结果；完整规范见[提示词细节规范](skills/cineweave-director/references/optional/prompt-detail-standard.md)。普通草稿直接交付并检查相关维度；综合评审、完整场次定稿及镜头组正式交接执行六视角逐镜评审。JSON 契约与节点标签按需使用。

## 能做什么

| 创作任务 | 交付内容 |
| --- | --- |
| 故事与短剧 | 世界背景、梗概、因果节拍、场次、台词及连续性 |
| 人物／场景／道具资产 | 稳定身份、当前外观、空间与材质、视图计划、提示词 |
| 单图与视觉开发 | 主体、动作瞬间、取景、光线、质感及针对性负向约束 |
| 分镜与图生视频 | 逐镜初态、动作、终态、运镜、表演、声音及剪辑余量 |
| 参考与修复 | 参考职责分工、可见问题、保留项、最小修改及复查点 |


## 按需使用的指南

- [场次级导演生产关卡](skills/cineweave-director/references/optional/scene-directing-pipeline.md)：八阶段从戏剧任务、场景地理、Blocking、覆盖、声音剪辑到小样和修复；完整短片／正式连续镜头才加载，不影响普通单图。
- [《玄奘》双段重要实践案例](skills/cineweave-director/references/optional/xuanzang-director-case-study.md)：约 11:47＋10:59 两段课程的可采纳导演方法、反例与 CineWeave 迁移，明确作者口播与案例推论边界。

- [Higgsfield 电影短片教程研究与 CineWeave 工作流映射（2026-10-26）](skills/cineweave-director/references/optional/video-platform-adaptation.md#higgsfield-电影短片工作流)：区分官方功能、公开视频课程章节和可迁移的导演原则；不依赖 Higgsfield 才能使用本 Skill。
- [Skill 入口](skills/cineweave-director/SKILL.md)：交付规模、创作顺序与领域路由。
- [镜头工作台](skills/cineweave-director/references/optional/shot-design-workbench.md)：注意力、动作瞬间与关键帧准备度。
- [镜头语言与叙事作用词典](skills/cineweave-director/references/optional/cinematic-patterns.md#镜头语言与叙事作用词典)：7 种核心技法、28 种扩展、中文镜头示例及 AIGC 分镜交接；影视叙事必经逐镜选镜。
- [群像调度与逐镜评审](skills/cineweave-director/references/optional/ensemble-direction-and-review.md)：演员触发、配角任务、六视角检查与单变量修订。
- [平台适配](skills/cineweave-director/references/optional/video-platform-adaptation.md)与[剪辑余量](skills/cineweave-director/references/optional/video-timing-and-handles.md)：参考、时长与人工交接。
- [画质与引擎流程](skills/cineweave-director/references/optional/rendering-quality-workflows.md)：画风规则、Unreal／Blender 预演与渲染、采样、色管和交付验收。
- [AIGC 控制与评审](skills/cineweave-director/references/optional/aigc-control-and-evaluation.md)：结构／身份／风格参考分工、局部编辑保留及对照试片。
- [连续性](skills/cineweave-director/references/core/visual-bible-and-continuity.md)与[诊断](skills/cineweave-director/references/optional/generation-diagnostics.md)：保留已通过部分，修复明确问题。

## 安装与使用

CineWeave Director 3.5.1 使用统一入口 `$cineweave-director`。按版本标签安装，三维工具已随包提供。

```bash
codex plugin marketplace add Wilder1222/cineweave-director --ref v3.5.1
codex plugin add cineweave-director@cineweave-director
```

## 可选检查与结构化交付

只读检查器需要 Node.js 22+；完整六视角评审在 Node 可用时整理工作表并实际检查，草稿和局部请求可人工聚焦检查。选择工作表且 Node 可用时也须实际检查：

```powershell
node skills/cineweave-director/scripts/check-delivery.mjs --text "值得专程回来"
node skills/cineweave-director/scripts/check-delivery.mjs worksheet.json
node skills/cineweave-director/scripts/check-delivery.mjs --project-workflow project-workflow.json
node skills/cineweave-director/scripts/check-video-plan.mjs workbook.json
node skills/cineweave-director/scripts/check-video-plan.mjs workbook.json --evaluation-date 2026-10-12
node skills/cineweave-director/scripts/check-shot-review.mjs review.json
node skills/cineweave-director/scripts/check-shot-review.mjs --camera-language camera-workbook.json
node skills/cineweave-director/scripts/check-change-impact.mjs impact.json
```

交付检查器检查字数、成片时间线与字幕；视频检查器检查节点、参考声明和生成余量；逐镜检查器检查所选视角的覆盖、结论与未决项；[变更影响检查器](skills/cineweave-director/references/optional/drafts-and-change-impact.md#只读变更影响查询)查询声明字段的消费者、传递影响和依赖待审项。它们不验证真实媒体效果或平台能力。

多集短剧、跨时期／多造型人物或恢复制作项目可按需使用[项目与镜头回流](skills/cineweave-director/references/optional/project-workflow.md)索引既有集／场／镜、准确资产版本、整组预演和候选。`--project-workflow` 只读核对声明关系并派生资产反查，保留未展开集、过期输入和未提供媒体，不解析正文来猜业务状态，不自动选用或生成。

视频工作表可选填[返回音频与采用窗口](skills/cineweave-director/references/optional/video-sound-and-delivery.md)，核对声明的时长、来源区间、同步锚点及指定模板配对。提供评估日期才比较证据查阅日期；填写测量来源或通过时间算术不会提升为实际媒体、测量或权利已验证。

系统集成需要规范 JSON 时，按[契约索引](skills/cineweave-director/resources/contracts/index.json)读取对应 schema 与示例；工作稿不必填写整套协议。机器字段、枚举、参数及哈希保持兼容，说明与创作文本使用中文。示例中的许可、引用和回执是模拟数据。

[贡献指南](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [MIT 许可证](LICENSE)
