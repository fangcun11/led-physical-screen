class_name LedScreen
extends Control
## Physical LED matrix renderer for Godot 4.8 — full port of the WebGL2 pipeline:
## scan reveal -> EMIT (dynamic thermal / power / burn-in / response trailing / PWM-BCM) ->
## 4-level HDR bloom -> PRESENT (LED dies / package / assembly / Mura / crosstalk) ->
## GLASS (cover glass + daylight) -> optional CAM (camera ISP). All parameters mirror src/hardware.js.

signal resolution_changed(width: int, height: int)
signal hardware_changed

const Hardware = preload("res://addons/led_physical_screen/led_hardware.gd")
const ScanShader = preload("res://addons/led_physical_screen/shaders/led_scan.gdshader")
const EmitShader = preload("res://addons/led_physical_screen/shaders/led_emit.gdshader")
const BurnShader = preload("res://addons/led_physical_screen/shaders/led_burn.gdshader")
const StatsShader = preload("res://addons/led_physical_screen/shaders/led_stats.gdshader")
const PreShader = preload("res://addons/led_physical_screen/shaders/led_pre.gdshader")
const DownShader = preload("res://addons/led_physical_screen/shaders/led_down.gdshader")
const BlurShader = preload("res://addons/led_physical_screen/shaders/led_bloom.gdshader")
const PanelShader = preload("res://addons/led_physical_screen/shaders/led_panel.gdshader")
const GlassShader = preload("res://addons/led_physical_screen/shaders/led_glass.gdshader")
const CameraShader = preload("res://addons/led_physical_screen/shaders/led_camera.gdshader")
const GlassPBR3D = preload("res://addons/led_physical_screen/led_glass_pbr3d.gd")

const HDR_SCALE := 4.0
const MIN_EXPOSURE := 0.05
const MAX_EXPOSURE := 1.2
const BLOOM_LEVELS := 4
const MAX_PANEL_SIZE := 2048
const QUALITY_CAPS := {"low": 1024, "medium": 1536, "high": 2048}
const QUALITY_INDEX := {"low": 0.0, "medium": 1.0, "high": 2.0}
const COVER_MODES := ["pbr3d", "2d"]
const AMBIENT := 0.55
const BURN_AMT := 0.62

var _resolution: Vector2i = Hardware.DEFAULT_RESOLUTION
var _hardware: Dictionary = Hardware.defaults()
var _exposure: float = 0.45
var _quality: String = "high"
var _surface_texture: Texture2D = null

var _white_texture: ImageTexture
var _black_texture: ImageTexture
var _display: TextureRect
var _camera_material: ShaderMaterial

# scan reveal ping-pong
var _scan_views: Array = []
var _scan_rects: Array = []
var _scan_mats: Array = []
var _scan_prev_idx := -1
var _scan_active := false
var _scan_first_frame := true
var _scan_start_time := 0.0
var _scan_change_phase := 0.0
var _current_scene_texture: Texture2D

# burn-in ping-pong
var _burn_views: Array = []
var _burn_rects: Array = []
var _burn_mats: Array = []
var _burn_prev_idx := -1
var _burn_current_texture: Texture2D
var _burn_accum := 0.0
var _burn_clear_pending := false

# scene load statistics
var _stats_viewport: SubViewport
var _stats_rect: TextureRect
var _stats_material: ShaderMaterial

# emit ping-pong
var _emit_views: Array = []
var _emit_rects: Array = []
var _emit_mats: Array = []
var _emit_prev_idx := -1
var _emit_frames := 0
var _last_emit_sim_time := -1.0
var _current_emit_texture: Texture2D

# bloom chain: pre -> (down ->) H -> V for 4 levels
var _pre_viewport: SubViewport
var _pre_rect: TextureRect
var _pre_material: ShaderMaterial
var _bloom_down_views: Array = []
var _bloom_down_rects: Array = []
var _bloom_down_mats: Array = []
var _bloom_h_views: Array = []
var _bloom_h_rects: Array = []
var _bloom_h_mats: Array = []
var _bloom_v_views: Array = []
var _bloom_v_rects: Array = []
var _bloom_v_mats: Array = []
var _bloom_sizes: Array = []

# present / glass
var _panel_viewport: SubViewport
var _panel_rect: TextureRect
var _panel_material: ShaderMaterial
var _glass_viewport: SubViewport
var _glass_rect: TextureRect
var _glass_material: ShaderMaterial
var _cover3d: Node
var _cover_mode := "2d"

# cover-glass equirectangular environment map (optional; analytic room is the fallback)
var _env_map: Texture2D = null
var _env_map_owned: Texture2D = null
var _env_enabled := false
var _env_rotation_deg := 0.0
var _env_rot := 0.0
var _env_gain := 1.0
var _env_max_lod := 8.0
var _env_width := 0
var _env_height := 0

# module state
var _mods_x := 4
var _mods_y := 8
var _mods := 32
var _mod_state_texture: ImageTexture
var _mod_load: PackedFloat32Array = PackedFloat32Array()
var _mod_heat: PackedFloat32Array = PackedFloat32Array()
var _mod_sag: PackedFloat32Array = PackedFloat32Array()
var _mod_age: PackedFloat32Array = PackedFloat32Array()
var _mod_tmp: PackedFloat32Array = PackedFloat32Array()

# dynamic simulation state
var _sim_time := 2.0
var _load_target := 0.0
var _last_load := 0.0
var _heat_now := 0.0
var _rail_now := 0.0
var _avg_r := 0.0
var _avg_g := 0.0
var _avg_b := 0.0
var _cam_ae := 1.0
var _cam_awb: Array = [1.0, 1.0, 1.0]

var _panel_size := Vector2i(128, 256)
var _panel_resize_pending := false
var _ready_done := false
var _last_delta := 0.016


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
	_white_texture = _make_solid_texture(Color.WHITE)
	_black_texture = _make_solid_texture(Color.BLACK)

	_compute_mod_dims()
	_reset_dynamic_arrays()
	_build_pipeline()
	_apply_grid()
	_apply_hardware()


func _make_solid_texture(color: Color) -> ImageTexture:
	var img := Image.create(1, 1, false, Image.FORMAT_RGBA8)
	img.fill(color)
	return ImageTexture.create_from_image(img)


