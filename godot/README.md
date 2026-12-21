# LED Physical Screen · Godot 4 移植版

用 **Godot 4.4+（GDScript + CanvasItem Shader）** 实现的物理 LED 点阵屏与盖板玻璃模拟，接口与 Web 版保持同一套硬件参数 schema 和分辨率规则。

- `LedVirtualCanvas`：逻辑分辨率虚拟画布（`SubViewport`）+ 内嵌 `LedScreen`，调用方只负责 2D 绘制，画面自动经过 Bloom、LED 灯珠成像和盖板玻璃后显示到控件。
- `LedScreen`：独立物理屏渲染节点，可接收任意 `Texture2D`（`ViewportTexture`、`ImageTexture`、视频帧等）。
- `LedHardware`：硬件参数默认值、钳制范围、分辨率校验与预设（与 `src/hardware.js` / `src/constants.js` 对齐）。

![Godot demo preview](../docs/godot-preview.png)

## 运行 Demo

需要 **Godot 4.4+**（本仓库使用 4.4.1 验证，渲染后端为 `gl_compatibility` / OpenGL 3）。

```bash
# 用编辑器打开 godot/ 目录（project.godot），或直接运行主场景
godot --path godot

# Headless 逻辑冒烟测试（无 GPU 环境即可运行）
godot --headless --path godot --script res://tests/smoke_test.gd

# 在无显示器的 Linux 下渲染一帧验证截图（Xvfb + Mesa 软件 OpenGL）
LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a -s "-screen 0 1400x900x24" \
  godot --path godot --rendering-driver opengl3 --resolution 1280x720 \
  --script res://tools/capture_demo.gd -- --out=/tmp/godot_demo.png
```

`capture_demo.gd` 还支持 `--daylight=0.85`、`--res=256x256`、`--dead=12`、`--glass=0`、`--frames=45` 用于生成不同参数下的验证截图。

Demo 场景（`demo/main.tscn`）右侧是控制面板，左侧是 `LedVirtualCanvas`：

- 逻辑分辨率下拉：`64×128` / `128×128` / `128×256`（默认）/ `256×256` / `256×512`
- `Daylight / window reflection` 滑杆：自然光/窗面反射强度 `0.00 ~ 1.50`
- `Cover glass layer` 开关：盖板玻璃层总强度 `1.0` / `0.0`
- `Dead pixels` 滑杆：注入坏点数量 `0 ~ 24`
- 轻点屏幕：暂停 / 恢复动画；长按屏幕：切换自然光（0 ↔ 0.85）

自然光下的盖板窗面反射效果：

![Godot daylight preview](../docs/godot-daylight.png)

## 接入你自己的 Godot 项目

把 `godot/addons/led_physical_screen/` 整个目录复制到目标项目的 `addons/` 下（或在项目设置中启用 `res://addons/led_physical_screen/plugin.cfg`）。三个全局类可直接使用：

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
    canvas.set_hardware({"daylight": 0.85, "glass": 1.0, "pwmMode": 1})
    canvas.set_exposure(0.45)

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
screen.set_hardware({"glass": 1.0, "daylight": 0.6, "seam": 1.0})
```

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
| `set_surface_texture(texture: Texture2D)` / `get_surface_texture()` | 设置输入画面；`null` 会保留为黑色采样（需传有效纹理） |
| `set_hardware(patch)` / `get_hardware()` / `reset_hardware()` | 硬件参数接口，同 Web 版 |
| 信号 `resolution_changed(width, height)` / `hardware_changed` | 状态变更通知 |

### 分辨率规则

与 Web 版一致：宽高均为 `32` 的整数倍，至少 `32×32`，`(w/32)*(h/32) ≤ 128` 个模组。预设：`64×128`、`128×128`、`128×256`、`256×256`、`256×512`。

## 硬件参数

`LedHardware.DEFAULT_HARDWARE` 共 42 个键，默认值、类型和钳制范围与 `src/hardware.js` 对齐；未知键忽略，非法值钳制到范围内。

| 分组 | 参数（默认值） | Godot v1 状态 |
| --- | --- | --- |
| 缺陷 | `deadPixels=0`、`weakPixels=0`、`stuckPixels=0`、`blinkPixels=0`、`deadClusters=0`、`deadRows=0`、`deadCols=0`、`moduleFail=0` | 已实现（程序化静态缺陷，注入即生效） |
| 光学/结构 | `tolerance=1`、`seam=1`、`bloom=1`、`viewAngle=1`、`ghosting=1`、`mura=1`、`assembly=1` | 已实现（逐灯/模组公差、拼缝、视角、串扰余辉、Mura、装配误差、Bloom） |
| 驱动/灰度 | `driverIC=1`、`pwmBits=11`、`pwmMode=0`（PWM / BCM / 打散）、`dimMode=1`、`brightness=1`、`lowDrive=1`、`agingHours=0` | 已实现（静态驱动误差、量化/BCM/打散、调光、低电流漂移、老化衰减） |
| 盖板玻璃 | `glass=1`、`glassThickness=1`、`glassRough=1`、`glassReflect=1`、`glassDirt=0.4` | 已实现（折射视差/色散、Beer-Lambert 吸收、菲涅尔环境反射、双面重影、AG 雾度、灰尘/划痕/油污、倒角） |
| 自然光 | `daylight=0`、`daylightTemp=5600`、`daylightAngle=135` | 已实现（天空漫射、窗面/窗棂反射、色温、面纱眩光与对比度下降、玻璃边缘散射） |
| 拍屏 | `camera=0`、`cameraStrength=1` | 部分实现：仅增强玻璃反光；相机 AE/AWB、PWM 条带、滚动快门与 ISP 未移植 |
| 动态/时序（schema 保留） | `pwmFreq=360`、`scanHz=24`、`thermal=1`、`heatTau=5.5`、`irDrop=1`、`ripple=1`、`driverDelay=1`、`responseMs=30`、`burnIn=0`、`isp=1`、`hotAge=0` | 仅接收并钳制参数，v1 shader 暂未消费（无动态热场、IR 压降、电源纹波、扫描线刷新、响应拖尾、烧屏累积） |

## 渲染管线

```text
CanvasItem / 2D 绘制
      │
      ▼
