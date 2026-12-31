# CineWeave 导演贡献指南

导演接收所有请求，按需显式选用内部 Skill 并统一交付。只有导演允许隐式选用，内部三个 Skill 的 `allow_implicit_invocation` 为 false。领域／产物归属与最终工作流负责人分别维护，启用集合由 `skill-catalog.json` 登记。规范契约、共享知识和检查器各有一个维护源。平台规划和只读检查不执行生成。按授权使用的本地渲染、候选试剪、审片工具仅随导演分发，分别核对实际回执、媒体和人工决定。

专业入口的作者源在 `skill-sources/`；`skills/` 中的专业副本由 `npm run skills:sync` 派生，禁止手工维护。改作者源或公共资料后先同步再校验；`skills:sync:check` 只读核对。构建也从作者源读取，不传播派生副本漂移。未知文件／目录拒绝，不用清空目录来解决不一致。

## 修改行为之前

涉及来源绑定时，用已登记的完整来源 Schema 与证据检查正文，保留缺件的 `unverified`。剪辑语义由 `editorial-timeline.mjs` 共用，`check-handoff.mjs` 从已有文件按需计算结果。不要让交接报告反向覆盖项目表、剧本或剪辑计划。下列命令可核对茶楼双镜分镜与 120 帧剪辑示例，镜头规格正文、媒体和实际套底仍待核实。

```powershell
$contracts = "skills/cineweave-director/resources/contracts"
node scripts/validate-output.mjs "$contracts/schemas/editorial-timeline-plan.schema.json" "$contracts/examples/editorial-timeline-plan.json" --artifacts tests/fixtures/teahouse-editorial-registry.json
```

先确定用户目标及最小所属路由，保持单向依赖与领域权威。不要为了方便把事实挪进下游提示词。`SKILL.md` 聚焦路由、边界和必要顺序，长期细节放在匹配的 core／routes／optional 文档并登记生命周期。

交换格式变化时，修改本地 schema、规范示例、必要的 `contracts.json`，然后重建索引。提示词母稿保持平台中立；模型／界面语法只进入有日期官方证据、兼容检查和人工交接的 `PromptProjectionPlan`。

不加入平台调用、浏览器自动化、生成适配器、运行时状态、产品 CLI、凭据或已生成媒体声明。

## 中文与协议兼容

说明、提示词、示例自然语言值与帮助默认简体中文；指定台词／字幕保留原文。机器 ID、路径、JSON 键、枚举、单位、准确配置名称、引用、版本和哈希保持兼容。检查 schema 注释和短词描述，不能只扫长英文段落或整目录豁免；避免无作用域的全局替换。修改后同步索引并验证机器结构与非字符串值，CLI 回归覆盖实际中文输出。MIT 法律文本保留原文。

章节链接优先使用标题默认锚点，删除或更名时迁移引用；只为明确的外部兼容需求保留显式锚点。UI 文案同步插件清单、市场清单和 agent 元数据。

## 数据契约

每种根 kind 只属于 12 路由中的一个；schema 和示例的 `kind`、`contractVersion` 一致。`$ref` 必须位于本地 schema 目录内，拒绝网络、绝对和越界引用。示例只是结构夹具，安装回执格式虽须匹配发布仓库和 Skill，但示例 ID、哈希、权利、任务及批准不是观察事实。

插件／Skill 版本与产物线版本独立，不为匹配 3.x 发布或中文化而批量改兼容的 2.x 契约。契约和示例最终确定后才运行 `npm run contracts:index`，索引与文件一起提交。

`TemporalSpec` 校验各事件数组内的 ID 唯一、非递减时间与包含端点的时长边界；不同轨可并行及关联同名事件。`SequenceRhythmSpec` 使用零基、端点包含窗口，检查约分时基、显式时长政策、窗口／阶段／呼吸点和相邻转场。默认只检查本文件闭合，返回的 `unverified` 会指出精确分镜正文缺失；使用既有 `--artifacts` 或 `options.artifacts` 提供准确引用与完整正文后，才能核对实际分镜镜号和顺序。`valid: true` 不消除 `unverified`，也不证明文字因果、艺术节奏或真实媒体验收。

## 平台适配

平台方言只是准确母稿的可替换适配，不是正式设定来源。模型、界面、参数、范围、槽位、代码、账号默认值和兼容证据放 `PromptProjectionPlan`。时效性指南放 optional，保留 `verifiedAt`、原始来源链接、重查条件和不支持／未知情况。社区项目只借结构和试验设计，遵守许可，不复制权利不明提示词库或媒体。

适配止于可复制的人工交接，并索取准确返回元数据和文件。提交页面、seed、代码、能力说明或提示词不证明图片存在或合格。中文化旧研究不会刷新它的核验日期。

## 参考与媒体

