<p align="center"><img src="assets/cineweave-director-logo.png" alt="CineWeave 导演标志" width="160"></p>
<h1 align="center">CineWeave 导演</h1>
<p align="center">中文短片与社媒创意共创、三维预演与审片。</p>

从 `$cineweave-director` 开始。只有一个画面或一句话，也能和导演[一起找方向](#一起找方向)。有明确交付物时可以直接要成稿。

需要配图的动画默剧也可以直接说“使用 $cineweave-director，写一段无对白动画剧本，附三幅关键帧描述和一张带出处的风格参考图”。宿主提示 Skill 列表超出上下文预算时，点名入口可以减少漏用。关键帧描述是文字，风格参考图来自现有图库。

| 工作流能力 | 何时执行 | 返回入口的结果 |
| --- | --- | --- |
| 创意探索 | 短片构思、社媒选题、栏目共创或复盘 | 可比较的试写、跟进反馈的新稿或下一期试验 |
| 导演创作 | 需要需求分析、新母稿、人物场景、动作或分镜 | 当前所需的完整创作稿 |
| 参考分析 | 需要分析实际素材或整理已声明的参考用途 | 观察、迁移／排除范围、绑定与未决项 |
| 平台适配 | 已有母稿且需要指定平台的投射 | 忠实复制稿、实际控件及待核对项 |
| 评审修复 | 请求检查、正式评审或处理明确问题 | 有依据的问题、最小修订责任与复查 |
| 三维制作 | 请求建模、预演、特效或渲染时 | [资产、镜头与审片](skills/cineweave-director/production/cineweave-3d/guide.md) |

三维步骤随导演插件提供。按原镜号接入 Blender 5.3，按需读取 Houdini 缓存，再将试帧和视频交回评审。普通创作无需三维软件。需要检查局部修订时，可[按帧试渲并比较两个版本](skills/cineweave-director/production/cineweave-3d/references/jobs.md#同机位试帧)。

例如，要求“沿用现有分镜，用 Blender 预演机甲落地，触地后保持 6 帧再点火，给我接触帧和整段视频”。导演按镜号复用资产、核对剪辑时点，读取已有缓存，交付试片并标注未完成的效果。

多镜头可按[多镜有声审片](skills/cineweave-director/production/cineweave-3d/references/jobs.md#多镜有声审片)顺排本地 PNG 镜头，在指定帧放置 WAV 音效。先用 `cw.py produce cut.json --plan` 核对时间，再执行渲染与合片。

成片可用 [离线审片台](skills/cineweave-director/production/cineweave-3d/references/jobs.md#逐帧批注与返修) 播放、逐帧查看源图、导出批注。返修后并排查看同帧，核对未指定的镜头和声音计划。

当前源码还支持[普通视频候选试剪](skills/cineweave-director/production/cineweave-3d/references/jobs.md#普通视频候选试剪)，无需 Blender。先对照已选剧本查漏场，再把多个候选的可用部分接成一镜。批注保留候选和源帧，返修版可与原版在同一成片帧对照。

## 一起找方向

可以顺着聊，也可以直接跳到任一轮。导演会沿用当前对话里仍适用的条件，区分“想再试试”和“确定采用”。只探索时不会自动查画风或进入整片制作。

**短片**　[从点子到关键场面](skills/cineweave-director/references/routes/brief-world.md#短片创意)

> 陪我想个 90 秒短片。凌晨的洗衣房只剩两个人，烘干机早就停了，谁都不肯先走。给我 A、B 两种走法。
>
> 留 A 的开头，换 B 的代价。不要爱情，只试最后十秒。
>
> 这个结尾定了。其他你决定，写完，只给剧本正文。

**社媒**　[从栏目到单篇](skills/cineweave-director/references/routes/brief-world.md#社媒创意运营) · [复盘与下一期](skills/cineweave-director/references/routes/brief-world.md#社媒复盘)

> 想做一个拍下班路的小红书账号。每周只能拍一段空镜，希望大家留言讲自己的故事。陪我试两种玩法。
>
> 喜欢第二种，但不要怀旧。排三期，给第一期一个能直接拍的开头。
>
> 假设前两条视频发满七天，各有 1200、3000 次播放，收到 18、24 条讲亲身经历的留言。帮我复盘，第三期只改结尾提问。

换会话前可以说“给我一段续聊摘要”，下次粘贴即可继续。也可以把短片发展成栏目，让观众试写番外，正片设定单独保留。策划和复盘使用已有材料或明确标注的假设，不自动采集账号数据或发布内容。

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


## 3.7 的使用与验证

已有剧本、分镜和回片时，可以先做[跨表交接](skills/cineweave-director/references/optional/project-workflow.md#跨表交接)，检查漏镜、台词和采用区间。再用[本地候选试剪](skills/cineweave-director/production/cineweave-3d/references/jobs.md#普通视频候选试剪)对照两版画面，核对改动是否只落在指定片段。

只要一段复制稿、改一句台词或做忠实转换时走快速路径。剧本和分镜按当前阶段交付，完整生产包才展开场次 G0–G7。审查只改用户授权的范围。多轮改稿记录锁定项、暂定项和持物变化，状态重新一致后停止向后修改。

在仓库根目录运行 `node skills/cineweave-director/scripts/read-style-card.mjs --recommend --brief --explain --medium=三渲二 修仙 御剑 云海` 查看组合。保留 HW01 的三渲二画法，只借 WN01 的空间构图。用 `--style=民俗剪纸` 等锁定已有画法，使用 `--exclude=卡号` 排除具体案例。去掉 `--brief` 可看提示词和出处，JSON 模式将 `--json` 放在 `--recommend` 前。读单卡仅需编号。

更新作者源 Markdown 后执行 `node scripts/generate-style-index.mjs` 与 `npm run skills:sync`。衍生的 `resources/style-index.json` 不手改，`npm run validate` 会全量复算。精确编号查卡不依赖其余库的检索目录。构建后执行 `node scripts/check-release-parity.mjs` 对照源码和包，用 `--installed=<实际插件根目录>` 再核对已安装文件。正式发布核验加 `--release`，需要匹配的安装目录、干净工作树与本地 HEAD 对应标签；该命令不会发布或切换插件。

### 路由依赖与职责

运行 `node scripts/skill-catalog.mjs` 可查看每条路由必读的文档、输出契约、目标负责人和实际承担该契约的 Skill。路由专属文档应只登记本路由。跨路由按需参考由生命周期清单管理，参考证据路由还需保留权利核验文档。

### 行为与画面复核

1. `node scripts/evaluate-behavior.mjs --plan` 输出盲测任务和题集摘要。显式任务按原文调用，自然任务在目标宿主新会话中原样提交，不附带期望行为。同一任务的追问保留会话，其他任务隔离。不得把指定读取 Skill 的试跑计作隐式触发。涉及附件时记录实际提供的材料，缺失时采用条件稿评分。
2. 将受信宿主单独采集的记录保存为 captures.json 数组，每条含 `id、sessionId、host、model、version、buildDigest、forced、turns`。每题独立会话。版本和摘要从实际分发目录核算，对照计划值。每轮保存原始 `input、output`，实际可观察加载时标记 `observed=true`，`loaded` 只列本插件实际读取的文件，每项含插件相对路径 `path` 和实际文件 `sha256`。路径统一使用正斜杠，不可把任意路径裁成相同后缀。无轨迹时保持待核。普通纠错与翻译应静默，单句对白与忠实适配允许调用，未点名的导演创作须自然触发。
3. reviews.json 含 `fingerprint` 和 `runs`。每条保留对应采集字段，追加唯一 `runId`、`reviewer` 和 `review`。按题集各项要求填写布尔 `pass`、复核依据 `evidence` 和原文摘录 `quote`。共创题按 `followUp` 数组顺序在同一会话追问，按各项 `turn` 引用指定轮次的回答（首轮为 1，未指定时取末轮）。`exploreThrough` 指仅做创意探索的最后一轮，在此之前及当轮检查简报路由和过早选型、制作的读取记录。运行 `node scripts/evaluate-behavior.mjs --score reviews.json captures.json`，同宿主模型和构建每题至少三次。脚本检查记录一致性，不能证明自填文件真实或取代人工复核。原始日志脱敏后本地保管，禁止提交私有材料。保留 2.5 回归题，另测方舟 Seedance 2.6 编辑。会话和运行编号仅用英文、数字、点、冒号、下划线或连字符，首字符为字母或数字。摘录与依据须至少两个有效字符。跨模型报告只看同宿主结果 `passedOnHost`，原题集 `complete` 还要求匹配目标模型。
4. `npm run stage:check` 验证示范清单。安装 Python Playwright 及本地 Chrome 的环境再运行 `python -X utf8 scripts/check-svg-layout.py`，可传入其他受信的本地 SVG 板目录。检查原字体及备用字体的文本外框，不验证成片质量。

## 按需使用的指南

- [多轮共创](skills/cineweave-director/references/routes/brief-world.md#多轮共创)借鉴 [BMad Creative](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/skills/creative/bmad-creative-agent-director/SKILL.md) 的作者反馈与取舍、[Short Film Development](https://github.com/0xhughs/director-skills/blob/main/skills/short-film-development/references/story_development_workflow.md) 的动作与结尾推演、[小红书创作套件](https://github.com/xintu1314/xhs-creator-suite) 的栏目规划与同类内容复盘。直接使用导演入口即可，无需安装这些项目。
- **剧本自动选风格**　直接给导演剧本或梗概即可。首次创作按[题材、人物关系与关键场面](skills/cineweave-director/references/routes/style.md#从剧本自动推荐视觉风格)给出主推、实际剧情依据与参考画面，再沿用到资产和分镜。指定画风优先，仅正文或局部修订不追加建议。手动复核候选可执行 `node skills/cineweave-director/scripts/read-style-card.mjs --recommend --medium=真人 赛车 决赛 弯道 前任 重逢`。检索只传正向剧情线索，可用 `--exclude=赛车电影` 排除风格。最终选择由导演结合全剧判断。
- [视频视觉风格库](skills/cineweave-director/references/optional/video-style-presets.md)按视觉风格检索，含 48 组视频原帧和 2 组独立图片，共 50 张卡、39 种风格。执行 `node skills/cineweave-director/scripts/read-style-card.mjs 三渲二 国风水墨 偶像韩剧 中式古装 中式仙侠` 查看跨模型实例。每张卡分别提供风格、首帧及视频提示词。本地素材齐备时，执行 `node scripts/generate-kling-gallery.mjs --all` 重建 `.build/video-style-library/index.html`。原帧按 `frames/SD01-A.png` 等命名，KL 组从原画册读取，独立图片按 `frames/KR01-A.jpg` 等命名。插件分发文字与来源索引。
- 首次拆镜可用 `node skills/cineweave-director/scripts/read-style-card.mjs --board --medium=二维 武侠 剑客 水弧`，一次取得分镜要点、常用选镜手法和带出处的候选图。写剧本换用 `--story`，同时写剧本与分镜可并列，已定画风或要求只交正文时加 `--no-style`。
- 初稿优先按正向线索与卡注选图，同分时再看视线、动作和构图的近义说法。首选卡仍有多张本地图并列时，一次返回这些候选，导演按关键动作选一张，连同对应出处交付。缺图保留原链接。看全组实图用 `--frames HW04`，结构化读取用 `--json --frames HW04`。卡注匹配不代表模型看过这些画面。
- 分镜命令也接收可见变化和拍法限制，例如 `--board --no-style 手部交接 固定中近景 单镜`。需要指定画法时可传 `--style=马拉松风格`，运动赛事本身不会触发这一科幻动画风格。
- 读取器从工作目录或项目的 `.build/video-style-library` 检查本地画册。安装版可将 `CW_STYLE_LIBRARY` 指向含 `frames.json` 与 `frames/` 的目录。核对卡片版本、来源、尺寸、文件头和摘要后提供本地图片及原始链接。缺图或不一致时保留原始链接。读取器不下载图片，不将文件校验当成复看。

- [Kling 4.5 动漫风格库](skills/cineweave-director/references/optional/animation-reference-directions.md#kling-45-动漫风格库)含 8 张 KL 卡、24 个公开展示片取帧点与独立的首帧、视频提示词。用 `node skills/cineweave-director/scripts/read-style-card.mjs 剪影动画` 按名称选卡。已有本地原帧时用 `node scripts/generate-kling-gallery.mjs` 重建离线画册 `.build/kling-style-library/index.html`。原尺寸 PNG 存于同目录的 `frames/KL01-A.png` 至 `frames/KL08-C.png`，仅供本地研究，插件只分发卡片与来源定位。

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

CineWeave Director 3.7.1 使用统一入口 `$cineweave-director`。按版本标签安装，三维工具已随包提供。

```bash
codex plugin marketplace add Wilder1222/cineweave-director --ref v3.7.1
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
node skills/cineweave-director/scripts/check-handoff.mjs --project project.json --baseline baseline.json --delivery delivery.json --timeline timeline.json --bindings bindings.json --changed-shot s2
```

只核剪辑时间也可直接问“使用 $cineweave-director，按 25 fps 检查这两个源片区间能否原速接满 4 秒，写出还需要看画面的切点”。注明区间是否包含尾帧。没有视频时，时长能核算，切点处的动作和声音仍要回看。

交付检查器检查字数、成片时间线与字幕；视频检查器检查节点、参考声明和生成余量；逐镜检查器检查所选视角的覆盖、结论与未决项；[变更影响检查器](skills/cineweave-director/references/optional/drafts-and-change-impact.md#只读变更影响查询)查询声明字段的消费者、传递影响和依赖待审项。它们不验证真实媒体效果或平台能力。

多集短剧、跨时期／多造型人物或恢复制作项目可按需使用[项目与镜头回流](skills/cineweave-director/references/optional/project-workflow.md)索引既有集／场／镜、准确资产版本、整组预演和候选。`--project-workflow` 只读核对声明关系并派生资产反查，保留未展开集、过期输入和未提供媒体，不解析正文来猜业务状态，不自动选用或生成。

用[跨表交接示例](skills/cineweave-director/references/optional/project-workflow.md#跨表交接)试跑一场或一镜，按需追加节奏、声画、评审和变更表。`errors` 指出矛盾，`needsReview` 标出缺失依据，`pendingMedia` 提醒实际看听。`retainShotIds` 给出建议沿用的镜头，`recheckCuts` 和 `recheckCues` 列出应回看的接点与待核声画位置。命令退出 0 也不代表成片验收。

视频工作表可选填[返回音频与采用窗口](skills/cineweave-director/references/optional/video-sound-and-delivery.md)，核对声明的时长、来源区间、同步锚点及指定模板配对。提供评估日期才比较证据查阅日期；填写测量来源或通过时间算术不会提升为实际媒体、测量或权利已验证。

系统集成需要规范 JSON 时，按[契约索引](skills/cineweave-director/resources/contracts/index.json)读取对应 schema 与示例；工作稿不必填写整套协议。机器字段、枚举、参数及哈希保持兼容，说明与创作文本使用中文。示例中的许可、引用和回执是模拟数据。

[贡献指南](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [MIT 许可证](LICENSE)
