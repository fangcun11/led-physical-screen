class_name LedScreen
extends Control
## Physical LED matrix renderer for Godot.
## Pipeline: surface texture -> bloom SubViewport -> panel SubViewport (LED cells) -> glass shader -> screen.

signal resolution_changed(width: int, height: int)
signal hardware_changed

const Hardware = preload("res://addons/led_physical_screen/led_hardware.gd")
const PanelShaderResource = preload("res://addons/led_physical_screen/shaders/led_panel.gdshader")
const GlassShaderResource = preload("res://addons/led_physical_screen/shaders/led_glass.gdshader")
const BloomShaderResource = preload("res://addons/led_physical_screen/shaders/led_bloom.gdshader")

const HDR_SCALE := 4.0
const MIN_EXPOSURE := 0.05
const MAX_EXPOSURE := 1.2

var _resolution: Vector2i = Hardware.DEFAULT_RESOLUTION
var _hardware: Dictionary = Hardware.defaults()
var _exposure: float = 0.45
var _surface_texture: Texture2D = null

var _white_texture: ImageTexture
var _display: TextureRect
var _bloom_viewport: SubViewport
var _bloom_rect: TextureRect
var _panel_viewport: SubViewport
var _panel_rect: TextureRect
var _panel_material: ShaderMaterial
var _glass_material: ShaderMaterial
var _bloom_material: ShaderMaterial
var _panel_resize_pending := false
var _ready_done := false


var resolution: Vector2i:
	get:
		return _resolution
	set(value):
		set_resolution(value.x, value.y)

var exposure: float:
	get:
		return _exposure
	set(value):
		set_exposure(value)


func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	clip_contents = true
	_white_texture = _make_white_texture()

	_panel_material = ShaderMaterial.new()
	_panel_material.shader = PanelShaderResource
	_glass_material = ShaderMaterial.new()
	_glass_material.shader = GlassShaderResource
	_bloom_material = ShaderMaterial.new()
	_bloom_material.shader = BloomShaderResource

	_display = TextureRect.new()
	_display.name = "Display"
	_display.texture = _white_texture
	_display.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_display.stretch_mode = TextureRect.STRETCH_SCALE
	_display.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_display.material = _glass_material
	add_child(_display)

	_bloom_viewport = SubViewport.new()
	_bloom_viewport.name = "BloomViewport"
	_bloom_viewport.disable_3d = true
	_bloom_viewport.transparent_bg = false
	_bloom_viewport.gui_disable_input = true
	_bloom_viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	_bloom_viewport.size = _bloom_size()
	add_child(_bloom_viewport)

	_bloom_rect = TextureRect.new()
	_bloom_rect.name = "BloomRect"
	_bloom_rect.texture = _white_texture
	_bloom_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_bloom_rect.stretch_mode = TextureRect.STRETCH_SCALE
	_bloom_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_bloom_rect.material = _bloom_material
	_bloom_rect.size = Vector2(_bloom_viewport.size)
	_bloom_viewport.add_child(_bloom_rect)

	_panel_viewport = SubViewport.new()
	_panel_viewport.name = "PanelViewport"
	_panel_viewport.disable_3d = true
	_panel_viewport.transparent_bg = false
	_panel_viewport.gui_disable_input = true
	_panel_viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	_panel_viewport.size = Vector2i(128, 256)
	add_child(_panel_viewport)

	_panel_rect = TextureRect.new()
	_panel_rect.name = "PanelRect"
	_panel_rect.texture = _white_texture
	_panel_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_panel_rect.stretch_mode = TextureRect.STRETCH_SCALE
	_panel_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_panel_rect.material = _panel_material
	_panel_rect.size = Vector2(128, 256)
	_panel_viewport.add_child(_panel_rect)

	_apply_grid()
	_apply_hardware()
	_update_cell_px()


