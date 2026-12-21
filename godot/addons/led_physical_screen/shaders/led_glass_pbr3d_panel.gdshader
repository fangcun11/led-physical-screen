shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_opaque;

/* LED panel plane behind the 3D cover glass. Samples the PRESENT pass texture and writes
   the final sRGB image (same tone map + gamma as the 2D GLASS pass) so it can serve both
   as a backdrop for refraction and as the direct output when the glass is disabled. */

uniform sampler2D u_panel : filter_linear, repeat_disable;
uniform float u_hdr_scale = 4.0;
uniform float u_exposure = 0.45;

vec3 tone_map(vec3 x) {
	float a = 0.58;
	vec3 y = a + (1.0 - a) * (1.0 - exp(-(max(x, vec3(a)) - vec3(a)) / (1.0 - a)));
	return mix(x, y, step(vec3(a), x));
}

void fragment() {
	vec3 lin = texture(u_panel, UV).rgb * u_hdr_scale;
	vec3 mapped = tone_map(max(lin, vec3(0.0)) * u_exposure);
	ALBEDO = pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));
	ALPHA = 1.0;
}
