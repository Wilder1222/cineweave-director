---
name: cineweave-platform
description: "CineWeave 内部平台适配能力。适用于将已有中文图像／视频母稿忠实投射到 Seedance 2.6（兼容 2.5）、MAGI-2、HappyWan、可灵 Kling 4.5 Preview、Midjourney 等指定模型与界面，交付复制稿、控件参数与人工核对清单。"
---

# CineWeave 平台适配

本能力是 `$cineweave-director` 统一入口的内部步骤，只拥有 `PromptProjectionPlan`（`cineweave_codex_prompt_projection_plan`）。接收完整母稿、硬锁与目标入口信息，产出完整可复制适配稿与人工核对清单后返回导演入口；不从零创作新故事，不反写母稿或 canon，不调用生成供应商。

## 创作约定

1. **提取母稿命题**：保留身份、妆造、空间、表演、动作触发与接触、摄影机静／动、焦点、切点与准确台词。平台缺少精确运镜或拉焦控件时标注兼容风险并回流导演，不默默改写镜头语言。
2. **编译目标模型方言**：按目标模型与模式证据组织正文、原生控件与附件职责，区分正文、参数与参考绑定：
   - **[Seedance 2.6](references/optional/video-model-practices-2026-10.md#seedance-26)／[Seedance 2.5](references/optional/video-model-practices-2026-10.md#seedance-25)**：先分参考、关键帧、编辑和延长，再核对计时与声音符号。
   - **[MAGI-2](references/optional/video-model-practices-2026-10.md#magi-2)**：按主体、场景、动作、光线、镜头和声音展开，按专节核对计时、素材标签和静音。
   - **[HappyWan](references/optional/video-model-practices-2026-10.md#happywan)**：区分新片、连续镜头与续接，按专节核对引用和重计时。
   - **[Kling 4.5 Preview](references/optional/video-model-practices-2026-10.md#kling-45-preview)**：区分网页 Keyframes、API 首尾帧与 API 多图参考。动漫稿写清画风不变量、关键姿势、动作后果与恢复时机，样片转正另列条件。第三方入口单独核实。
   - **其他模型／平台**（Kling 4.0、Higgsfield、Midjourney 等）：按对应指南核验版本、界面与模式，未知入口保持待核，不编造槽位或默认值。
3. **完成人工交接与自查**：交付完整独立复制稿（不以“同上”或摘要替代）。仅要正文时内部核对设置、参考和兼容性，不追加清单。需要交接时附界面参数表（区分请求值、界面解析值与待核值）、参考职责与排除表、兼容性状态及人工核查项。跨模型比较时给出逐份完整复制稿与对应官方来源及版本范围。
4. **局部修订与边界**：局部修改只传播授权变量，保留未影响原文；缺能力或参考图时交付可审阅条件稿并明示待核，不宣称“可直接提交”或已生成。禁止在复制稿中夹带未声明参数、私有本地／`file:` 路径、凭据或签名私链。

## 按需读取

| 当前适配目标 | 读取章节 |
| --- | --- |
| 按视觉风格、片种或画法选片 | [视频视觉风格库](references/optional/video-style-presets.md)按风格跨模型检索，先看取帧或剧照，再根据目标入口编译。保留母稿身份与场景。 |
| 可灵 4.5 动漫、KL 编号与视频帧参考 | [Kling 风格库](references/optional/animation-reference-directions.md#kling-45-动漫风格库)选取画法与运动，再按[具体入口](references/optional/video-model-practices-2026-10.md#kling-45-preview)交付 |
| 图像母稿与文字交付 | [图像提示词](references/routes/image-prompt.md#平台适配)、[细节模板](references/optional/prompt-detail-standard.md#场次与逐镜交付模板) |
| 视频模式、首帧／整板与 Higgsfield | [视频平台适配](references/optional/video-platform-adaptation.md)（含[首帧与整板细则](references/optional/video-platform-adaptation.md#首帧与多格整板交接细则)） |
| Seedance 2.6 或 2.5 / MAGI-2 / HappyWan / Kling / Wan | [模型实践](references/optional/video-model-practices-2026-10.md)；时间读[时长与余量](references/optional/video-timing-and-handles.md)，声音读[声音与交付](references/optional/video-sound-and-delivery.md) |
| Midjourney 参数尾与参考 | [Midjourney 适配](references/optional/midjourney-projection.md) |
| 冲突、变更或外部失败分诊 | [产物控制](references/core/artifact-control-and-precedence.md)、[变更影响](references/optional/drafts-and-change-impact.md)、[失败分诊](references/optional/generation-diagnostics.md#外部失败分诊与恢复交接) |

## 可选规范交接

仅在要求规范 JSON 时读取[契约索引](resources/contracts/index.json)与[PromptProjectionPlan schema](resources/contracts/schemas/prompt-projection-plan.schema.json)，严格遵守[内部闭合规则](references/optional/video-platform-adaptation.md#复制稿的内部闭合)（`promptBody === renderedPrompt.body`、参数唯一按序渲染、`REF_` 闭合、不做 Unicode 归一化）。现行 `PromptProjectionPlan` 面向图像文本参数尾，不强行把多模态视频调用塞入该 schema，视频侧使用复制正文 + 旁路参考／设置工作表，高约束场次按[高约束场次](references/optional/scene-directing-pipeline.md#高约束场次从导演母稿到逐镜验收)分开交付时间与生成单元。