SubViewport「VirtualCanvasViewport」 (逻辑分辨率，如 128×256)
      │  ViewportTexture
      ├──────────────► SubViewport「BloomViewport」 (半分辨率，13-tap 模糊)
      │                        │ ViewportTexture
      ▼                        ▼
SubViewport「PanelViewport」 (输出分辨率，如 336×672；Shader: led_panel.gdshader)
      │  合并静态 EMIT + PRESENT：透视、三芯片子像素、装配、公差/缺陷、Mura、拼缝、
      │  视角、PWM/BCM/打散、灰度量化、低电流漂移、老化、串扰、Bloom；输出 8-bit × 1/4 HDR
      ▼
Shader: led_glass.gdshader (全屏盖板玻璃 + 曝光/色调映射)
      │
      ▼
Control 输出
```

- 半分辨率 Bloom 与 Panel 都在 `SubViewport` 中渲染；Panel 输出使用 `1/4` 固定 HDR 缩放写入 8-bit 目标，以兼容 `gl_compatibility` / Web 导出。
- `led_panel.gdshader` 合并了 Web 版的静态 `EMIT` + `PRESENT`，`led_glass.gdshader` 对应 Web 版 `GLASS`（去掉了独立的 `CAM` Pass）。
- 参数命名与 Web 版保持一致；`u_grid`、`u_cell_px` 等 uniform 均随分辨率/控件尺寸动态更新，不包含 128×256 硬编码。

## 与 Web 版的差异（v1）

- **未移植动态模拟**：Web 版的模组热场 RC 扩散与热点老化、供电 IR 压降/纹波、逐行扫描刷新与斜切、灯珠响应拖尾、烧屏累积、相机 ISP/拍屏条带；Godot v1 是静态/程序化画面模型。对应参数仍可设置（schema 一致），但当前不会影响画面。
- **HDR 存储**：Panel 中间结果使用 8-bit × 1/4 存储，而非 WebGL 的 `RGBA16F`，极端高光动态范围略窄。
- **拍屏模式**：仅保留玻璃反光增强，没有完整拍屏 Pass。
- **编辑器集成**：`plugin.gd` 为占位，节点以 `class_name` 形式提供，可在场景树中通过“添加节点 → 实例化脚本”或代码创建。

## 测试

`tests/smoke_test.gd` 在 headless 模式下覆盖：

- 硬件默认值、钳制、整数/布尔转换、未知键忽略
- 分辨率校验、预设表、模组上限
- `LedVirtualCanvas` 初始化、分辨率切换与非法尺寸拒绝、硬件参数转发、内嵌 `LedScreen` 同步
- Panel/Bloom/Glass shader 的纹理 uniform 绑定（防止未绑定 Bloom 导致过曝）
- 曝光钳制、触摸坐标映射到逻辑画布坐标
- 节点树帧处理与 `SubViewport` 尺寸同步

```bash
godot --headless --path godot --script res://tests/smoke_test.gd
# 期望输出：[result] ALL PASS
```

## 目录结构

```text
godot/
├── project.godot
├── addons/led_physical_screen/
│   ├── plugin.cfg / plugin.gd
│   ├── led_hardware.gd          # 硬件 schema、分辨率规则与预设
│   ├── led_screen.gd            # Bloom → Panel → Glass 多 SubViewport 渲染节点
│   ├── led_virtual_canvas.gd    # 虚拟画布 + 手势输入
│   └── shaders/
│       ├── led_bloom.gdshader
│       ├── led_panel.gdshader
│       └── led_glass.gdshader
├── demo/
│   ├── main.tscn                # 可直接运行的演示场景
│   └── main.gd
├── tests/smoke_test.gd
└── tools/capture_demo.gd        # 渲染并保存 demo 截图
```

许可证与仓库根目录一致（MITNC-1.0）。
