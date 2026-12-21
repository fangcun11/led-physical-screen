shader_type canvas_item;
render_mode unshaded;

/* Separable Gaussian blur, 9-tap weights matching Web BLUR_FRAG. */
uniform sampler2D u_src : filter_nearest, repeat_disable;
uniform vec2 u_src_texel = vec2(0.015625, 0.0078125);
uniform vec2 u_dir = vec2(1.0, 0.0);

vec3 tap(vec2 uv) {
	vec2 edge = u_src_texel * 0.5;
	return texture(u_src, clamp(uv, edge, vec2(1.0) - edge)).rgb;
}

void fragment() {
	vec2 step_uv = u_dir * u_src_texel;
	vec3 c = tap(UV) * 0.227027;
	c += (tap(UV + step_uv) + tap(UV - step_uv)) * 0.1945946;
	c += (tap(UV + step_uv * 2.0) + tap(UV - step_uv * 2.0)) * 0.1216216;
	c += (tap(UV + step_uv * 3.0) + tap(UV - step_uv * 3.0)) * 0.054054;
	c += (tap(UV + step_uv * 4.0) + tap(UV - step_uv * 4.0)) * 0.016216;
	COLOR = vec4(c, 1.0);
}