func _make_material(shader_res: Shader) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = shader_res
	return mat


func _add_pass_viewport(node_name: String, vp_size: Vector2i, mat: ShaderMaterial, update_mode: int = SubViewport.UPDATE_ALWAYS, hdr: bool = false) -> Array:
	var vp := SubViewport.new()
	vp.name = node_name
	vp.size = vp_size
	vp.disable_3d = true
	vp.use_hdr_2d = hdr
	vp.transparent_bg = false
	vp.gui_disable_input = true
	vp.render_target_clear_mode = SubViewport.CLEAR_MODE_ALWAYS
	vp.render_target_update_mode = update_mode
	add_child(vp)

	var rect := TextureRect.new()
	rect.name = "Pass"
	rect.texture = _white_texture
	rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	rect.stretch_mode = TextureRect.STRETCH_SCALE
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	rect.position = Vector2.ZERO
	rect.size = Vector2(vp_size)
	rect.material = mat
	vp.add_child(rect)
	return [vp, rect, mat]


func _set_pass_size(entry: Array, vp_size: Vector2i) -> void:
	var vp: SubViewport = entry[0]
	var rect: TextureRect = entry[1]
	vp.size = vp_size
	rect.size = Vector2(vp_size)


func _build_pipeline() -> void:
	# 1) Scan reveal pass (ping-pong, created first so downstream samples newest frame).
	for i in range(2):
		var mat := _make_material(ScanShader)
		var entry := _add_pass_viewport("Scan%d" % i, _resolution, mat, SubViewport.UPDATE_DISABLED)
		_scan_views.append(entry[0])
		_scan_rects.append(entry[1])
		_scan_mats.append(mat)

	# 2) Burn-in accumulation pass (ping-pong).
	for i in range(2):
		var mat := _make_material(BurnShader)
		var entry := _add_pass_viewport("Burn%d" % i, _resolution, mat, SubViewport.UPDATE_DISABLED, true)
		_burn_views.append(entry[0])
		_burn_rects.append(entry[1])
		_burn_mats.append(mat)

	# 3) Scene load statistics (one texel per 32x32 module).
	_stats_material = _make_material(StatsShader)
	var stats_entry := _add_pass_viewport("SceneStats", Vector2i(_mods_x, _mods_y), _stats_material)
	_stats_viewport = stats_entry[0]
	_stats_rect = stats_entry[1]

	# 4) EMIT pass (logical resolution, ping-pong for response trailing).
	for i in range(2):
		var mat := _make_material(EmitShader)
		var entry := _add_pass_viewport("Emit%d" % i, _resolution, mat, SubViewport.UPDATE_DISABLED, true)
		_emit_views.append(entry[0])
		_emit_rects.append(entry[1])
		_emit_mats.append(mat)

	# 5) Bloom: prefilter + 4 levels of downsample / separable blur.
	_pre_material = _make_material(PreShader)
	var pre_entry := _add_pass_viewport("BloomPre", _bloom_size_for_level(0), _pre_material, SubViewport.UPDATE_ALWAYS, true)
	_pre_viewport = pre_entry[0]
	_pre_rect = pre_entry[1]

	for i in range(BLOOM_LEVELS):
		var lv_size := _bloom_size_for_level(i)
		_bloom_sizes.append(lv_size)
		if i > 0:
			var dmat := _make_material(DownShader)
			var dentry := _add_pass_viewport("BloomDown%d" % i, lv_size, dmat, SubViewport.UPDATE_ALWAYS, true)
			_bloom_down_views.append(dentry[0])
			_bloom_down_rects.append(dentry[1])
			_bloom_down_mats.append(dmat)
		else:
			_bloom_down_views.append(null)
			_bloom_down_rects.append(null)
			_bloom_down_mats.append(null)

		var hmat := _make_material(BlurShader)
		var hentry := _add_pass_viewport("BloomH%d" % i, lv_size, hmat, SubViewport.UPDATE_ALWAYS, true)
		_bloom_h_views.append(hentry[0])
		_bloom_h_rects.append(hentry[1])
		_bloom_h_mats.append(hmat)

		var vmat := _make_material(BlurShader)
		var ventry := _add_pass_viewport("BloomV%d" % i, lv_size, vmat, SubViewport.UPDATE_ALWAYS, true)
		_bloom_v_views.append(ventry[0])
		_bloom_v_rects.append(ventry[1])
		_bloom_v_mats.append(vmat)

	# 6) PRESENT pass at output backing resolution.
	_panel_material = _make_material(PanelShader)
	var panel_entry := _add_pass_viewport("PanelViewport", Vector2i(128, 256), _panel_material, SubViewport.UPDATE_ALWAYS, true)
	_panel_viewport = panel_entry[0]
	_panel_rect = panel_entry[1]

	# 7) GLASS pass at output backing resolution.
	_glass_material = _make_material(GlassShader)
	var glass_entry := _add_pass_viewport("GlassViewport", Vector2i(128, 256), _glass_material)
	_glass_viewport = glass_entry[0]
	_glass_rect = glass_entry[1]

	# 7b) Optional real 3D cover-glass PBR pass (GGX + Fresnel + ray refraction).
	_cover3d = GlassPBR3D.new()
	_cover3d.name = "CoverGlass3D"
	add_child(_cover3d)

	# 8) Optional CAM pass on the final display control.
	_camera_material = _make_material(CameraShader)
	_display = TextureRect.new()
	_display.name = "Display"
	_display.texture = _glass_viewport.get_texture()
	_display.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_display.stretch_mode = TextureRect.STRETCH_SCALE
	_display.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_display.position = Vector2.ZERO
	_display.size = size
	add_child(_display)

	_ensure_mod_state_texture()
	_current_scene_texture = _black_texture
	_burn_current_texture = _black_texture
	_current_emit_texture = _black_texture
	_link_static_textures()


