extends SceneTree
## Real-GPU/OpenGL verification of the full pipeline (run under Xvfb or a desktop):
## xvfb-run -a godot --path godot --rendering-driver opengl3 --script res://tests/render_test.gd

const VirtualCanvasScript = preload("res://addons/led_physical_screen/led_virtual_canvas.gd")

var _failures := 0


func _image_stats(img: Image, step: int, want_mean: bool) -> float:
	if img == null or img.get_width() == 0:
		return 0.0
	var vals: Array[float] = []
	var sum := 0.0
	var y := 0
	while y < img.get_height():
		var x := 0
		while x < img.get_width():
			var c: Color = img.get_pixel(x, y)
			var l := c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722
			vals.append(l)
			sum += l
			x += step
		y += step
	if vals.is_empty():
		return 0.0
	var mean := sum / float(vals.size())
	if want_mean:
		return mean
	var sq := 0.0
	for v in vals:
		sq += (v - mean) * (v - mean)
	return sq / float(vals.size())


func _image_diff(a: Image, b: Image, step: int) -> float:
	if a == null or b == null or a.get_width() != b.get_width() or a.get_height() != b.get_height():
		return 0.0
	var total := 0.0
	var count := 0
	var y := 0
	while y < a.get_height():
		var x := 0
		while x < a.get_width():
			var ca: Color = a.get_pixel(x, y)
			var cb: Color = b.get_pixel(x, y)
			total += absf(ca.r - cb.r) + absf(ca.g - cb.g) + absf(ca.b - cb.b)
			count += 1
			x += step
		y += step
	return total / float(maxi(count, 1) * 3)

func _check(cond: bool, msg: String) -> void:
	if cond:
		print("  PASS: ", msg)
	else:
		_failures += 1
		printerr("  FAIL: ", msg)

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var vc = VirtualCanvasScript.new()
	vc.size = Vector2(480, 720)
	root.add_child(vc)
	vc.set_hardware({"scanHz": 0, "burnIn": 1.0, "responseMs": 0, "camera": 0})
	vc.draw_callback = func(canvas: Control) -> void:
		canvas.draw_rect(Rect2(0, 0, 128, 256), Color("#ffffff"))
	var screen = vc.get_led_screen()
	for i in range(4):
		await process_frame
	var st: Dictionary = screen.get_state()
	print("  state t=", st["sim_time"], " load_target=", st["load_target"], " heat=", st["heat"], " frames=", st["emit_frames"])
	var stats_img: Image = screen._stats_viewport.get_texture().get_image()
	print("  stats px(0,0)=", stats_img.get_pixel(0, 0), " size=", stats_img.get_size())
	_check(st["load_target"] > 0.05, "stats shader reports scene load")
	_check(st["heat"] > 0.0, "thermal field heats from scene")
	_check(st["emit_frames"] > 0, "EMIT pass runs")
	screen._burn_current_texture.get_image()
	# Wait for at least one burn accumulation pass (0.09s sim time).
	for i in range(12):
		await process_frame
	var burn_img: Image = screen._burn_views[screen._burn_prev_idx].get_texture().get_image()
	var bp := burn_img.get_pixel(10, 10)
	print("  burn px=", bp, " accum=", screen._burn_accum, " idx=", screen._burn_prev_idx)
	_check(bp.r > 0.0, "burn-in accumulates into float-compatible buffer")
	var ms_img: Image = screen._mod_state_texture.get_image()
	var msp := ms_img.get_pixel(0, 0)
	print("  mod_state px=", msp, " fmt=", ms_img.get_format())
	_check(msp.r > 0.0 and abs(msp.a - 1.0) < 0.01, "RGBAF module-state texture uploads heat/age")
	screen.set_hardware({"scanHz": 24})
	var saw_scan := false
	for i in range(10):
		await process_frame
		if screen.get_state()["scan_active"]:
			saw_scan = true
	_check(saw_scan, "row-scan reveal pass activates")
	screen.set_hardware({"scanHz": 0})
	screen.set_hardware({"camera": 1, "isp": 1.0, "hotAge": 1.0})
	for i in range(6):
		await process_frame
	var st2: Dictionary = screen.get_state()
	print("  camera ae=", st2["cam_ae"], " awb=", st2["cam_awb"], " heat=", st2["heat"])
	_check(abs(st2["cam_ae"] - 1.0) > 0.001, "camera AE adapts to scene")
	# --- 3D PBR cover glass (real GL render path) ---
	screen.set_hardware({"camera": 0, "hotAge": 0.0, "scanHz": 0})
	vc.set_cover_mode("pbr3d")
	for i in range(8):
		await process_frame
	await RenderingServer.frame_post_draw
	var cover_tex: Texture2D = screen._cover3d.get_texture()
	var img_front: Image = cover_tex.get_image()
	_check(screen._display.texture == cover_tex, "display bound to 3D cover texture")
	_check(img_front != null and img_front.get_width() > 0 and img_front.get_height() > 0, "3D cover viewport renders a texture")
	_check(screen._cover3d._viewport.size == Vector2i(int(round(float(screen._cover3d._panel_size.x) * 1.25)), int(round(float(screen._cover3d._panel_size.y) * 1.25))), "high quality renders 3D cover at 1.25x supersampling")
	var front_mean := _image_stats(img_front, 11, true)
	var front_var := _image_stats(img_front, 11, false)
	print("  3D cover front mean=", front_mean, " var=", front_var, " size=", img_front.get_size() if img_front != null else "null")
	_check(front_mean > 0.2 and front_var > 0.0005, "3D cover front view is bright and shaded (not blank/black)")
	vc.set_view_orbit(-28.0, 8.0)
	for i in range(5):
		await process_frame
	await RenderingServer.frame_post_draw
	var img_orbit: Image = screen._cover3d.get_texture().get_image()
	var orbit_mean := _image_stats(img_orbit, 11, true)
	var diff := _image_diff(img_front, img_orbit, 17)
	print("  3D cover orbit mean=", orbit_mean, " diff_vs_front=", diff)
	_check(screen.get_state()["view_orbit"]["yaw"] == -28.0 and orbit_mean > 0.15, "3D cover renders from an orbited viewpoint")
	_check(diff > 0.004, "orbiting the 3D board changes rendered pixels")
	vc.set_quality("low")
	for i in range(4):
		await process_frame
	_check(screen._cover3d._viewport.size.x < img_front.get_width() and screen._cover3d._viewport.msaa_3d == Viewport.MSAA_DISABLED, "low quality shrinks 3D viewport and disables MSAA")
	await RenderingServer.frame_post_draw
	var img_low: Image = screen._cover3d.get_texture().get_image()
	_check(img_low != null and _image_stats(img_low, 11, true) > 0.12, "3D cover still renders at low quality")
	vc.set_quality("high")
	vc.reset_view()
	vc.set_cover_mode("2d")
	for i in range(5):
		await process_frame
	await RenderingServer.frame_post_draw
	var img_2d: Image = screen._glass_viewport.get_texture().get_image()
	print("  2D glass restored mean=", _image_stats(img_2d, 11, true), " mode=", vc.get_cover_mode())
	_check(vc.get_cover_mode() == "2d" and screen._display.texture == screen._glass_viewport.get_texture(), "toggling back to 2D restores legacy glass binding")
	_check(_image_stats(img_2d, 11, true) > 0.15, "legacy 2D glass still renders after toggling from 3D")
	print("[result] ", "ALL PASS" if _failures == 0 else "%d FAILED" % _failures)
	quit(0 if _failures == 0 else 1)
