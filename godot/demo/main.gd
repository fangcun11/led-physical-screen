extends Control
## Godot demo for LedVirtualCanvas: animated CanvasItem drawing -> virtual SubViewport -> LED + glass.

const VirtualCanvasScript = preload("res://addons/led_physical_screen/led_virtual_canvas.gd")
const Hardware = preload("res://addons/led_physical_screen/led_hardware.gd")

var _screen
var _playing := true
var _elapsed := 0.0
var _resolution_label: Label
var _res_picker: OptionButton
var _daylight_label: Label
var _daylight_slider: HSlider
var _glass_toggle: CheckButton
var _camera_toggle: CheckButton
var _dead_slider: HSlider
var _state_label: Label
var _play_hint: Label

const PRESET_LABELS := ["64×128", "128×128", "128×256 (default)", "256×256", "256×512"]


func _ready() -> void:
	_build_ui()
	_screen.set_resolution(128, 256)
	_screen.set_exposure(0.45)
	_screen.set_hardware({"daylight": 0.0, "glass": 1.0})
	_screen.draw_callback = _draw_canvas
	_screen.tap.connect(_on_tap)
	_screen.long_press.connect(_on_long_press)
	_update_state_label()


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
	panel.custom_minimum_size = Vector2(300, 0)
	panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	panel.add_theme_constant_override("separation", 12)
	row.add_child(panel)

	var title := Label.new()
	title.text = "LED Physical Screen"
	title.add_theme_font_size_override("font_size", 24)
	title.add_theme_color_override("font_color", Color("#e8f2ff"))
	panel.add_child(title)

	var subtitle := Label.new()
	subtitle.text = "Godot 4 port · CanvasItem -> SubViewport\n-> LED panel -> cover glass"
	subtitle.add_theme_font_size_override("font_size", 12)
	subtitle.add_theme_color_override("font_color", Color("#8ea7d6"))
	panel.add_child(subtitle)

	panel.add_child(_make_spacer(6))

	_add_section_label(panel, "Logical resolution")
	_res_picker = OptionButton.new()
	for label in PRESET_LABELS:
		_res_picker.add_item(label)
	_res_picker.selected = 2
	_res_picker.item_selected.connect(_on_resolution_selected)
	panel.add_child(_res_picker)

	var res_note := Label.new()
	res_note.text = "Virtual canvas SubViewport and LED grid resize together."
	res_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	res_note.add_theme_font_size_override("font_size", 11)
	res_note.add_theme_color_override("font_color", Color("#7288b3"))
	panel.add_child(res_note)

	_resolution_label = res_note

	_add_section_label(panel, "Daylight / window reflection")
	_daylight_slider = HSlider.new()
	_daylight_slider.min_value = 0.0
	_daylight_slider.max_value = 1.5
	_daylight_slider.step = 0.05
	_daylight_slider.value = 0.0
	_daylight_slider.value_changed.connect(_on_daylight_changed)
	panel.add_child(_daylight_slider)
	_daylight_label = Label.new()
	_daylight_label.add_theme_font_size_override("font_size", 11)
	_daylight_label.add_theme_color_override("font_color", Color("#9bbcff"))
	panel.add_child(_daylight_label)
	_update_daylight_label(0.0)

	_glass_toggle = CheckButton.new()
	_glass_toggle.text = "Cover glass layer"
	_glass_toggle.button_pressed = true
	_glass_toggle.toggled.connect(_on_glass_toggled)
	panel.add_child(_glass_toggle)

	_camera_toggle = CheckButton.new()
	_camera_toggle.text = "Camera capture (ISP)"
	_camera_toggle.button_pressed = false
	_camera_toggle.toggled.connect(_on_camera_toggled)
	panel.add_child(_camera_toggle)

	_add_section_label(panel, "Dead pixels (defect injection)")
	_dead_slider = HSlider.new()
	_dead_slider.min_value = 0
	_dead_slider.max_value = 24
	_dead_slider.step = 1
	_dead_slider.value = 0
	_dead_slider.value_changed.connect(_on_dead_changed)
	panel.add_child(_dead_slider)

	panel.add_child(_make_spacer(6))

	_play_hint = Label.new()
	_play_hint.text = "Tap screen: pause / resume\nLong press: toggle daylight"
	_play_hint.add_theme_font_size_override("font_size", 12)
	_play_hint.add_theme_color_override("font_color", Color("#63e7ff"))
	panel.add_child(_play_hint)

	_state_label = Label.new()
	_state_label.add_theme_font_size_override("font_size", 11)
	_state_label.add_theme_color_override("font_color", Color("#7288b3"))
	panel.add_child(_state_label)

	var filler := Control.new()
	filler.size_flags_vertical = Control.SIZE_EXPAND_FILL
	panel.add_child(filler)

	var footer := Label.new()
	footer.text = "Same hardware parameter schema & defaults as the WebGL2 library."
	footer.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	footer.add_theme_font_size_override("font_size", 11)
	footer.add_theme_color_override("font_color", Color("#596d96"))
	panel.add_child(footer)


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


func _process(delta: float) -> void:
	if _playing:
		_elapsed += delta
	else:
		pass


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
	_daylight_slider.value = next_daylight
	_screen.set_hardware({"daylight": next_daylight})
	_update_daylight_label(next_daylight)
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_resolution_selected(index: int) -> void:
	var res: Vector2i = Hardware.RESOLUTION_PRESETS[index]
	_screen.set_resolution(res.x, res.y)
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_daylight_changed(value: float) -> void:
	_screen.set_hardware({"daylight": value})
	_update_daylight_label(value)
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_glass_toggled(on: bool) -> void:
	_screen.set_hardware({"glass": 1.0 if on else 0.0})
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_camera_toggled(on: bool) -> void:
	_screen.set_hardware({"camera": 1 if on else 0})
	_screen.queue_canvas_redraw()
	_update_state_label()


func _on_dead_changed(value: float) -> void:
	_screen.set_hardware({"deadPixels": int(round(value))})
	_screen.queue_canvas_redraw()
	_update_state_label()


func _update_daylight_label(value: float) -> void:
	_daylight_label.text = "daylight = %.2f  (0 = dark room)" % value


func _update_state_label() -> void:
	var res: Vector2i = _screen.resolution
	var hw: Dictionary = _screen.get_hardware()
	_state_label.text = "grid %d×%d · glass %.1f · daylight %.2f · cam %s · %s" % [
		res.x, res.y, float(hw["glass"]), float(hw["daylight"]),
		"on" if float(hw["camera"]) > 0.5 else "off", "playing" if _playing else "paused"
	]
