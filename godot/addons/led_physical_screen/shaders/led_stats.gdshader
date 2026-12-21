shader_type canvas_item;
render_mode unshaded;

/* Scene load statistics: one output texel per 32x32 module.
   RGBA = sqrt(module average linear luminance, R, G, B); CPU decodes squares.
   Output viewport size = (modsX, modsY) = (grid/32). */
uniform sampler2D u_scene : filter_linear, repeat_disable;
uniform vec2 u_mods = vec2(4.0, 8.0);

void fragment() {
	vec2 mod_cell = floor(UV * u_mods);
	vec3 acc = vec3(0.0);
	float acc_lum = 0.0;
	for (int j = 0; j < 16; j++) {
		for (int i = 0; i < 16; i++) {
			vec2 sample_uv = (mod_cell + (vec2(float(i), float(j)) + vec2(0.5)) / 16.0) / u_mods;
			vec3 sc = texture(u_scene, sample_uv).rgb;
			vec3 lin = pow(max(sc, vec3(0.0)), vec3(2.2));
			acc += lin;
			acc_lum += dot(lin, vec3(0.2126, 0.7152, 0.0722));
		}
	}
	vec3 lin_avg = acc / 256.0;
	float lum_avg = acc_lum / 256.0;
	COLOR = vec4(
		sqrt(clamp(lum_avg, 0.0, 1.0)),
		sqrt(clamp(lin_avg.r, 0.0, 1.0)),
		sqrt(clamp(lin_avg.g, 0.0, 1.0)),
		sqrt(clamp(lin_avg.b, 0.0, 1.0))
	);
}
