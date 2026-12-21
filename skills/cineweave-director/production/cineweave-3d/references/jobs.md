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

复制 `assets/probe.json` 后修改。输入路径相对任务 JSON。若把探针作业复制到其他目录，一起带上同目录的 `Probe.glb`，或将 `cast[0].file` 改为模型的实际路径。输出目录相对当前命令行。所有 ID 采用字母数字、下划线和连字符。现有布光工程可直接作为 scene，不带 cast。需要加入新演员时同时使用两项。下例展示一位已有动作的人物入镜。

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


## 同机位试帧

沿用上面的 `$cw`、Blender 路径和完整作业。以下命令只取探针的第 0、12 帧，不改原帧段、起始包围盒或剪辑交接。按需选择一种或多种模式。省略 `--at` 时取首、中、尾、review_frames 和特效复核帧的并集。

```powershell
$probe="$prod/cineweave-3d/assets/probe.json"
python -X utf8 $cw $probe --proof wireframe clay final --at 0 12
python -X utf8 $cw board .cw3d --out .cw3d/proofs.html
```

- 在 `proofs/<模式>/<六位帧号>.png` 查看实图和同名 JSON。重试会重渲所选试帧。即使作业指定 EXR，诊断也输出 PNG。试帧不产生视频、不写入 frames、不升级正式状态。首次装配后状态为 staged。检查 proof.log 和命令退出状态，失败时不要把旧试帧当本次成功结果。
- wireframe 是 Cycles 三角网格着色，关闭降噪以保留细线，不能据此判断原始四边面布线。clay 用漫反射灰材质看体积与光向。两者临时覆盖视图层材质、关闭合成，透明、位移和发光面可能改变。final 保留工程外观，仍属样帧。材质覆盖不写回工程。
- 可在作业中设置 `"seed":17`，固定 Cycles 采样种子并关闭随帧变化，完整序列同样生效。省略则继承场景。程序化建模、粒子与模拟的种子和烘焙缓存需另行固定。随机跳帧前先核实依赖已烘焙，必要时连续预热和播放验证。

修正源工作件后，在同镜号新版本重复相同试帧。以下为已有两个版本时的复验模板。

```powershell
python -X utf8 $cw compare .cw3d/S01/v001 .cw3d/S01/v002 --mode clay --frame 120
```

比较器核对同镜同帧同模式的文件哈希与各自回执，输出两张图路径、采集参数差异及输入、配置、工具变动项。退出 2 时检查参数漂移、工具变化或证据错误。退出 0 仍须核查输入差异是否只涉及目标变量，打开图像目审。记录覆盖相机矩阵、投影、焦距、画幅、帧率、基础灯光、曝光、色彩变换、采样和设备等。复杂节点、约束、焦点、主体姿态和模拟缓存需另行核实。回执不证明像素相同、物理正确或已批准。正式渲染使用同一作业去掉 `--proof` 和 `--at`，改变采样或分辨率时开新版本。

### 补充诊断图

按需选 `--proof depth normal object_id`。depth 把相机空间正向深度 z 映射为 1/(z+1)，近亮远暗。normal 将世界空间着色法线从 [-1,1] 映射到 [0,1]。object_id 根据 Blender 对象随机值分色，用于发现物体边界，相同颜色不能证明对象相同。它们沿用场景曝光与显示变换，覆盖材质并关合成和降噪，仅供目审。精确距离、法线数据和稳定遮罩需用专用 EXR 通道或 Cryptomatte。

## 多镜有声审片

在影片根目录准备本地任务 `cut.json`。示例假定 S02 的源帧区间包含第 120 帧。只运行可信本机作业。此格式供工作站交接，尚未连接 Studio 服务。

```json
{
  "format": "cineweave.production-job/v1",
  "workId": "Race",
  "jobId": "Cut01",
  "shots": ["shots/S01.json", "shots/S02.json", "shots/S03.json"],
  "proofs": ["clay", "final"],
  "audio": [
    {"shot":"S02","frame":120,"file":"audio/gear.wav","gain":0.7}
  ]
}
```

```powershell
python -X utf8 $cw produce cut.json --plan
python -X utf8 $cw produce cut.json
python -X utf8 $cw board .cw3d/Race/shots --out .cw3d/Race/Cut01.html
```

