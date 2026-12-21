extends SceneTree
## Real-GPU/OpenGL verification of the full pipeline (run under Xvfb or a desktop):
## xvfb-run -a godot --path godot --rendering-driver opengl3 --script res://tests/render_test.gd

const VirtualCanvasScript = preload("res://addons/led_physical_screen/led_virtual_canvas.gd")

var _failures := 0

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
	print("[result] ", "ALL PASS" if _failures == 0 else "%d FAILED" % _failures)
	quit(0 if _failures == 0 else 1)
