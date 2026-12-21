# LED Physical Screen（Godot 4.8+ 插件）

物理 LED 点阵屏 + 盖板玻璃（2D 解析玻璃 / 3D PBR 收边玻璃）+ 拍屏 ISP 模拟，参数与 WebGL2 版 `led-physical-screen` 对齐。

- 版本：1.0.0
- 作者：fangcun11
- 仓库：https://github.com/fangcun11/led-physical-screen
- 许可证：见随包附带的 `LICENSE.md`

## 安装

1. 解压发布包 `led-physical-screen-godot-1.0.0.zip` 到你的 Godot 项目根目录，使目录结构为 `addons/led_physical_screen/`。
2. 打开 **项目 → 项目设置 → 插件**，启用 **LED Physical Screen**（会在 `project.godot` 中写入 `res://addons/led_physical_screen/plugin.cfg`）。

也可以在 Godot 编辑器中把 `addons/` 文件夹直接复制进项目，然后在插件页启用。需要 **Godot 4.8+**，已在 GL Compatibility 渲染器下验证。

## 全局类

| 类名 | 基类 | 用途 |
| --- | --- | --- |
| `LedVirtualCanvas` | `Control` | 逻辑分辨率 `SubViewport` 虚拟画布 + 内嵌物理屏；只画 2D，自动完成采样、LED 管线、玻璃与布局 |
| `LedScreen` | `Control` | 独立物理屏渲染节点，可接收任意 `Texture2D` / `ViewportTexture` / 视频帧 |
| `LedGlassPBR3D` | `Node` | 3D PBR 收边盖板渲染器（由 `LedScreen` 内部使用，也可单独复用） |
| `LedHardware` | `RefCounted` | 43 项硬件参数默认值、钳制范围、分辨率校验与预设 |

## 最小示例

```gdscript
extends Control

func _ready() -> void:
    var canvas := LedVirtualCanvas.new()
    canvas.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    canvas.canvas_background = Color("#08152f")
    add_child(canvas)

    canvas.draw_callback = func(c: Control) -> void:
        c.draw_rect(Rect2(0, 0, 128, 256), Color("#08152f"))
        c.draw_circle(Vector2(64, 128), 32.0, Color("#63e7ff"))
        c.draw_string(ThemeDB.fallback_font, Vector2(20, 200), "HELLO LED", HORIZONTAL_ALIGNMENT_LEFT, -1, 14, Color.WHITE)

    canvas.set_resolution(128, 256)
    canvas.set_hardware({"daylight": 0.0, "glass": 1.0, "pwmMode": 1, "hotAge": 1.0})
    canvas.set_exposure(0.45)
    canvas.set_quality("high")            # "low" | "medium" | "high"
    canvas.set_cover_mode("pbr3d")        # "pbr3d" | "2d"

    canvas.tap.connect(func(pos: Vector2) -> void: print("tap at logical ", pos))
    canvas.long_press.connect(func(pos: Vector2) -> void: print("long press ", pos))
```

单独使用 `LedScreen`：

```gdscript
var screen := LedScreen.new()
screen.size = Vector2(384, 768)
add_child(screen)
screen.set_resolution(128, 256)
screen.set_surface_texture(some_viewport.get_texture())
screen.set_hardware({"glass": 1.0, "daylight": 0.6, "seam": 1.0, "camera": 1})
```

## 常用能力

- `set_resolution(width, height)`：宽高必须是 32 的倍数、总模组数 ≤ 128（64×128 / 128×128 / 128×256 / 256×256 / 256×512）。
- `set_hardware({...})` / `get_hardware()`：43 项参数，键名与 Web 版一致。
- `set_environment_map(texture, rotation_deg, gain)` / `set_environment_map_transform(rotation_deg, gain)` / `clear_environment_map()`：Equirectangular 全景环境反射。
- `set_quality("low" | "medium" | "high")`：输出分辨率上限、玻璃反射采样次数、3D 盖板超采样/MSAA 档位。
- `set_cover_mode("pbr3d" | "2d")`：3D PBR 收边盖板 / 经典 2D 玻璃切换。
- `set_view_orbit(yaw, pitch)` / `get_view_orbit()` / `orbit_drag(delta)` / `reset_view()`：3D 视角轨道旋转（yaw ±58°、pitch ±36°），画面拖动或外部滑杆控制。
- 触摸手势：`tap` / `double_tap` / `long_press` 信号；`LedVirtualCanvas` 内置按住拖动旋转 3D 视角。

完整参数表、渲染管线说明和 Demo 运行方式见仓库根目录 `README.md` 与 `godot/README.md`：https://github.com/fangcun11/led-physical-screen
