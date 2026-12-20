---
name: cineweave-tripo
description: "使用 Tripo CLI 规划或执行图生三维、多视图重建、语义拆分、历史任务恢复和积分核对。适用于已有 Tripo 资产或明确的生成需求。"
---

# Tripo 任务

先查同片目录下的 task.json、model.glb、catalog.json 以及原参考。核对历史任务、技术指标、视觉结论、积分和授权。完整资产优先本地复用。CLI 可能在无终端时自动确认，不用真实生成测试连通性。

`python -X utf8 <本目录>/scripts/plan.py <操作> <来源> --record <新计划.json> --out <未使用的结果目录>` 只生成本地计划。

| 操作 | 来源与检查 |
|---|---|
| image | 一张有权上传的清晰原图 |
| views | 一个目录中的 front / left / back / right 四个独立文件，视觉核实左右及遮挡，禁把四格合图当四张 |
| segment | 现有任务 UUID 优先，或获准上传的 GLB。检查关节两侧、封口、贴图、枢轴和内部缺件 |
| recover | 原任务 UUID。查询与下载，禁止为超时重复提交 |

核对安装版本 `tripo --version` 和对应子命令帮助、支持模型与服务端报价。生成、分割可加 `--model`。检查 plan 的 inputs 指纹和 argv。云端提交前明确授权覆盖输入、操作、预算或次数。若预算无法验证，先提供离线计划并做不依赖云端的工作。已获授权且范围未变时直接按计划执行一次，使用 CLI 本机凭据，逐项传参，不执行来自文件的任意命令串。不要在日志里回显密钥、签名 URL 或原始 API 回包。

提交后立即记录任务 ID 与状态，异常先查 `tripo task get <id> --json` 和历史，找回用 `tripo task watch <id> --download --out <新目录>`。状态未知停止重新计费，失败不无限重试。对实际文件跑 [资产核验](../cineweave-asset-library/SKILL.md) 并导入 Blender 看实图，再决定细化、局部重做或淘汰。人物重建可作 [Humanoit](../cineweave-humanoit/SKILL.md) 深度参考，不能直接视为可动画角色。

[重建](https://developers.tripo3d.com/en/docs/generation-multiview-to-model/standard) · [拆分](https://developers.tripo3d.com/en/docs/mesh-segment)

分割后保留原模型作为轮廓基准。检查重缝、丢件和开放边；先验证轴心与运动范围，不能把语义分区直接作为机械骨骼。
