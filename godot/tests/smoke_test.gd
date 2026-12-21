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
	_check(screen._panel_material.get_shader_parameter("u_bloom") != null, "panel shader receives bloom texture")
	_check(screen._panel_material.get_shader_parameter("u_scene") != null, "panel shader receives virtual canvas texture")
	_check(screen._bloom_material.get_shader_parameter("u_source") != null, "bloom shader receives virtual canvas texture")
	_check(screen._glass_material.get_shader_parameter("u_panel") != null and screen._glass_material.get_shader_parameter("u_bloom") != null, "glass shader receives panel and bloom textures")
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

	print("[result] ", "ALL PASS" if _failures == 0 else "%d FAILED" % _failures)
	quit(0 if _failures == 0 else 1)

var check_frame_rendered := false
