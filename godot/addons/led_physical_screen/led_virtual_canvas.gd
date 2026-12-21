class_name LedVirtualCanvas
extends Control
## Virtual LED canvas for Godot: a SubViewport (logical resolution drawing surface) +
## an embedded LedScreen that renders it through the physical LED + glass pipeline.
## Draw with `draw_callback = func(canvas): ...` or add nodes to `get_canvas_root()`.

signal tap(pos: Vector2)
signal double_tap(pos: Vector2)
signal long_press(pos: Vector2)
signal resolution_changed(width: int, height: int)

const ScreenScript = preload("res://addons/led_physical_screen/led_screen.gd")
const Hardware = preload("res://addons/led_physical_screen/led_hardware.gd")

const LONG_PRESS_MS := 520
const DOUBLE_TAP_MS := 340
const TAP_MOVE_MAX := 14.0

class DrawSurface extends Control:
	var draw_cb: Callable
	func _draw() -> void:
		if draw_cb.is_valid():
			draw_cb.call(self)

var _resolution: Vector2i = Hardware.DEFAULT_RESOLUTION
var _scene_viewport: SubViewport
var _bg: ColorRect
var _canvas_root: Node2D
var _surface: DrawSurface
var _screen: Control
var _screen_rect := Rect2()

var _draw_callback := Callable()
var _auto_redraw := true
var _background := Color("#08152f")

var _press_active := false
var _press_start_ms := 0
var _press_local_pos := Vector2.ZERO
var _moved := false
var _long_fired := false
var _last_tap_ms := 0
var _last_tap_pos := Vector2.ZERO

var draw_callback: Callable:
	get:
		return _draw_callback
	set(value):
		_draw_callback = value
		if _surface != null:
			_surface.draw_cb = value
			_surface.queue_redraw()

var auto_redraw: bool:
	get:
		return _auto_redraw
	set(value):
		_auto_redraw = value

var canvas_background: Color:
	get:
		return _background
	set(value):
		_background = value
		if _bg != null:
			_bg.color = value

var resolution: Vector2i:
	get:
		return _resolution
	set(value):
		set_resolution(value.x, value.y)


func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP
	clip_contents = true

	_scene_viewport = SubViewport.new()
	_scene_viewport.name = "VirtualCanvasViewport"
	_scene_viewport.size = _resolution
	_scene_viewport.disable_3d = true
	_scene_viewport.transparent_bg = false
	_scene_viewport.gui_disable_input = true
	_scene_viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	add_child(_scene_viewport)

	_bg = ColorRect.new()
	_bg.name = "Background"
	_bg.color = _background
	_bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_bg.position = Vector2.ZERO
	_bg.size = Vector2(_resolution)
	_scene_viewport.add_child(_bg)

	_canvas_root = Node2D.new()
	_canvas_root.name = "CanvasRoot"
	_scene_viewport.add_child(_canvas_root)

	_surface = DrawSurface.new()
	_surface.name = "DrawSurface"
	_surface.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_surface.position = Vector2.ZERO
	_surface.size = Vector2(_resolution)
	_surface.draw_cb = _draw_callback
	_scene_viewport.add_child(_surface)

	_screen = ScreenScript.new()
	_screen.name = "LedScreen"
	add_child(_screen)
	_screen.set_resolution(_resolution.x, _resolution.y)
	_screen.resized.connect(_on_screen_resized)
	resized.connect(_update_layout)


func _ready() -> void:
	_screen.set_surface_texture(_scene_viewport.get_texture())
	_update_layout()
	set_process(true)


func _process(_delta: float) -> void:
	if _auto_redraw and _draw_callback.is_valid():
		_surface.queue_redraw()
	if _press_active and not _long_fired and not _moved:
		if Time.get_ticks_msec() - _press_start_ms >= LONG_PRESS_MS:
			_long_fired = true
			long_press.emit(_to_logical(_press_local_pos))


func _on_screen_resized() -> void:
	pass


func _update_layout() -> void:
	if _screen == null:
		return
	var avail := size
	if avail.x <= 1.0 or avail.y <= 1.0:
		return
	var aspect: float = float(_resolution.x) / float(_resolution.y)
	var show_w: float = avail.x
	var show_h: float = show_w / aspect
	if show_h > avail.y:
		show_h = avail.y
		show_w = show_h * aspect
	_screen_rect = Rect2((avail.x - show_w) * 0.5, (avail.y - show_h) * 0.5, show_w, show_h)
	_screen.position = _screen_rect.position
	_screen.size = _screen_rect.size


## Logical-resolution SubViewport that serves as the virtual 2D canvas.
func get_virtual_viewport() -> SubViewport:
	return _scene_viewport


## Add custom Node2D/Control drawing nodes here (coordinates are logical LED pixels).
func get_canvas_root() -> Node2D:
	return _canvas_root


## Access the embedded LedScreen (hardware, exposure, resolution).
func get_led_screen() -> Control:
	return _screen


func set_draw_callback(callback: Callable) -> void:
	draw_callback = callback