func _link_static_textures() -> void:
	# Bloom links are mostly static; emit source and scan/burn ping-pong textures are relinked per frame.
	_pre_material.set_shader_parameter("u_src", _current_emit_texture)
	_pre_material.set_shader_parameter("u_thr", 2.0 / HDR_SCALE)
	_pre_material.set_shader_parameter("u_knee", 1.0 / HDR_SCALE)

	for i in range(BLOOM_LEVELS):
		var hmat: ShaderMaterial = _bloom_h_mats[i]
		var vmat: ShaderMaterial = _bloom_v_mats[i]
		if i == 0:
			hmat.set_shader_parameter("u_src", _pre_viewport.get_texture())
		else:
			var dmat: ShaderMaterial = _bloom_down_mats[i]
			dmat.set_shader_parameter("u_src", _bloom_v_views[i - 1].get_texture())
			hmat.set_shader_parameter("u_src", _bloom_down_views[i].get_texture())
		hmat.set_shader_parameter("u_dir", Vector2(1.0, 0.0))
		vmat.set_shader_parameter("u_src", _bloom_h_views[i].get_texture())
		vmat.set_shader_parameter("u_dir", Vector2(0.0, 1.0))

	_panel_material.set_shader_parameter("u_b1", _bloom_v_views[0].get_texture())
	_panel_material.set_shader_parameter("u_b2", _bloom_v_views[1].get_texture())
	_panel_material.set_shader_parameter("u_b3", _bloom_v_views[2].get_texture())
	_panel_material.set_shader_parameter("u_b4", _bloom_v_views[3].get_texture())
	_glass_material.set_shader_parameter("u_panel", _panel_viewport.get_texture())
	_glass_material.set_shader_parameter("u_b3", _bloom_v_views[2].get_texture())
	_glass_material.set_shader_parameter("u_b4", _bloom_v_views[3].get_texture())
	_camera_material.set_shader_parameter("u_view", _glass_viewport.get_texture())
	_cover3d.set_panel_texture(_panel_viewport.get_texture())
	_cover3d.set_bloom_textures(_bloom_v_views[2].get_texture(), _bloom_v_views[3].get_texture())
	_push_env_params()
	_push_quality_params()
	# Honour a cover mode selected before the pipeline was built, and skip the legacy 2D glass pass in 3D mode.
	_cover3d.set_active(_cover_mode == "pbr3d")
	_glass_viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED if _cover_mode == "pbr3d" else SubViewport.UPDATE_ALWAYS
	_apply_cover_mode()


## Set an equirectangular cover-glass reflection environment.
## Pass null to clear and fall back to the built-in analytic room / daylight environment.
## rotation_deg rotates the panorama around the vertical axis; gain scales radiance (0..16).
## Textures without mipmaps get a mipmapped CPU copy so roughness can blur reflections.
func set_environment_map(texture: Texture2D, rotation_deg: float = 0.0, gain: float = 1.0) -> void:
	_env_rotation_deg = fposmod(rotation_deg, 360.0)
	_env_rot = deg_to_rad(_env_rotation_deg)
	_env_gain = clampf(gain, 0.0, 16.0)
	_env_map = null
	_env_map_owned = null
	_env_enabled = false
	_env_width = 0
	_env_height = 0
	_env_max_lod = 8.0
	if texture != null:
		var out_tex: Texture2D = texture
		var img: Image = texture.get_image()
		if img != null and img.get_width() > 0 and img.get_height() > 0:
			if not img.has_mipmaps():
				var copy: Image = img.duplicate()
				copy.generate_mipmaps()
				_env_map_owned = ImageTexture.create_from_image(copy)
				out_tex = _env_map_owned
			_env_width = out_tex.get_width()
			_env_height = out_tex.get_height()
			_env_max_lod = maxf(1.0, log(float(maxi(_env_width, _env_height))) / log(2.0))
		else:
			_env_width = texture.get_width()
			_env_height = texture.get_height()
			_env_max_lod = maxf(1.0, log(float(maxi(_env_width, _env_height))) / log(2.0))
		_env_map = out_tex
		_env_enabled = true
	_push_env_params()


## Update rotation and/or gain without re-converting the current texture.
func set_environment_map_transform(rotation_deg: float = 0.0, gain: float = 1.0) -> void:
	_env_rotation_deg = fposmod(rotation_deg, 360.0)
	_env_rot = deg_to_rad(_env_rotation_deg)
	_env_gain = clampf(gain, 0.0, 16.0)
	_push_env_params()


## Remove the environment map and restore the analytic reflections.
func clear_environment_map() -> void:
	_env_map = null
	_env_map_owned = null
	_env_enabled = false
	_env_width = 0
	_env_height = 0
	_env_max_lod = 8.0
	_push_env_params()


## Current environment map state, mirroring the Web getEnvironmentMap() shape.
func get_environment_map() -> Dictionary:
	return {
		"enabled": _env_enabled,
		"rotation": _env_rotation_deg,
		"gain": _env_gain,
		"width": _env_width,
		"height": _env_height,
		"max_lod": _env_max_lod,
	}


## Select performance tier: "low" | "medium" | "high" (default "high").
## low: output pass cap 1024 px and 1 reflection tap/pixel; medium: cap 1536 and 3 taps; high: cap 2048 and 3 taps.
func set_quality(level: String) -> void:
	var lv := level.strip_edges().to_lower()
	if not QUALITY_CAPS.has(lv):
		return
	if lv == _quality:
		return
	_quality = lv
	_push_quality_params()
	_update_panel_size()


func get_quality() -> String:
	return _quality


func _push_quality_params() -> void:
	if _glass_material == null:
		return
	_glass_material.set_shader_parameter("u_quality", float(QUALITY_INDEX.get(_quality, 2.0)))
	if _cover3d != null:
		_cover3d.set_quality(_quality)


func _push_env_params() -> void:
	if _glass_material == null:
		return
	if _env_enabled and _env_map != null:
		_glass_material.set_shader_parameter("u_env_map", _env_map)
		_glass_material.set_shader_parameter("u_env_enabled", 1.0)
		_glass_material.set_shader_parameter("u_env_rot", _env_rot)
		_glass_material.set_shader_parameter("u_env_gain", _env_gain)
		_glass_material.set_shader_parameter("u_env_max_lod", _env_max_lod)
	else:
		_glass_material.set_shader_parameter("u_env_map", _white_texture)
		_glass_material.set_shader_parameter("u_env_enabled", 0.0)
		_glass_material.set_shader_parameter("u_env_rot", 0.0)
		_glass_material.set_shader_parameter("u_env_gain", 1.0)
		_glass_material.set_shader_parameter("u_env_max_lod", 8.0)
	if _cover3d != null:
		_cover3d.set_environment_map(
			_env_map if (_env_enabled and _env_map != null) else null,
			_env_rotation_deg, _env_gain, _env_enabled and _env_map != null, _env_max_lod
		)


