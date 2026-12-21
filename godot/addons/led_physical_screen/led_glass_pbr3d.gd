class_name LedGlassPBR3D
extends Node
## Real 3D cover-glass PBR renderer for the LED physical screen.
## Owns a 3D SubViewport with a camera, an LED panel backdrop quad and an extruded,
## slim LED-style cover-glass mesh (flat face, narrow curved rim, tangent roundover,
## dark frame side wall) shaded by led_glass_pbr3d.gdshader (GGX + Schlick Fresnel
## + equirect IBL + ray refraction through the slab).

const PanelShader = preload("res://addons/led_physical_screen/shaders/led_glass_pbr3d_panel.gdshader")
const GlassShader = preload("res://addons/led_physical_screen/shaders/led_glass_pbr3d.gdshader")

const PANEL_H := 2.0
const FOV_DEG := 24.0
const CAMERA_FIT := 1.025
const BACK_Z := 0.010
const BASE_THICKNESS := 0.026
const MARGIN_RATIO := 0.010
const BEVEL_RATIO := 0.012
const CORNER_RATIO := 0.018
const MAX_BEVEL_DROP_FRAC := 0.72
const FACE_TILT_TARGET := 0.42
const CURVE_BAND_RATIO := 0.30
const CURVE_BAND_MAX_CORNER := 0.75
const BEVEL_SEGS := 8
const CORNER_SEGS := 10
const EDGE_V_SEGS := 8
const EDGE_H_SEGS := 4
const MAX_YAW := 58.0
const MAX_PITCH := 36.0

var _viewport: SubViewport
var _board: Node3D
var _camera: Camera3D
var _panel_mi: MeshInstance3D
var _glass_mi: MeshInstance3D
var _panel_mat: ShaderMaterial
var _glass_mat: ShaderMaterial
var _placeholder: ImageTexture

var _panel_size := Vector2i(336, 672)
var _render_scale := 1.25
var _hardware: Dictionary = {}
var _env_enabled := false
var _env_rotation_deg := 0.0
var _env_gain := 1.0
var _env_max_lod := 8.0
var _env_map: Texture2D = null
var _quality := "high"
var _orbit_yaw := 0.0
var _orbit_pitch := 0.0
var _built_w := 0.0
var _built_h := 0.0
var _built_thick := -1.0
var _built_hw: Dictionary = {}
var _panel_texture: Texture2D = null
var _grid := Vector2(128.0, 256.0)


func _init() -> void:
	var img := Image.create(1, 1, false, Image.FORMAT_RGBA8)
	img.fill(Color.WHITE)
	_placeholder = ImageTexture.create_from_image(img)

	_viewport = SubViewport.new()
	_viewport.name = "CoverGlass3DViewport"
	_viewport.disable_3d = false
	_viewport.transparent_bg = false
	_viewport.own_world_3d = true
	_viewport.gui_disable_input = true
	_viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED
	_viewport.msaa_3d = Viewport.MSAA_2X
	add_child(_viewport)

	_board = Node3D.new()
	_board.name = "Board"
	_viewport.add_child(_board)

	_panel_mat = ShaderMaterial.new()
	_panel_mat.shader = PanelShader
	_panel_mat.set_shader_parameter("u_panel", _placeholder)
	_panel_mi = MeshInstance3D.new()
	_panel_mi.name = "LedPanelPlane"
	_panel_mi.material_override = _panel_mat
	_board.add_child(_panel_mi)

	_glass_mat = ShaderMaterial.new()
	_glass_mat.shader = GlassShader
	_glass_mat.render_priority = 1
	_glass_mat.set_shader_parameter("u_panel", _placeholder)
	_glass_mat.set_shader_parameter("u_b3", _placeholder)
	_glass_mat.set_shader_parameter("u_b4", _placeholder)
	_glass_mat.set_shader_parameter("u_env_map", _placeholder)
	_glass_mi = MeshInstance3D.new()
	_glass_mi.name = "CoverGlassMesh"
	_glass_mi.material_override = _glass_mat
	_board.add_child(_glass_mi)

	_camera = Camera3D.new()
	_camera.name = "Camera3D"
	_camera.fov = FOV_DEG
	_camera.near = 0.05
	_camera.far = 50.0
	_camera.current = true
	_viewport.add_child(_camera)
	_update_camera_fit()


