# LED Physical Screen · Godot 4.8 移植版

用 **Godot 4.8+（GDScript + CanvasItem Shader）** 实现的物理 LED 点阵屏、盖板玻璃与拍屏成像模拟。硬件参数 schema、默认值、分辨率规则与 WebGL2 版完全一致，并补齐了 Web 版的全部动态模拟与渲染 Pass。

- `LedVirtualCanvas`：逻辑分辨率虚拟画布（`SubViewport`）+ 内嵌 `LedScreen`，调用方只负责 2D 绘制，画面自动经过扫描、EMIT、4 级 Bloom、PRESENT、GLASS（或 3D PBR 盖板）、可选 CAM 后显示到控件。
- `LedScreen`：独立物理屏渲染节点，可接收任意 `Texture2D`（`ViewportTexture`、`ImageTexture`、视频帧等）。
- `LedGlassPBR3D`：3D PBR 收边盖板渲染器（独立 `SubViewport` 3D 场景 + GGX/Fresnel/IBL/折射色散），由 `LedScreen` 内部使用。
- `LedHardware`：43 个硬件参数的默认值、钳制范围、分辨率校验与预设（与 `src/hardware.js` / `src/constants.js` 对齐）。

![Godot demo preview](../docs/godot-preview.png)

## 运行 Demo

需要 **Godot 4.8+**（本项目在 **Godot 4.8.stable.official.6b1d9928d**、`gl_compatibility` / OpenGL 3 后端下验证）。

```bash
# 用 Godot 4.8 打开 godot/ 目录（project.godot），或直接运行主场景
godot --path godot

# Headless 逻辑/接口冒烟测试（无 GPU 环境即可运行）
godot --headless --path godot --script res://tests/smoke_test.gd

# 真实 OpenGL 渲染验证（无显示器 Linux 用 Xvfb + Mesa 软件 OpenGL）
LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a -s "-screen 0 900x700x24" \
  godot --path godot --rendering-driver opengl3 --resolution 700x700 \
  --script res://tests/render_test.gd

# 渲染并保存 demo 截图
LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a -s "-screen 0 1400x900x24" \
  godot --path godot --rendering-driver opengl3 --resolution 1280x720 \
  --script res://tools/capture_demo.gd -- --out=/tmp/godot_demo.png
```

`capture_demo.gd` 支持参数：`--out=...`、`--frames=45`、`--res=256x256`、`--daylight=0.85`、`--glass=0`、`--dead=12`、`--camera=1`、`--burn=1`、`--hot-age=1`、`--pwm-mode=1`、`--scan-hz=0`、`--thermal=1`、`--env=0|1`、`--cover=3d|2d`、`--yaw=deg`、`--pitch=deg`、`--rough=`、`--reflect=`、`--dirt=`、`--thick=`。Demo 默认开启全景贴图（`--env=0` 回退解析式环境）；`--daylight>0.2` 且未显式传 `--env` 时会像长按快捷键一样自动关闭全景贴图，单独预览解析窗光。

Demo 场景（`demo/main.tscn`）右侧是中文控制面板，左侧是 `LedVirtualCanvas`：