## Select the cover-glass renderer: "pbr3d" (real 3D mesh + GGX/Fresnel/refraction) or "2d" (legacy shader).
func set_cover_mode(mode: String) -> void:
	var m := mode.strip_edges().to_lower()
	if m == "pbr" or m == "3d":
		m = "pbr3d"
	if m != "pbr3d" and m != "2d":
		return
	_cover_mode = m
	if _cover3d != null:
		_cover3d.set_active(m == "pbr3d")
	if _glass_viewport != null:
		_glass_viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED if m == "pbr3d" else SubViewport.UPDATE_ALWAYS
	_apply_cover_mode()


func get_cover_mode() -> String:
	return _cover_mode


func _apply_cover_mode() -> void:
	if _display == null:
		return
	if _cover_mode == "pbr3d" and _cover3d != null:
		var tex: Texture2D = _cover3d.get_texture()
		_display.texture = tex
		_camera_material.set_shader_parameter("u_view", tex)
	else:
		var tex2: Texture2D = _glass_viewport.get_texture()
		_display.texture = tex2
		_camera_material.set_shader_parameter("u_view", tex2)


## Orbit the 3D cover glass around its vertical / horizontal axes (degrees).
func set_view_orbit(yaw_deg: float, pitch_deg: float) -> void:
	if _cover3d != null:
		_cover3d.set_orbit(yaw_deg, pitch_deg)


func get_view_orbit() -> Dictionary:
	if _cover3d != null:
		return _cover3d.get_orbit()
	return {"yaw": 0.0, "pitch": 0.0}


func reset_view() -> void:
	if _cover3d != null:
		_cover3d.reset_view()


## Drag-rotate the 3D cover glass from a relative pointer delta (in control pixels).
func orbit_drag(delta: Vector2) -> void:
	if _cover_mode != "pbr3d" or _cover3d == null:
		return
	var cur: Dictionary = _cover3d.get_orbit()
	var px_scale := 1.0
	if size.x > 1.0:
		px_scale = clampf(size.x / 336.0, 0.5, 2.5)
	_cover3d.set_orbit(float(cur["yaw"]) + delta.x * 0.22 * px_scale, float(cur["pitch"]) + delta.y * 0.18 * px_scale)


func _bloom_size_for_level(level: int) -> Vector2i:
	var w := int(_resolution.x / 2)
	var h := int(_resolution.y / 2)
	for i in range(level):
		w = int(w / 2)
		h = int(h / 2)
	return Vector2i(max(2, w), max(2, h))


func _compute_mod_dims() -> void:
	_mods_x = int(_resolution.x / Hardware.MODULE_SIZE)
	_mods_y = int(_resolution.y / Hardware.MODULE_SIZE)
	_mods = _mods_x * _mods_y


func _reset_dynamic_arrays() -> void:
	_mod_load = PackedFloat32Array()
	_mod_load.resize(_mods)
	_mod_heat = PackedFloat32Array()
	_mod_heat.resize(_mods)
	_mod_sag = PackedFloat32Array()
	_mod_sag.resize(_mods)
	_mod_age = PackedFloat32Array()
	_mod_age.resize(_mods)
	_mod_tmp = PackedFloat32Array()
	_mod_tmp.resize(_mods)


func _reset_dynamic_state() -> void:
	_sim_time = 2.0
	_load_target = 0.0
	_last_load = 0.0
	_heat_now = 0.0
	_rail_now = 0.0
	_avg_r = 0.0
	_avg_g = 0.0
	_avg_b = 0.0
	_cam_ae = 1.0
	_cam_awb = [1.0, 1.0, 1.0]
	_emit_frames = 0
	_last_emit_sim_time = -1.0
	_emit_prev_idx = -1
	_burn_accum = 0.0
	_burn_prev_idx = -1
	_burn_clear_pending = false
	_scan_prev_idx = -1
	_scan_active = false
	_scan_first_frame = true
	_scan_start_time = 0.0
	_scan_change_phase = 0.0
	_current_scene_texture = _black_texture
	_burn_current_texture = _black_texture
	_current_emit_texture = _black_texture
	_reset_dynamic_arrays()


func _ensure_mod_state_texture() -> void:
	var bytes := PackedByteArray()
	bytes.resize(_mods * 16)
	var img := Image.create_from_data(_mods, 1, false, Image.FORMAT_RGBAF, bytes)
	if _mod_state_texture == null or _mod_state_texture.get_width() != _mods:
		_mod_state_texture = ImageTexture.create_from_image(img)
	else:
		_mod_state_texture.update(img)


func _upload_mod_state() -> void:
	if _mod_state_texture == null:
		return
	var bytes := PackedByteArray()
	bytes.resize(_mods * 16)
	for i in range(_mods):
		var base := i * 16
		bytes.encode_float(base + 0, clampf(float(_mod_heat[i]), 0.0, 1.3))
		bytes.encode_float(base + 4, float(_mod_sag[i]))
		bytes.encode_float(base + 8, float(_mod_age[i]))
		bytes.encode_float(base + 12, 1.0)
	var img := Image.create_from_data(_mods, 1, false, Image.FORMAT_RGBAF, bytes)
	_mod_state_texture.update(img)


func _ready() -> void:
	_ready_done = true
	_display.position = Vector2.ZERO
	_display.size = size
	_update_panel_size()
	set_process(true)


func _make_white_texture() -> ImageTexture:
	return _white_texture


func get_surface_texture() -> Texture2D:
	return _surface_texture


## Feed any Texture2D (ViewportTexture, ImageTexture, video frame...) into the LED screen.
func set_surface_texture(texture: Texture2D) -> void:
	_surface_texture = texture
	_stats_material.set_shader_parameter("u_scene", _surface_texture if _surface_texture != null else _black_texture)
	for i in range(2):
		_scan_mats[i].set_shader_parameter("u_pending", _surface_texture if _surface_texture != null else _black_texture)
	if _surface_texture == null:
		_current_scene_texture = _black_texture


