shader_type canvas_item;
render_mode unshaded;

/* Row-scan reveal pass (Web composeScan port): rows switch to pending frame as the
   scan line passes; columns skew to the right by driverDelay. */
uniform sampler2D u_pending : filter_nearest, repeat_disable;
uniform sampler2D u_prev_shown : filter_nearest, repeat_disable;
uniform vec2 u_grid = vec2(128.0, 256.0);
uniform float u_delta = 0.0;
uniform float u_change_phase = 0.0;
uniform float u_skew_rows = 0.0;
uniform float u_full = 0.0;

void fragment() {
	if (u_full > 0.5) {
		COLOR = texture(u_pending, UV);
	} else {
		vec2 cell = floor(UV * u_grid);
		float y_frac = cell.y / u_grid.y;
		float pos = y_frac - (u_skew_rows * cell.x) / (u_grid.x * u_grid.y);
		float d = fract(pos - u_change_phase);
		if (d <= u_delta) {
			COLOR = texture(u_pending, UV);
		} else {
			COLOR = texture(u_prev_shown, UV);
		}
	}
}