- 逻辑分辨率下拉：`64×128` / `128×128` / `128×256（默认）` / `256×256` / `256×512`
- **驱动**（15 项）：PWM 灰度位深、PWM 调光频率、行扫描刷新率、驱动 IC 误差、系统亮度、调光方式、灰阶驱动方式、动态热 / 压降、热时间常数、供电 IR 压降、DC-DC 电源纹波、行驱动传播延迟、灯珠响应拖尾、行列串扰余辉、低电流漂移
- **缺陷**（10 项）：坏点子像素、弱灯子像素、常亮子像素、闪烁子像素、坏点簇、失效整行、失效整列、失效模组、烧屏残影速率、热点加速老化
- **光学 / 拍屏**（18 项）：逐颗 / 模组公差、模组拼缝、模组装配误差、压痕 / Mura 亮度场、HDR Bloom、视角衰减、盖板玻璃层强度、玻璃厚度 / 重影偏移、AG 表面粗糙度、玻璃环境反射、玻璃灰尘 / 划痕 / 指纹、自然光强度 / 色温 / 方向、老化时长、拍屏模式、拍屏效果强度、相机 ISP 强度
- 「盖板玻璃反射环境」开关（默认开启「全景贴图」）：开启加载 `demo/assets/studio_env.png` 的 Equirectangular 全景反射（左侧天光窗、右侧柔光箱、冷色灯带）；关闭后回退解析式暗室环境，方便 A/B 对比
- 「盖板玻璃渲染 / 3D PBR」开关（Demo 默认开启）：开启时使用真实 3D 盖板网格 + GGX/Fresnel/厚度折射；关闭后回到旧版 2D `led_glass.gdshader`，方便同参数 A/B（库本身默认仍为 `2d`，不破坏既有项目）
- 底部提供「重置全部参数」「清除烧屏」按钮，并与 Web 版共用完全一致的 43 项字段、范围、步长和默认值
- 轻点屏幕：暂停 / 恢复动画；**按住左侧画面拖动**：旋转 3D 盖板视角（左右 ±58°、上下 ±36°，可看到薄边倒角高光与扫光反射；5px 即触发，全局指针捕获，鼠标与触屏均支持，模拟触摸产生的 emulated mouse 不会重复旋转）；双击：视角复位；长按屏幕：切换自然光（0 ↔ 0.85），开启解析窗光时自动关闭全景贴图避免两层窗光叠加，关闭自然光后恢复全景贴图
- 右侧面板「**3D 视角**」行：水平滑杆（-58° ~ 58°）、实时角度读数和「复位」按钮，与画面拖动共享同一轨道状态；即使不方便拖动也可以在面板里直接旋转查看薄边与倒角高光
- 中文界面使用 `demo/assets/ui_font.ttf`（Noto Sans CJK SC 子集，约 130 KB，由 `demo/main.gd` 全部文案重新子集化生成），保证 Web 导出无系统字体时也能正常显示中文

盖板玻璃层先由 v2 的方向空间解析环境（反射向量 → 房间方位角/俯仰角：暗室 HDR 柔光箱 + 冷色辅灯带，自然光带透视 2×2 窗格并随圆角曲面弯折）升级到 **v2.1 Equirectangular 全景环境贴图**：沿同一反射向量 `R = reflect(-V, N)` 采样 2:1 全景图，`glassRough` 映射为 `textureLod` 的 mip 层（`rough × 2.4`，0 清晰 / 1 柔化 / 2 更雾），`glassReflect` 控制强度，倒角折射/色散、双面重影、AG 调制与拍屏联动全部保留；没有设置贴图时自动回退到解析式环境，与 Web 端共用同一套 `envUv` / `envMapRadiance` 数学。解析式 / 全景贴图 / 全景+拍屏对比见 [env-map-comparison.png](../docs/env-map-comparison.png)（v2 对比见 [glass-v2-before-after.png](../docs/glass-v2-before-after.png)）：

![Godot daylight preview](../docs/godot-daylight.png)

开启拍屏（Camera capture）后的效果：

![Godot camera preview](../docs/godot-camera.png)

## 3D PBR 盖板玻璃（Godot 先行实验版）

带 3D 盖板渲染管线用来替换原先只作用于 2D 画面的盖板着色器；WebGL2 端已同步同一套收边几何、相机与着色公式（`src/cover3d.js` / `src/shaders/glassPbr3d.js`），双端 API 与参数保持对等。

![2D 着色 vs 3D PBR 盖板对比](../docs/glass-pbr3d-comparison.png)

- **几何**：`led_glass_pbr3d.gd` 自持独立 3D `SubViewport`（含 `Camera3D`，视场 24°），`Board` 枢轴可绕 Y/X 旋转；按面板尺寸程序化生成贴近真实 LED 屏的“收边”网格：
  - 外圆角约 **1.8% 宽**（`CORNER_RATIO = 0.018`，早期版本为 5.5% 大圆角），外圈留边约 1.0% 宽；
  - 正面为平面 + 约 1.35% 宽的**窄弧边**（宽度限制在 0.75×圆角半径以内，弧边斜率约 22.8°，小圆角处不会再出现宽对角折面），随后接 8 段**相切窄倒角**（宽约 1.2%，从弧边斜率连续转到垂直侧壁），最后是约 1.2% 宽的深色侧壁；玻璃总厚度降到 **2.6% 宽**（`BASE_THICKNESS = 0.026`，背面与面板间隙 1.0%），`glassThickness` 变薄时自动收窄倒角宽度以保留侧壁高度；
  - 正面、弧边、倒角与侧壁合并进同一套环序列并**统一连续法线**（不再分面/分 surface 计算），整壳为一个无缝曲面，加中心扇面与背面闭合，共 3 个 `surface`；背面与面板之间留有空气间隙，面板本身是 `z=0` 的独立纹理平面（`led_glass_pbr3d_panel.gdshader`）。
