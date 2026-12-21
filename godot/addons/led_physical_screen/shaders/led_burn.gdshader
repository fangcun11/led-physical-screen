shader_type canvas_item;
render_mode unshaded;

/* Burn-in accumulation pass: burn = min(1, prev + linear(scene) * rate). */
uniform sampler2D u_scene : filter_linear, repeat_disable;
uniform sampler2D u_prev_burn : filter_nearest, repeat_disable;
uniform float u_rate = 0.0;
uniform float u_clear = 0.0;

void fragment() {
	vec3 b = vec3(0.0);
	if (u_clear < 0.5) {
		vec3 sc = texture(u_scene, UV).rgb;
		vec3 lin = pow(max(sc, vec3(0.0)), vec3(2.2));
		vec3 prev = texture(u_prev_burn, UV).rgb;
		b = clamp(prev + lin * u_rate, vec3(0.0), vec3(1.0));
	}
	COLOR = vec4(b, 1.0);
}