func _ready() -> void:
	_ready_done = true
	_display.position = Vector2.ZERO
	_display.size = size
	_assign_viewport_textures()
	_update_panel_size()
	_update_cell_px()
	if size.x > 1.0 and size.y > 1.0:
		_schedule_panel_resize()


func _make_white_texture() -> ImageTexture:
	var img := Image.create(1, 1, false, Image.FORMAT_RGBA8)
	img.fill(Color.WHITE)
	return ImageTexture.create_from_image(img)


func _bloom_size() -> Vector2i:
	return Vector2i(max(1, int(_resolution.x / 2)), max(1, int(_resolution.y / 2)))


func _assign_viewport_textures() -> void:
	_panel_material.set_shader_parameter("u_bloom", _bloom_viewport.get_texture())
	_glass_material.set_shader_parameter("u_panel", _panel_viewport.get_texture())
	_glass_material.set_shader_parameter("u_bloom", _bloom_viewport.get_texture())
	if _surface_texture != null:
		_panel_material.set_shader_parameter("u_scene", _surface_texture)
		_bloom_material.set_shader_parameter("u_source", _surface_texture)


## Feed any Texture2D (ViewportTexture, ImageTexture, video frame...) into the LED screen.
func set_surface_texture(texture: Texture2D) -> void:
	_surface_texture = texture
	if texture != null:
		_panel_material.set_shader_parameter("u_scene", texture)
		_bloom_material.set_shader_parameter("u_source", texture)


func get_surface_texture() -> Texture2D:
	return _surface_texture


func set_resolution(width: int, height: int) -> bool:
	var error := Hardware.validate_resolution(width, height)
	if error != "":
		push_error("LedScreen: " + error)
		return false
	var next := Vector2i(width, height)
	if next == _resolution:
		return true
	_resolution = next
	_apply_grid()
	_apply_hardware()
	_update_cell_px()
	resolution_changed.emit(width, height)
	return true


func set_exposure(value: float) -> void:
	_exposure = clampf(value, MIN_EXPOSURE, MAX_EXPOSURE)
	_glass_material.set_shader_parameter("u_exposure", _exposure)


func get_exposure() -> float:
	return _exposure


## Apply a partial hardware patch; keys/defaults match src/hardware.js.
func set_hardware(patch: Dictionary) -> void:
	Hardware.apply_patch(_hardware, patch)
	_apply_hardware()
	hardware_changed.emit()


func get_hardware() -> Dictionary:
	return _hardware.duplicate(true)


func reset_hardware() -> void:
	_hardware = Hardware.defaults()
	_apply_hardware()
	hardware_changed.emit()


func _apply_grid() -> void:
	var grid_vec := Vector2(float(_resolution.x), float(_resolution.y))
	_panel_material.set_shader_parameter("u_grid", grid_vec)
	_glass_material.set_shader_parameter("u_grid", grid_vec)
	_bloom_material.set_shader_parameter("u_source_texel", Vector2(1.0 / float(_resolution.x), 1.0 / float(_resolution.y)))
	_panel_material.set_shader_parameter("u_hdr_scale", HDR_SCALE)
	_glass_material.set_shader_parameter("u_hdr_scale", HDR_SCALE)
	_bloom_viewport.size = _bloom_size()
	_bloom_rect.size = Vector2(_bloom_viewport.size)