- **着色**：`shaders/led_glass_pbr3d.gdshader`（`spatial, unshaded, depth_draw_never`, 透明队列优先级 1）完成：
  - **LED 屏收边**：倒角与侧壁使用**深色哑光边框**（以很克制的 Fresnel + GGX 边缘高光替代早期通透厚玻璃侧壁，斜视不再出现多道平行亮棱）；正面外沿加约 **1.6% 宽黑色丝印/遮光边**（压暗下方 LED 与 Bloom 雾化、略压低反射），形成“有效显示区 → 黑色丝印边 → 深色窄边框”的层次；
  - GGX 微表面高光 + Schlick Fresnel（F0=0.04，顶点几何法线 + 轻微 AG 法线扰动）；
  - 沿反射向量采样 Equirectangular 全景贴图（roughness → mip LOD，`glassRough` 0~2 控制清晰到磨砂），未设置贴图时回退解析暗室；另叠加独立解析窗光（`daylight` / 色温 / 方向）与三盏随全景旋转的 GGX 直射柔光；
  - **光线折射**：视向量经 IOR 1.5 进入玻璃，追踪到背面再出射到面板平面，按当前像素位置真实采样 `u_panel`（中心无偏移、弧边与倒角处产生透视位移），三通道 IOR 略有差异形成 R/B 色散，边缘配 Beer-Lambert 吸收；
  - 沿用 2D 版的灰尘 / 细划痕 / 指纹油膜与 AG 雾化（B3/B4 Bloom 采样），最后统一曝光 + `tone_map` + gamma；
  - `glass=0` 时隐藏玻璃网格，面板直出。
- **性能档位**：`low` = 0.85× 渲染分辨率、关闭 MSAA、单通道折射；`medium` = 1.0×、2× MSAA、3 通道色散；`high` = 1.25× 超采样、2× MSAA、3 通道色散 + 双面环境反射（第二反射瓣改为确定性偏移，避免全景柔光箱边界出现噪点）。
- **交互**：`LedVirtualCanvas` 通过 `_input` 全局捕获从画布区域开始的指针拖动（即使指针移出控件也能继续旋转），移动超过 5px 即进入拖动并一次性应用整段位移；触摸优先于 emulated mouse，避免同一次触摸旋转两次；画布光标为拖拽样式。
- **切换与回退**：`set_cover_mode("pbr3d" | "2d")` 随时切回旧版 2D `GLASS` 管线（互斥启停两个离屏视口并刷新显示/拍屏纹理）；默认仍为 `2d`，仅 Demo 主动开启 `pbr3d`。若验收效果不好，直接 `git checkout main` 或重新部署 `main` 的 Web 构建即可完整退回。

## 导出 Web 版

仓库自带 `export_presets.cfg`（`Web` 预设：单线程、无 GDExtension，使用 `web_nothreads_release.zip` 模板，不要求 COOP/COEP 跨源隔离响应头）。在 Godot 4.8 已安装 export templates 的环境中：

```bash
cd godot
mkdir -p build/web
godot --headless --export-release "Web" build/web/index.html
cp web/preview.png build/web/preview.png   # 降级页使用的效果预览图
# 产物在 godot/build/web/：index.html / index.js / index.wasm / index.pck / preview.png 等
```

Web 导出使用自定义 HTML 壳 `web/shell.html`（已写入预设的 `html/custom_html_shell`）。设备不支持 WebGL2 时不再显示 Godot 默认英文报错，而是展示中文降级页：说明原因、提供「在 Microsoft Edge 中打开 / 复制页面链接」按钮，并附带 Godot 版中文面板预览图。`web/*` 已从 PCK 排除，仅 `preview.png` 需要随静态目录一起部署。