func _apply_viewport_size() -> void:
	if _viewport == null:
		return
	_viewport.size = Vector2i(
		maxi(1, int(round(float(_panel_size.x) * _render_scale))),
		maxi(1, int(round(float(_panel_size.y) * _render_scale)))
	)
	if _glass_mat != null:
		_glass_mat.set_shader_parameter("u_phys", Vector2(_viewport.size))


func get_texture() -> Texture2D:
	return _viewport.get_texture()


func set_active(active: bool) -> void:
	_viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS if active else SubViewport.UPDATE_DISABLED


func is_active() -> bool:
	return _viewport.render_target_update_mode != SubViewport.UPDATE_DISABLED


func set_panel_texture(texture: Texture2D) -> void:
	_panel_texture = texture
	if _panel_mat != null:
		_panel_mat.set_shader_parameter("u_panel", texture if texture != null else _placeholder)
	if _glass_mat != null:
		_glass_mat.set_shader_parameter("u_panel", texture if texture != null else _placeholder)


func set_bloom_textures(b3: Texture2D, b4: Texture2D) -> void:
	if _glass_mat == null:
		return
	_glass_mat.set_shader_parameter("u_b3", b3 if b3 != null else _placeholder)
	_glass_mat.set_shader_parameter("u_b4", b4 if b4 != null else _placeholder)


func set_exposure(value: float) -> void:
	if _panel_mat != null:
		_panel_mat.set_shader_parameter("u_exposure", value)
	if _glass_mat != null:
		_glass_mat.set_shader_parameter("u_exposure", value)


func set_hardware(hw: Dictionary) -> void:
	_hardware = hw.duplicate()
	var thick := clampf(float(hw.get("glassThickness", 1.0)), 0.0, 3.0)
	var need_rebuild := _glass_mi.mesh == null or absf(thick - _built_thick) > 0.0005
	if need_rebuild and _built_w > 0.0:
		_rebuild_geometry(_built_w, _built_h, thick)
	_push_hardware_uniforms()


func set_quality(level: String) -> void:
	_quality = level
	var idx := 0.0
	if level == "medium":
		idx = 1.0
	elif level == "high":
		idx = 2.0
	if _glass_mat != null:
		_glass_mat.set_shader_parameter("u_quality", idx)
	if _viewport != null:
		_viewport.msaa_3d = Viewport.MSAA_DISABLED if level == "low" else Viewport.MSAA_2X
	_render_scale = 0.85 if level == "low" else (1.0 if level == "medium" else 1.25)
	_apply_viewport_size()


func set_environment_map(texture: Texture2D, rotation_deg: float, gain: float, enabled: bool, max_lod: float) -> void:
	_env_map = texture
	_env_rotation_deg = rotation_deg
	_env_gain = gain
	_env_enabled = enabled
	_env_max_lod = max_lod
	_push_env_uniforms()


func set_orbit(yaw_deg: float, pitch_deg: float) -> void:
	_orbit_yaw = clampf(yaw_deg, -MAX_YAW, MAX_YAW)
	_orbit_pitch = clampf(pitch_deg, -MAX_PITCH, MAX_PITCH)
	if _board != null:
		_board.rotation_degrees = Vector3(_orbit_pitch, _orbit_yaw, 0.0)
	_push_board_transform()


func get_orbit() -> Dictionary:
	return {"yaw": _orbit_yaw, "pitch": _orbit_pitch}


func reset_view() -> void:
	set_orbit(0.0, 0.0)


func get_camera() -> Camera3D:
	return _camera