func set_resolution(width: int, height: int) -> bool:
	var error := Hardware.validate_resolution(width, height)
	if error != "":
		push_error("LedScreen: " + error)
		return false
	var next := Vector2i(width, height)
	if next == _resolution:
		return true
	_resolution = next
	_compute_mod_dims()
	_reset_dynamic_state()
	_apply_grid()
	_ensure_mod_state_texture()
	_apply_hardware()
	resolution_changed.emit(width, height)
	return true


func set_exposure(value: float) -> void:
	_exposure = clampf(value, MIN_EXPOSURE, MAX_EXPOSURE)
	if _glass_material != null:
		_glass_material.set_shader_parameter("u_exposure", _exposure)
	if _cover3d != null:
		_cover3d.set_exposure(_exposure)


func get_exposure() -> float:
	return _exposure


## Apply a partial hardware patch; keys/defaults match src/hardware.js.
func set_hardware(patch: Dictionary) -> void:
	var prev_cam := float(_hardware["camera"]) > 0.5
	var prev_scan := int(_hardware["scanHz"])
	Hardware.apply_patch(_hardware, patch)
	_clamp_hardware_to_resolution()
	if (float(_hardware["camera"]) > 0.5) != prev_cam:
		_cam_ae = 1.0
		_cam_awb = [1.0, 1.0, 1.0]
	if int(_hardware["scanHz"]) != prev_scan and int(_hardware["scanHz"]) <= 0:
		complete_scan_immediate()
	_apply_hardware()
	hardware_changed.emit()


func _clamp_hardware_to_resolution() -> void:
	var spec := Hardware.hardware_spec_for_resolution(_resolution.x, _resolution.y)
	for key in spec.keys():
		if _hardware.has(key):
			_hardware[key] = Hardware.clamp_value(_hardware[key], spec[key])


func get_hardware() -> Dictionary:
	return _hardware.duplicate(true)


func reset_hardware() -> void:
	_hardware = Hardware.defaults()
	_clamp_hardware_to_resolution()
	reset_thermal_state()
	clear_burn_in()
	_cam_ae = 1.0
	_cam_awb = [1.0, 1.0, 1.0]
	_apply_hardware()
	hardware_changed.emit()


func _camera_enabled() -> bool:
	return float(_hardware["camera"]) > 0.5 and float(_hardware["cameraStrength"]) > 0.01


func dim_duty() -> float:
	var d := clampf(float(_hardware["brightness"]), 0.05, 1.0)
	var mode := int(_hardware["dimMode"])
	if mode == 0:
		return 1.0
	if mode == 1:
		return d
	return pow(d, 0.65)


func _apply_grid() -> void:
	var grid_vec := Vector2(float(_resolution.x), float(_resolution.y))
	_compute_mod_dims()
	for i in range(2):
		_set_pass_size([_scan_views[i], _scan_rects[i]], _resolution)
		_scan_mats[i].set_shader_parameter("u_grid", grid_vec)
		_set_pass_size([_burn_views[i], _burn_rects[i]], _resolution)
		_burn_mats[i].set_shader_parameter("u_scene", _surface_texture if _surface_texture != null else _black_texture)
		_set_pass_size([_emit_views[i], _emit_rects[i]], _resolution)
		_emit_mats[i].set_shader_parameter("u_grid", grid_vec)
		_emit_mats[i].set_shader_parameter("u_mod_cols", float(_mods_x))
		_emit_mats[i].set_shader_parameter("u_mod_count", float(_mods))

	_set_pass_size([_stats_viewport, _stats_rect], Vector2i(_mods_x, _mods_y))
	_stats_material.set_shader_parameter("u_mods", Vector2(float(_mods_x), float(_mods_y)))

	# Bloom level sizes and source texel sizes.
	_pre_material.set_shader_parameter("u_src_texel", Vector2(1.0 / float(_resolution.x), 1.0 / float(_resolution.y)))
	_set_pass_size([_pre_viewport, _pre_rect], _bloom_size_for_level(0))
	var prev_size := _resolution
	for i in range(BLOOM_LEVELS):
		var lv_size := _bloom_size_for_level(i)
		_bloom_sizes[i] = lv_size
		if i > 0:
			_set_pass_size([_bloom_down_views[i], _bloom_down_rects[i]], lv_size)
			_bloom_down_mats[i].set_shader_parameter("u_src_texel", Vector2(1.0 / float(prev_size.x), 1.0 / float(prev_size.y)))
		_set_pass_size([_bloom_h_views[i], _bloom_h_rects[i]], lv_size)
		_set_pass_size([_bloom_v_views[i], _bloom_v_rects[i]], lv_size)
		var texel := Vector2(1.0 / float(lv_size.x), 1.0 / float(lv_size.y))
		_bloom_h_mats[i].set_shader_parameter("u_src_texel", texel)
		_bloom_v_mats[i].set_shader_parameter("u_src_texel", texel)
		prev_size = lv_size

	_panel_material.set_shader_parameter("u_grid", grid_vec)
	_panel_material.set_shader_parameter("u_hdr_scale", HDR_SCALE)
	_panel_material.set_shader_parameter("u_ambient", AMBIENT)
	_glass_material.set_shader_parameter("u_grid", grid_vec)
	_glass_material.set_shader_parameter("u_hdr_scale", HDR_SCALE)
	_glass_material.set_shader_parameter("u_exposure", _exposure)
	_camera_material.set_shader_parameter("u_phys", Vector2(_panel_size))
	if _cover3d != null:
		_cover3d.set_grid(grid_vec)
	_update_panel_size()