导出目录是一组静态文件，需要整目录部署（不能只传 `index.html`）。已在 Chromium 下验证两条路径：WebGL2 可用时正常启动并交互（中文三个页签、拍屏开关、自然光、滚动与重置）；WebGL2 被禁用时展示中文降级页且无控制台报错。注意：豆包内置浏览器当前未启用 WebGL2，Godot Web 导出必须用 Chrome / Edge / 系统浏览器打开。

## 作为 Godot 插件接入

插件版本 **1.0.0**，要求 Godot 4.8+，目录结构为标准 Godot 插件 `addons/led_physical_screen/`（`plugin.cfg` + `plugin.gd` + 四个全局类脚本 + 全部 shader 与 `.uid`）。

**安装方式（任选其一）：**

1. 在仓库根目录执行 `npm run pack:godot`（或 `npm run pack:all`），得到 `release/led-physical-screen-godot-1.0.0.zip`；解压到你的 Godot 项目根目录（得到 `addons/led_physical_screen/`）。
2. 直接把本仓库 `godot/addons/led_physical_screen/` 整个目录复制到目标项目的 `addons/` 下。

然后在 Godot 编辑器打开 **项目 → 项目设置 → 插件**，启用 **LED Physical Screen**（对应 `res://addons/led_physical_screen/plugin.cfg`；也可手动写入 `project.godot` 的 `[editor_plugins] enabled`）。首次打开编辑器会自动扫描并注册 `LedVirtualCanvas` / `LedScreen` / `LedGlassPBR3D` / `LedHardware` 四个全局类。

```gdscript
extends Control

func _ready() -> void:
    var canvas := LedVirtualCanvas.new()
    canvas.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    canvas.canvas_background = Color("#08152f")
    add_child(canvas)

    # 在逻辑像素坐标系里绘制（默认 128×256）；自动重绘，无需手动管理纹理
    canvas.draw_callback = func(c: Control) -> void:
        c.draw_rect(Rect2(0, 0, 128, 256), Color("#08152f"))
        c.draw_circle(Vector2(64, 128), 32.0, Color("#63e7ff"))
        c.draw_string(ThemeDB.fallback_font, Vector2(20, 200), "HELLO LED", HORIZONTAL_ALIGNMENT_LEFT, -1, 14, Color.WHITE)

    canvas.set_resolution(128, 256)                 # 支持 32 的倍数、≤128 个 32×32 模组
    canvas.set_hardware({"daylight": 0.0, "glass": 1.0, "pwmMode": 1, "hotAge": 1.0})
    canvas.set_exposure(0.45)

    # 可选：Equirectangular 全景环境贴图反射（不设置时回退解析式暗室/窗格环境）
    canvas.set_environment_map(load("res://demo/assets/studio_env.png"), 0.0, 1.0)
    canvas.set_environment_map_transform(90.0, 1.1)  # 只改旋转（度）/亮度，不重新生成 mipmap
    canvas.set_quality("high")                       # 性能档位："low" | "medium" | "high"

    canvas.tap.connect(func(pos: Vector2) -> void: print("tap at logical ", pos))
    canvas.long_press.connect(func(pos: Vector2) -> void: print("long press ", pos))
```

如果需要保留场景树节点而不是回调绘制，把 `Node2D` / `Control` 加到 `canvas.get_canvas_root()` 下即可，坐标同样使用逻辑像素（逻辑画布的 `SubViewport` 尺寸等于当前分辨率）。

单独使用 `LedScreen`：

```gdscript
var screen := LedScreen.new()
screen.size = Vector2(384, 768)
add_child(screen)
screen.set_resolution(128, 256)
screen.set_surface_texture(some_viewport.get_texture())  # 任意 Texture2D
screen.set_hardware({"glass": 1.0, "daylight": 0.6, "seam": 1.0, "camera": 1})
```

## 渲染管线（与 Web 版对等）