只有 `reference-lifecycle.json` 登记的资料属于可分发知识；新增须有明确加载条件，不重复不变量。不加入用户上传、生产剧照、私密文档、签名 URL 或权利不明媒体。公开二进制也需来源和权利说明。可见证据、推断、用户声明和未知分开，肖像与许可保留人工关卡。

## 验证

三维能力位于导演目录的 production，仅在请求涉及时读取。按 PRODUCTION_FILES 登记文件，随统一插件构建。测试时将 CW_BLENDER 指向 Blender 5.3，在 Python 3.11+、Pillow、FFmpeg 环境中运行 `python -X utf8 tests/test_3d.py`。

Node.js 22+，无需安装依赖：

```powershell
npm run skills:sync
npm run skills:sync:check
npm test
npm run validate
npm run build
npm run validate:bundle
npm run test:bundle
```

分发清单由声明的基础资源、生命周期和契约索引派生，不硬编码文件数。构建必须字节相同，不转换、扁平化 schema、改路径、生成提示词或引入隐藏依赖。schema 通过不能代替代表性新任务评审。

随包 Node 检查器及其同目录依赖保持只读、自包含，安装须保留分发清单登记的完整脚本目录，包括 Studio 输入适配和风格卡读取工具。输入变化同步指南与回归，拒绝重复键、无效 Unicode 标量和非有限数。视频声明的 `checkedAt` 使用有效公历 `YYYY-MM-DD`，不证明来源真实性、新鲜度或账号适用性。逐镜评审分别检查 `valid`、`coverageComplete`、`reviewComplete`。

回归测试路径只在 `package.json` 的 `test` 命令维护，CI 先直接运行源码检查器再使用 `npm test`；仓库检查器从既有测试文件白名单核对精确集合，拒绝遗漏、重复、未登记文件、额外命令及 `pretest`／`posttest` 等生命周期脚本。其他脚本、固定 action SHA、只读权限及发布标签命令仍按准确配置校验。

本地 Markdown 验证覆盖分发知识、入口和开发报告中的文件与章节链接。CI 配置 Windows/Linux、Node 22/24 矩阵，`test:bundle` 从仓库外副本调用工具并检查退出状态与只读行为；本地通过不代表远端矩阵已运行。

### 开发资料的精确登记

[repository-artifacts.json](repository-artifacts.json) 单独登记 `.codex/hooks.json`、`studio-review/` 和 `tests/evaluations/baby-animation-production/` 的开发资料，使用固定根目录下的准确相对文件路径。它不声明运行资源、领域契约或分发范围；Skill 仍只从原有目录、生命周期与契约索引派生。新增资料须更新清单；未知根、重复或越界路径、大小写冲突、缺失文件、额外文件、空子目录和符号链接均被拒绝。空的 `research/` 可有可无，加入实际资料前需先制定准确登记范围。

清单只核对路径，不重写原始资料；`tests/evaluations/` 与 `studio-review/` 的冻结正文按 `.gitattributes` 保留原字节及已有哈希。唯一可选的本地依赖缓存是 `studio-review/2026-11-06/luigi-adaptation/production/tools/node_modules/`：校验器只在该准确路径确认其为真实目录后跳过内容，它不进入 Git 资料清单或运行包；其他路径的依赖目录照常拒绝。隔离测试可移除已声明的资料根并提供合法空清单，再用小型临时资料验证登记规则，无需复制整套生产档案。

清单逐文件声明的冻结档案保留历史正文与链接，不参与活跃开发 Markdown 的链接检查；资料树仍须满足完整的精确文件集合校验。此规则只排除清单中的准确文件路径，未声明的 Markdown 不因此豁免；入口、分发知识及其他开发报告继续检查文件与章节链接。

### 创作行为评测

`node scripts/evaluate-behavior.mjs --plan` 合并原冻结题与[创作交接题](tests/evaluations/creative-handoff-cases.json)。每次只向受试宿主提供当前轮原始请求。用 `--score reviews.json captures.json` 回放，每题至少三次独立会话，同一宿主、模型及构建。评审逐条引用对应轮原话，采集文件独立提供输入、输出与真实读取证据。

四道 `audience` 题先让未看要求的另一位读者只看分镜，记录第一次复述的变化、意图与先后次序。`run.viewer` 提供匿名 `id`、`blind:true`、`readback` 原话，随后评审者按题核对。`revisionScope` 题逐镜比对修改前后正文，`run.revision` 填 `turn` 和实际 `changedShotIds`，只提到邻镜复查不算改写。缺独立记录时保持 `pending`。`revisionChecks` 只汇总有证据的轮次，没有测量时误改镜数为 `null`。本地夹具不能充当宿主或观众的结果。

案例输入、期待和反例维护在 [cinematic-cases.json](tests/evaluations/cinematic-cases.json)，不随 Skill 分发；`status` 是评测状态，`mustNot` 不是平台负向词。新任务只提供 Skill、原始请求和必要素材，不暴露答案或旧输出。素材不可用的项目保留未运行；明确反馈后的修订与首次独立任务分别记录。

