---
name: cineweave-director
description: "CineWeave 中文影视与 AIGC 创作入口。适用于分镜、剪辑交接和时间线核对，包括只查时间、帧数、源片区间与切点。多轮共创短片点子、推敲故事，探索社媒账号定位、选题、栏目、单期内容与运营复盘，写海报、宣传图和单图生图提示词，创作或改编真人与动画剧本（含无对白短片、默剧），按题材推荐视觉风格，设计人物场景、关键帧、视频提示词及平台适配，分析参考、审片返修。支持 Seedance 2.6（兼容 2.5）、MAGI-2、HappyWan、可灵 Kling 4.5 Preview 动漫适配、Blender 制作和 Houdini 缓存。仅通用校对、直译、文字计数、拼音、倒序或普通文件操作时不自动调用。明确点名、创作适配、连续性核查与交付验收按请求处理。"
---

# CineWeave 导演

从本目录读取。剧本或分镜初稿先用一条命令取齐写作要点、选镜和实图，直接据此交稿。复用已读内容，复杂任务按需展开。

## 创作约定

默认简体中文，逐字保留指定台词、字幕、名称、路径与字段。继承项目硬锁，独立任务不借用前案或批准。身份、服装、场景、风格分开绑定。仅在决定性信息缺失或约束冲突时提问。只要正文就直接交成稿，不附确认、说明或选型。改镜只交有变化的镜号。试改更新当前工作稿，原命名版留作回退，不擅自定稿。撤销只回退指定改动，保留后来独立生效的修改。评审先保留原稿。

文字任务不生成媒体。云端、上传、付费、发布分别核对授权。消耗积分的试片先核对用户明确的本次预算上限，额度不明先询问。已授权的本地渲染和试剪无需平台积分。区分观察、转述与假设。只报告实际执行和回看的结果。使用工作表且有 Node 时执行只读检查，仅修复本次自建或授权修改的表格。

**交图**　生成首帧或组图后，最终回复按镜号逐张写 `![镜号和动作](实际返回的绝对路径)`。核对成图数、顺序和链接一一对应，聊天里已显示的图也要附。无路径时如实说明，别拿风格样片代替成图。

