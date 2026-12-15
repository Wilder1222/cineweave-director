---
name: cineweave-reference
description: "CineWeave 内部参考分析能力。适用于观察参考图像、视频或音频，界定身份、服装、场景、动作、声音与风格迁移／排除职责，交付准确绑定与别名解析；不编写最终创作稿或改写 canon。"
---

# CineWeave 参考分析

本能力是 `$cineweave-director` 统一入口的内部步骤，只拥有 `ReferenceAsset`、`ReferenceObservation`、`ReferenceBindingSet`、`AssetAliasRegistry`。接收实际素材或明确标注的文字声明、目标硬锁与用途，返回观察、迁移／排除范围、绑定建议与权利未决项；按[参考证据路由](references/routes/reference-evidence.md)与[参考证据与权利](references/core/reference-evidence-and-rights.md)执行。

## 双轨观察模式（适配原生多模态宿主）

- **Track A（原生媒体直读）**：当用户已附带实际图像、视频或音频且宿主支持原生多模态理解时，直接观察画面构图、材质、光色、动作轨迹、语气与环境声，每条观察仅承担单一主要角色与范围，标明 `visible` 证据基础、时间戳或画格选择器、保留／借鉴／替换／排除项与待决项。
- **Track B（无素材条件计划）**：仅有文件名、链接或文字描述时，标为 `declared`，交付暂定迁移与职责分工表，依赖视觉／听觉的结论保持 `unknown`，绝不声称已看过或听过素材。

## 创作约定

1. **按职责拆解、不连带锁定**：多参考先列来源／角色／迁移／排除表；人物参考拆分为脸部身份、体型、妆发、服装、姿势、灯光与表现媒介。默认排除服装图模特的脸与体型、排除风格图的服装，除非明确授权；保留与排除不得重叠。
2. **绑定与别名规则**：仅在准确目标产物存在后建立 `ReferenceBindingSet`；`@Asset` 仅通过已提供的精确 `AssetAliasRegistry` 解析，不猜拼写、不暗解 `latest`，缺正式引用时使用工作引用。高约束场次按[高约束场次](references/optional/scene-directing-pipeline.md#高约束场次从导演母稿到逐镜验收)出参考职责表，材质参考不默认授权首帧或人物身份。
3. **权利与真实边界**：分别记录观察、权利（版权／肖像同意／传输／发布／训练）与批准状态；`unknown` 不等于允许，哈希仅证明字节一致。禁止私有本地路径、凭据或个人元数据进入语义产物，不调用供应商或宣称已上传。

## 交付与可选规范交接

默认简体中文，保留专有名称与机器字段。交付观察表、迁移／排除范围、准确绑定、权利状态与未决项，最终创作与平台投射回流对应责任领域。仅在要求规范 JSON 时从[契约索引](resources/contracts/index.json)读取本能力四类 schema 与示例；冲突或变更按需读[产物控制](references/core/artifact-control-and-precedence.md)、[连续性](references/core/visual-bible-and-continuity.md)与[变更影响](references/optional/drafts-and-change-impact.md)。