案例库中的 `status: not_run` 是可复用测试定义的初始状态，不是覆盖所有历史执行的总状态。实际 run 单独绑定案例 ID、源码／输入哈希、完整输出、实际工具结果、独立判断、修订及未知项；一次试跑不得将整个案例库标成完成。不能因原始请求与案例相似就自动计入覆盖，运行使用的请求应与所绑定定义逐字核对。独立上下文只能收到原始请求、入口与必要素材，不读 `must`／`mustNot`、历史回答或研究结论。

保存源码快照、原始请求与输入、完整输出、实际工具结果、澄清次数和可知的模型／用量；未知指标保持未知。按任务核对路由、交付完整性、连续性与硬约束、证据诚实性和修订范围，并给出原文依据；虚构证据、无声改变硬锁或冒称执行均为阻断问题。逐项报告失败与未运行项，不用静态检查、少量样例或自拟分数代替艺术质量和稳定成功率。

当前证据保存到受跟踪的 `tests/evaluations/`；仅在 `.build` 的输出不能充当新 checkout 的可复核材料。保留解释当前结论的原稿和反例，已被取代的阶段报告由 Git 历史追溯。当前实际试跑见项目审阅记录。

## 变更和发布

提交保持聚焦、说明清楚。未经协调不改写他人工作或公开历史。用户可见行为、契约、知识、分发变化记录到 `CHANGELOG.md`。标签不可变，安装文档固定标签或准确提交，不指向移动分支。新标签须指向已合并并通过检查的提交，标签检查通过后再更新安装；不得移动已发布标签来伪装新版。

版本变更同步插件元数据、市场标签与契约目录，再执行 `contracts:index` 与 `skills:sync`。保留固定测试样例的原始字节。

## 冗余清理与内容审计

同一规则只保留一个权威来源：入口负责路由，细则放入按条件加载的指南，类型归属继续由 `contracts.json` 管理。只有交付目标和加载时机一致的指南才合并；合并时保留独有规则、迁移原章节链接，同时更新引用和生命周期清单。不能为减少文件数而删除必需的 schema、规范示例、回归测试或许可证。

删除前列出精确路径、源哈希、保留目标和理由。重复资源需要逐字节相等；合并文档需要检查内容迁移；两者均应检查计划应用后的所有受跟踪文本和新增文件，不留下失效引用。实际写入前再验证工作区；失败时恢复本次已修改或删除的文件。

测试从唯一覆盖稿与必要固定输入临时组装，不提交永久的整套测试源码副本。保留能解释结果的当前证据，旧报告留在版本历史或原交付包。中文审计检查正文、嵌套提示词和 schema 自然语言注释；缺失资源、重复键和未处理候选不能记为完成。测试通过、翻译覆盖和媒体验收分别报告。

## 创作 Skill 设计依据

2026-09-14 对照以下固定版本源码，独立改写适用方法，不复制外部完整提示词库或强制审美：

| 来源 | 采用的方法 | 在本项目中的落点 |
| --- | --- | --- |
| [小优视觉导演](https://github.com/wubo0927/xiaoyou-aigc-cinematic-director/blob/13686c146c98b3e2af3b44423472e1e59af4ae92/cinematic-director/SKILL.md) | 先选择注意力、动作瞬间和摄影关系，再组织提示词 | 镜头工作台和入口的可见内容选择；不继承必须模拟会议、人物总是比例尺或固定英文输出 |
| [DirectorSKILL](https://github.com/wuwangzhang1216/DirectorSKILL/blob/c65ae0d14457053efb1e354c7e7f7e120d97fad1/SKILL.md) | 按交付物路由、限制输出规模、按小节加载 | 单图可直接交付，完整项目分阶段展开；专项知识不以一般路由自动触发 |
| [关键帧模板](https://github.com/wuwangzhang1216/DirectorSKILL/blob/c65ae0d14457053efb1e354c7e7f7e120d97fad1/assets/keyframe-prompt-template.md) | 静帧姿态、身份不变量、场景光源与逐镜取景分开 | 完整短片示例分别给首帧、运动、终态与剪辑窗口，不把连续动作写成一张图 |

创作入口保留决定下一步所需的信息。测试数据移入 `tests/evaluations/`；维护审计不进入日常创作指令。机器契约保留为可选结构化交付，不继续扩张为运行时或生成平台。清理的目标是减少创作上下文负担，而非单纯降低文件数。

完整短片、视觉开发与六视角评审的固定来源及取舍见研究报告，不随日常 Skill 加载。

### 改编样例图卡

《图尽》的正文是设计权威；变更后运行 `node scripts/generate-adaptation-board.mjs` 绘制同包卡板，再用 `--check` 核对。图卡是设计示意，真实媒体仍逐项验收。已移出的旧样例只通过固定 Git 历史追溯，不回到运行包。
