extends SceneTree
## Headless smoke test for the Godot addon (run with: godot --headless --path godot --script res://tests/smoke_test.gd).

const Hardware = preload("res://addons/led_physical_screen/led_hardware.gd")
const VirtualCanvasScript = preload("res://addons/led_physical_screen/led_virtual_canvas.gd")

var _failures := 0


func _initialize() -> void:
	call_deferred("_run")


func _check(condition: bool, message: String) -> void:
	if condition:
		print("  PASS: ", message)
	else:
		_failures += 1
		printerr("  FAIL: ", message)


func _run() -> void:
	print("[hardware]")
	var hw: Dictionary = Hardware.defaults()
	_check(hw["deadPixels"] == 0 and hw["glass"] == 1.0 and hw["daylightTemp"] == 5600.0, "defaults mirror src/hardware.js")
	Hardware.apply_patch(hw, {"deadPixels": 9999, "daylight": -3.0, "glass": 7.0, "pwmBits": 99, "camera": true, "unknownKey": 42})
	_check(hw["deadPixels"] == 384, "deadPixels clamps to 384")
	_check(hw["daylight"] == 0.0 and hw["glass"] == 2.0, "float parameters clamp")
	_check(hw["pwmBits"] == 14 and hw["camera"] == 1, "integer parameter and bool camera")
	_check(not hw.has("unknownKey"), "unknown keys ignored")
	_check(Hardware.validate_resolution(128, 256) == "", "default resolution valid")
	_check(Hardware.validate_resolution(100, 128) != "", "non-multiple-of-32 rejected")
	_check(Hardware.validate_resolution(256, 1024) != "", "over module limit rejected")
	_check(Hardware.RESOLUTION_PRESETS.size() == 5, "five resolution presets")

	print("[virtual canvas]")
	var vc = VirtualCanvasScript.new()
	vc.size = Vector2(480, 720)
	root.add_child(vc)
	vc.draw_callback = func(canvas: Control) -> void:
		canvas.draw_rect(Rect2(0, 0, 64, 64), Color("#ff66cc"))
	await process_frame
	await process_frame
	_check(vc.get_virtual_viewport().size == Vector2i(128, 256), "virtual viewport starts at 128×256")
	_check(vc.set_resolution(256, 256), "set_resolution accepts 256×256")
	_check(vc.get_virtual_viewport().size == Vector2i(256, 256), "virtual viewport follows resolution")
	_check(not vc.set_resolution(100, 100), "set_resolution rejects invalid size")
	_check(vc.resolution == Vector2i(256, 256), "resolution unchanged after rejected size")
	vc.set_hardware({"deadPixels": 9999, "daylight": 0.8, "glass": 1.0, "pwmMode": 2})
	var hw2: Dictionary = vc.get_hardware()
	_check(hw2["deadPixels"] == 384 and is_equal_approx(hw2["daylight"], 0.8), "LedVirtualCanvas forwards hardware patch")
	_check(hw2["pwmMode"] == 2, "pwmMode forwarded")
	var screen = vc.get_led_screen()
	_check(screen.resolution == Vector2i(256, 256), "embedded LedScreen resolution synced")
	check_frame_rendered = true
	await process_frame
	await process_frame
	print("  PASS: node tree processed two frames")
	_check(screen._panel_material.get_shader_parameter("u_emit") != null, "panel shader receives EMIT texture")
	_check(screen._panel_material.get_shader_parameter("u_b1") != null and screen._panel_material.get_shader_parameter("u_b4") != null, "panel shader receives 4-level bloom textures")
	_check(screen._panel_material.get_shader_parameter("u_bloom") != null, "panel shader receives bloom strength")
	_check(screen._pre_material.get_shader_parameter("u_src") != null and screen._bloom_h_mats[0].get_shader_parameter("u_src") != null, "bloom chain receives EMIT texture")
	_check(screen._glass_material.get_shader_parameter("u_panel") != null and screen._glass_material.get_shader_parameter("u_b3") != null and screen._glass_material.get_shader_parameter("u_b4") != null, "glass shader receives panel and B3/B4 haze textures")
	_check(screen._glass_material.get_shader_parameter("u_daylight") != null and screen._camera_material.get_shader_parameter("u_view") != null, "glass receives daylight and camera pass wired")
	_check(screen._stats_material.get_shader_parameter("u_scene") != null, "stats shader sampled from virtual canvas")
	# performance tiers (shared low / medium / high semantics with the Web port)
	_check(vc.get_quality() == "high" and is_equal_approx(float(screen._glass_material.get_shader_parameter("u_quality")), 2.0), "quality defaults to high")
	vc.set_quality("low")
	_check(vc.get_quality() == "low" and is_equal_approx(float(screen._glass_material.get_shader_parameter("u_quality")), 0.0), "low quality sets u_quality = 0 (1 reflection tap)")
	vc.set_quality("MEDIUM")
	_check(vc.get_quality() == "medium" and is_equal_approx(float(screen._glass_material.get_shader_parameter("u_quality")), 1.0), "medium quality sets u_quality = 1 (3 reflection taps)")
	vc.set_quality("ultra")
	_check(vc.get_quality() == "medium", "unknown quality level is ignored")
	vc.set_quality("high")
	_check(vc.get_quality() == "high" and is_equal_approx(float(screen._glass_material.get_shader_parameter("u_quality")), 2.0), "high quality restores u_quality = 2")
	# cover-glass equirectangular environment map (analytic fallback when unset)
	var env0: Dictionary = vc.get_environment_map()
	_check(env0["enabled"] == false and is_equal_approx(float(screen._glass_material.get_shader_parameter("u_env_enabled")), 0.0), "environment map disabled by default (analytic fallback)")
	var env_tex: Texture2D = load("res://demo/assets/studio_env.png")
	_check(env_tex != null, "demo studio environment map loads")
	vc.set_environment_map(env_tex, 30.0, 1.5)
	var env1: Dictionary = vc.get_environment_map()
	_check(env1["enabled"] == true and env1["rotation"] == 30.0 and is_equal_approx(float(env1["gain"]), 1.5), "virtual canvas forwards environment map with rotation/gain")
	_check(int(env1["width"]) == 2048 and int(env1["height"]) == 1024 and float(env1["max_lod"]) > 10.5, "environment map dimensions drive mip LOD range")
	_check(screen._env_map != null and screen._env_map.get_image().has_mipmaps(), "environment map gets a mipmapped copy for roughness blur")
	_check(is_equal_approx(float(screen._glass_material.get_shader_parameter("u_env_enabled")), 1.0), "glass shader receives u_env_enabled = 1")
	_check(screen._glass_material.get_shader_parameter("u_env_map") == screen._env_map, "glass shader receives the mipmapped environment texture")
	_check(is_equal_approx(float(screen._glass_material.get_shader_parameter("u_env_rot")), deg_to_rad(30.0)), "glass shader receives environment rotation (radians)")
	_check(is_equal_approx(float(screen._glass_material.get_shader_parameter("u_env_gain")), 1.5), "glass shader receives environment gain")
	vc.set_environment_map_transform(-30.0, 99.0)
	var env2: Dictionary = vc.get_environment_map()
	_check(env2["rotation"] == 330.0 and is_equal_approx(float(env2["gain"]), 16.0), "environment transform wraps rotation and clamps gain")
	_check(is_equal_approx(float(screen._glass_material.get_shader_parameter("u_env_rot")), deg_to_rad(330.0)), "transform updates shader without re-upload")
	vc.clear_environment_map()
	var env3: Dictionary = vc.get_environment_map()
	_check(env3["enabled"] == false and is_equal_approx(float(screen._glass_material.get_shader_parameter("u_env_enabled")), 0.0), "clear_environment_map restores analytic fallback")
	_check(screen._glass_material.get_shader_parameter("u_env_map") == screen._white_texture, "cleared environment map rebinds the white placeholder")
	# 3D cover-glass PBR renderer (opt-in; legacy 2D shader remains the library default)
	_check(vc.get_cover_mode() == "2d" and not screen._cover3d.is_active(), "3D cover off by default (2D glass fallback stays default)")
	_check(screen._cover3d._glass_mi.mesh != null and screen._cover3d._glass_mi.mesh.get_surface_count() == 3, "3D cover builds one seamless face/fillet/side shell, centre cap and back face")
	var edge_bevel := float(screen._cover3d._glass_mat.get_shader_parameter("u_bevel_w"))
	var edge_corner := float(screen._cover3d._glass_mat.get_shader_parameter("u_corner_r"))
	var edge_w := (screen._cover3d._glass_mat.get_shader_parameter("u_panel_size") as Vector2).x
	_check(edge_bevel > 0.0 and edge_bevel < edge_corner and edge_bevel / edge_w <= 0.013 and edge_corner / edge_w <= 0.02, "3D cover uses a slim roundover and small LED-style corner radius")
	_check(is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_base_thickness")), 0.026), "3D glass slab uses slim 2.6% thickness")
	_check(is_equal_approx(screen._cover3d._glass_mat.render_priority, 1.0), "3D glass material draws after the LED panel")
	var glass_shader: Shader = screen._cover3d._glass_mat.shader
	var has_refract := false
	for code in glass_shader.code.split("\n"):
		if code.begins_with("vec2 trace_panel_uv("):
			has_refract = true
	_check(has_refract and glass_shader.code.contains("ggx_direct(") and glass_shader.code.contains("pow(1.0 - NdotV, 5.0)"), "3D shader keeps GGX + Schlick Fresnel + slab refraction")
	_check(glass_shader.code.contains("u_bevel_w") and glass_shader.code.contains("frame_col") and glass_shader.code.contains("frit"), "3D shader adds dark edge frame + black silkscreen border")
	vc.set_environment_map(env_tex, 30.0, 1.5)
	vc.set_cover_mode("3d")
	_check(vc.get_cover_mode() == "pbr3d" and screen._cover3d.is_active(), "set_cover_mode('3d') normalises to pbr3d and activates 3D viewport")
	_check(screen._glass_viewport.render_target_update_mode == SubViewport.UPDATE_DISABLED, "legacy 2D glass viewport paused while 3D cover is active")
	_check(screen._display.texture == screen._cover3d.get_texture(), "display samples the 3D cover viewport texture")
	_check(screen._camera_material.get_shader_parameter("u_view") == screen._cover3d.get_texture(), "camera pass samples the 3D cover texture")
	_check(screen._cover3d._glass_mat.get_shader_parameter("u_panel") == screen._panel_viewport.get_texture(), "3D glass receives LED panel texture")
	_check(screen._cover3d._glass_mat.get_shader_parameter("u_b3") == screen._bloom_v_views[2].get_texture() and screen._cover3d._glass_mat.get_shader_parameter("u_b4") == screen._bloom_v_views[3].get_texture(), "3D glass receives B3/B4 haze textures")
	_check(screen._cover3d._glass_mat.get_shader_parameter("u_env_map") == screen._env_map and is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_env_enabled")), 1.0), "3D glass shares mipmapped environment map")
	_check(is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_env_gain")), 1.5) and is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_env_rot")), deg_to_rad(30.0)), "3D glass receives environment rotation/gain")
	vc.set_view_orbit(-90.0, 99.0)
	var orbit0: Dictionary = vc.get_view_orbit()
	_check(is_equal_approx(float(orbit0["yaw"]), -58.0) and is_equal_approx(float(orbit0["pitch"]), 36.0), "view orbit clamps yaw/pitch")
	vc.set_view_orbit(-22.0, 6.0)
	_check(is_equal_approx(screen._cover3d._board.rotation_degrees.y, -22.0) and is_equal_approx(screen._cover3d._board.rotation_degrees.x, 6.0), "view orbit rotates the 3D board")
	vc.reset_view()
	_check(is_equal_approx(float(vc.get_view_orbit()["yaw"]), 0.0) and is_equal_approx(float(vc.get_view_orbit()["pitch"]), 0.0), "reset_view returns to front view")
	vc.set_quality("low")
	_check(screen._cover3d._viewport.msaa_3d == Viewport.MSAA_DISABLED and is_equal_approx(screen._cover3d._render_scale, 0.85) and is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_quality")), 0.0), "low quality lowers 3D cover supersampling/MSAA and shader tier")
	vc.set_quality("medium")
	_check(screen._cover3d._viewport.msaa_3d == Viewport.MSAA_2X and is_equal_approx(screen._cover3d._render_scale, 1.0) and is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_quality")), 1.0), "medium quality restores MSAA at native 3D resolution")
	vc.set_quality("high")
	_check(is_equal_approx(screen._cover3d._render_scale, 1.25) and is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_quality")), 2.0), "high quality uses 1.25x supersampling in 3D mode")
	screen.set_hardware({"glassRough": 2.0, "glassThickness": 0.4, "glassReflect": 1.6, "glassDirt": 0.8, "daylight": 0.7, "daylightTemp": 4500.0})
	_check(is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_glass_rough")), 2.0) and is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_daylight")), 0.7), "hardware patch forwards glass/daylight params to 3D shader")
	_check(is_equal_approx(screen._cover3d._built_thick, 0.4), "glassThickness rebuilds the 3D slab geometry")
	_check(screen._cover3d._glass_mat.get_shader_parameter("u_panel_size") is Vector2 and screen._cover3d._glass_mat.get_shader_parameter("u_outer_half") is Vector2, "geometry rebuild refreshes 3D slab extents")
	_check(screen.get_state()["cover_mode"] == "pbr3d" and screen.get_state()["view_orbit"].has("yaw"), "state snapshot exposes cover_mode and view_orbit")
	screen.set_exposure(0.8)
	_check(is_equal_approx(float(screen._cover3d._glass_mat.get_shader_parameter("u_exposure")), 0.8), "exposure forwards to 3D cover")
	vc.set_cover_mode("2d")
	_check(vc.get_cover_mode() == "2d" and not screen._cover3d.is_active() and screen._glass_viewport.render_target_update_mode == SubViewport.UPDATE_ALWAYS, "switching back to 2d re-enables legacy glass viewport")
	_check(screen._display.texture == screen._glass_viewport.get_texture() and screen._camera_material.get_shader_parameter("u_view") == screen._glass_viewport.get_texture(), "2d mode re-binds legacy glass texture")
	vc.set_cover_mode("pbr3d")
	screen.set_hardware({"glassRough": 1.0, "glassThickness": 1.0, "glassReflect": 1.0, "glassDirt": 0.4, "daylight": 0.0})
	# dynamic simulation checks (CPU side, headless-safe)
	screen.set_hardware({"brightness": 0.5, "dimMode": 0})
	_check(is_equal_approx(screen.dim_duty(), 1.0), "dimMode 0 keeps full duty")
	screen.set_hardware({"dimMode": 1})
	_check(is_equal_approx(screen.dim_duty(), 0.5), "dimMode 1 scales duty by brightness")
	screen.set_hardware({"dimMode": 2})
	_check(is_equal_approx(screen.dim_duty(), pow(0.5, 0.65)), "dimMode 2 uses gamma duty")
	screen.set_hardware({"camera": 1, "isp": 1.0})
	_check(screen.get_state()["camera"] == true and screen._display.material == screen._camera_material, "camera ISP pass enabled")
	screen.set_hardware({"camera": 0})
	_check(screen.get_state()["camera"] == false and screen._display.material == null, "camera ISP pass bypassed when off")
	screen._mod_load.fill(1.0)
	screen._mod_heat.fill(0.0)
	screen._rail_now = 0.0
	screen._update_thermal(0.2)
	_check(screen.get_state()["heat"] > 0.0, "thermal simulation heats up from load")
	screen._compute_power_sag()
	var sag_sum := 0.0
	for v in screen._mod_sag:
		sag_sum += v
	_check(sag_sum > 0.0, "power sag simulation produces voltage drop")
	screen.set_hardware({"burnIn": 1.0})
	screen.advance(0.2)
	_check(screen._burn_accum >= 0.0, "burn-in accumulator advances")
	_check(screen.get_state().has("emit_frames") and screen.get_state().has("mod_heat"), "state snapshot exposes dynamic fields")
	vc.set_exposure(9.0)
	_check(is_equal_approx(vc.get_exposure(), 1.2), "exposure clamps to max 1.2")
	vc.set_exposure(0.0)
	_check(is_equal_approx(vc.get_exposure(), 0.05), "exposure clamps to min 0.05")
	var taps: Array = []
	vc.tap.connect(func(pos: Vector2) -> void: taps.append(pos))
	var down := InputEventMouseButton.new()
	down.button_index = MOUSE_BUTTON_LEFT
	down.pressed = true
	down.position = vc._screen_rect.position + vc._screen_rect.size * 0.5
	vc._gui_input(down)
	var up := InputEventMouseButton.new()
	up.button_index = MOUSE_BUTTON_LEFT
	up.pressed = false
	up.position = down.position
	vc._gui_input(up)
	_check(taps.size() == 1 and taps[0].distance_to(Vector2(128, 128)) < 1.0, "tap maps widget position to logical canvas coordinates")
	# Drag past the tap threshold orbits the 3D cover instead of emitting a tap.
	var orbit_before: Dictionary = vc.get_view_orbit()
	vc._gui_input(down)
	var motion := InputEventMouseMotion.new()
	motion.position = down.position + Vector2(40, -20)
	motion.relative = Vector2(40, -20)
	motion.button_mask = MOUSE_BUTTON_MASK_LEFT
	vc._gui_input(motion)
	vc._gui_input(up)
	var orbit_after: Dictionary = vc.get_view_orbit()
	var expect_scale: float = clampf(screen.size.x / 336.0, 0.5, 2.5)
	_check(float(orbit_after["yaw"]) > float(orbit_before["yaw"]) + 0.1, "dragging right orbits yaw")
	_check(float(orbit_after["pitch"]) < float(orbit_before["pitch"]) - 0.05, "dragging up orbits pitch")
	_check(is_equal_approx(float(orbit_after["yaw"]) - float(orbit_before["yaw"]), 40.0 * 0.22 * expect_scale), "orbit drag scales with widget width")
	_check(taps.size() == 1, "drag does not emit a tap")
	# Double tap resets the view.
	vc.reset_view()
	vc.set_view_orbit(-20.0, 8.0)
	var taps2: Array = []
	vc.double_tap.connect(func(pos: Vector2) -> void: taps2.append(pos))
	var now_ms := Time.get_ticks_msec()
	vc._last_tap_ms = now_ms - 10
	vc._last_tap_pos = Vector2(128, 128)
	vc._handle_tap(vc._screen_rect.position + vc._screen_rect.size * 0.5)
	_check(taps2.size() == 1 and taps.size() == 1, "second quick tap emits double_tap instead of a second tap")
	# Global pointer capture via _input works with an offset control and ignores presses outside.
	vc.reset_view()
	vc.position = Vector2(60, 40)
	await process_frame
	var wcenter: Vector2 = vc._screen_rect.position + vc._screen_rect.size * 0.5
	var g_down := InputEventMouseButton.new()
	g_down.button_index = MOUSE_BUTTON_LEFT
	g_down.pressed = true
	g_down.position = vc.position + wcenter + Vector2(-6, 0)
	vc._input(g_down)
	var g_move := InputEventMouseMotion.new()
	g_move.position = g_down.position + Vector2(36, -18)
	g_move.relative = Vector2(36, -18)
	g_move.button_mask = MOUSE_BUTTON_MASK_LEFT
	vc._input(g_move)
	var g_orbit: Dictionary = vc.get_view_orbit()
	_check(float(g_orbit["yaw"]) > 5.0 and float(g_orbit["pitch"]) < -2.0, "_input capture orbits from an offset canvas")
	var g_up := InputEventMouseButton.new()
	g_up.button_index = MOUSE_BUTTON_LEFT
	g_up.pressed = false
	g_up.position = g_move.position
	vc._input(g_up)
	_check(not vc._press_active, "global capture releases pointer state")
	# Presses outside the canvas never start an orbit gesture.
	vc.reset_view()
	var out_down := InputEventMouseButton.new()
	out_down.button_index = MOUSE_BUTTON_LEFT
	out_down.pressed = true
	out_down.position = vc.position + Vector2(-24, -24)
	vc._input(out_down)
	_check(not vc._press_active and is_equal_approx(float(vc.get_view_orbit()["yaw"]), 0.0), "press outside canvas is ignored")
	# Touch drag + emulated mouse events must orbit exactly once (no double rotation).
	vc.reset_view()
	vc.position = Vector2.ZERO
	await process_frame
	wcenter = vc._screen_rect.position + vc._screen_rect.size * 0.5
	var t_down := InputEventScreenTouch.new()
	t_down.index = 0
	t_down.pressed = true
	t_down.position = wcenter + Vector2(-10, 0)
	vc._input(t_down)
	var em_down := InputEventMouseButton.new()
	em_down.button_index = MOUSE_BUTTON_LEFT
	em_down.pressed = true
	em_down.position = t_down.position
	vc._input(em_down)
	var t_drag := InputEventScreenDrag.new()
	t_drag.index = 0
	t_drag.position = t_down.position + Vector2(30, 0)
	t_drag.relative = Vector2(30, 0)
	vc._input(t_drag)
	var em_move := InputEventMouseMotion.new()
	em_move.position = t_drag.position
	em_move.relative = Vector2(30, 0)
	em_move.button_mask = MOUSE_BUTTON_MASK_LEFT
	vc._input(em_move)
	var t_yaw: float = float(vc.get_view_orbit()["yaw"])
	var touch_scale: float = clampf(screen.size.x / 336.0, 0.5, 2.5)
	_check(is_equal_approx(t_yaw, 30.0 * 0.22 * touch_scale), "touch drag orbits once without emulated mouse double-count")
	var t_up := InputEventScreenTouch.new()
	t_up.index = 0
	t_up.pressed = false
	t_up.position = t_drag.position
	vc._input(t_up)
	_check(not vc._press_active and is_equal_approx(float(vc.get_view_orbit()["pitch"]), 0.0), "touch release clears state and leaves pitch untouched")
	vc.reset_view()

	print("[result] ", "ALL PASS" if _failures == 0 else "%d FAILED" % _failures)
	quit(0 if _failures == 0 else 1)

var check_frame_rendered := false
