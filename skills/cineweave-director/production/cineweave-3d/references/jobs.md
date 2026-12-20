# 本地三维作业

下文 PowerShell 变量 `$prod` 指向当前导演 SKILL.md 所在目录内的 production 绝对路径。命令在影片项目根执行。

需 Python 3.11+ 和 Pillow，Blender 5.3；多帧 PNG 合片或检查视频需 FFmpeg、ffprobe。先用合成弯曲件验证，不需要云账号。

```powershell
$env:CW_BLENDER='C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'
$cw="$prod/cineweave-3d/scripts/cw.py"
python -X utf8 $cw $prod/cineweave-3d/assets/probe.json --out .cw3d
python -X utf8 $cw board .cw3d --out .cw3d/review.html
python -X utf8 $cw catalog . .cw3d/catalog.json
python -X utf8 $cw timeline G5/video_workbook.json .cw3d/cut.json --delivery G5/delivery.json --review G7/shot_review.json --manifest previs_frames/manifest.json --movie cut.mp4
python -X utf8 $cw tripo views refs --record .cw3d/views.json --out .cw3d/new-model
```

最后两行是按需替换路径的模板。timeline 可省略可选输入，未提供的证据不代表已核验。镜号需唯一，适用于从零帧开始、顺排的 cineweave-video-workbook/v1。G5 的 [startFrame,endFrame) 映射到 Blender [startFrame+1,endFrame] 闭区间。预演清单每镜目录按清单所在目录/镜号解析，忽略旧机器绝对路径。static_title、title、credits 走剪辑。技术对账不证明逐帧内容正确。检查 issues，状态 2 表示审查发现异常。

## 作业文件

复制 `assets/probe.json` 后修改。输入路径相对任务 JSON；输出目录相对当前命令行。所有 ID 采用字母数字、下划线和连字符。现有布光工程可直接作为 scene，不带 cast。需要加入新演员时同时使用两项。下例展示一位已有动作的人物入镜。

```json
{
  "id":"S01","version":"v001","scene":"sets/Hangar.blend",
  "cast":[{"id":"Pilot","file":"assets/Pilot.glb","type":"character",
           "location":[0,0,0],"degrees":[0,0,0],"scale":1}],
  "camera":"Cam_Main","start":1,"end":144,"fps":24,
  "width":1920,"height":1080,"samples":32,"device":"A4500","format":"PNG",
  "review_frames":[42,96],"max_glb_triangles":500000,
  "editorial":"cut.json","reference":"refs/shot.jpg","rights":"授权情况待核验"
}
```

- 可省略 camera、editorial、reference、description、rights、format、fps_base。原场景无指定相机时沿用场景和切机标记。显式 camera 固定机位。无场景时用 Front、Left、Back、Right。GLB 类型可选 static、character、probe。角色动画采用文件内的活动动作，确认导出 FPS、配置帧率及运动范围。导入器先设置任务帧率再读取 GLB，合成测试件限定 24fps。支持 fps=24、fps_base=1.001 表示 24000/1001。
- 给出 editorial 时按对应镜号严格核对整镜时间。单张测试另开试镜 ID，省略 editorial 并保留原镜号于 description。reference 仅接受 PNG、JPEG、WebP，锁定指纹并复制到当前版本供并排审阅。不会自动校准机位。
- `python -X utf8 $cw job.json --plan` 检查输入与 Blender 版本。加 `--stage` 只装配。去掉这两个选项即渲染。普通作业从 `.cw3d/<id>/<version>` 取回结果；也可 `--out review`。可用 `--blender 路径` 代替环境变量。Python 必须能找到可执行程序。只在可信工作件上运行。
- 同目录保留 lock.json、staged.json、独立资产和镜头、日志、status.json、frames 与可选 review.mp4。lock.json 锁定内容指纹、代码、Blender 版本和配置。变更原始输入、切换设备或升级软件须开新版。完成装配后的断点续跑使用相同命令。若强制终止留下 busy，核对 PID 及 Blender 子进程均结束后再处理该标记。组装中途出现残件时用新版本。
- status.phase=rendered 仅表明文件和帧序列通过技术检查。视觉、声音、用途授权与用户选版分别记录，不能自动发布。外发前去除含本机路径的日志及未获授权的资产。


## 可选预算与审阅数据

- max_glb_triangles 由交付目标决定。按 cast 各条目的原始 GLB 三角原语之和检查，不计底场、修改器结果或场景实例。若含其他原语模式则无法套用这一预算。未指定时不限制。
- review_frames 选择帧区间内的关键帧号，自动并入首、中、尾帧。review.json 留存各资产的检查值与警告，包含导入时未变换的局部几何统计和零帧世界包围盒。单层 EXR 提供文件链接，用线性图像查看器审阅。
- GLB 动作按原时间导入。全片绝对帧与本地片段错位时，先在工作件用 NLA 对齐时间。全帧同图警告应区分有意静帧与动作失效。
- 旧作业指纹包含工具代码。升级后另用 v002 等新版本，保留旧工程，禁止删除锁文件来绕开检查。

## 可选特效与程序化布局

[整镜示例](../../cineweave-fx/assets/shot.json) 同时给出 [fx.cues 时点](../../cineweave-fx/guide.md) 与 [fx.layouts 布局](../../cineweave-procedural/guide.md)。fx.preroll 为预热帧数。需要体积或动态网格时按 [fx.caches 交接](../../cineweave-houdini/references/transfer.md) 登记，沿用现有 cast 或底场与 G5 帧段。布局实例、缓存网格不计入源 GLB 三角面预算。审片页显示设计时点、缓存层、布局数量和复核帧。三维脚本更新后请保留旧工具和旧镜头，另用新版本。
