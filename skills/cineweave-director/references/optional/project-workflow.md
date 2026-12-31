# 跨集项目、资产引用与镜头回流

多集短剧、同一角色跨时期／多套造型、跨场次共享素材，或恢复已有制作项目时按需读取。单图、单段改写和现成母稿忠实适配不要求建立项目表。本页是既有产物的查阅与交接方法，不新增事实权威、根契约、项目存储或生成执行入口。

## 一份项目总览，按本次范围展开

先继承现有设定和已完成正文，明确作品总清单、本次集／场范围与剩余项。创作方向、分集大纲、完整正文分别定位；已有正文可直接从相应阶段继续，不因补索引要求重写或重复批准。单集可按场次推进，多集不必机械各建一套独立设定。

| 查阅层 | 保留的信息 | 避免的误判 |
| --- | --- | --- |
| 项目 | 全部已声明集号、当前工作范围、共享设定位置、仍待展开项 | 两集样例不是全剧完成；未定总集数不编造总量 |
| 每集 | 本集任务／观察对象、设定／大纲／正文的准确位置和修订、场次顺序、进入／退出状态、未决与下一步 | 不从文件名或标题推断正式集号、剧本已审或镜头数量 |
| 每场 | 归属集、完整正文、人物／地点、场次任务、知情／持物／伤情／关系等实际变化、所需镜号 | 叙事时间与展示顺序分别记录；无镜号的正文不冒充已拆镜 |
| 每镜 | 原镜号、所属场次、母稿修订、所用身份／造型／场景版本、准确对白、预演与候选位置 | 一个镜头有完整内容后才列完成，不能用数量或空卡代替 |