## Resize the 3D viewport and rebuild geometry for a new output/panel size.
func configure(panel_pixel_size: Vector2i, aspect: float) -> void:
	_panel_size = Vector2i(maxi(1, panel_pixel_size.x), maxi(1, panel_pixel_size.y))
	_apply_viewport_size()
	var w := PANEL_H * aspect
	var h := PANEL_H
	if _panel_mi.mesh == null or absf(w - _built_w) > 0.0001 or absf(h - _built_h) > 0.0001:
		_rebuild_geometry(w, h, clampf(float(_hardware.get("glassThickness", 1.0)), 0.0, 3.0))
	_update_camera_fit()
	if _glass_mat != null:
		_glass_mat.set_shader_parameter("u_phys", Vector2(_viewport.size))
		_glass_mat.set_shader_parameter("u_grid", _grid)


func set_grid(grid: Vector2) -> void:
	_grid = grid
	if _glass_mat != null:
		_glass_mat.set_shader_parameter("u_grid", grid)


func _update_camera_fit() -> void:
	if _camera == null or _built_h <= 0.0:
		return
	var outer_h := _built_h + 2.0 * MARGIN_RATIO * _built_w
	var half_fov := deg_to_rad(FOV_DEG) * 0.5
	var dist := (outer_h * 0.5 / tan(half_fov)) * CAMERA_FIT + 0.08
	_camera.position = Vector3(0.0, 0.0, dist)
	_camera.rotation = Vector3.ZERO


func _push_board_transform() -> void:
	if _glass_mat == null or _board == null:
		return
	var xf := _board.transform
	_glass_mat.set_shader_parameter("u_board_inv", xf.affine_inverse())
	_glass_mat.set_shader_parameter("u_board_to_world", xf.basis)


func _push_hardware_uniforms() -> void:
	if _glass_mat == null:
		return
	var hw := _hardware
	_glass_mat.set_shader_parameter("u_glass", float(hw.get("glass", 1.0)))
	_glass_mat.set_shader_parameter("u_glass_thickness", float(hw.get("glassThickness", 1.0)))
	_glass_mat.set_shader_parameter("u_glass_rough", float(hw.get("glassRough", 1.0)))
	_glass_mat.set_shader_parameter("u_glass_reflect", float(hw.get("glassReflect", 1.0)))
	_glass_mat.set_shader_parameter("u_glass_dirt", float(hw.get("glassDirt", 0.4)))
	_glass_mat.set_shader_parameter("u_daylight", float(hw.get("daylight", 0.0)))
	_glass_mat.set_shader_parameter("u_daylight_temp", float(hw.get("daylightTemp", 5600.0)))
	_glass_mat.set_shader_parameter("u_daylight_angle", float(hw.get("daylightAngle", 135.0)))
	_glass_mat.set_shader_parameter("u_back_z", BACK_Z)
	_glass_mat.set_shader_parameter("u_base_thickness", BASE_THICKNESS)
	_glass_mat.set_shader_parameter("u_grid", _grid)
	_glass_mi.visible = float(hw.get("glass", 1.0)) > 0.0005


func _push_env_uniforms() -> void:
	if _glass_mat == null:
		return
	if _env_enabled and _env_map != null:
		_glass_mat.set_shader_parameter("u_env_map", _env_map)
		_glass_mat.set_shader_parameter("u_env_enabled", 1.0)
		_glass_mat.set_shader_parameter("u_env_rot", deg_to_rad(fposmod(_env_rotation_deg, 360.0)))
		_glass_mat.set_shader_parameter("u_env_gain", clampf(_env_gain, 0.0, 16.0))
		_glass_mat.set_shader_parameter("u_env_max_lod", _env_max_lod)
	else:
		_glass_mat.set_shader_parameter("u_env_map", _placeholder)
		_glass_mat.set_shader_parameter("u_env_enabled", 0.0)
		_glass_mat.set_shader_parameter("u_env_rot", 0.0)
		_glass_mat.set_shader_parameter("u_env_gain", 1.0)
		_glass_mat.set_shader_parameter("u_env_max_lod", 8.0)


# ===================== geometry =====================