func queue_canvas_redraw() -> void:
	if _surface != null:
		_surface.queue_redraw()


func set_resolution(width: int, height: int) -> bool:
	var error := Hardware.validate_resolution(width, height)
	if error != "":
		push_error("LedVirtualCanvas: " + error)
		return false
	var next := Vector2i(width, height)
	if next == _resolution:
		return true
	_resolution = next
	_scene_viewport.size = _resolution
	_bg.size = Vector2(_resolution)
	_surface.size = Vector2(_resolution)
	_screen.set_resolution(width, height)
	_update_layout()
	resolution_changed.emit(width, height)
	return true


func set_hardware(patch: Dictionary) -> void:
	_screen.set_hardware(patch)


func get_hardware() -> Dictionary:
	return _screen.get_hardware()


func reset_hardware() -> void:
	_screen.reset_hardware()


func set_exposure(value: float) -> void:
	_screen.set_exposure(value)


func set_quality(level: String) -> void:
	if _screen is LedScreen:
		(_screen as LedScreen).set_quality(level)


func get_quality() -> String:
	if _screen is LedScreen:
		return (_screen as LedScreen).get_quality()
	return "high"


func set_environment_map(texture: Texture2D, rotation_deg: float = 0.0, gain: float = 1.0) -> void:
	if _screen is LedScreen:
		(_screen as LedScreen).set_environment_map(texture, rotation_deg, gain)


func set_environment_map_transform(rotation_deg: float = 0.0, gain: float = 1.0) -> void:
	if _screen is LedScreen:
		(_screen as LedScreen).set_environment_map_transform(rotation_deg, gain)


func clear_environment_map() -> void:
	if _screen is LedScreen:
		(_screen as LedScreen).clear_environment_map()


func get_environment_map() -> Dictionary:
	if _screen is LedScreen:
		return (_screen as LedScreen).get_environment_map()
	return {}


func set_cover_mode(mode: String) -> void:
	if _screen is LedScreen:
		(_screen as LedScreen).set_cover_mode(mode)


func get_cover_mode() -> String:
	if _screen is LedScreen:
		return (_screen as LedScreen).get_cover_mode()
	return "2d"


func set_view_orbit(yaw_deg: float, pitch_deg: float) -> void:
	if _screen is LedScreen:
		(_screen as LedScreen).set_view_orbit(yaw_deg, pitch_deg)


func get_view_orbit() -> Dictionary:
	if _screen is LedScreen:
		return (_screen as LedScreen).get_view_orbit()
	return {"yaw": 0.0, "pitch": 0.0}


func reset_view() -> void:
	if _screen is LedScreen:
		(_screen as LedScreen).reset_view()


func orbit_drag(delta: Vector2) -> void:
	if _screen is LedScreen:
		(_screen as LedScreen).orbit_drag(delta)


func get_exposure() -> float:
	return _screen.get_exposure()


func _to_logical(pos: Vector2) -> Vector2:
	if _screen_rect.size.x <= 0.0 or _screen_rect.size.y <= 0.0:
		return Vector2.ZERO
	var local := pos - _screen_rect.position
	var u: float = clampf(local.x / _screen_rect.size.x, 0.0, 1.0)
	var v: float = clampf(local.y / _screen_rect.size.y, 0.0, 1.0)
	return Vector2(u * float(_resolution.x), v * float(_resolution.y))


func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			_press_active = true
			_press_start_ms = Time.get_ticks_msec()
			_press_local_pos = event.position
			_moved = false
			_long_fired = false
			accept_event()
		elif _press_active:
			_press_active = false
			if not _long_fired and not _moved:
				_handle_tap(event.position)
			accept_event()
	elif event is InputEventMouseMotion and _press_active:
		if event.position.distance_to(_press_local_pos) > TAP_MOVE_MAX:
			_moved = true
			if _screen is LedScreen:
				(_screen as LedScreen).orbit_drag(event.relative)
	elif event is InputEventScreenTouch and event.index == 0:
		if event.pressed:
			_press_active = true
			_press_start_ms = Time.get_ticks_msec()
			_press_local_pos = event.position
			_moved = false
			_long_fired = false
			accept_event()
		elif _press_active:
			_press_active = false
			if not _long_fired and not _moved:
				_handle_tap(event.position)
			accept_event()
	elif event is InputEventScreenDrag and event.index == 0 and _press_active:
		if event.position.distance_to(_press_local_pos) > TAP_MOVE_MAX:
			_moved = true
			if _screen is LedScreen:
				(_screen as LedScreen).orbit_drag(event.relative)


func _handle_tap(pos: Vector2) -> void:
	var logical := _to_logical(pos)
	var now := Time.get_ticks_msec()
	if now - _last_tap_ms <= DOUBLE_TAP_MS and logical.distance_to(_last_tap_pos) <= 18.0:
		_last_tap_ms = 0
		double_tap.emit(logical)
	else:
		_last_tap_ms = now
		_last_tap_pos = logical
		tap.emit(logical)
