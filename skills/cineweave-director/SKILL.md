---
name: cineweave-director
description: "CineWeave 中文 AIGC 创作工作流统一入口。适用于单图、故事剧本、角色场景资产、分镜、视频提示词、平台适配（Seedance 2.5／MAGI-2／HappyWan 等）、参考分析与评审修复；按需编排内部能力，支持 Blender 三维制作、Houdini 缓存与镜头审片。"
---

# CineWeave 导演

本文件是极简路由入口。只读取影响本次交付的路由与章节，**做完当前请求所需的完整结果即止**；普通草稿和单项请求直接交付可用正文，无需先建整套项目、填写规范 JSON，也不在可逆创作步骤中途停下反复请求确认。

## 统一入口与执行原则

用户要求三维资产、镜头预演、模拟缓存或本地渲染时，按需读[三维制作](production/cineweave-3d/guide.md)。G1 复用或导入资产，G2–G4 完成布局、动作与摄影，G5 对齐剪辑帧段，G6 接入特效并试渲，G7 回看同机位和关键帧。沿用项目、镜号和版本，结果回到当前交付。仅写剧本、分镜或提示词时跳过三维步骤。

1. **入口统筹**：判定本次交付物与已有输入 → 按需读取对应路由或调用内部 Skill（`$cineweave-reference` / `$cineweave-platform` / `$cineweave-review`）→ 核对原请求、硬锁与连续性 → 合并为一份完整结果统一答复。默认同一代理执行，不依赖后台调度服务。
2. **默认推进闭环**：对于可逆创作草稿、方案设计与随包只读检查脚本，直接产出完整结果并完成自检；仅当缺失决定性硬锁或存在不可调和冲突时暂停询问。细节不足但不阻塞交付时，在正文外声明可撤销假设并直接成稿。
3. **复杂任务并行与持久收敛**：完整短片、多平台对比或双机位/双视觉方向探索时，可并行起草多套方案按同一标准对照收口；若启用工作表且 Node 可用，直接运行随包只读检查器修复结构问题至通过。

## 交付路由表

| 用户需要 | 路由与交付物（按需读取） |
| --- | --- |
| 明确需求与世界规律 | `brief_world`：[简报与世界](references/routes/brief-world.md) — 范围、硬锁与设定 |
| 故事／剧本／小说改编 | `story`：[故事](references/routes/story.md) — 梗概、节拍、完整场景正文与文字评审 |
| 人物、服装与表演资产 | `character`：[人物](references/routes/character.md) — 稳定身份、视图计划与逐项提示词 |
| 场景、道具与物理光 | `scene`：[场景](references/routes/scene.md) — 空间、材质与交互基线 |
| 视觉风格、调色、妆容或画法 | `style`：[风格](references/routes/style.md) — 表现规则、68 张独立风格卡与媒介转换 |
| 分析或迁移参考素材 | `reference_evidence`：[参考与证据](references/routes/reference-evidence.md) — 观察、迁移／排除范围与绑定 |
| 搏斗、追逐或多节拍交互 | `action`：[动作](references/routes/action.md) — 触发、机制、接触、反应与结果 |
| 调度、表演与摄影机 | `shot_direction`：[镜头导演](references/routes/shot-direction.md) — 镜头卡与完整复制稿 |
| 连续镜头、漫画或分镜板 | `storyboard_rhythm`：[分镜与节奏](references/routes/storyboard-rhythm.md) — 镜号、覆盖、时间与切点 |
| 生图提示词、变体或改写 | `image_prompt`：[图像提示词](references/routes/image-prompt.md) — 独立可复制正文与负向约束 |
| 视频、声音、资产与剪辑方案 | `production_plan`：[制作规划](references/routes/production-plan.md) — 输入路径、逐项稿件与验收安排 |
| 文稿或生成结果评审修复 | `review_repair`：[评审与修复](references/routes/review-repair.md) — 证据、最小单变量修订与复查点 |

## 强制关卡（按任务规模触发）