- shots 按数组顺序硬切，引用上文的单镜作业，镜号唯一，帧率与尺寸一致，仅支持 PNG。任务里的路径相对任务文件，单镜内路径仍相对各自作业。先用 --plan 检查输入、工具与剪辑区间，不启动渲染。若有 G5，沿用每镜 editorial，并核对完整顺序。默认无额外试帧，指定 proofs 时只取每镜复核帧。
- audio 可省略。每条单声道或双声道 PCM WAV 从指定镜的 Blender 源帧起播，可跨切点，末尾补静音或截到片长。gain 为线性倍率，默认 1，范围 0–4。48 kHz 采样点由有理数帧率换算。多轨直接相加，预留余量防削波。检查音轨、帧数和时长后仍要全速听看起音与触地，未听到声音时标待听审。
- 默认输出根为 .cw3d。workId 下 shots 保存各镜版本，jobs/jobId 下 plan.json 冻结输入，progress.json 记录阶段、失败原因与产物指纹，review.mp4 为审片样片。只取本轮成功回执对应文件。失败保留旧输出，排查后同命令续跑，首个失败镜之后的任务保持排队。改声音或剪辑用新 jobId，改单镜还要递增该镜 version。复用已核验的镜头帧，重新合成整片。
- 独立审阅先打开试帧和样片，按镜记录可见偏差、声音时点和返修范围。用 compare 复验变更镜及其邻镜切点，再决定是否采纳。技术通过只标待审。交接前清理本机路径和敏感错误信息，未收到平台回执不得宣称已回写或发布。

## 逐帧批注与返修

在本地可信作业目录执行。脚本与 cw.py 同目录，另需 Pillow。网页与媒体保存在同一盘，按相对路径读取，输出文件名须未被占用。

```powershell
$screen = Join-Path (Split-Path $cw) screening.py
$cut = ".cw3d/Race/jobs/Cut01"
python -X utf8 $screen $cut --html review.html
# 打开 review.html，将导出的批注保存到当前目录
python -X utf8 $screen $cut --notes Race-Cut01-notes.json
# 复制任务为 cut2.json，改用 Cut02 并只替换需要重做的镜头作业
python -X utf8 $cw produce cut2.json
python -X utf8 $screen $cut --notes Race-Cut01-notes.json --against .cw3d/Race/jobs/Cut02 --html compare.html
```

1. 审片人先全速看样片、听声音。暂停后显示对应 PNG，左右键逐帧跨镜，按镜头按钮或复核帧跳转。在已有试渲图的复核帧，可切换灰模、线框等图层，检查外形和材质。近黑、近白指全帧灰度均 ≤4 或 ≥251，连续同画面指同镜至少三帧解码 RGB 一致。逐一确认是否为有意处理。声音标记只代表计划起点。
2. 在问题帧添加画面或声音批注，写明偏差和期望。关闭前导出 JSON。批注绑定原任务、计划、样片和各镜回执。再次传入 --notes 可恢复。报告中 timeline 从零开始，frame 为 Blender 源帧，check 为前后各两帧且不跨镜。核对邻镜首尾帧和声音衔接。
3. 画面返修递增该镜版本，声音调整可沿用全部画面。两者均使用新 jobId。对照要求同一作品、相同镜序、时长、源帧范围、尺寸、帧率、试渲模式与复核帧。改剪后另做整片初审。
4. 查看 unexpected 中未指定却发生变化的镜头或混音计划，检查 version_not_advanced 和批注帧 pixels_changed。比较范围按镜计算，声音批注按整条混音计划复核，音频可跨镜。播放时选择版本，暂停后同帧对照。报告反映导入时的批注，新增或删除后重新导出再运行。原图像素变化和混音计划变化均无法证明问题已修好，仍需独立听看。脚本不改作业状态，不代签 G7。

## 可选预算与审阅数据

- max_glb_triangles 由交付目标决定。按 cast 各条目的原始 GLB 三角原语之和检查，不计底场、修改器结果或场景实例。若含其他原语模式则无法套用这一预算。未指定时不限制。
- review_frames 选择帧区间内的关键帧号，自动并入首、中、尾帧。review.json 留存各资产的检查值与警告，包含导入时未变换的局部几何统计和零帧世界包围盒。单层 EXR 提供文件链接，用线性图像查看器审阅。
- GLB 动作按原时间导入。全片绝对帧与本地片段错位时，先在工作件用 NLA 对齐时间。全帧同图警告应区分有意静帧与动作失效。
- 旧作业指纹包含工具代码。升级后另用 v002 等新版本，保留旧工程，禁止删除锁文件来绕开检查。

## 可选特效与程序化布局

[整镜示例](../../cineweave-fx/assets/shot.json) 同时给出 [fx.cues 时点](../../cineweave-fx/guide.md) 与 [fx.layouts 布局](../../cineweave-procedural/guide.md)。fx.preroll 为预热帧数。需要体积或动态网格时按 [fx.caches 交接](../../cineweave-houdini/references/transfer.md) 登记，沿用现有 cast 或底场与 G5 帧段。布局实例、缓存网格不计入源 GLB 三角面预算。审片页显示设计时点、缓存层、布局数量和复核帧。三维脚本更新后请保留旧工具和旧镜头，另用新版本。
