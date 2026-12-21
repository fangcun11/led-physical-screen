extends Control
## Godot demo for LedVirtualCanvas: animated CanvasItem drawing -> virtual SubViewport -> LED + glass.
## Right-side hardware panel mirrors the Web demo: 43 parameters in 3 tabs, Chinese labels.

const VirtualCanvasScript = preload("res://addons/led_physical_screen/led_virtual_canvas.gd")
const Hardware = preload("res://addons/led_physical_screen/led_hardware.gd")
const ENV_MAP_PATH := "res://demo/assets/studio_env.png"
const UI_FONT_PATH := "res://demo/assets/ui_font.ttf"

const PRESET_LABELS := ["64×128", "128×128", "128×256（默认）", "256×256", "256×512"]

const HW_TABS := [
	{"id": "drive", "label": "驱动"},
	{"id": "fault", "label": "缺陷"},
	{"id": "optics", "label": "光学 / 拍屏"},
]

const HW_FIELDS := [
	# 驱动
	{"key": "pwmBits", "tab": "drive", "label": "PWM 灰度位深", "min": 6.0, "max": 14.0, "step": 1.0, "unit": "bit"},
	{"key": "pwmFreq", "tab": "drive", "label": "PWM 调光频率", "min": 120.0, "max": 720.0, "step": 20.0, "unit": "Hz"},
	{"key": "scanHz", "tab": "drive", "label": "行扫描刷新率", "min": 0.0, "max": 60.0, "step": 2.0, "unit": "Hz"},
	{"key": "driverIC", "tab": "drive", "label": "驱动 IC 误差", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "brightness", "tab": "drive", "label": "系统亮度", "min": 0.1, "max": 1.0, "step": 0.05, "unit": "%"},
	{"key": "dimMode", "tab": "drive", "label": "调光方式", "kind": "select", "options": ["电流模拟", "PWM", "混合"]},
	{"key": "pwmMode", "tab": "drive", "label": "灰阶驱动方式", "kind": "select", "options": ["普通 PWM", "BCM 子场扫描", "打散 PWM"]},
	{"key": "thermal", "tab": "drive", "label": "动态热 / 压降", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "heatTau", "tab": "drive", "label": "热时间常数", "min": 0.5, "max": 20.0, "step": 0.5, "unit": "s"},
	{"key": "irDrop", "tab": "drive", "label": "供电 IR 压降", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "ripple", "tab": "drive", "label": "DC-DC 电源纹波", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "driverDelay", "tab": "drive", "label": "行驱动传播延迟", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "responseMs", "tab": "drive", "label": "灯珠响应拖尾", "min": 0.0, "max": 150.0, "step": 5.0, "unit": "ms"},
	{"key": "ghosting", "tab": "drive", "label": "行列串扰余辉", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "lowDrive", "tab": "drive", "label": "低电流漂移", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	# 缺陷
	{"key": "deadPixels", "tab": "fault", "label": "坏点子像素", "min": 0.0, "max": 128.0, "step": 2.0, "unit": "颗"},
	{"key": "weakPixels", "tab": "fault", "label": "弱灯子像素", "min": 0.0, "max": 192.0, "step": 4.0, "unit": "颗"},
	{"key": "stuckPixels", "tab": "fault", "label": "常亮子像素", "min": 0.0, "max": 96.0, "step": 2.0, "unit": "颗"},
	{"key": "blinkPixels", "tab": "fault", "label": "闪烁子像素", "min": 0.0, "max": 96.0, "step": 2.0, "unit": "颗"},
	{"key": "deadClusters", "tab": "fault", "label": "坏点簇", "min": 0.0, "max": 12.0, "step": 1.0, "unit": "簇"},
	{"key": "deadRows", "tab": "fault", "label": "失效整行", "min": 0.0, "max": 4.0, "step": 1.0, "unit": "行"},
	{"key": "deadCols", "tab": "fault", "label": "失效整列", "min": 0.0, "max": 4.0, "step": 1.0, "unit": "列"},
	{"key": "moduleFail", "tab": "fault", "label": "失效模组", "min": 0.0, "max": 4.0, "step": 1.0, "unit": "块"},
	{"key": "burnIn", "tab": "fault", "label": "烧屏残影速率", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "hotAge", "tab": "fault", "label": "热点加速老化", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	# 光学 / 拍屏
	{"key": "tolerance", "tab": "optics", "label": "逐颗 / 模组公差", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "seam", "tab": "optics", "label": "模组拼缝", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "assembly", "tab": "optics", "label": "模组装配误差", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "mura", "tab": "optics", "label": "压痕 / Mura 亮度场", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "bloom", "tab": "optics", "label": "HDR Bloom", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "viewAngle", "tab": "optics", "label": "视角衰减", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "glass", "tab": "optics", "label": "盖板玻璃层强度", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "glassThickness", "tab": "optics", "label": "玻璃厚度 / 重影偏移", "min": 0.0, "max": 3.0, "step": 0.1, "unit": "×"},
	{"key": "glassRough", "tab": "optics", "label": "AG 表面粗糙度", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "glassReflect", "tab": "optics", "label": "玻璃环境反射", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "glassDirt", "tab": "optics", "label": "玻璃灰尘 / 划痕 / 指纹", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "daylight", "tab": "optics", "label": "自然光强度", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "daylightTemp", "tab": "optics", "label": "自然光色温", "min": 2500.0, "max": 9000.0, "step": 100.0, "unit": "K"},
	{"key": "daylightAngle", "tab": "optics", "label": "自然光方向", "min": 0.0, "max": 360.0, "step": 5.0, "unit": "°"},
	{"key": "agingHours", "tab": "optics", "label": "老化时长", "min": 0.0, "max": 30000.0, "step": 500.0, "unit": "h"},
	{"key": "camera", "tab": "optics", "label": "拍屏模式", "kind": "toggle"},
	{"key": "cameraStrength", "tab": "optics", "label": "拍屏效果强度", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
	{"key": "isp", "tab": "optics", "label": "相机 ISP 强度", "min": 0.0, "max": 2.0, "step": 0.1, "unit": "×"},
]

var _screen
var _playing := true
var _elapsed := 0.0
var _resolution_label: Label
var _res_picker: OptionButton
var _env_toggle: CheckButton
var _cover_toggle: CheckButton
var _yaw_slider: HSlider
var _orbit_label: Label
var _shown_orbit_yaw := 999.0
var _shown_orbit_pitch := 999.0
var _env_map_texture: Texture2D
var _env_enabled := true
var _fields_holder: MarginContainer
var _fields_box: VBoxContainer
var _fields_scroll: ScrollContainer
var _tab_buttons: Dictionary = {}
var _field_inputs: Dictionary = {}
var _field_value_labels: Dictionary = {}
var _active_tab := "drive"
var _state_label: Label
var _play_hint: Label
var _updating_ui := false
var _last_draw_res := Vector2i.ZERO


func _ready() -> void:
	_apply_ui_theme()
	_build_ui()
	_screen.set_resolution(128, 256)
	_screen.set_exposure(0.45)
	_screen.set_hardware({"daylight": 0.0, "glass": 1.0})
	if ResourceLoader.exists(ENV_MAP_PATH):
		_env_map_texture = load(ENV_MAP_PATH)
	if _env_map_texture != null:
		_screen.set_environment_map(_env_map_texture)
	else:
		_env_enabled = false
		if _env_toggle != null:
			_env_toggle.set_pressed_no_signal(false)
	_screen.set_cover_mode("pbr3d")
	_screen.draw_callback = _draw_canvas
	_screen.tap.connect(_on_tap)
	_screen.long_press.connect(_on_long_press)
	_screen.double_tap.connect(_on_double_tap)
	_update_res_note()
	_update_state_label()


func _apply_ui_theme() -> void:
	if not ResourceLoader.exists(UI_FONT_PATH):
		return
	var font_res: Resource = load(UI_FONT_PATH)
	if font_res is Font:
		var ui_theme := Theme.new()
		ui_theme.default_font = font_res
		ui_theme.default_font_size = 13
		theme = ui_theme


func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.color = Color("#070b16")
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(bg)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 24)
	margin.add_theme_constant_override("margin_right", 24)
	margin.add_theme_constant_override("margin_top", 24)
	margin.add_theme_constant_override("margin_bottom", 24)
	add_child(margin)

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 28)
	margin.add_child(row)

	_screen = VirtualCanvasScript.new()
	_screen.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_screen.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_screen.canvas_background = Color("#08152f")
	row.add_child(_screen)

	var panel := VBoxContainer.new()
	panel.custom_minimum_size = Vector2(420, 0)
	panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	panel.add_theme_constant_override("separation", 8)
	row.add_child(panel)

	var title := Label.new()
	title.text = "LED 物理屏"
	title.add_theme_font_size_override("font_size", 24)
	title.add_theme_color_override("font_color", Color("#e8f2ff"))
	panel.add_child(title)

	var subtitle := Label.new()
	subtitle.text = "Godot 4.8 移植版 · 虚拟画布 -> LED 点阵 -> 盖板玻璃"
	subtitle.add_theme_font_size_override("font_size", 12)
	subtitle.add_theme_color_override("font_color", Color("#8ea7d6"))
	panel.add_child(subtitle)

	_add_section_label(panel, "逻辑分辨率")
	_res_picker = OptionButton.new()
	for label in PRESET_LABELS:
		_res_picker.add_item(label)
	_res_picker.selected = 2
	_res_picker.item_selected.connect(_on_resolution_selected)
	panel.add_child(_res_picker)

	_resolution_label = Label.new()
	_resolution_label.add_theme_font_size_override("font_size", 11)
	_resolution_label.add_theme_color_override("font_color", Color("#7288b3"))
	panel.add_child(_resolution_label)

	var env_row := HBoxContainer.new()
	env_row.add_theme_constant_override("separation", 8)
	panel.add_child(env_row)
	var env_label := Label.new()
	env_label.text = "盖板玻璃反射环境"
	env_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	env_label.add_theme_font_size_override("font_size", 12)
	env_label.add_theme_color_override("font_color", Color("#a9bde0"))
	env_row.add_child(env_label)
	_env_toggle = CheckButton.new()
	_env_toggle.text = "全景贴图"
	_env_toggle.button_pressed = true
	_env_toggle.tooltip_text = "开启：equirectangular 全景贴图反射；关闭：解析式暗室环境"
	_env_toggle.add_theme_font_size_override("font_size", 12)
	_env_toggle.toggled.connect(_on_env_toggled)
	env_row.add_child(_env_toggle)

	var cover_row := HBoxContainer.new()
	cover_row.add_theme_constant_override("separation", 8)
	panel.add_child(cover_row)
	var cover_label := Label.new()
	cover_label.text = "盖板玻璃渲染"
	cover_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	cover_label.add_theme_font_size_override("font_size", 12)
	cover_label.add_theme_color_override("font_color", Color("#a9bde0"))
	cover_row.add_child(cover_label)
	_cover_toggle = CheckButton.new()
	_cover_toggle.text = "3D PBR"
	_cover_toggle.button_pressed = true
	_cover_toggle.tooltip_text = "开启：真实 3D 盖板网格 + GGX/Fresnel 环境反射 + 厚度折射；关闭：旧版 2D 着色器"
	_cover_toggle.add_theme_font_size_override("font_size", 12)
	_cover_toggle.toggled.connect(_on_cover_toggled)
	cover_row.add_child(_cover_toggle)

	# Direct orbit control (same state as dragging the 3D cover).
	var orbit_row := HBoxContainer.new()
	orbit_row.add_theme_constant_override("separation", 8)
	panel.add_child(orbit_row)
	var orbit_title := Label.new()
	orbit_title.text = "3D 视角"
	orbit_title.add_theme_font_size_override("font_size", 12)
	orbit_title.add_theme_color_override("font_color", Color("#a9bde0"))
	orbit_row.add_child(orbit_title)
	_yaw_slider = HSlider.new()
	_yaw_slider.min_value = -58.0
	_yaw_slider.max_value = 58.0
	_yaw_slider.step = 1.0
	_yaw_slider.value = 0.0
	_yaw_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_yaw_slider.tooltip_text = "水平旋转 3D 盖板视角；也可直接在左侧画面上按住拖动"
	_yaw_slider.value_changed.connect(_on_orbit_slider_changed)
	orbit_row.add_child(_yaw_slider)
	_orbit_label = Label.new()
	_orbit_label.text = "0° / 0°"
	_orbit_label.custom_minimum_size = Vector2(66, 0)
	_orbit_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_orbit_label.add_theme_font_size_override("font_size", 11)
	_orbit_label.add_theme_color_override("font_color", Color("#7288b3"))
	orbit_row.add_child(_orbit_label)
	var orbit_reset := Button.new()
	orbit_reset.text = "复位"
	orbit_reset.add_theme_font_size_override("font_size", 11)
	orbit_reset.pressed.connect(_on_orbit_reset_pressed)
	orbit_row.add_child(orbit_reset)

	# Tabs (mirroring the JS panel: 驱动 / 缺陷 / 光学 / 拍屏)
	var tabs := HBoxContainer.new()
	tabs.add_theme_constant_override("separation", 6)
	panel.add_child(tabs)
	var tab_group := ButtonGroup.new()
	for tab in HW_TABS:
		var btn := Button.new()
		btn.text = str(tab["label"])
		btn.toggle_mode = true
		btn.button_group = tab_group
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.add_theme_font_size_override("font_size", 13)
		btn.pressed.connect(_select_tab.bind(str(tab["id"])))
		_tab_buttons[str(tab["id"])] = btn
		tabs.add_child(btn)

	_fields_scroll = ScrollContainer.new()
	_fields_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_fields_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_fields_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_fields_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	panel.add_child(_fields_scroll)

	_fields_holder = MarginContainer.new()
	_fields_holder.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_fields_holder.add_theme_constant_override("margin_right", 10)
	_fields_scroll.add_child(_fields_holder)

	_fields_box = VBoxContainer.new()
	_fields_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_fields_box.add_theme_constant_override("separation", 8)
	_fields_holder.add_child(_fields_box)

	var actions := HBoxContainer.new()
	actions.add_theme_constant_override("separation", 8)
	panel.add_child(actions)
	var reset_btn := Button.new()
	reset_btn.text = "重置全部参数"
	reset_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	reset_btn.add_theme_font_size_override("font_size", 12)
	reset_btn.pressed.connect(_on_reset_pressed)
	actions.add_child(reset_btn)
	var clear_btn := Button.new()
	clear_btn.text = "清除烧屏"
	clear_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	clear_btn.add_theme_font_size_override("font_size", 12)
	clear_btn.pressed.connect(_on_clear_burn_pressed)
	actions.add_child(clear_btn)

	_play_hint = Label.new()
	_play_hint.text = "点击：暂停 / 继续 · 按住画面拖动：旋转 3D 视角 · 双击：复位 · 长按：自然光"
	_play_hint.add_theme_font_size_override("font_size", 11)
	_play_hint.add_theme_color_override("font_color", Color("#63e7ff"))
	_play_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	panel.add_child(_play_hint)

	_state_label = Label.new()
	_state_label.add_theme_font_size_override("font_size", 11)
	_state_label.add_theme_color_override("font_color", Color("#8ea7d6"))
	_state_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	panel.add_child(_state_label)

	var footer := Label.new()
	footer.text = "盖板玻璃 3D PBR：真实圆角倒角网格 + GGX 高光 + Fresnel 环境反射 + 厚度折射/色散；拖动画面或使用右侧「3D 视角」滑杆旋转查看厚度，点「复位」回正。"
	footer.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	footer.add_theme_font_size_override("font_size", 11)
	footer.add_theme_color_override("font_color", Color("#596d96"))
	panel.add_child(footer)

	_select_tab("drive")


func _make_spacer(height: int) -> Control:
	var s := Control.new()
	s.custom_minimum_size = Vector2(0, height)
	return s


func _add_section_label(parent: Control, text: String) -> void:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", 13)
	l.add_theme_color_override("font_color", Color("#cfe0ff"))
	parent.add_child(l)


func _select_tab(tab_id: String) -> void:
	_active_tab = tab_id
	for id in _tab_buttons.keys():
		var btn: Button = _tab_buttons[id]
		btn.set_pressed_no_signal(str(id) == tab_id)
	_rebuild_tab()


func _rebuild_tab() -> void:
	for child in _fields_box.get_children():
		_fields_box.remove_child(child)
		child.queue_free()
	_field_inputs.clear()
	_field_value_labels.clear()
	var hw: Dictionary = _screen.get_hardware()
	var res: Vector2i = _screen.resolution
	var res_spec: Dictionary = Hardware.hardware_spec_for_resolution(res.x, res.y)
	for f in HW_FIELDS:
		if str(f["tab"]) != _active_tab:
			continue
		_add_field_row(f, hw, res_spec)
	_fields_scroll.set_deferred("scroll_vertical", 0)


func _add_field_row(field: Dictionary, hw: Dictionary, res_spec: Dictionary) -> void:
	var key: String = str(field["key"])
	var kind: String = str(field.get("kind", "range"))
	if kind == "toggle":
		var toggle_row := HBoxContainer.new()
		var toggle_label := Label.new()
		toggle_label.text = str(field["label"])
		toggle_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		toggle_row.add_child(toggle_label)
		var toggle := CheckButton.new()
		toggle.button_pressed = float(hw.get(key, 0.0)) > 0.5
		toggle.toggled.connect(_on_toggle_changed.bind(key, field))
		toggle_row.add_child(toggle)
		_fields_box.add_child(toggle_row)
		_field_inputs[key] = toggle
		return

	var row := VBoxContainer.new()
	row.add_theme_constant_override("separation", 1)
	var head := HBoxContainer.new()
	var label := Label.new()
	label.text = str(field["label"])
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(label)

	if kind == "select":
		var options: Array = field.get("options", [])
		var opt := OptionButton.new()
		for o in options:
			opt.add_item(str(o))
		opt.select(clampi(int(round(float(hw.get(key, 0.0)))), 0, options.size() - 1))
		opt.item_selected.connect(_on_select_changed.bind(key, field))
		head.add_child(opt)
		row.add_child(head)
		_fields_box.add_child(row)
		_field_inputs[key] = opt
		return

	var value_label := Label.new()
	value_label.add_theme_font_size_override("font_size", 11)
	value_label.add_theme_color_override("font_color", Color("#9bbcff"))
	value_label.text = _format_value(field, hw.get(key, 0.0))
	head.add_child(value_label)
	row.add_child(head)

	var slider := HSlider.new()
	slider.min_value = float(field["min"])
	var max_value := float(field["max"])
	if res_spec.has(key):
		max_value = minf(max_value, float(res_spec[key][1]))
	slider.max_value = max_value
	slider.step = float(field["step"])
	slider.value = clampf(float(hw.get(key, field["min"])), slider.min_value, slider.max_value)
	slider.custom_minimum_size.y = 18
	slider.value_changed.connect(_on_slider_changed.bind(key, field))
	row.add_child(slider)
	_fields_box.add_child(row)
	_field_inputs[key] = slider
	_field_value_labels[key] = value_label


func _format_value(field: Dictionary, raw: Variant) -> String:
	var kind: String = str(field.get("kind", "range"))
	if kind == "toggle":
		return "开" if float(raw) > 0.5 else "关"
	if kind == "select":
		var options: Array = field.get("options", [])
		var idx := clampi(int(round(float(raw))), 0, options.size() - 1)
		return str(options[idx])
	var v := float(raw)
	var unit: String = str(field.get("unit", "×"))
	match unit:
		"bit":
			return "%d bit" % int(round(v))
		"颗":
			return "%d 颗" % int(round(v))
		"簇":
			return "%d 簇" % int(round(v))
		"行":
			return "%d 行" % int(round(v))
		"列":
			return "%d 列" % int(round(v))
		"块":
			return "%d 块" % int(round(v))
		"Hz":
			return "%d Hz" % int(round(v))
		"s":
			return "%.1f s" % v
		"ms":
			return "%d ms" % int(round(v))
		"h":
			return "%d h" % int(round(v))
		"K":
			return "%d K" % int(round(v))
		"°":
			return "%d°" % int(round(v))
		"%":
			return "%d%%" % int(round(v * 100.0))
		_:
			return "%.1f×" % v


func _refresh_active_fields() -> void:
	if _screen == null:
		return
	_updating_ui = true
	var hw: Dictionary = _screen.get_hardware()
	for f in HW_FIELDS:
		if str(f["tab"]) != _active_tab:
			continue
		var key: String = str(f["key"])
		if not _field_inputs.has(key):
			continue
		var input = _field_inputs[key]
		var kind: String = str(f.get("kind", "range"))
		if kind == "toggle":
			(input as CheckButton).set_pressed_no_signal(float(hw.get(key, 0.0)) > 0.5)
		elif kind == "select":
			(input as OptionButton).select(clampi(int(round(float(hw.get(key, 0.0)))), 0, (f["options"] as Array).size() - 1))
		else:
			var slider := input as HSlider
			var v := clampf(float(hw.get(key, 0.0)), slider.min_value, slider.max_value)
			slider.set_value_no_signal(v)
			if _field_value_labels.has(key):
				(_field_value_labels[key] as Label).text = _format_value(f, hw.get(key, v))
	_updating_ui = false


func _on_slider_changed(value: float, key: String, field: Dictionary) -> void:
	if _updating_ui:
		return
	_screen.set_hardware({key: value})
	var hw: Dictionary = _screen.get_hardware()
	if _field_value_labels.has(key):
		(_field_value_labels[key] as Label).text = _format_value(field, hw.get(key, value))
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_select_changed(index: int, key: String, _field: Dictionary) -> void:
	if _updating_ui:
		return
	_screen.set_hardware({key: index})
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_toggle_changed(on: bool, key: String, _field: Dictionary) -> void:
	if _updating_ui:
		return
	_screen.set_hardware({key: 1 if on else 0})
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_reset_pressed() -> void:
	_screen.reset_hardware()
	_refresh_active_fields()
	_update_res_note()
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_clear_burn_pressed() -> void:
	_screen.clear_burn_in()
	_screen.queue_canvas_redraw()
	_update_state_label()


func set_hardware_field(key: String, value: Variant, refresh_ui: bool = true) -> void:
	_screen.set_hardware({key: value})
	if refresh_ui:
		_refresh_active_fields()
	_screen.queue_canvas_redraw()
	_update_state_label()


func _process(delta: float) -> void:
	if _playing:
		_elapsed += delta
	if _screen.resolution != _last_draw_res:
		_last_draw_res = _screen.resolution
		_screen.queue_canvas_redraw()
	_sync_orbit_ui()


func _draw_canvas(canvas: Control) -> void:
	var w: float = float(_screen.resolution.x)
	var h: float = float(_screen.resolution.y)
	var sx: float = w / 128.0
	var sy: float = h / 256.0
	var font: Font = ThemeDB.fallback_font

	# Vertical blue gradient approximated by horizontal bands.
	var bands := 32
	for i in range(bands):
		var t: float = float(i) / float(bands - 1)
		var col: Color
		if t < 0.55:
			col = Color("#08152f").lerp(Color("#111a3a"), t / 0.55)
		else:
			col = Color("#111a3a").lerp(Color("#05070f"), (t - 0.55) / 0.45)
		canvas.draw_rect(Rect2(0.0, floor(float(i) * h / bands), w, ceil(h / bands) + 1.0), col)

	# Soft central halo.
	var halo_c := Vector2(64.0 * sx, 92.0 * sy)
	for i in range(5):
		var k: float = float(i) / 4.0
		canvas.draw_circle(halo_c, (62.0 - 46.0 * k) * sx, Color(0.18, 0.48, 1.0, 0.10 + 0.06 * k))

	# Top status bar.
	canvas.draw_circle(Vector2(17.0 * sx, 16.0 * sy), 2.5 * sx, Color("#63e7ff"))
	canvas.draw_string(font, Vector2(23.0 * sx, 19.5 * sy), "VIRTUAL CANVAS", HORIZONTAL_ALIGNMENT_LEFT, -1, int(round(8.0 * sy)), Color("#b8c9f2"))
	var state_text := "LIVE" if _playing else "PAUSE"
	var state_col := Color("#7fe9ff") if _playing else Color("#ffd166")
	canvas.draw_string(font, Vector2(0.0, 19.5 * sy), state_text, HORIZONTAL_ALIGNMENT_RIGHT, 111.0 * sx, int(round(8.0 * sy)), state_col)

	# Animated record / orbit disc.
	var cx: float = 64.0 * sx
	var cy: float = 90.0 * sy
	var angle: float = _elapsed * 1.8
	var pulse: float = 0.5 + 0.5 * sin(_elapsed * 3.2)
	canvas.draw_circle(Vector2(cx, cy), (35.0 + 2.5 * pulse) * sx, Color(0.20, 0.62, 1.0, 0.18))
	canvas.draw_circle(Vector2(cx, cy), 31.0 * sx, Color("#1a1440"))
	canvas.draw_circle(Vector2(cx, cy), 27.0 * sx, Color("#5b3bd6"))
	canvas.draw_circle(Vector2(cx, cy), 21.0 * sx, Color("#2f8dff"))
	canvas.draw_circle(Vector2(cx, cy), 12.0 * sx, Color("#7ff3ff"))

	canvas.draw_arc(Vector2(cx, cy), 22.0 * sx, -0.55 + angle, 0.55 + angle, 16, Color(1.0, 1.0, 1.0, 0.78), 2.2 * sx, true)
	canvas.draw_arc(Vector2(cx, cy), 15.0 * sx, PI - 0.5 - angle * 0.7, PI + 0.5 - angle * 0.7, 12, Color(1.0, 0.4, 0.8, 0.75), 1.6 * sx, true)

	var orbit := Vector2(cx + cos(-angle * 0.8) * 40.0 * sx, cy + sin(-angle * 0.8) * 16.0 * sy)
	canvas.draw_circle(orbit, 3.2 * sx, Color("#ffd166"))

	# Center play / pause icon.
	if _playing:
		canvas.draw_rect(Rect2(cx - 7.0 * sx, cy - 10.0 * sy, 4.5 * sx, 20.0 * sy), Color.WHITE)
		canvas.draw_rect(Rect2(cx + 2.5 * sx, cy - 10.0 * sy, 4.5 * sx, 20.0 * sy), Color.WHITE)
	else:
		canvas.draw_colored_polygon(PackedVector2Array([
			Vector2(cx - 6.0 * sx, cy - 11.0 * sy),
			Vector2(cx + 11.0 * sx, cy),
			Vector2(cx - 6.0 * sx, cy + 11.0 * sy),
		]), Color.WHITE)

	# Title and subtitle.
	var title_size := int(round(13.0 * sy))
	canvas.draw_string(font, Vector2(0.0, 154.0 * sy), "VIRTUAL CANVAS", HORIZONTAL_ALIGNMENT_CENTER, w, title_size, Color.WHITE)
	var sub_size := int(round(7.0 * sy))
	canvas.draw_string(font, Vector2(0.0, 168.0 * sy), "2D CONTEXT -> LED GLASS", HORIZONTAL_ALIGNMENT_CENTER, w, sub_size, Color("#9bbcff"))

	# Progress bar.
	var px: float = 20.0 * sx
	var pw: float = 88.0 * sx
	var py: float = 188.0 * sy
	var progress: float = fposmod(_elapsed * 0.12, 1.0)
	canvas.draw_rect(Rect2(px, py, pw, 4.0 * sy), Color(0.51, 0.63, 1.0, 0.25))
	canvas.draw_rect(Rect2(px, py, max(4.0 * sx, pw * progress), 4.0 * sy), Color("#63e7ff"))
	canvas.draw_rect(Rect2(px + pw * progress * 0.45, py, max(4.0 * sx, pw * progress * 0.55), 4.0 * sy), Color(1.0, 0.4, 0.8, 0.9))
	canvas.draw_circle(Vector2(px + pw * progress, py + 2.0 * sy), 3.4 * sx, Color.WHITE)

	# Bottom readouts.
	var small_size := int(round(7.0 * sy))
	var secs: int = int(progress * 60.0)
	canvas.draw_string(font, Vector2(px, 204.0 * sy), "00:%02d" % secs, HORIZONTAL_ALIGNMENT_LEFT, -1, small_size, Color("#cfe0ff"))
	var action := "TAP TO PAUSE" if _playing else "TAP TO PLAY"
	canvas.draw_string(font, Vector2(0.0, 204.0 * sy), action, HORIZONTAL_ALIGNMENT_RIGHT, px + pw, small_size, Color("#cfe0ff"))

	var grid_size := int(round(7.0 * sy))
	var grid_text := "%d × %d LOGICAL GRID" % [_screen.resolution.x, _screen.resolution.y]
	canvas.draw_string(font, Vector2(0.0, 228.0 * sy), grid_text, HORIZONTAL_ALIGNMENT_CENTER, w, grid_size, Color("#6f84b5"))


func _on_tap(_pos: Vector2) -> void:
	_playing = not _playing
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_long_press(_pos: Vector2) -> void:
	var hw: Dictionary = _screen.get_hardware()
	var next_daylight: float = 0.0 if float(hw["daylight"]) > 0.2 else 0.85
	_screen.set_hardware({"daylight": next_daylight})
	# 演示：自然光窗光为解析式效果，开启时先关闭全景贴图避免两层窗光叠加；关闭自然光再恢复全景贴图。
	if next_daylight > 0.2:
		if _env_enabled:
			set_env_enabled(false)
	elif _env_map_texture != null and not _env_enabled:
		set_env_enabled(true)
	_refresh_active_fields()
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_env_toggled(on: bool) -> void:
	_env_enabled = on
	if _screen == null:
		return
	if on:
		if _env_map_texture == null and ResourceLoader.exists(ENV_MAP_PATH):
			_env_map_texture = load(ENV_MAP_PATH)
		if _env_map_texture != null:
			_screen.set_environment_map(_env_map_texture)
	else:
		_screen.clear_environment_map()
	_screen.queue_canvas_redraw()
	_update_state_label()


## Used by capture_demo.gd to switch between the equirectangular map and analytic fallback.
func set_cover_enabled(enabled: bool) -> void:
	if _cover_toggle != null:
		_cover_toggle.set_pressed_no_signal(enabled)
	_screen.set_cover_mode("pbr3d" if enabled else "2d")
	_update_state_label()


func _on_cover_toggled(enabled: bool) -> void:
	set_cover_enabled(enabled)


func _on_double_tap(_pos: Vector2) -> void:
	_screen.reset_view()
	_sync_orbit_ui(true)
	_update_state_label()


func _sync_orbit_ui(force: bool = false) -> void:
	if _screen == null or _yaw_slider == null or _orbit_label == null:
		return
	var orb: Dictionary = _screen.get_view_orbit()
	var y := float(orb.get("yaw", 0.0))
	var p := float(orb.get("pitch", 0.0))
	if not force and absf(y - _shown_orbit_yaw) < 0.05 and absf(p - _shown_orbit_pitch) < 0.05:
		return
	_shown_orbit_yaw = y
	_shown_orbit_pitch = p
	_yaw_slider.set_value_no_signal(y)
	_orbit_label.text = "%d° / %d°" % [int(round(y)), int(round(p))]


func _on_orbit_slider_changed(value: float) -> void:
	if _screen == null:
		return
	var cur: Dictionary = _screen.get_view_orbit()
	_screen.set_view_orbit(value, float(cur.get("pitch", 0.0)))


func _on_orbit_reset_pressed() -> void:
	_screen.reset_view()
	_sync_orbit_ui(true)
	_update_state_label()


func set_env_enabled(enabled: bool) -> void:
	if _env_toggle != null:
		_env_toggle.set_pressed_no_signal(enabled)
	_on_env_toggled(enabled)


func _on_resolution_selected(index: int) -> void:
	var res: Vector2i = Hardware.RESOLUTION_PRESETS[index]
	_screen.set_resolution(res.x, res.y)
	_update_res_note()
	_rebuild_tab()
	_screen.queue_canvas_redraw()
	_update_state_label()


func _update_res_note() -> void:
	if _resolution_label == null:
		return
	var res: Vector2i = _screen.resolution
	var mods: int = (res.x / Hardware.MODULE_SIZE) * (res.y / Hardware.MODULE_SIZE)
	_resolution_label.text = "当前 %d×%d · %d 个模组" % [res.x, res.y, mods]


func _update_state_label() -> void:
	if _state_label == null:
		return
	var res: Vector2i = _screen.resolution
	var hw: Dictionary = _screen.get_hardware()
	_state_label.text = "网格 %d×%d · 玻璃 %.1f · 自然光 %.2f · 反射 %s · 盖板 %s · 拍屏 %s · %s" % [
		res.x, res.y, float(hw["glass"]), float(hw["daylight"]),
		"全景贴图" if _env_enabled else "解析环境",
		"3D PBR" if _screen.get_cover_mode() == "pbr3d" else "2D 着色",
		"开" if float(hw["camera"]) > 0.5 else "关", "播放中" if _playing else "已暂停"
	]