每集退出与下一集进入不一致时，先说明时间省略、时期变化或尚待设计的接口，依[故事连续性](../routes/story.md#连续性)核对。集尾钩子取决于作品意图，日常观察作品不被强加悬念。跨集人物知识、道具、伤情与伏笔仍由原正文和连续性记录持有，索引只引用。

## 角色身份、时期和造型适用范围

复用 `CharacterSpec`、已有 `age_state` 变量、`CharacterAppearanceState` 和 `CharacterBinding`，不另造“时期人物”根产物。时期表是叙事适用范围索引：同一稳定身份可以有少年／成年、不同妆造与伤情状态，变化必须在用户允许的年龄／身份范围内，并保留该时期可辨识的身份锚点。服装、发型或同名不能独自证明跨年龄身份。

每种实际使用状态至少能回答：**谁 → 哪个时期／年龄依据 → 哪份外观修订 → 哪些集／场／镜适用 → 从何处开始改变 → 哪些身份特征保持**。同一场内换装或伤情变化优先用准确镜号限定，不能只写“全场适用”。回忆镜的叙事时期不能从集号大小推断。

同一镜头内部脱雨披、卸下配饰等变化，保留唯一角色起态绑定，再用有序 `appearanceChanges` 记录目标外观与可见触发。起态和目标外观均属于同一角色／时期，实际消费的两份资产都保留准确修订；脱下的雨披仍可能作为持有道具存在。不能靠重复角色绑定或同时引用多套衣服来暗示变化已经设计清楚。

| 记录 | 内容责任 | 使用方式 |
| --- | --- | --- |
| 稳定身份 | 原人物母稿与身份依据 | 所有造型引用同一准确身份，无法证明的跨年龄外观仍待检 |
| 时期／年龄 | 正文事件与已允许的年龄状态 | 逐集／场指定适用；倒叙可使用较早时期 |
| 外观／声音 | 指定造型修订、临时状态，相关时带独立声线来源 | 一套外观不暗中改写性格、语言或永久声线 |
| 镜头绑定 | 角色、时期、外观、镜号与参考职责 | 精确绑定；不存在或不适用的状态先修原责任源 |

普通草稿使用可读工作 ID 与本地修订号即可；系统需要正式交接时再绑定已有规范引用。`AssetAliasRegistry` 的精确引用与范围仍有效，不把表中的名称或 `@角色` 当成已经上传、绑定或可自动解析的素材。

## 从镜头消费关系派生资产反查

一份资产保留自己的准确来源、修订和用途；镜头只声明本镜实际消费的资产及职责。身份图、妆造图、空间图、构图白模、动作参考、声音参考各自说明作用，不因使用同一图片就合并权威。探索图只有经用户选择或既有委托选用后，才作为选定引用；生成返回不能自动替代选定资产。

**资产 → 镜号反查由镜头的消费记录推导。**不要同时手填另一份全局使用清单。点击或查询资产应返回集／场／镜及输入版本；反向查镜头应返回同一组准确引用和原稿位置。未声明消费关系不能推断为不受影响，应列依赖待核。

共享资产变化时复用[变更影响查询](drafts-and-change-impact.md#只读变更影响查询)：先列确实受影响的消费项、可保留项与未知依赖，再由所属领域修订。索引检查不自动修改母稿、重拍、换候选或批准新版本。输入旧修订仍可保留为历史依据，但当前交接明确标过期，不能静默指向“最新”。

## 整组预演保留原镜号

对反打、多人互动、连续接触、追逐或复杂机位，选足以检验空间和行动的一组原镜头。先确认完整镜头母稿与组内职责，再制作分镜图／白模／动态参考；按实际平台能力选择整组或分项实施，不固定镜数、素材上限或生成方式。

交接至少保留：组 ID、场次及版本、按成片顺序的原镜号、每格／每段对应镜号、输入资产修订和职责、相邻动作／视线／持物接口、预演实际返回位置或未提供状态。图板排布顺序不替代成片顺序；一镜多格要说明采样时刻，拆格或局部重做后仍回到原镜号。

预演检查分两层：**图内**看构图、关键接触与遮挡是否可读；**组内**看空间轴线、眼线、持物、光源和行动阶段能否承接。预演图通过不证明真实视频的运动、口型、声音或试剪通过。首尾帧承接按用途使用，不把所有反打变成上一镜尾帧的形变延续。

需要数值空间／摄影机控制时转到[外部三维预演交接](camera-previsualization.md#外部工具交接与返回工作单)，继续复用 `SceneBinding`、`ShotSpec`、`CameraPrevisSpec`；预演帧负责构图／运动，角色图负责身份，不能互相替代。

## 候选回到同一镜号

沿用[制作规划](../routes/production-plan.md#生产批次与成片顺序)的“批次 → 镜号 → 源采用区间”关系，将每个外部返回放回原镜头记录。至少带：原镜号、输入母稿和资产版本、真实返回位置或未提供、相关实际任务标识、当前观察问题、保留区间、采用理由与接入／接出复验。没有真实任务时不编造标识，只有链接或路径也不证明媒体可访问。

| 当前材料 | 可报告什么 | 继续所需证据 |
| --- | --- | --- |
| 只有稿件／计划 | 已完成的设计和待制作范围 | 真实候选与准确来源 |
| 已返回候选 | 已声明或实际读到的返回；尚未核验的维度 | 看／听对应媒体，记录实际观察位置 |
| 已选定候选区间 | 用户选择或委托选择的范围和理由 | 镜内及相邻接点复验，真实声画与时长 |
| 小样组可看 | 已组织的镜头和采用窗口 | 观看整组的叙事、动作、节奏、声音和缺失覆盖 |

输入变更使相关候选的旧验收过期，但保留旧记录和已经通过的无关区间。试剪消费来源区间，不能只凭候选总时长拼接。所有窗口声明自己的帧率及端点约定；本页示范检查工作表使用 `[startFrame, endFrame)`，不能混用包含尾帧的契约区间。

## 跨表交接

一份稿只用相应检查器。已有项目表和交付表时，按本次需要组合现有 JSON，无需另填总表。先从作者选定的剧本或冻结的分镜拆解中提取场次和镜号，独立于本次已交文件。缺镜号的场次留在剧本待拆清单，不能靠推断填满。纯文本或单图不要求建表。

以 Skill 根目录为工作目录。最小命令可配合下文的渡口项目表，用这两份输入复现。`baseline.json` 来自选定的剧本范围，也可以传同项目早先冻结的完整项目表。

```json
[{"episodeId":"E01","sceneId":"E01-A","shotIds":["S01"]}]
```

`delivery.json` 只含本次成片范围，局部剪辑也从 0 起算。

```json
{"frameRate":{"numerator":24,"denominator":1},"totalFrames":72,"shots":[{"id":"S01","startFrame":0,"endFrame":72}]}
```

```sh
node scripts/check-handoff.mjs --project project.json --baseline baseline.json --delivery delivery.json --scene E01-A
```

预期本场 `coverageComplete: true`，E02 仍在 `remainingEpisodes`。没有候选及选段时返回 2，保持待审。整片省去 `--scene` 或 `--shot`，核对每个已选集、场、镜的身份和顺序，不能以数量相等替代。两类范围选项不可混用，同类可多次给出。切口之外的紧邻镜保留为外部复查项。缺独立基线时 `coverageComplete` 为 false。工具不能证明基线是否确实涵盖原文。

| 需要核对 | 补给命令的参数 | 使用方式 |
| --- | --- | --- |
| 分镜节奏 | `--rhythm rhythm.json` | 本次范围的 `SequenceRhythmSpec` 以 0 开始，含最后一帧。工具将出点加一再与交付核对。和剪辑同时提供时，必须指向同一份分镜、版本及摘要 |
| 声画计划 | `--video video.json`，可加 `--evaluation-date YYYY-MM-DD` | 复用视频检查器，视频节点写 `shotId`。单节点可只给源时长。多节点拍同一镜须按顺序给成片起止帧，合起来连续覆盖该镜。遵循[源帧与成片帧](video-timing-and-handles.md#源帧与成片帧) |
| 评审 | `--review review.json` | 对齐本次交付镜序。`reviewComplete` 仅针对 `reviewScope` 中的设计或提示词视角。整镜豁免、未解决项需复核 |
| 多段采用 | `--timeline timeline.json --bindings bindings.json` | 使用现有 `EditorialTimelinePlan` 的单主画面硬切，绑定条目形如 `{"mediaId":"media.a","candidateId":"A"}`，整体为数组。镜号由候选给出。跨镜共用同一媒体时按每镜登记候选，定位和帧长须一致 |
| 局部变更 | `--changed-shot S2`、`--changed-asset umbrella` 或 `--impact changes.json` | 前两种明确标出待查镜或整项资产。字段级变化使用[变更影响表](drafts-and-change-impact.md)，沿用同一批生产 ID 与修订。缺依赖、版次不明或输入过期的镜头保留复查 |

**先对齐标识。** 节奏和剪辑会按随包 Schema 校验。跨表共用的镜号以小写字母开头，后接小写字母、数字或 `._-`，共 2 至 160 个字符。示例中的 S2 是人读镜号，正式文件一致写 `s2`。单用项目表仍允许 `S02`。旧表进入正式剪辑前显式核对映射，不自动改写原始 ID。项目镜头修订对应 `shotSpecRef.version`。如有上游正文，在仓库以 `validate-output.mjs --artifacts` 另核精确来源。

**采用只写一次。** 单段可沿用项目表 `adopted:true` 和 `adoptedWindow`。多段拼接时项目表只登记候选和实际返回，同镜各候选的 `adopted:false`、`adoptedWindow:null`。源区间与成片位置只写入剪辑计划。两处都有单段声明时须一致。非等长片段须显式给 `--retime 片段ID`，变速后保持待复查。含叠加、空段、非硬切的正式计划应在剪辑工具复核。

**核对要重听的句子。** 声画节点按整镜设计时只给 `shotId`。确实按某条回片的源帧逐段设计时才加 `candidateId`，此时还会检查等长错位、选错素材。`recheckCues` 从变更镜列出提示 ID、原节点区间、成片区间及所涉各段的源帧。它描述设计意图，未测量实际声音。拼接处的对白要听两侧。变速或声桥无法推出准确帧时保留待核。

**从结果安排下一步。** `shots` 逐镜列出输入、预演、候选、声画节点和采用段。`errors` 为矛盾，先改所属来源。`needsReview` 指出缺依据或需判断的内容。`pendingMedia` 单列仍须实际观看、听审的镜头。`skippedChecks` 列出未提供的输入。变更后从 `affectedShotIds` 找回相关镜头，在 `recheckCuts` 复查镜内与相邻接口。`retainShotIds` 只是本次建议沿用的选段，不替作者批准。退出 1 表示错误，2 表示有待核声明，0 只表示已提供的声明一致。任何退出码都不验证媒体、账号能力、来源权威或成片质量。

### 站台递伞的十二秒试剪

作者要观众看懂姐姐舍不得妹妹。给初看者看无解说的样片，先问“刚才发生了什么？你是从哪里看出来的？”若回答只复述“姐姐说走”，再对照停在两只手和提前切到表情的差别。固定人物、伞柄、轴线、原话和总时长，只改一个切点。没有实际观众时把问题留作测试，勿代填观众答案。

| 成片帧，24 fps | 该镜要读到的变化 | 失败时先查 |
| --- | --- | --- |
| S1 `[0,72)` | 车灯扫过站台。妹妹低头，伞还在姐姐手里 | 人物左右、视线与列车声源 |
| S2 `[72,192)` | 姐姐说“走。”妹妹握稳后，姐姐仍没松手 | 入切时谁先握住，台词和迟疑是否留在采用段里 |
| S3 `[192,288)` | 妹妹抬眼。两人对望后，姐姐才松手 | 切后仍共同持伞，车门声跨切点连续 |

假定 S2 前半段可用。A 的 `[12,84)` 放在 `[72,144)`，B 的 `[24,72)` 放在 `[144,192)`。两段共 120 帧。若 B 提前松手，只替换后段。复查第 72、144、192 帧两侧的手势、光位、衣袖与声音，首尾镜先沿用。若新角度让迟疑更清楚，保留为创作备选，按[评审与修复](../routes/review-repair.md#评审)收口。可按下式检查，实际文件名按项目替换。

```sh
node scripts/check-handoff.mjs --project project.json --baseline baseline.json --delivery delivery.json --rhythm rhythm.json --video video.json --timeline timeline.json --bindings bindings.json --review review.json --changed-shot s2
```

若整镜设计零余量，姐姐的 D1 在该镜 `[15,43)`，则成片 `[87,115)`，对应 A 源帧 `[27,55)`。替换 B 后先核 D1 仍完整，再看姐姐的手在妹妹抬眼前有没有提前离开。有人提出不松手的另一个结尾时，先做短对照，作者采纳后才更改已定的终态。

## 可选只读工作表

希望核对集／场／镜引用、时期／造型适用范围、资产反查、预演映射与候选输入时，可使用 `cineweave-project-workflow/v1` 工作表：

```powershell
node skills/cineweave-director/scripts/check-delivery.mjs --project-workflow project-workflow.json
```

工作表只收已声明的索引，不解析小说正文、文件标题或媒体来补业务关系；它不是新的根契约。检查结果中的未展开集、过期输入、未返回预演或候选保留为待审／剩余，不能据 `valid` 宣布作品完成。检查器不读取素材、不探测本地／远程文件、不联网、不选用或写回，`mediaVerified` 和 `sourceAuthorityVerified` 始终为 false。全文因果、跨年龄可辨识性、视觉与声音仍需人工及实际媒体验收。

### JSON 字段与退出状态

机器 ID 使用字母起头、只含字母数字及 `._-` 的可读工作标识；中文名称和正文保留在对应文本字段。修订为正安全整数，窗口为帧率下的整数半开区间。以下字段只描述索引，正式产物引用仍沿用原契约。

| 字段 | 形状与责任 |
| --- | --- |
| `format / canonical / projectId` | 固定格式、`false`、本项目工作 ID |
| `frameRate` | `{numerator, denominator}` 正整数有理数帧率；适用于候选窗口声明 |
| `declaredEpisodeIds` | 全部已声明集号的有序清单；未展开集仍保留 |
| `episodes` | 本次已展开集，每项有 `id / purpose / entryState / exitState / source:{path,revision} / scenes`；`scenes` 每项为 `{id,shotIds}`，沿原展示顺序 |
| `characters` | `{id,identityAssetId,periods:[{id,episodeIds}]}`；时期适用集明确，不按集号推断年龄 |
| `appearances` | `{id,characterId,periodId,episodeIds}`，可用 `sceneIds / shotIds` 收窄；`id` 同时是对应外观资产 ID，修订只在资产表维护 |
| `assets` | `{id,revision,role}`；职责为 `identity / appearance / scene / prop / style / reference`，声音、动作等参考使用 `reference`，具体职责仍写在原交接稿 |
| `shots` | `{id,revision,episodeId,sceneId,characters,assets}`；角色起态绑定为 `{characterId,periodId,appearanceId}`，可选 `appearanceChanges:[{appearanceId,trigger}]` 按顺序记录有因变化；资产消费为 `{assetId,revision}`，包含身份、起态及全部目标外观 |
| `previsGroups` | `{id,shotIds,frames:[{frameId,shotId}],status,media}`；状态为 `planned / returned`，无媒体填 `null`，返回定位为 `{locator}`；同镜多格须连续，组内原镜顺序不变 |
| `candidates` | `{id,shotId,inputRevision,assetInputs,media,adopted,adoptedWindow}`；输入为准确资产消费；媒体为 `null` 或 `{locator,totalFrames}`；采用声明与 `{startFrame,endFrame}` 同时保留，未采用的窗口为 `null` |
| `claims` | `{allEpisodesExpanded,mediaComplete:false}`；没有展开全部集不能声称前者为 true；后者不能由本工具确认 |

尚没有角色、资产、预演或候选时，相应数组可为空；不要为凑字段虚构内容。最小可用形状如下，只有一镜的结构声明，尚无媒体：

```json
{
  "format": "cineweave-project-workflow/v1", "canonical": false,
  "projectId": "river-letter", "frameRate": {"numerator": 24, "denominator": 1},
  "declaredEpisodeIds": ["E01", "E02"],
  "episodes": [{
    "id": "E01", "purpose": "展示渡口的营业日常",
    "entryState": "柜台空着", "exitState": "店主已开始整理柜台",
    "source": {"path": "drafts/E01.md", "revision": 1},
    "scenes": [{"id": "E01-A", "shotIds": ["S01"]}]
  }],
  "characters": [], "appearances": [], "assets": [],
  "shots": [{"id": "S01", "revision": 1, "episodeId": "E01", "sceneId": "E01-A", "characters": [], "assets": []}],
  "previsGroups": [], "candidates": [],
  "claims": {"allEpisodesExpanded": false, "mediaComplete": false}
}
```

此最小工作表不声称人物细节或正文完整，`source.path` 只是调用方定位，工具不打开该文件。退出码 `0` 表示索引结构通过且没有本工具识别的待审项，`1` 表示输入错误或结构矛盾，`2` 表示结构通过但仍有未展开／待审／未提供媒体。即使退出 `0`，来源与媒体也未被验证。

指南方法由本项目综合；学习来源见[剧本助手](https://xyq.jianying.com/tutorials/short-drama-agent-script-assistant)、[资产画布](https://xyq.jianying.com/tutorials/short-drama-agent-canvas)、[整组预演](https://xyq.jianying.com/tutorials/short-drama-agent-smart-preview)、[3D 导演台](https://xyq.jianying.com/tutorials/short-drama-agent-3d-director)（2026-11-05 查阅）。这些页面的功能说明不构成某一账号、界面或具体项目的实测结果。