func _rebuild_geometry(w: float, h: float, thick_param: float) -> void:
	_built_w = w
	_built_h = h
	_built_thick = thick_param
	var thick_scale := maxf(thick_param, 0.15)
	var margin := MARGIN_RATIO * w
	var outer_hx := w * 0.5 + margin
	var outer_hy := h * 0.5 + margin
	var outer_r := minf(CORNER_RATIO * w, minf(outer_hx, outer_hy) * 0.25)
	var slab_t := BASE_THICKNESS * w * thick_scale
	var z_back := BACK_Z * w
	var z_boundary := z_back + slab_t

	# Slim LED cover-glass edge: flat face + narrow curved rim + tangent-continuous
	# roundover + dark side band. The roundover starts with the rim's boundary slope
	# (atan(FACE_TILT_TARGET)) and ends vertical at the side wall. Its width shrinks
	# for very thin slabs so a matte dark side band always remains.
	var phi0 := atan(FACE_TILT_TARGET)
	var arc_span := cos(phi0) / maxf(1.0 - sin(phi0), 0.001)
	var bevel_w := minf(BEVEL_RATIO * w, slab_t * MAX_BEVEL_DROP_FRAC / maxf(arc_span, 0.001))
	bevel_w = maxf(bevel_w, 0.0015 * w)
	var face_hx := outer_hx - bevel_w
	var face_hy := outer_hy - bevel_w
	var arc_r := bevel_w / maxf(1.0 - sin(phi0), 0.001)
	var arc_drop := arc_r * cos(phi0)
	var rim_z := z_boundary - arc_drop

	# Narrow curved rim: capped below the corner radius so it wraps small-radius corners
	# smoothly (no wide diagonal miter facets) while still giving sweeping rim reflections.
	var band := minf(CURVE_BAND_RATIO * minf(face_hx, face_hy), outer_r * CURVE_BAND_MAX_CORNER)
	var sag_total := FACE_TILT_TARGET * band * 0.5
	var inner_hx := face_hx - band
	var inner_hy := face_hy - band
	var face_outline := _rounded_rect_outline(inner_hx, inner_hy, outer_r)
	var n := face_outline.size()
	var rings: Array = []
	for s in [0.14, 0.32, 0.52, 0.70, 0.84, 0.94, 1.0]:
		var ring := PackedVector3Array()
		ring.resize(n)
		for i in range(n):
			var pt: Vector2 = face_outline[i] * float(s)
			ring[i] = Vector3(pt.x, pt.y, z_boundary + sag_total)
		rings.append(ring)
	for u in [0.85, 0.65, 0.42, 0.20, 0.07, 0.0]:
		var d := band * float(u)
		var outline := _rounded_rect_outline(face_hx - d, face_hy - d, outer_r)
		var z: float = z_boundary + sag_total * (2.0 * float(u) - float(u) * float(u))
		var ring := PackedVector3Array()
		ring.resize(n)
		for i in range(n):
			ring[i] = Vector3(outline[i].x, outline[i].y, z)
		rings.append(ring)
	# Tangent-continuous roundover rings (k=0 coincides with the band's outer ring).
	for k in range(1, BEVEL_SEGS + 1):
		var phi := phi0 + (PI * 0.5 - phi0) * float(k) / float(BEVEL_SEGS)
		var inset := bevel_w - arc_r * (sin(phi) - sin(phi0))
		var z := z_boundary - arc_r * (cos(phi0) - cos(phi))
		var outline := _rounded_rect_outline(outer_hx - inset, outer_hy - inset, outer_r)
		var ring := PackedVector3Array()
		ring.resize(n)
		for i in range(n):
			ring[i] = Vector3(outline[i].x, outline[i].y, z)
		rings.append(ring)
	# Side wall rings continue seamlessly down to the back plane in the same ring array,
	# so normals across rim -> roundover -> side stay smooth without hard creases.
	var outer_outline := _rounded_rect_outline(outer_hx, outer_hy, outer_r)
	for frac in [0.5, 0.0]:
		var z: float = z_back + (rim_z - z_back) * float(frac)
		var ring := PackedVector3Array()
		ring.resize(n)
		for i in range(n):
			ring[i] = Vector3(outer_outline[i].x, outer_outline[i].y, z)
		rings.append(ring)

	var main_normals := _compute_ring_normals(rings)
	var mesh := ArrayMesh.new()
	_add_ring_surface(mesh, rings, main_normals, true)

	# Back face fan (closed mesh; only visible from behind).
	var back_verts := PackedVector3Array()
	var back_normals := PackedVector3Array()
	var back_indices := PackedInt32Array()
	back_verts.append(Vector3(0.0, 0.0, z_back))
	back_normals.append(Vector3(0.0, 0.0, -1.0))
	for i in range(n):
		back_verts.append(Vector3(outer_outline[i].x, outer_outline[i].y, z_back))
		back_normals.append(Vector3(0.0, 0.0, -1.0))
	for i in range(n):
		var i0 := 1 + i
		var i1 := 1 + ((i + 1) % n)
		back_indices.append(0)
		back_indices.append(i0)
		back_indices.append(i1)
	_add_mesh_surface(mesh, back_verts, back_normals, back_indices, PackedVector2Array())

	# Front center fan from the first face ring to the flat apex.
	var center_v := Vector3(0.0, 0.0, z_boundary + sag_total)
	var fan_verts := PackedVector3Array()
	var fan_normals := PackedVector3Array()
	var fan_indices := PackedInt32Array()
	fan_verts.append(center_v)
	fan_normals.append(Vector3(0.0, 0.0, 1.0))
	var first_ring: PackedVector3Array = rings[0]
	var first_normals: PackedVector3Array = main_normals[0]
	for i in range(n):
		fan_verts.append(first_ring[i])
		fan_normals.append(first_normals[i])
	for i in range(n):
		var i0 := 1 + i
		var i1 := 1 + ((i + 1) % n)
		fan_indices.append(0)
		fan_indices.append(i1)
		fan_indices.append(i0)
	_add_mesh_surface(mesh, fan_verts, fan_normals, fan_indices, PackedVector2Array())

	_glass_mi.mesh = mesh

	# Panel backdrop quad on plane z = 0.
	var pmesh := ArrayMesh.new()
	var verts := PackedVector3Array([
		Vector3(-w * 0.5, h * 0.5, 0.0),
		Vector3(w * 0.5, h * 0.5, 0.0),
		Vector3(w * 0.5, -h * 0.5, 0.0),
		Vector3(-w * 0.5, -h * 0.5, 0.0)
	])
	var norms := PackedVector3Array([Vector3(0, 0, 1), Vector3(0, 0, 1), Vector3(0, 0, 1), Vector3(0, 0, 1)])
	var uvs := PackedVector2Array([Vector2(0, 0), Vector2(1, 0), Vector2(1, 1), Vector2(0, 1)])
	var idx := PackedInt32Array([0, 2, 1, 0, 3, 2])
	_add_mesh_surface(pmesh, verts, norms, idx, uvs)
	_panel_mi.mesh = pmesh

	var panel_uniform := Vector2(w, h)
	var outer_half := Vector2(outer_hx, outer_hy)
	_glass_mat.set_shader_parameter("u_panel_size", panel_uniform)
	_glass_mat.set_shader_parameter("u_outer_half", outer_half)
	_glass_mat.set_shader_parameter("u_corner_r", outer_r)
	_glass_mat.set_shader_parameter("u_bevel_w", bevel_w)
	_push_board_transform()
	_push_hardware_uniforms()