```text
输入 Texture2D / VirtualCanvasViewport（逻辑分辨率）
   │
   ├─► SceneStats           每 32×32 模组一个 texel（16×16 采样，sqrt 编码回读）
   │                         CPU 解码 → modLoad / avgRGB / loadTarget
   │
   ├─► Scan0/1 ping-pong    行扫描揭露 + driverDelay 列斜切（scanHz=0 直通）
   ├─► Burn0/1 ping-pong    烧屏累积（RGBA16F，浮点累积不丢小增量）
   │
   ▼
Emit0/1 (逻辑分辨率, RGBA16F)  ← CPU 动态状态：模组热场 / rail / hotAge / modSag
   │  驱动 IC、PWM/BCM/打散、低电流漂移、烧屏残影、坏点/弱灯/常亮/闪烁/
   │  坏行/坏列/坏模组/坏点簇、逐灯&模组公差、二维热场、IR 压降/纹波、
   │  老化、响应拖尾（prevEmit ping-pong + responseMs）
   ▼
BloomPre（阈值/knee 降采样）→ 4 级 Down → 可分离 H/V 高斯模糊（RGBA16F）
   │
   ▼
PanelViewport (输出尺寸, RGBA16F)  ← PRESENT
   │  解析灯珠坐标折射视差、模组装配误差、Mura、视角指向性、
   │  封装/引线框架/反光杯、三芯片 R|G|B、电容串扰（采样真实 EMIT 邻格）、
   │  4 级 Bloom（0.24/0.17/0.10/0.055）、LED→sRGB 色域转换
   ▼
GlassViewport (输出尺寸)  ← GLASS
   │  圆角盖板曲面法线 Fresnel + 倒角折射/色散/高光、Beer-Lambert 吸收、
   │  方向空间环境反射：可选 Equirectangular 全景贴图（roughness → mip LOD）或解析
   │  暗室 HDR 柔光箱/辅灯带 + 透视 2×2 窗格自然光、双面重影、灰尘/划痕/指纹、
   │  AG 雾度（B3/B4 → LED2SRGB）、曝光与 tone map；low 档跳过双面重影两点采样
   ▼
Display（TextureRect；camera 开启时挂 CAM ShaderMaterial）
      CAM：手持微抖/果冻、桶形畸变+色差、对焦呼吸/柔化/锐化、
           PWM 滚动条带、行扫描暗带、纹波水波、扫描行微纹+暗角、
           镜头鬼影、CFA 串色、AE/AWB、4:2:0 色度块+量化噪声+传感器颗粒
```

每帧 CPU 流程（`LedScreen._process`）：读取 `SceneStats` → `_update_thermal`（模组 RC、四邻域扩散、边缘散热、热点老化、rail 瞬态）→ `_update_cam_isp`（AE/AWB）→ `_update_burn`（累计 ≥0.09s 累积一步）→ `_update_scan`（ping-pong 扫描/直通切换）→ `_compute_power_sag`（顶部汇流排、列向叠加、横向母线压降）→ 上传 RGBAF 模组状态纹理 → 调度 EMIT ping-pong → 绑定 Pre/Panel/CAM uniform。

- Burn / Emit / Bloom / Panel 的 `SubViewport` 开启 `use_hdr_2d = true`，在 OpenGL 4.5 Compatibility 下得到浮点渲染目标（与 Web 的 RGBA16F 路径对应）。
- 所有 Pass 的尺寸/uniform 随分辨率和控件尺寸动态更新，无 128×256 硬编码。

## 硬件参数（43 键全部生效）

`LedHardware.DEFAULT_HARDWARE` 与 `src/hardware.js` 的键名、默认值、类型和钳制范围一致；未知键忽略，非法值钳制。

