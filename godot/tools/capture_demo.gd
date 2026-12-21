extends SceneTree

const Hardware = preload("res://addons/led_physical_screen/led_hardware.gd")
## Renders the demo scene and saves the root viewport to a PNG for visual verification.
## Usage: xvfb-run -a godot --path godot --rendering-driver opengl3 --script res://tools/capture_demo.gd -- --out=/tmp/godot_demo.png [--daylight=0.8] [--glass=0] [--res=256x256] [--dead=12] [--frames=45] [--camera=1] [--burn=1] [--hot-age=1] [--pwm-mode=1] [--scan-hz=0] [--thermal=1] [--env=0|1]

func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var scene = load("res://demo/main.tscn").instantiate()
	root.add_child(scene)
	var out := "/tmp/godot_demo.png"
	var frames := 45
	var hw_patch := {}
	var res_override := Vector2i.ZERO
	var env_override := -1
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
		elif arg.begins_with("--camera="):
			hw_patch["camera"] = int(arg.substr(9))
		elif arg.begins_with("--burn="):
			hw_patch["burnIn"] = float(arg.substr(7))
		elif arg.begins_with("--hot-age="):
			hw_patch["hotAge"] = float(arg.substr(10))
		elif arg.begins_with("--pwm-mode="):
			hw_patch["pwmMode"] = int(arg.substr(11))
		elif arg.begins_with("--scan-hz="):
			hw_patch["scanHz"] = int(arg.substr(10))
		elif arg.begins_with("--thermal="):
			hw_patch["thermal"] = float(arg.substr(10))
		elif arg.begins_with("--env="):
			env_override = int(arg.substr(6))
	if res_override != Vector2i.ZERO:
		for i in range(5):
			if Hardware.RESOLUTION_PRESETS[i] == res_override:
				scene._res_picker.select(i)
				scene._on_resolution_selected(i)
				break
	for key in hw_patch.keys():
		scene.set_hardware_field(str(key), hw_patch[key])
	if env_override >= 0 and scene.has_method("set_env_enabled"):
		scene.set_env_enabled(env_override != 0)
	elif hw_patch.has("daylight") and float(hw_patch["daylight"]) > 0.2 and scene.has_method("set_env_enabled"):
		# Mirror the demo's long-press daylight shortcut: daylight preview uses the analytic window,
		# so the equirectangular studio map is turned off unless --env=1 is passed explicitly.
		scene.set_env_enabled(false)
	for i in range(frames):
		await process_frame
	await RenderingServer.frame_post_draw
	var img: Image = root.get_texture().get_image()
	var err := img.save_png(out)
	print("CAPTURE ", out, " ", img.get_width(), "x", img.get_height(), " err=", err)
	quit(0 if err == OK else 1)