func _rounded_rect_outline(hx: float, hy: float, r: float) -> PackedVector2Array:
	var pts := PackedVector2Array()
	var rr := clampf(r, 0.0005, minf(hx, hy) - 0.0001)
	var cx := hx - rr
	var cy := hy - rr
	# Right edge (bottom -> top)
	for i in range(EDGE_V_SEGS):
		var t := float(i) / float(EDGE_V_SEGS)
		pts.append(Vector2(hx, -cy + 2.0 * cy * t))
	# Top-right corner arc
	for i in range(CORNER_SEGS):
		var a := (float(i) / float(CORNER_SEGS)) * PI * 0.5
		pts.append(Vector2(cx + rr * cos(a), cy + rr * sin(a)))
	# Top edge (right -> left)
	for i in range(EDGE_H_SEGS):
		var t := float(i) / float(EDGE_H_SEGS)
		pts.append(Vector2(cx - 2.0 * cx * t, hy))
	# Top-left corner arc
	for i in range(CORNER_SEGS):
		var a := PI * 0.5 + (float(i) / float(CORNER_SEGS)) * PI * 0.5
		pts.append(Vector2(-cx + rr * cos(a), cy + rr * sin(a)))
	# Left edge (top -> bottom)
	for i in range(EDGE_V_SEGS):
		var t := float(i) / float(EDGE_V_SEGS)
		pts.append(Vector2(-hx, cy - 2.0 * cy * t))
	# Bottom-left corner arc
	for i in range(CORNER_SEGS):
		var a := PI + (float(i) / float(CORNER_SEGS)) * PI * 0.5
		pts.append(Vector2(-cx + rr * cos(a), -cy + rr * sin(a)))
	# Bottom edge (left -> right)
	for i in range(EDGE_H_SEGS):
		var t := float(i) / float(EDGE_H_SEGS)
		pts.append(Vector2(-cx + 2.0 * cx * t, -hy))
	# Bottom-right corner arc
	for i in range(CORNER_SEGS):
		var a := PI * 1.5 + (float(i) / float(CORNER_SEGS)) * PI * 0.5
		pts.append(Vector2(cx + rr * cos(a), -cy + rr * sin(a)))
	return pts


