class_name LedHardware
extends RefCounted
## Shared hardware parameter schema and resolution rules for the Godot port.
## Keys, defaults and clamp ranges intentionally mirror src/hardware.js and src/constants.js.

const MODULE_SIZE := 32
const MAX_MODULES := 128
const DEFAULT_RESOLUTION := Vector2i(128, 256)
const RESOLUTION_PRESETS: Array[Vector2i] = [
	Vector2i(64, 128),
	Vector2i(128, 128),
	Vector2i(128, 256),
	Vector2i(256, 256),
	Vector2i(256, 512),
]

const DEFAULT_HARDWARE := {
	"deadPixels": 0, "weakPixels": 0, "stuckPixels": 0, "blinkPixels": 0,
	"deadClusters": 0, "deadRows": 0, "deadCols": 0, "moduleFail": 0,
	"tolerance": 1.0, "seam": 1.0, "bloom": 1.0, "viewAngle": 1.0,
	"driverIC": 1.0, "ghosting": 1.0, "lowDrive": 1.0,
	"pwmBits": 11, "pwmFreq": 360, "scanHz": 24, "thermal": 1.0, "heatTau": 5.5,
	"agingHours": 0, "burnIn": 0.0, "brightness": 1.0, "dimMode": 1,
	"camera": 0, "cameraStrength": 1.0, "irDrop": 1.0, "ripple": 1.0,
	"pwmMode": 0, "driverDelay": 1.0, "responseMs": 30, "assembly": 1.0, "mura": 1.0,
	"glass": 1.0, "glassThickness": 1.0, "glassRough": 1.0, "glassReflect": 1.0, "glassDirt": 0.4,
	"daylight": 0.0, "daylightTemp": 5600.0, "daylightAngle": 135.0,
	"isp": 1.0, "hotAge": 0.0,
}

## [min, max, is_integer] for each key. Unknown keys are ignored.
const HARDWARE_SPEC := {
	"deadPixels": [0, 384, true], "weakPixels": [0, 384, true], "stuckPixels": [0, 128, true], "blinkPixels": [0, 128, true],
	"deadClusters": [0, 12, true], "deadRows": [0, 4, true], "deadCols": [0, 4, true], "moduleFail": [0, 4, true],
	"tolerance": [0.0, 2.0, false], "seam": [0.0, 2.0, false], "bloom": [0.0, 2.0, false], "viewAngle": [0.0, 2.0, false],
	"driverIC": [0.0, 2.0, false], "ghosting": [0.0, 2.0, false], "lowDrive": [0.0, 2.0, false],
	"pwmBits": [6, 14, true], "pwmFreq": [120, 720, true], "scanHz": [0, 60, true], "thermal": [0.0, 2.0, false], "heatTau": [0.5, 20.0, false],
	"agingHours": [0, 30000, true], "burnIn": [0.0, 2.0, false], "brightness": [0.1, 1.0, false], "dimMode": [0, 2, true],
	"camera": [0, 1, true], "cameraStrength": [0.0, 2.0, false],
	"irDrop": [0.0, 2.0, false], "ripple": [0.0, 2.0, false], "pwmMode": [0, 2, true], "driverDelay": [0.0, 2.0, false], "responseMs": [0, 150, true],
	"assembly": [0.0, 2.0, false], "mura": [0.0, 2.0, false], "glass": [0.0, 2.0, false], "glassThickness": [0.0, 3.0, false],
	"glassRough": [0.0, 2.0, false], "glassReflect": [0.0, 2.0, false], "glassDirt": [0.0, 2.0, false], "isp": [0.0, 2.0, false], "hotAge": [0.0, 2.0, false],
	"daylight": [0.0, 2.0, false], "daylightTemp": [2500.0, 9000.0, false], "daylightAngle": [0.0, 360.0, false],
}


static func defaults() -> Dictionary:
	return DEFAULT_HARDWARE.duplicate(true)


static func clamp_value(value: Variant, spec: Array) -> Variant:
	var lo: float = float(spec[0])
	var hi: float = float(spec[1])
	var is_int: bool = bool(spec[2])
	var v: float
	match typeof(value):
		TYPE_BOOL:
			v = 1.0 if value else 0.0
		TYPE_INT, TYPE_FLOAT:
			v = float(value)
		TYPE_STRING:
			v = String(value).to_float()
		_:
			v = lo
	if is_nan(v) or is_inf(v):
		v = lo
	v = clampf(v, lo, hi)
	if is_int:
		return int(round(v))
	return round(v * 100.0) / 100.0


static func apply_patch(hardware: Dictionary, patch: Dictionary) -> void:
	for key in HARDWARE_SPEC.keys():
		if not patch.has(key):
			continue
		var value: Variant = patch[key]
		if key == "camera":
			var truthy := false
			match typeof(value):
				TYPE_BOOL:
					truthy = value
				TYPE_INT, TYPE_FLOAT:
					truthy = float(value) > 0.5
				TYPE_STRING:
					truthy = String(value).to_lower() in ["1", "true", "yes"]
			value = 1 if truthy else 0
		hardware[key] = clamp_value(value, HARDWARE_SPEC[key])


static func validate_resolution(width: int, height: int) -> String:
	if width < MODULE_SIZE or height < MODULE_SIZE:
		return "Resolution must be at least %d×%d" % [MODULE_SIZE, MODULE_SIZE]
	if width % MODULE_SIZE != 0 or height % MODULE_SIZE != 0:
		return "Resolution must be a multiple of %d" % MODULE_SIZE
	var mods: int = (width / MODULE_SIZE) * (height / MODULE_SIZE)
	if mods > MAX_MODULES:
		return "Resolution exceeds %d modules" % MAX_MODULES
	return ""


static func mod_counts(resolution: Vector2i) -> Vector2i:
	return Vector2i(resolution.x / MODULE_SIZE, resolution.y / MODULE_SIZE)


static func hardware_spec_for_resolution(width: int, height: int) -> Dictionary:
	if width == DEFAULT_RESOLUTION.x and height == DEFAULT_RESOLUTION.y:
		return HARDWARE_SPEC
	var area_k: float = float(width * height) / float(DEFAULT_RESOLUTION.x * DEFAULT_RESOLUTION.y)
	var mod_k: float = float((width / MODULE_SIZE) * (height / MODULE_SIZE)) / 32.0
	var spec := HARDWARE_SPEC.duplicate(true)
	spec["deadPixels"] = [0, max(1, int(round(384.0 * area_k))), true]
	spec["weakPixels"] = [0, max(1, int(round(384.0 * area_k))), true]
	spec["stuckPixels"] = [0, max(1, int(round(128.0 * area_k))), true]
	spec["blinkPixels"] = [0, max(1, int(round(128.0 * area_k))), true]
	spec["deadClusters"] = [0, max(1, int(round(12.0 * mod_k))), true]
	spec["deadRows"] = [0, max(1, int(round(4.0 * height / float(DEFAULT_RESOLUTION.y)))), true]
	spec["deadCols"] = [0, max(1, int(round(4.0 * width / float(DEFAULT_RESOLUTION.x)))), true]
	spec["moduleFail"] = [0, max(1, int(round(4.0 * mod_k))), true]
	return spec