func _apply_hardware() -> void:
	var hw := _hardware
	var w := float(_resolution.x)
	var h := float(_resolution.y)
	var mods := float(max(1, _mods))
	var subpixels := 3.0 * w * h
	var levels := max(1.0, pow(2.0, float(hw["pwmBits"])) - 1.0)

	var def_a := Vector4(
		float(hw["deadPixels"]) / subpixels,
		float(hw["weakPixels"]) / subpixels,
		float(hw["stuckPixels"]) / subpixels,
		float(hw["blinkPixels"]) / subpixels
	)
	var def_b := Vector4(
		float(hw["deadRows"]) / h,
		float(hw["deadCols"]) / w,
		float(hw["moduleFail"]) / mods,
		float(hw["deadClusters"]) / mods
	)
	for i in range(2):
		var em: ShaderMaterial = _emit_mats[i]
		em.set_shader_parameter("u_hdr_scale", HDR_SCALE)
		em.set_shader_parameter("u_def_a", def_a)
		em.set_shader_parameter("u_def_b", def_b)
		em.set_shader_parameter("u_tol", Vector2(float(hw["tolerance"]), float(hw["lowDrive"])))
		em.set_shader_parameter("u_thermal", float(hw["thermal"]))
		em.set_shader_parameter("u_driver", float(hw["driverIC"]))
		em.set_shader_parameter("u_pwm_levels", levels)
		em.set_shader_parameter("u_pwm_mode", float(hw["pwmMode"]))
		em.set_shader_parameter("u_burn_amt", BURN_AMT)
		em.set_shader_parameter("u_dim", float(hw["brightness"]))
		em.set_shader_parameter("u_dim_mode", float(hw["dimMode"]))
		em.set_shader_parameter("u_age", float(hw["agingHours"]))
		em.set_shader_parameter("u_ir_drop", float(hw["irDrop"]))
		em.set_shader_parameter("u_ripple", float(hw["ripple"]))
		em.set_shader_parameter("u_resp_ms", float(hw["responseMs"]))

	var glass_k := clampf(float(hw["glass"]), 0.0, 2.0)
	var glass_thick := clampf(float(hw["glassThickness"]), 0.0, 3.0)
	_panel_material.set_shader_parameter("u_hdr_scale", HDR_SCALE)
	_panel_material.set_shader_parameter("u_bloom", float(hw["bloom"]))
	_panel_material.set_shader_parameter("u_ghosting", float(hw["ghosting"]))
	_panel_material.set_shader_parameter("u_seam", float(hw["seam"]))
	_panel_material.set_shader_parameter("u_view_angle", float(hw["viewAngle"]))
	_panel_material.set_shader_parameter("u_tolerance", float(hw["tolerance"]))
	_panel_material.set_shader_parameter("u_assembly", float(hw["assembly"]))
	_panel_material.set_shader_parameter("u_mura", float(hw["mura"]))
	_panel_material.set_shader_parameter("u_parallax", 0.45 * glass_k * glass_thick)

	_glass_material.set_shader_parameter("u_glass", float(hw["glass"]))
	_glass_material.set_shader_parameter("u_glass_thickness", float(hw["glassThickness"]))
	_glass_material.set_shader_parameter("u_glass_rough", float(hw["glassRough"]))
	_glass_material.set_shader_parameter("u_glass_reflect", float(hw["glassReflect"]))
	_glass_material.set_shader_parameter("u_glass_dirt", float(hw["glassDirt"]))
	_glass_material.set_shader_parameter("u_daylight", float(hw["daylight"]))
	_glass_material.set_shader_parameter("u_daylight_temp", float(hw["daylightTemp"]))
	_glass_material.set_shader_parameter("u_daylight_angle", float(hw["daylightAngle"]))
	_glass_material.set_shader_parameter("u_cam", float(hw["cameraStrength"]) if _camera_enabled() else 0.0)

	_camera_material.set_shader_parameter("u_cam", float(hw["cameraStrength"]))
	_camera_material.set_shader_parameter("u_pwm_freq", float(hw["pwmFreq"]))
	_camera_material.set_shader_parameter("u_duty", dim_duty())
	_camera_material.set_shader_parameter("u_isp", float(hw["isp"]))
	_camera_material.set_shader_parameter("u_ripple", float(hw["ripple"]))
	if _cover3d != null:
		_cover3d.set_hardware(hw)
	_display.material = _camera_material if _camera_enabled() else null


func _update_panel_size() -> void:
	_panel_resize_pending = false
	if _panel_viewport == null:
		return
	var target := Vector2i(max(1, int(round(size.x))), max(1, int(round(size.y))))
	var cap: int = int(QUALITY_CAPS.get(_quality, MAX_PANEL_SIZE))
	var max_dim: int = maxi(target.x, target.y)
	if max_dim > cap:
		var scale_k := float(cap) / float(max_dim)
		target = Vector2i(max(1, int(round(target.x * scale_k))), max(1, int(round(target.y * scale_k))))
	if target == _panel_size and _panel_viewport.size == target:
		return
	_panel_size = target
	_panel_viewport.size = target
	_panel_rect.size = Vector2(target)
	_glass_viewport.size = target
	_glass_rect.size = Vector2(target)
	_panel_material.set_shader_parameter("u_phys", Vector2(target))
	_glass_material.set_shader_parameter("u_phys", Vector2(target))
	_camera_material.set_shader_parameter("u_phys", Vector2(target))
	if _cover3d != null:
		var aspect: float = float(_resolution.x) / float(maxi(1, _resolution.y))
		_cover3d.configure(target, aspect)
		_cover3d.set_grid(Vector2(float(_resolution.x), float(_resolution.y)))
		_apply_cover_mode()


func _schedule_panel_resize() -> void:
	if _panel_resize_pending:
		return
	_panel_resize_pending = true
	call_deferred("_update_panel_size")


func _notification(what: int) -> void:
	if what == NOTIFICATION_RESIZED:
		if _display != null:
			_display.position = Vector2.ZERO
			_display.size = size
		if _ready_done:
			_schedule_panel_resize()


# ===================== simulation state =====================

func _read_scene_stats() -> void:
	if _stats_viewport == null or DisplayServer.get_name() == "headless":
		return
	var img := _stats_viewport.get_texture().get_image()
	if img == null or img.is_empty():
		return
	if img.get_width() != _mods_x or img.get_height() != _mods_y:
		return
	var sum_l := 0.0
	var sr := 0.0
	var sg := 0.0
	var sb := 0.0
	for row in range(_mods_y):
		for x in range(_mods_x):
			var c := img.get_pixel(x, row)
			var lum := clampf(c.r, 0.0, 1.0)
			lum = lum * lum
			var r := clampf(c.g, 0.0, 1.0)
			r = r * r
			var g := clampf(c.b, 0.0, 1.0)
			g = g * g
			var b := clampf(c.a, 0.0, 1.0)
			b = b * b
			var idx := row * _mods_x + x
			_mod_load[idx] = clampf(lum * 2.2, 0.0, 1.2)
			sum_l += lum
			sr += r
			sg += g
			sb += b
	var n := float(max(1, _mods_x * _mods_y))
	_avg_r = sr / n
	_avg_g = sg / n
	_avg_b = sb / n
	_load_target = clampf((sum_l / n) * 2.2, 0.0, 1.2)
	_last_load = _load_target


