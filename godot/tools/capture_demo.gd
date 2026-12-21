extends SceneTree

const Hardware = preload("res://addons/led_physical_screen/led_hardware.gd")
## Renders the demo scene and saves the root viewport to a PNG for visual verification.
## Usage: xvfb-run -a godot --path godot --rendering-driver opengl3 --script res://tools/capture_demo.gd -- --out=/tmp/godot_demo.png [--daylight=0.8] [--glass=0] [--res=256x256] [--dead=12] [--frames=45]

func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var scene = load("res://demo/main.tscn").instantiate()
	root.add_child(scene)
	var out := "/tmp/godot_demo.png"
	var frames := 45
	var hw_patch := {}
	var res_override := Vector2i.ZERO
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--out="):
			out = arg.substr(6)
		elif arg.begins_with("--frames="):
			frames = int(arg.substr(9))
		elif arg.begins_with("--daylight="):
			hw_patch["daylight"] = float(arg.substr(11))
		elif arg.begins_with("--glass="):
			hw_patch["glass"] = float(arg.substr(8))
		elif arg.begins_with("--dead="):
			hw_patch["deadPixels"] = int(arg.substr(7))
		elif arg.begins_with("--res="):
			var parts := arg.substr(6).split("x")
			if parts.size() == 2:
				res_override = Vector2i(int(parts[0]), int(parts[1]))
	if res_override != Vector2i.ZERO:
		for i in range(5):
			if Hardware.RESOLUTION_PRESETS[i] == res_override:
				scene._res_picker.select(i)
				scene._on_resolution_selected(i)
				break
	if hw_patch.has("daylight"):
		scene._daylight_slider.value = float(hw_patch["daylight"])
	if hw_patch.has("deadPixels"):
		scene._dead_slider.value = float(hw_patch["deadPixels"])
	if hw_patch.has("glass"):
		var glass_on: bool = float(hw_patch["glass"]) > 0.0
		scene._glass_toggle.button_pressed = glass_on
		scene._on_glass_toggled(glass_on)
	for i in range(frames):
		await process_frame
	await RenderingServer.frame_post_draw
	var img: Image = root.get_texture().get_image()
	var err := img.save_png(out)
	print("CAPTURE ", out, " ", img.get_width(), "x", img.get_height(), " err=", err)
	quit(0 if err == OK else 1)