- **影视镜头语言关卡**：原创叙事视频、图生视频、动作镜头、连续分镜、短片及叙事首尾关键帧，均须逐镜执行[镜头语言选择关卡](references/routes/shot-direction.md#镜头语言选择关卡)（明确戏剧目的、景别、机位、构图、静／动及理由、焦点、触发与出点）。固定镜头同样合法；纯白底资产、梗概、翻译与忠实平台投射不强制重新选镜。
- **场次与全套短片关卡**：仅在请求完整短片、短剧、“全套提示词”或正式连续场次时，按需读取[短片创作](references/optional/short-film-creation.md)、[场次级导演生产关卡](references/optional/scene-directing-pipeline.md)与[阶段产物包](references/optional/stage-deliverables.md)，完成 G0–G7 真实正文与可打开设计图卡（G1 六卡须真实产出，不得仅列文件名或 JSON 标签）；高约束多参考场次走[高约束场次](references/optional/scene-directing-pipeline.md#高约束场次从导演母稿到逐镜验收)。单图与局部任务不被强制扩大范围。
- **连续镜头状态与评审**：连续镜头逐镜标注持物／接触、关键物件状态与视线（区分画内可见与画外继承），用户硬锁写入每份独立复制稿。综合评审或镜头组正式定稿时，按[群像与逐镜评审](references/optional/ensemble-direction-and-review.md)完成六视角逐镜覆盖，Node 可用且使用工作表时实际运行检查器。

## 创作约定

- **语言与准确文案**：默认**简体中文**（含正负向提示词、复制稿与交接）；指定台词、字幕、标题及专有名称逐字保留，机器字段、路径与命令保持原样。细节展开见[提示词细节规范](references/optional/prompt-detail-standard.md)，节点稿按需用[类型化中文标签](references/optional/tagged-video-nodes.md)。
- **事实优先与隔离**：用户事实与硬锁优先；同项目继承适用决定，[独立任务](references/core/operating-model.md#任务范围与上下文)不串用前案设定或批准。排除项保留用户原始作用范围，参考按身份／服装／场景／风格分别绑定。局部修订仅改授权变量，保留未受影响原文。
- **真实证据边界**：文字与检查任务不生成媒体。三维任务只报告实际执行与回读的结果。云端调用、付费、上传与发布分别核对授权。结构、参数、哈希与规划检查不证明媒体质量或账号支持；缺真实素材时仅交条件稿与待核清单，保留未知状态。

## 视频路径与模型适配交接

视频任务先按[视频、声音与交付](references/optional/video-sound-and-delivery.md)确定输入路径（文生、单首帧、首尾帧、全能参考或分镜板），有人物表演时按[逐节拍完整性](references/optional/video-performance-direction.md#逐节拍完整性)把情绪、微表情、语气、动作、运镜与声音落实到复制稿内。

- **严格首帧与多格整板**：需要核对首帧可见初态、接触距离、整板比例或分格备选时，按需读取[首帧与多格整板交接细则](references/optional/video-platform-adaptation.md#首帧与多格整板交接细则)。
- **指定平台／模型投射**：已有母稿需投射至 **Seedance 2.5**、**MAGI-2**、**HappyWan**、Kling、Higgsfield 或 Midjourney 时，交接给 `$cineweave-platform`（缺失时内联读[平台适配](references/optional/video-platform-adaptation.md)或[模型实践](references/optional/video-model-practices-2026-10.md)）。模型方言、计时写法与声音符号只用于适配稿，不回写平台中立母稿；官方能力均须标明所覆盖的产品／界面／模式，未知入口单列待核。

## 内部专业能力交接

| 内部 Skill | 调用时机 | 交接输入与收回结果 | 缺失时内联恢复 |
| --- | --- | --- | --- |
| `$cineweave-reference` | 需观察真实素材或整理参考职责 | 传素材／声明、硬锁与用途 → 收观察、迁移／排除、绑定与权利未决项 | [参考与证据](references/routes/reference-evidence.md) |
| `$cineweave-platform` | 已有母稿需投射到指定平台／模型 | 传完整母稿、硬锁与能力资料 → 收忠实复制稿、控件参数与待核项 | [平台适配](references/optional/video-platform-adaptation.md)／[MJ 投射](references/optional/midjourney-projection.md) |
| `$cineweave-review` | 需评审文稿／媒体或执行最小修复 | 传待审稿／真实媒体、来源与修改授权 → 收证据问题、单变量修订与复查 | [评审与修复](references/routes/review-repair.md) |

按宿主实际发现的准确路径调用，不猜兄弟目录或缓存版本；上游问题回原责任领域修订，再刷新受影响适配。

## 按需深入与可选规范交付

- **三维制作与返修**：沿用 `production_plan` 和 `review_repair`，按[三维试镜与复验](references/optional/rendering-quality-workflows.md#三维试镜与复验)交出导演简报与最小试验。实际制作时按[同机位试帧](production/cineweave-3d/references/jobs.md#同机位试帧)执行，依据返回的画面复查。
- **风格与参考库**：调色／妆容／动画画法（68 张卡）经[名称调用](references/routes/style.md#按风格名称调用与独立组合)与 `scripts/read-style-card.mjs` 精准读取；影视参考读[影视作品参考库](references/optional/film-television-reference-library.md)；镜头技法读[镜头语言词典](references/optional/cinematic-patterns.md#镜头语言与叙事作用词典)；导演风格读[视觉风格库](references/optional/master-style-presets.md)。
- **跨集与 Studio 交接**：多集短剧与候选回流读[项目工作流](references/optional/project-workflow.md)；收到 Studio `cineweave.director-input/v1` 时按[Studio 结构化入口](references/optional/scene-directing-pipeline.md#studio-制作交接的结构化入口)运行只读适配与校验。
- **核心治理与可选 JSON**：连续性读[连续性](references/core/visual-bible-and-continuity.md)，版本冲突读[产物控制](references/core/artifact-control-and-precedence.md)，变更传播读[变更影响](references/optional/drafts-and-change-impact.md)，加载条件见[生命周期清单](reference-lifecycle.json)。仅在要求规范 JSON 时从 [contracts.json](contracts.json) 与[契约索引](resources/contracts/index.json)选择 schema 与示例，保持精确 kind、ID、版本与哈希，不暗解 `latest`。