| 分组 | 参数（默认值） | 状态 |
| --- | --- | --- |
| 缺陷 | `deadPixels=0`、`weakPixels=0`、`stuckPixels=0`、`blinkPixels=0`、`deadClusters=0`、`deadRows=0`、`deadCols=0`、`moduleFail=0` | 已实现（EMIT Pass 程序化缺陷，注入即生效） |
| 光学/结构 | `tolerance=1`、`seam=1`、`bloom=1`、`viewAngle=1`、`ghosting=1`、`mura=1`、`assembly=1`、`lowDrive=1` | 已实现（逐灯/模组公差、拼缝、4 级 Bloom、视角、EMIT 邻格串扰、Mura、装配误差、低电流漂移） |
| 驱动/灰度 | `driverIC=1`、`pwmBits=11`、`pwmMode=0`（PWM / BCM / 打散）、`dimMode=1`、`brightness=1`、`agingHours=0` | 已实现（驱动 IC 非理想性、PWM/BCM/打散、电流/PWM/混合调光、老化衰减） |
| 动态/时序 | `thermal=1`、`heatTau=5.5`、`irDrop=1`、`ripple=1`、`responseMs=30`、`scanHz=24`、`driverDelay=1`、`burnIn=0`、`hotAge=0` | 已实现（模组热场 RC+扩散+散热、热点动态老化、IR 压降/纹波、灯珠响应拖尾、行扫描揭露+斜切、烧屏累积与显示） |
| 盖板玻璃 | `glass=1`、`glassThickness=1`、`glassRough=1`、`glassReflect=1`、`glassDirt=0.4` | 已实现（方向空间环境反射 + 可选 Equirectangular 全景贴图 / 解析 fallback、圆角曲面法线 Fresnel、倒角折射/色散、双面重影、各向异性 AG 雾面、灰尘/划痕/油污、朝光窄倒角高光） |
| 自然光 | `daylight=0`、`daylightTemp=5600`、`daylightAngle=135` | 已实现（方向空间透视 2×2 窗格/窗棂反射、天空渐变/云层/太阳高光、色温与方向、局部过曝与对比度保留、曲面边缘弯折） |
| 拍屏 | `camera=0`、`cameraStrength=1`、`pwmFreq=360`、`isp=1` | 已实现（完整 CAM Pass + AE/AWB + 自调光占空比条带 + 电源纹波水波） |

## API 速查

### LedVirtualCanvas（`Control`）

| 成员 | 说明 |
| --- | --- |
| `resolution: Vector2i` / `set_resolution(w, h) -> bool` | 逻辑分辨率；非法尺寸返回 `false` 并保持原值 |
| `draw_callback: Callable` / `set_draw_callback(cb)` | `cb(canvas: Control)`，在逻辑分辨率上执行 `_draw` 风格的 2D 绘制 |
| `auto_redraw: bool` | 默认 `true`，每帧请求重绘；纯静态画面可关闭后手动调 `queue_canvas_redraw()` |
| `canvas_background: Color` | 虚拟画布底色，默认 `#08152f` |
| `set_hardware(patch)` / `get_hardware()` / `reset_hardware()` | 修改/读取硬件参数，键与 Web 版一致 |
| `set_exposure(v)` / `get_exposure()` | 曝光，范围 `0.05 ~ 1.2`，默认 `0.45` |
| `set_environment_map(texture, rotation_deg=0.0, gain=1.0)` | 设置 Equirectangular 玻璃反射环境；`texture = null` 回退解析式环境；无 mipmap 的贴图会自动生成 CPU mipmap 副本供 roughness 模糊 |
| `set_environment_map_transform(rotation_deg=0.0, gain=1.0)` | 只更新旋转（度，绕竖轴）与亮度倍率（钳制 0~16），不重新生成 mipmap |
| `clear_environment_map()` / `get_environment_map() -> Dictionary` | 清除并回退解析式环境 / 读取 `{enabled, rotation, gain, width, height, max_lod}` |
| `set_quality(level)` / `get_quality() -> String` | 性能档位：`low`（输出长边上限 1024、1 次反射采样、3D 盖板 0.85× / 无 MSAA）、`medium`（1536、3 次、3D 盖板 1.0× / 2× MSAA）、`high`（2048、3 次、3D 盖板 1.25× / 2× MSAA，默认） |
| `set_cover_mode(mode)` / `get_cover_mode() -> String` | 盖板渲染模式：`pbr3d`（3D PBR 盖板，别名 `pbr` / `3d`）或 `2d`（旧版 2D 着色器，默认） |
| `set_view_orbit(yaw_deg, pitch_deg)` / `get_view_orbit() -> Dictionary` | 3D 盖板视角（度），yaw 钳制 ±58°、pitch 钳制 ±36°；返回 `{yaw, pitch}` |
| `reset_view()` / `orbit_drag(delta: Vector2)` | 复位到正面 / 按指针位移增量旋转视角（拖动超过 14px 阈值后由虚拟画布调用） |
| `get_virtual_viewport() -> SubViewport` | 逻辑分辨率画布所在的 `SubViewport` |
| `get_canvas_root() -> Node2D` | 可挂载自定义绘制节点的根节点 |
| `get_led_screen()` | 内嵌的 `LedScreen` 节点 |
| `queue_canvas_redraw()` | 请求下一帧重绘虚拟画布 |
| 信号 `tap(pos)` / `double_tap(pos)` / `long_press(pos)` | 逻辑像素坐标的触摸/鼠标手势（长按 520ms，双击间隔 340ms，移动阈值 14 逻辑像素） |
| 信号 `resolution_changed(width, height)` | 分辨率切换后发出 |