func _apply_hardware() -> void:
	var hw := _hardware
	var w: float = float(_resolution.x)
	var h: float = float(_resolution.y)
	var mods_x: int = int(_resolution.x / Hardware.MODULE_SIZE)
	var mods_y: int = int(_resolution.y / Hardware.MODULE_SIZE)
	var mods: float = float(max(1, mods_x * mods_y))
	var subpixels: float = 3.0 * w * h

	_panel_material.set_shader_parameter("u_hdr_scale", HDR_SCALE)
	_panel_material.set_shader_parameter("u_bloom_strength", float(hw["bloom"]))
	_panel_material.set_shader_parameter("u_seam", float(hw["seam"]))
	_panel_material.set_shader_parameter("u_tolerance", float(hw["tolerance"]))
	_panel_material.set_shader_parameter("u_view_angle", float(hw["viewAngle"]))
	_panel_material.set_shader_parameter("u_ghosting", float(hw["ghosting"]))
	_panel_material.set_shader_parameter("u_mura", float(hw["mura"]))
	_panel_material.set_shader_parameter("u_assembly", float(hw["assembly"]))
	_panel_material.set_shader_parameter("u_driver", float(hw["driverIC"]))
	_panel_material.set_shader_parameter("u_pwm_bits", float(hw["pwmBits"]))
	_panel_material.set_shader_parameter("u_pwm_mode", float(hw["pwmMode"]))
	_panel_material.set_shader_parameter("u_dim_mode", float(hw["dimMode"]))
	_panel_material.set_shader_parameter("u_brightness", float(hw["brightness"]))
	_panel_material.set_shader_parameter("u_low_drive", float(hw["lowDrive"]))
	_panel_material.set_shader_parameter("u_aging_hours", float(hw["agingHours"]))
	var glass_k: float = clampf(float(hw["glass"]), 0.0, 2.0)
	var glass_thick: float = clampf(float(hw["glassThickness"]), 0.0, 3.0)
	_panel_material.set_shader_parameter("u_parallax", 0.45 * glass_k * glass_thick)
	_panel_material.set_shader_parameter("u_def_a", Vector4(
		float(hw["deadPixels"]) / subpixels,
		float(hw["weakPixels"]) / subpixels,
		float(hw["stuckPixels"]) / subpixels,
		float(hw["blinkPixels"]) / subpixels
	))
	_panel_material.set_shader_parameter("u_def_b", Vector4(
		float(hw["deadRows"]) / h,
		float(hw["deadCols"]) / w,
		float(hw["moduleFail"]) / mods,
		float(hw["deadClusters"]) / mods
	))

	_glass_material.set_shader_parameter("u_exposure", _exposure)
	_glass_material.set_shader_parameter("u_glass", float(hw["glass"]))
	_glass_material.set_shader_parameter("u_glass_thickness", float(hw["glassThickness"]))
	_glass_material.set_shader_parameter("u_glass_rough", float(hw["glassRough"]))
	_glass_material.set_shader_parameter("u_glass_reflect", float(hw["glassReflect"]))
	_glass_material.set_shader_parameter("u_glass_dirt", float(hw["glassDirt"]))
	_glass_material.set_shader_parameter("u_daylight", float(hw["daylight"]))
	_glass_material.set_shader_parameter("u_daylight_temp", float(hw["daylightTemp"]))
	_glass_material.set_shader_parameter("u_daylight_angle", float(hw["daylightAngle"]))
	_glass_material.set_shader_parameter("u_camera", float(hw["camera"]))
	_glass_material.set_shader_parameter("u_camera_strength", float(hw["cameraStrength"]))


func _update_cell_px() -> void:
	var cpx: float = max(1.0, max(size.x, 1.0) / float(_resolution.x))
	_panel_material.set_shader_parameter("u_cell_px", cpx)
	_glass_material.set_shader_parameter("u_cell_px", cpx)


func _schedule_panel_resize() -> void:
	if _panel_resize_pending:
		return
	_panel_resize_pending = true
	call_deferred("_update_panel_size")


func _update_panel_size() -> void:
	_panel_resize_pending = false
	if not is_inside_tree():
		return
	var target := Vector2i(max(1, int(round(size.x))), max(1, int(round(size.y))))
	target.x = min(target.x, 2048)
	target.y = min(target.y, 2048)
	if _panel_viewport.size != target:
		_panel_viewport.size = target
		_panel_rect.size = Vector2(target)
	_update_cell_px()


func _notification(what: int) -> void:
	if what == NOTIFICATION_RESIZED:
		if _display != null:
			_display.position = Vector2.ZERO
			_display.size = size
		if _ready_done:
			_update_cell_px()
			_schedule_panel_resize()
