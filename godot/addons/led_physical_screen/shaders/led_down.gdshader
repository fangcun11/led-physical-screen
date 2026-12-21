shader_type canvas_item;
render_mode unshaded;

/* Bloom downsample: 2x2 box average (Web DOWN_FRAG). */
uniform sampler2D u_src : filter_nearest, repeat_disable;
uniform vec2 u_src_texel = vec2(0.0078125, 0.00390625);

void fragment() {
	vec2 lo = clamp(UV - u_src_texel * 0.5, vec2(0.0) + u_src_texel * 0.5, vec2(1.0) - u_src_texel * 0.5);
	vec2 hi = clamp(UV + u_src_texel * 0.5, vec2(0.0) + u_src_texel * 0.5, vec2(1.0) - u_src_texel * 0.5);
	vec3 c = 0.25 * (
		texture(u_src, lo).rgb +
		texture(u_src, vec2(hi.x, lo.y)).rgb +
		texture(u_src, vec2(lo.x, hi.y)).rgb +
		texture(u_src, hi).rgb
	);
	COLOR = vec4(c, 1.0);
}
