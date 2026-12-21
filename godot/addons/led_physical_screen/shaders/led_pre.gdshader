shader_type canvas_item;
render_mode unshaded;

/* Bloom pre-pass: 2x2 box downsample + highlight threshold / knee (Web PRE_FRAG). */
uniform sampler2D u_src : filter_nearest, repeat_disable;
uniform vec2 u_src_texel = vec2(0.0078125, 0.00390625);
uniform float u_thr = 0.5;
uniform float u_knee = 0.25;

void fragment() {
	vec2 lo = clamp(UV - u_src_texel * 0.5, vec2(0.0) + u_src_texel * 0.5, vec2(1.0) - u_src_texel * 0.5);
	vec2 hi = clamp(UV + u_src_texel * 0.5, vec2(0.0) + u_src_texel * 0.5, vec2(1.0) - u_src_texel * 0.5);
	vec3 c = 0.25 * (
		texture(u_src, lo).rgb +
		texture(u_src, vec2(hi.x, lo.y)).rgb +
		texture(u_src, vec2(lo.x, hi.y)).rgb +
		texture(u_src, hi).rgb
	);
	float lum = dot(c, vec3(0.299, 0.587, 0.114));
	float k = smoothstep(u_thr, u_thr + u_knee, lum);
	COLOR = vec4(c * k, 1.0);
}