func _update_thermal(dt: float) -> void:
	if dt <= 0.0:
		return
	var hw := _hardware
	var tau_h := max(0.2, float(hw["heatTau"]))
	var k_therm := clampf(float(hw["thermal"]), 0.0, 2.0)
	var a_heat := 1.0 - exp(-dt / tau_h)
	var a_diff := 1.0 - exp(-dt / max(0.08, tau_h * 0.16))

	for i in range(_mods):
		var target: float = clampf(float(_mod_load[i]) * k_therm, 0.0, 1.2)
		_mod_heat[i] += (target - float(_mod_heat[i])) * a_heat

	for i in range(_mods):
		_mod_tmp[i] = _mod_heat[i]
	for by in range(_mods_y):
		for bx in range(_mods_x):
			var i := by * _mods_x + bx
			var total := 0.0
			var count := 0
			if bx > 0:
				total += _mod_tmp[i - 1]
				count += 1
			if bx < _mods_x - 1:
				total += _mod_tmp[i + 1]
				count += 1
			if by > 0:
				total += _mod_tmp[i - _mods_x]
				count += 1
			if by < _mods_y - 1:
				total += _mod_tmp[i + _mods_x]
				count += 1
			var own_h: float = float(_mod_tmp[i])
			var avg_n: float = total / float(count) if count > 0 else own_h
			var nh: float = own_h + (avg_n - own_h) * a_diff
			if bx == 0 or bx == _mods_x - 1 or by == 0 or by == _mods_y - 1:
				nh -= nh * a_diff * 0.015
			_mod_heat[i] = clampf(nh, 0.0, 1.3)

	var hot_age := float(hw["hotAge"])
	if hot_age > 0.001:
		for i in range(_mods):
			var nt: float = float(_mod_heat[i]) / 1.2 + 0.18 * min(1.2, _rail_now)
			if nt > 0.03:
				_mod_age[i] = min(2.0e6, float(_mod_age[i]) + dt * 110.0 * hot_age * pow(nt, 1.4) * k_therm)

	_rail_now += (_load_target - _rail_now) * (1.0 - exp(-dt / 0.14))
	if _rail_now < 0.0:
		_rail_now = 0.0
	var hs := 0.0
	for i in range(_mods):
		hs += _mod_heat[i]
	_heat_now = hs / float(max(1, _mods))


func _compute_power_sag() -> void:
	var col_total := PackedFloat32Array()
	col_total.resize(_mods_x)
	for bx in range(_mods_x):
		var total := 0.0
		for by in range(_mods_y):
			total += float(_mod_load[by * _mods_x + bx])
		col_total[bx] = total
	var center_x := float(_mods_x - 1) * 0.5
	for bx in range(_mods_x):
		var dist := abs(float(bx) - center_x)
		var above := 0.0
		for by in range(_mods_y):
			var i := by * _mods_x + bx
			var own: float = float(_mod_load[i])
			var vert: float = 0.07 * (above + 0.5 * own) * (1.0 + 0.15 * float(_mod_heat[i]))
			var horiz: float = 0.09 * float(col_total[bx]) * dist
			_mod_sag[i] = clampf(vert + horiz, 0.0, 2.4)
			above += own


func _update_cam_isp(dt: float) -> void:
	if not _camera_enabled() or float(_hardware["isp"]) <= 0.001:
		return
	if dt <= 0.0:
		return
	var lum := max(0.002, 0.2126 * _avg_r + 0.7152 * _avg_g + 0.0722 * _avg_b)
	var lum_disp := max(0.015, lum * max(0.12, float(_hardware["brightness"])))
	var target_ae := clampf(0.24 / lum_disp, 0.80, 1.45)
	_cam_ae += (target_ae - _cam_ae) * (1.0 - exp(-dt / 0.55))
	var mr := (_avg_r + _avg_g + _avg_b) / 3.0 + 1e-4
	var target_r := clampf(pow(mr / (_avg_r + 1e-4), 0.42), 0.82, 1.22)
	var target_b := clampf(pow(mr / (_avg_b + 1e-4), 0.42), 0.82, 1.22)
	var k_wb := 1.0 - exp(-dt / 1.1)
	_cam_awb[0] += (target_r - _cam_awb[0]) * k_wb
	_cam_awb[1] = 1.0
	_cam_awb[2] += (target_b - _cam_awb[2]) * k_wb


func _render_burn(rate: float, clear: bool) -> void:
	var next_idx := 0 if _burn_prev_idx != 0 else 1
	var mat: ShaderMaterial = _burn_mats[next_idx]
	mat.set_shader_parameter("u_scene", _surface_texture if _surface_texture != null else _black_texture)
	if _burn_prev_idx >= 0:
		mat.set_shader_parameter("u_prev_burn", _burn_views[_burn_prev_idx].get_texture())
	else:
		mat.set_shader_parameter("u_prev_burn", _black_texture)
	mat.set_shader_parameter("u_rate", rate)
	mat.set_shader_parameter("u_clear", 1.0 if clear else 0.0)
	_burn_views[next_idx].render_target_update_mode = SubViewport.UPDATE_ONCE
	if _burn_prev_idx >= 0:
		_burn_views[_burn_prev_idx].render_target_update_mode = SubViewport.UPDATE_DISABLED
	_burn_prev_idx = next_idx
	_burn_current_texture = _burn_views[next_idx].get_texture()


func _update_burn(dt: float) -> void:
	if _burn_clear_pending:
		_render_burn(0.0, true)
		_burn_clear_pending = false
		_burn_accum = 0.0
		return
	var burn_in := float(_hardware["burnIn"])
	if burn_in <= 0.001:
		_burn_accum = 0.0
		return
	_burn_accum += dt
	if _burn_accum < 0.09:
		return
	var step := min(0.5, _burn_accum)
	_burn_accum = 0.0
	_render_burn(0.055 * burn_in * step, false)


func clear_burn_in() -> void:
	_burn_clear_pending = true
	_burn_prev_idx = -1
	_burn_current_texture = _black_texture
	_burn_accum = 0.0
	for i in range(_mods):
		_mod_age[i] = 0.0


