# 制作设计与应用边界

## 采用的做法

| 来源 | 设计依据 | 个人工作站的实现 |
|---|---|---|
| [Blender Studio 设计原则](https://studio.blender.org/tools/pipeline-overview/design-principles) · [镜头构建](https://studio.blender.org/tools/pipeline/project-workflow/usage-build-shot) | 剪辑贯穿制作，镜头绑定出演资产 | G5 表驱动时间核对。使用一致的作品与镜号，cast 显式指定演员和道具。继承既有相机，剪辑落版独立核查 |
| [Blender Studio 资产管线](https://studio.blender.org/tools/addons/asset_pipeline) · [Link 与 Append](https://docs.blender.org/manual/en/4.5/files/linked_libraries/link_append.html) | 工作文件与已发布资产分离，旧镜可引用旧版 | 原始资料只读，GLB 派生集合以相对路径链接，按镜头保存指纹快照。没有复制整套 Studio 数据库或自动合并建模与绑定层 |
| [AYON](https://help.ayon.app/en/help/articles/7070980-about-ayon-pipeline) | 收集、校验、提取和集成分段 | 从资产清单查哈希，在独立目录组装、重开工程再渲染。技术回执与主观审片分开 |
| [Flamenco](https://flamenco.blender.org/usage/job-types/builtin/) · [Blender 动画输出](https://docs.blender.org/manual/en/4.5/render/output/animation.html) | 逐帧产出和合片解耦 | 本地按帧校验、续跑与 FFmpeg 预演，单独保留 EXR。多工作站共享存储完备后再考虑农场 |
| [Humanoit](https://github.com/azakhary/humanoit) · [Tripo](https://developers.tripo3d.com/en/docs/mesh-segment) | 身份拟合与零件重建有不同目标 | 人物以原图校准并用中性绑定验证动作。机械按分件结果另做运动轴和接触。保留角度、模型版本、任务和授权边界 |

## 从导演稿到母版

| 关口 | 需要核对的证据 | 失败时回到哪里 |
|---|---|---|
| G0 剧作 | 戏剧目的、片长、画幅、帧率与交付渠道 | 先收敛故事与硬约束 |
| G1 资产 | 各自参考、身份锁、可见误差、来源与用途、选版 | 补参考、修模型或换资产，拒绝纯凭面数选择 |
| G2 空间 | 场景米制、轴线、曝光与主光方向 | 低模布局和灯光试片 |
| G3 表演 | 动作起止、接触帧、穿插、机械限位、缓存范围 | 调整绑定、动作和模拟 |
| G4 摄影 | 视点、焦段、前后景、焦点、机位轨迹与切点 | 校准摄影机后再做局部细节 |
| G5 剪辑 | 镜号、闭开帧区间、声音提示、字幕和落版 | 修工作簿与预演对应关系 |
| G6 试片 | 渲染实图、贴图路径、分镜对照、色彩与连续性 | 校验最难镜头、记录修复和重渲范围 |
| G7 审阅 | 对照图、逐镜问题、成片时长、音轨与批准依据 | 返修受影响镜头，保留原决定；发布前复核权利 |

## 按镜头分配检查项

- 车辆。区分预演关键图和逐帧动画。检查轮胎接触、转速、方向与车漆高光跨镜连续。
- 人物与生物。多造型共用身份依据，各自试服装、毛发和变形。非人形生物单独设计骨架，选择人与环境同框的镜头核尺度。
- 机械。以选定的多视图为依据，正交还原和电影布光分版。区分低面预览、高模与可动版本。核对轴心、柱塞行程和极限姿态。