### LedScreen（`Control`）

| 成员 | 说明 |
| --- | --- |
| `resolution: Vector2i` / `set_resolution(w, h) -> bool` | LED 点阵逻辑分辨率，默认 `128×256` |
| `exposure: float` / `set_exposure(v)` | 曝光系数，默认 `0.45` |
| `set_environment_map(texture, rotation_deg=0.0, gain=1.0)` / `set_environment_map_transform(...)` / `clear_environment_map()` / `get_environment_map()` | 同 `LedVirtualCanvas`，控制盖板玻璃全景反射与解析 fallback |
| `set_quality(level)` / `get_quality()` | 同 `LedVirtualCanvas`，控制输出分辨率上限、玻璃反射采样次数与 3D 盖板超采样/MSAA |
| `set_cover_mode(mode)` / `get_cover_mode()` / `set_view_orbit(yaw, pitch)` / `get_view_orbit()` / `reset_view()` / `orbit_drag(delta)` | 同 `LedVirtualCanvas`，控制 3D PBR 盖板切换与轨道视角 |
| `set_surface_texture(texture: Texture2D)` / `get_surface_texture()` | 设置输入画面；`null` 视为黑色输入 |
| `set_hardware(patch)` / `get_hardware()` / `reset_hardware()` | 硬件参数接口，同 Web 版；切换分辨率时按分辨率上限钳制 |
| `dim_duty() -> float` | 按 `dimMode` 计算当前调光占空比（0=满占空比，1=线性，2=gamma 0.65） |
| `clear_burn_in()` | 清除烧屏累积与热点动态老化（`modAge`） |
| `reset_thermal_state()` | 重置模组负载/热场/rail/EMIT 拖尾历史 |
| `complete_scan_immediate()` | 立即结束当前行扫描并直通显示（切到 `scanHz<=0` 时自动调用） |
| `advance(dt)` | 手动推进热场/相机 ISP/烧屏一步（确定性测试/离线截图） |
| `get_state() -> Dictionary` | 读取 `load`、`load_target`、`heat`、`rail`、`scan_active`、`camera`、`sim_time`、`resolution`、`modules`、`mod_heat`、`mod_sag`、`mod_age`、`cam_ae`、`cam_awb`、`emit_frames`、`cover_mode`、`view_orbit`、`hardware` |
| 信号 `resolution_changed(width, height)` / `hardware_changed` | 状态变更通知 |

### 分辨率规则

与 Web 版一致：宽高均为 `32` 的整数倍，至少 `32×32`，`(w/32)*(h/32) ≤ 128` 个模组。预设：`64×128`、`128×128`、`128×256`、`256×256`、`256×512`。

## 与 Web 版的实现差异

- **模组负载统计**：Web 在 CPU 上逐像素累加 `sceneBuf`；Godot 用 `led_stats.gdshader` 每 32×32 模组采样 16×16 点（256 样本）求得平均后回读，属于统计采样近似，视觉与热场响应一致。
- **渲染目标**：Godot 通过 `SubViewport.use_hdr_2d = true` 获得浮点中间缓冲（Burn/Emit/Bloom/Panel）；最终 Glass 输出为 8-bit LDR（已做 tone map + 1/2.2 编码）。
- **编辑器集成**：`plugin.gd` 仍为占位，节点以 `class_name` 形式提供，可通过代码创建或“添加节点 → 实例化脚本”使用。

## 测试

