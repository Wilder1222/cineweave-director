# AGENTS.md — CineWeave Director

本文件面向在仓库内工作的 Codex / GPT-6.3 Astra 代理，提供按需导航、本地验证授权与硬边界。不要在每次修改前通读全仓。

## 权威源与目录地图

- **唯一权威源**：`skills/cineweave-director/`（共享路由、核心参考、可选指南、52 根契约与只读脚本）与 `skill-sources/cineweave-{platform,reference,review}/`（三个内部 Skill 的专有定义）。
- **派生副本**：`skills/cineweave-{platform,reference,review}/` 由 `npm run skills:sync` 生成，切勿手改派生副本。
- **按需查阅**：
  - 改 Skill 路由或归属：看 `skill-catalog.json` 与 `skills/cineweave-director/contracts.json`。
  - 改参考文档增删或分发清单：看 `skills/cineweave-director/reference-lifecycle.json`。
  - 改契约 Schema 或示例：改后运行 `npm run contracts:index`。
  - 改仓库结构、新增源码或测试文件：看 `scripts/validate-repository.mjs` 白名单。
  - 改视频模型适配：聚焦三大主适配模型 **Seedance 2.5**、**MAGI-2**、**HappyWan**（及既有兼容项），严格区分官方已核验能力与未知入口参数。

## 本地验证授权（无需逐步审批）

以下本地脚本全部使用只读或临时目录夹具，不访问外部服务，不修改生产或用户已安装插件缓存。**完成代码或文档改动后，直接运行受影响检查并修复失败，直至通过，无需中途停下请求确认**：

```bash
npm run skills:sync
npm run skills:sync:check
npm run contracts:index:check
npm run validate
npm test
```

发版或改动打包脚本时额外运行：

```bash
npm run build
npm run validate:bundle
npm run test:bundle
```

## 硬边界与完成标准

- **不破坏兼容基线**：保持 12 条机器路由、52 个根契约与既有只读 CLI（`check-delivery.mjs`、`check-video-plan.mjs`、`check-shot-review.mjs`、`check-change-impact.mjs`）向后兼容。
- **真实证据边界**：结构校验、哈希一致或规划通过不等于实际媒体或平台账号能力已验证；不得伪造生成回执、模型档位或媒体观察结果。
- **简洁汇报**：汇报实际改动文件、实际执行并通过的命令结果，以及剩余未决项；不复述未运行命令。

## 可选三维工作流

九个仓库级三维 Skill 以 `.agents/skills/cineweave-*/` 为源，独立于导演插件与三个派生 Skill。文件白名单在 `scripts/validate-repository.mjs` 的 LOCAL_3D_FILES。工作站构建用 `node scripts/build-3d.mjs`。运行 `python -X utf8 tests/test_3d.py`，设置 CW_BLENDER 并安装 Pillow、FFmpeg 后同时验证渲染。不可提交本机凭据、影片素材、任务回执或生产输出。