func reset_thermal_state() -> void:
	for i in range(_mods):
		_mod_load[i] = 0.0
		_mod_heat[i] = 0.0
		_mod_sag[i] = 0.0
		_mod_age[i] = 0.0
	_heat_now = 0.0
	_rail_now = 0.0
	_load_target = 0.0
	_last_load = 0.0
	_emit_frames = 0
	_last_emit_sim_time = -1.0
	_emit_prev_idx = -1


func complete_scan_immediate() -> void:
	_scan_active = false
	_scan_first_frame = false
	_scan_prev_idx = -1


func _update_scan(_dt: float) -> void:
	if _surface_texture == null:
		for i in range(2):
			_scan_views[i].render_target_update_mode = SubViewport.UPDATE_DISABLED
		_current_scene_texture = _black_texture
		return
	var hz := int(_hardware["scanHz"])
	if hz <= 0:
		for i in range(2):
			_scan_views[i].render_target_update_mode = SubViewport.UPDATE_DISABLED
		_scan_active = false
		_current_scene_texture = _surface_texture
		return

	var full := false
	if _scan_first_frame:
		_scan_first_frame = false
		full = true
		_scan_active = false
	elif not _scan_active:
		_scan_active = true
		_scan_change_phase = fposmod(_sim_time * float(hz), 1.0)
		_scan_start_time = _sim_time
	if _scan_active:
		var delta_scan: float = (_sim_time - _scan_start_time) * float(hz)
		if delta_scan >= 1.0:
			full = true
			_scan_active = false

	var next_idx := 0 if _scan_prev_idx != 0 else 1
	var mat: ShaderMaterial = _scan_mats[next_idx]
	mat.set_shader_parameter("u_pending", _surface_texture)
	if _scan_prev_idx >= 0:
		mat.set_shader_parameter("u_prev_shown", _scan_views[_scan_prev_idx].get_texture())
	else:
		mat.set_shader_parameter("u_prev_shown", _black_texture)
	mat.set_shader_parameter("u_delta", clampf((_sim_time - _scan_start_time) * float(hz), 0.0, 1.0))
	mat.set_shader_parameter("u_change_phase", _scan_change_phase)
	mat.set_shader_parameter("u_skew_rows", clampf(float(_hardware["driverDelay"]), 0.0, 2.0) * 3.0)
	mat.set_shader_parameter("u_full", 1.0 if full else 0.0)
	_scan_views[next_idx].render_target_update_mode = SubViewport.UPDATE_ONCE
	if _scan_prev_idx >= 0:
		_scan_views[_scan_prev_idx].render_target_update_mode = SubViewport.UPDATE_DISABLED
	_scan_prev_idx = next_idx
	_current_scene_texture = _scan_views[next_idx].get_texture()


func _schedule_emit() -> void:
	var dt_emit := 0.0
	if _emit_frames > 0 and _last_emit_sim_time >= 0.0:
		dt_emit = clampf(_sim_time - _last_emit_sim_time, 0.001, 0.12)
	var next_idx := 0 if _emit_prev_idx != 0 else 1
	var mat: ShaderMaterial = _emit_mats[next_idx]
	mat.set_shader_parameter("u_scene", _current_scene_texture)
	mat.set_shader_parameter("u_burn", _burn_current_texture)
	if _emit_prev_idx >= 0:
		mat.set_shader_parameter("u_prev_emit", _emit_views[_emit_prev_idx].get_texture())
	else:
		mat.set_shader_parameter("u_prev_emit", _black_texture)
	mat.set_shader_parameter("u_mod_state", _mod_state_texture)
	mat.set_shader_parameter("u_heat", Vector2(clampf(_heat_now, 0.0, 1.2), clampf(_rail_now, 0.0, 1.2)))
	mat.set_shader_parameter("u_time", _sim_time)
	mat.set_shader_parameter("u_dt", dt_emit)
	_emit_views[next_idx].render_target_update_mode = SubViewport.UPDATE_ONCE
	if _emit_prev_idx >= 0:
		_emit_views[_emit_prev_idx].render_target_update_mode = SubViewport.UPDATE_DISABLED
	_emit_prev_idx = next_idx
	_current_emit_texture = _emit_views[next_idx].get_texture()
	_emit_frames += 1
	_last_emit_sim_time = _sim_time


func _sync_frame_uniforms() -> void:
	_pre_material.set_shader_parameter("u_src", _current_emit_texture)
	_panel_material.set_shader_parameter("u_emit", _current_emit_texture)
	_camera_material.set_shader_parameter("u_time", _sim_time)
	_camera_material.set_shader_parameter("u_ae", _cam_ae)
	_camera_material.set_shader_parameter("u_awb", Vector3(_cam_awb[0], _cam_awb[1], _cam_awb[2]))
	_apply_cover_mode()


func _process(delta: float) -> void:
	if not _ready_done:
		return
	if delta > 0.0:
		_last_delta = delta
	_sim_time += _last_delta
	_read_scene_stats()
	_update_thermal(_last_delta)
	_update_cam_isp(_last_delta)
	_update_burn(_last_delta)
	_update_scan(_last_delta)
	_compute_power_sag()
	_upload_mod_state()
	_schedule_emit()
	_sync_frame_uniforms()


## Advance the simulation manually (useful for deterministic tests / headless capture).
func advance(dt: float) -> void:
	if dt <= 0.0:
		return
	_sim_time += dt
	_update_thermal(dt)
	_update_cam_isp(dt)
	_update_burn(dt)


func get_state() -> Dictionary:
	return {
		"load": _last_load,
		"load_target": _load_target,
		"heat": _heat_now,
		"rail": _rail_now,
		"scan_active": _scan_active,
		"camera": _camera_enabled(),
		"sim_time": _sim_time,
		"resolution": [_resolution.x, _resolution.y],
		"modules": [_mods_x, _mods_y],
		"mod_heat": Array(_mod_heat),
		"mod_sag": Array(_mod_sag),
		"mod_age": Array(_mod_age),
		"cam_ae": _cam_ae,
		"cam_awb": _cam_awb.duplicate(),
		"emit_frames": _emit_frames,
		"cover_mode": _cover_mode,
		"view_orbit": get_view_orbit(),
		"hardware": get_hardware(),
	}