```bash
# 逻辑/接口（headless，无需 GPU）
godot --headless --path godot --script res://tests/smoke_test.gd
# 真实 OpenGL 渲染 Pass（需 Xvfb / 桌面 OpenGL）
LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a -s "-screen 0 900x700x24" \
  godot --path godot --rendering-driver opengl3 --resolution 700x700 \
  --script res://tests/render_test.gd
```

- `tests/smoke_test.gd`：硬件默认值/钳制/未知键、分辨率校验与预设、虚拟画布/手势映射、曝光钳制、新管线纹理与 4 级 Bloom uniform 绑定、`low/medium/high` 性能档位与 `u_quality` 绑定、全景环境贴图 API / 自动 mipmap / 旋转增益钳制 / 清空回退解析环境、3D PBR 盖板模式切换/网格/轨道旋转与拖动/双击/性能档位/参数转发/状态字段、`_input` 全局指针捕获（带偏移画布）、画布外点击忽略、触摸拖动不被模拟鼠标重复计数、dimMode 三种占空比、CAM 开关、热场/压降/烧屏推进、状态快照字段。
- `tests/render_test.gd`：真实 OpenGL 渲染下验证 SceneStats 回读得到场景负载、热场升温、EMIT 执行、烧屏浮点累积、RGBAF 模组状态上传、行扫描启动、相机 AE 自适应；3D PBR 盖板视口纹理非空/非黑、1.25× 超采样尺寸、轨道视角像素变化、低档位降采样，以及切回 2D 的旧玻璃管线恢复。
- `capture_demo.gd`：离线生成默认/自然光/拍屏/分辨率/缺陷等场景截图，用于目视回归。

期望输出均为 `[result] ALL PASS`。

## 目录结构

```text
godot/
├── project.godot                 # Godot 4.8, gl_compatibility
├── addons/led_physical_screen/
│   ├── plugin.cfg / plugin.gd
│   ├── led_hardware.gd           # 43 键硬件 schema、分辨率规则与预设
│   ├── led_virtual_canvas.gd     # 虚拟画布 + 手势输入（含 3D 拖动旋转转发）
│   ├── led_screen.gd             # 完整多 Pass 管线与 CPU 动态模拟（含 2D/3D 盖板切换）
│   ├── led_glass_pbr3d.gd        # 3D PBR 盖板：网格/相机/环境/轨道视角
│   └── shaders/
│       ├── led_scan.gdshader     # 行扫描揭露 + driverDelay 斜切
│       ├── led_burn.gdshader     # 烧屏累积
│       ├── led_stats.gdshader    # 模组负载/平均色统计
│       ├── led_emit.gdshader     # 驱动/缺陷/公差/热场/电源/老化/拖尾
│       ├── led_pre.gdshader      # Bloom 阈值预滤波
│       ├── led_down.gdshader     # Bloom 2×2 降采样
│       ├── led_bloom.gdshader    # 可分离 9-tap 高斯模糊
│       ├── led_panel.gdshader    # PRESENT：灯珠物理成像 + 4 级 Bloom 合成
│       ├── led_glass.gdshader    # GLASS：2D 盖板/自然光/雾度/tone map（旧版保留）
│       ├── led_glass_pbr3d.gdshader       # 3D PBR 盖板：GGX/Fresnel/IBL/折射色散
│       ├── led_glass_pbr3d_panel.gdshader # 3D 盖板后的 LED 面板平面直出
│       └── led_camera.gdshader   # CAM：拍屏与相机 ISP
├── demo/
│   ├── main.tscn                 # 演示场景
│   ├── main.gd                   # 中文 43 项硬件配置面板与演示画面（含全景贴图 / 3D PBR 开关）
│   └── assets/
│       ├── ui_font.ttf           # Noto Sans CJK SC 子集字体（Web 中文显示）
│       └── studio_env.png        # 演示用 2048×1024 Equirectangular 全景环境贴图
├── web/
│   ├── shell.html                # Web 自定义 HTML 壳（WebGL2 检测 + 中文降级页）
│   └── preview.png               # 降级页效果预览图（导出后复制到 build/web）
├── tests/
│   ├── smoke_test.gd             # headless 逻辑测试
│   └── render_test.gd            # OpenGL 渲染测试
└── tools/capture_demo.gd         # 渲染并保存 demo 截图
```

许可证与仓库根目录一致（MITNC-1.0）。
