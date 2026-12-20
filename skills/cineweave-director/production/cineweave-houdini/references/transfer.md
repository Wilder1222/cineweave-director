# 缓存交接

下文 PowerShell 变量 `$prod` 指向当前导演 SKILL.md 所在目录内的 production 绝对路径。命令在影片项目根执行。

从项目根执行。Python 3.11+、Pillow、带 Alembic、OpenVDB 和 openvdb Python 模块的 Blender，合片用 FFmpeg 与 ffprobe。CW_BLENDER 和 CW_HYTHON 指向本机程序。

## 无需 Houdini 的传输检查

在新目录生成运动网格和 12 个密度体积，联合布局、时点和审片页检查。几何体用于暴露移位和缺帧。

```powershell
$cw="$prod/cineweave-3d/scripts/cw.py"
python -X utf8 $cw houdini doctor
& $env:CW_BLENDER -b --factory-startup -Y --python-exit-code 1 -P $prod/cineweave-houdini/scripts/fixture.py -- check-fx
python -X utf8 $cw fx check-fx/job.json
python -X utf8 $cw check-fx/job.json --plan
python -X utf8 $cw check-fx/job.json --stage
python -X utf8 $cw check-fx/job.json
python -X utf8 $cw board .cw3d --out check-fx/review.html
```

## 实际镜头

保留自包含底场与摄影机。无底场时只按 cast 起始帧取景，特效可能超框。将以下 fx 对象加入作业。缓存放在作业目录下。每层具有独立 ID。沿用镜头绝对帧号、闭区间和同一帧率。VDB 帧号至少四位。

```json
{
  "fx": {
    "preroll": 12,
    "caches": [
      {"id":"Debris","file":"rbd/plates.abc"},
      {"id":"Steam","file":"vol/smoke.####.vdb","up":"Y"}
    ]
  }
}
```

- 单个 Ogawa Alembic 只接收网格与空物体。先实体化粒子，排除灯光和摄影机。单文件哈希无法确认内部采样，另用有方向的标记物、已知长度与关键事件检查时序和比例。材质按原资产恢复。
- 逐帧 OpenVDB 需要 FloatGrid density。Y 向上时绕 X 正转 90°，已转换用 Z。导出前烘焙世界变换与米制尺度。自动材质仅预览密度。火焰发光、温度映射与速度模糊另在艺术工作件处理。
- --plan 检查路径、文件头、大小和 SHA-256。--stage 将文件复制到版本内 fx 目录并检查体积网格与几何。预留副本空间。迁移时带上 scene.blend 同层资产与 fx 目录。续跑还须保留原任务输入。模拟缺帧从有效检查点或预热起点重算到新目录。仅渲染坏帧可原命令续渲。

## Houdini 导出

先用可信 HIP 配置碰撞代理、时间线及求解起点，覆盖 start − preroll。在 /obj 下输出已转为 VDB 的 density 网格。脚本使用已有 SOP 网络。场景可能包含脚本或写入操作，先核查来源、输出与授权。

```powershell
python -X utf8 $cw houdini vdb shot.json --hip shot.hiplc --sop /obj/steam/OUT_VDB --layer Steam
```

默认仅打印计划。指定全新缓存子目录，追加 --execute 才启动 hython。顺序求值含预热，导出限定镜头帧段。记录见 export.json。网格用 Alembic ROP 单独导出。记录动作、HIP、随机种子、求解器与缓存版本。

## 设计依据

- [SideFX 命令行与许可](https://www.sidefx.com/docs/houdini/hom/commandline.html) 和 [HOM 几何](https://www.sidefx.com/docs/houdini/hom/hou/Geometry.html) 用于分离路径探测与实际求值。核对 [版本限制](https://www.sidefx.com/products/compare/)。
- [File Cache](https://www.sidefx.com/docs/houdini/nodes/sop/filecache.html) 管理模拟版本。[Alembic ROP](https://www.sidefx.com/docs/houdini/nodes/out/alembic.html) 输出几何。
- [Blender 体积序列](https://docs.blender.org/manual/en/latest/modeling/volumes/properties.html) 与 [Alembic](https://docs.blender.org/manual/en/latest/files/import_export/alembic.html) 分开处理帧映射与变形。
- [AYON Houdini](https://github.com/ynput/ayon-houdini/tree/develop/client/ayon_houdini/plugins/publish) 发布前验证帧段、节点与路径。[AYON Blender](https://github.com/ynput/ayon-blender/tree/develop/client/ayon_blender/plugins/publish) 检查外部路径。这里采用分项核验，按单机迁移需求使用版本内相对路径，无需 AYON 服务。[OpenVDB](https://github.com/AcademySoftwareFoundation/openvdb) 提供稀疏网格和元数据读取。