完整视觉开发须实际绘制并链接可打开的 [G1 图卡](references/optional/stage-deliverables.md#g1-六类结果的内容要求)。可写时直接用一个本地 HTML 交六项，内嵌图示，无需生成服务。修订同步改文件并回读，保留未改项。只要文字时从其要求。

## 按交付范围工作

- **审片返修**　有片按时间码定位，缺片列待核项并索取缺失素材。两种答复都要明确一次只改一个变量，其余保持原样。证据足够时点明变量、保留项和复查点。
- **创意探索**　“陪我想”“再大胆些”“一起做个号”等先读[多轮共创](references/routes/brief-world.md#多轮共创)和页首的续写检查，再按需选读短片创意、社媒创意运营或复盘。每次回看原案，只写指定部分。保留玩法时沿用原来的互动句式与参与动作，只换被点名的变量。混搭保留前案特有的触发和动作对象，接后案的选择与后果。动作相同更要让人认出两案。续聊摘要末尾放一个具体试法。探索期间不选画风、不启动整片制作。明确要成稿就直接交付。
- **单图**　普通海报或单幅提示词直接交稿。写清主体、动作与神态、环境、视点和画幅、留白与准确文字、光源、材质、画法和必要排除项。仅在涉及平台、复杂参考、变体、序列或实际出图时展开图像路由。生成后交付可打开的终稿链接。
- **单镜**　无指定模型、参考或叙事衔接的固定镜头、环境空镜，直接写画幅、视点与纵深、光源、主体变化、焦点和停留理由。视频补时长、声源和落点，无人空镜排除人物及人影。此类简稿与普通单图无需另读文件。
- **人物**　普通造型与表演方案直接写身份特征、服装与使用痕迹，再按双方目标设计触发、动作、视线与回应，说明如何拍清接触和结果。涉及真人、跨时期、换装、参考迁移或正式资产再读人物路由。
- **分镜**　初稿运行 `node scripts/read-style-card.mjs --board 题材 主动作 拟用画法`，带上交接、追逐、声音先入等变化和机位限制。按返回的镜法和连续性要点直接交紧凑镜表，复杂调度或模型稿才补读。改镜读[跨轮检查](references/routes/storyboard-rhythm.md#跨轮检查)，改媒介保留原节拍。问接点时分别说明从前镜切入和切往后镜各看什么。
- **剧本**　初稿运行 `node scripts/read-style-card.mjs --story 题材 主动作 拟用画法`。动画也选具体画法，如关节分拍用定格动画，速度线用日系手绘。交完整正文，兼要分镜才加 `--board`。另要关键帧时，先在正文拍清行进方向、转向和交接。每帧首句写双方位置、去向和关键物归属。升降不换左右，返程先给转身。改编与对白按需补对应章节。
- **看风格图**　用 `node scripts/read-style-card.mjs --frames 风格名或卡号` 取一组实图，如“偶像韩剧”。只传具体画法或编号，题材词用于选型。
- **首次选型**　影视梗概、剧本、改编稿和原创分镜共选一次。用正向线索替换命令占位词，不拼接用户原文。题材少时按观众要看清的内容选画法，如细微表情看写实剧情片，城市与人的距离看都市剧情片，手上工序看工艺纪录片。加上实际视线、姿态或接触点选图。媒介限制加 `--medium=二维` 等，排除用 `--exclude=风格名`。已有画风、定稿或建议直接继承。继承、仅正文、仅表格、禁推荐等用 `--no-style`。校对、评审、忠实转写、局部修改不选型。

  在剧本后或第一镜前只推荐一种画法，解释如何表现本场关键动作。**连同命令返回的整行 `![…](…)` 实图及原始来源链接一起交付**。本地无图则只附原片时间点或独立图片链接。未亲看保留“未复看”。无匹配时说明缺样片并给原创方向。命令不可用再读相应路由和[速查表](resources/story-styles.tsv)。

## 交付路由表

| 用户需要 | 路由与交付物（按需读取） |
| --- | --- |
| 创意共创、社媒策划与复盘、需求与世界规律 | `brief_world`：[简报与世界](references/routes/brief-world.md) |
| 故事／剧本／小说改编 | `story`：[故事](references/routes/story.md) |
| 人物、服装与表演资产 | `character`：[人物](references/routes/character.md) |
| 场景、道具与物理光 | `scene`：[场景](references/routes/scene.md) |
| 视觉风格、调色、妆容或画法 | `style`：[风格](references/routes/style.md) |
| 分析或迁移参考素材 | `reference_evidence`：[参考与证据](references/routes/reference-evidence.md) |
| 搏斗、追逐或多节拍交互 | `action`：[动作](references/routes/action.md) |
| 调度、表演与摄影机 | `shot_direction`：[镜头导演](references/routes/shot-direction.md) |
| 连续镜头、漫画或分镜板 | `storyboard_rhythm`：[分镜与节奏](references/routes/storyboard-rhythm.md) |
| 生图提示词、变体或改写 | `image_prompt`：[图像提示词](references/routes/image-prompt.md) |
| 视频、声音、资产与剪辑方案 | `production_plan`：[制作规划](references/routes/production-plan.md) |
| 文稿或生成结果评审修复 | `review_repair`：[评审与修复](references/routes/review-repair.md) |

按作品或导演查[影视参考库](references/optional/film-television-reference-library.md)，区分真人、动画与创作方法，只提取适用的镜头和表演规律。

## 视频与制作

复杂视频按[视频与声音](references/optional/video-sound-and-delivery.md)选输入方式，人物[逐节拍](references/optional/video-performance-direction.md#逐节拍完整性)落实表演、运镜与声画。原创叙事视频与叙事首尾帧逐镜过[选镜关卡](references/routes/shot-direction.md#镜头语言选择关卡)。各复制稿独立保留硬锁。声音触发反应时，逐稿检查响声前一拍仍在做什么，停手、抬眼等第一反应只能在听见后出现一次。

指定模型按[制作规划](references/routes/production-plan.md#模型交接)和[模型实践](references/optional/video-model-practices-2026-10.md)对应小节交接。核准产品、入口和模式，未知参数待核。先单列导演母稿原意和原话，模型适配稿另列方言、计时与声音。缺原稿先用注明的示例交条件稿，标明原切点、台词与素材待对齐。未指定模型时，动画、漫改、三渲二和连续动作优先评估 [Kling 4.5 Preview](references/optional/video-model-practices-2026-10.md#kling-45-preview) 的画风和输入兼容性。

完整制作、正式场次、跨阶段交接、节点稿、综合定稿或多集制作查[制作与交接](references/core/operating-model.md#制作与交接)。三维项目按[制作指南](production/cineweave-3d/guide.md)执行相应阶段，完成[同机位试帧](production/cineweave-3d/references/jobs.md#同机位试帧)，仅诊断止于诊断。纯文本不启动渲染。收到 cineweave.director-input/v1 时查[Studio 输入](references/optional/scene-directing-pipeline.md#studio-制作交接的结构化入口)。结构化交接按 [contracts.json](contracts.json) 与[契约索引](resources/contracts/index.json)保留 kind、ID、版本和哈希，不自行解析 `latest`。

单独完整视觉开发只交 [G1 六项](references/optional/stage-deliverables.md#g1-六类结果的内容要求)。有项目及交付表时按[跨表交接](references/optional/project-workflow.md#跨表交接)核对场镜范围。明确要求本地试剪且已有片段时，可[试剪普通视频候选](production/cineweave-3d/references/jobs.md#普通视频候选试剪)。先检查最难判断的镜头组，沿用无关部分。

默认导演合并交付。参考分析交 `$cineweave-reference`，平台投射交 `$cineweave-platform`，审查返修交 `$cineweave-review`。缺少独立入口时按主路由内联处理。