func _compute_ring_normals(rings: Array) -> Array:
	var result: Array = []
	var nr := rings.size()
	if nr == 0:
		return result
	var n: int = rings[0].size()
	for r in range(nr):
		var r_prev: PackedVector3Array = rings[maxi(r - 1, 0)]
		var r_next: PackedVector3Array = rings[mini(r + 1, nr - 1)]
		var ring: PackedVector3Array = rings[r]
		var normals := PackedVector3Array()
		normals.resize(n)
		for i in range(n):
			var du: Vector3 = r_next[i] - r_prev[i]
			var dv: Vector3 = ring[(i + 1) % n] - ring[(i - 1 + n) % n]
			var nn := du.cross(dv)
			if nn.length_squared() < 1e-12:
				nn = Vector3(0, 0, 1)
			normals[i] = nn.normalized()
		result.append(normals)
	return result


func _add_ring_surface(mesh: ArrayMesh, rings: Array, normals: Array, include_outer_ring: bool) -> void:
	var nr := rings.size()
	if nr < 2:
		return
	var n: int = rings[0].size()
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var indices := PackedInt32Array()
	for r in range(nr):
		var ring: PackedVector3Array = rings[r]
		var nrm: PackedVector3Array = normals[r]
		for i in range(n):
			verts.append(ring[i])
			norms.append(nrm[i])
	var ring_count := nr if include_outer_ring else nr - 1
	for r in range(nr - 1):
		var base_a := r * n
		var base_b := (r + 1) * n
		for i in range(n):
			var i1 := (i + 1) % n
			var a := base_a + i
			var b := base_a + i1
			var c := base_b + i1
			var d := base_b + i
			# Clockwise front faces (Godot winding): a -> b -> c, a -> c -> d
			indices.append(a); indices.append(b); indices.append(c)
			indices.append(a); indices.append(c); indices.append(d)
	_add_mesh_surface(mesh, verts, norms, indices, PackedVector2Array())


func _add_mesh_surface(mesh: ArrayMesh, verts: PackedVector3Array, norms: PackedVector3Array, indices: PackedInt32Array, uvs: PackedVector2Array) -> void:
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = verts
	arrays[Mesh.ARRAY_NORMAL] = norms
	arrays[Mesh.ARRAY_INDEX] = indices
	if uvs.size() == verts.size():
		arrays[Mesh.ARRAY_TEX_UV] = uvs
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
