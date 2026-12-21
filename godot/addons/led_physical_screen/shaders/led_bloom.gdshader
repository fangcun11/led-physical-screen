shader_type canvas_item;
render_mode unshaded;

uniform sampler2D u_source : filter_linear, repeat_disable;
uniform vec2 u_source_texel = vec2(0.0078125, 0.00390625);

/* 2D 13-tap Gaussian approximation of the multi-level LED bloom PSF. */
void fragment() {
	vec2 uv = UV;
	vec2 t = u_source_texel;
	vec3 c = texture(u_source, uv).rgb * 0.22;
	c += (texture(u_source, uv + vec2(t.x * 1.5, 0.0)).rgb
		+ texture(u_source, uv - vec2(t.x * 1.5, 0.0)).rgb
		+ texture(u_source, uv + vec2(0.0, t.y * 1.5)).rgb
		+ texture(u_source, uv - vec2(0.0, t.y * 1.5)).rgb) * 0.09;
	c += (texture(u_source, uv + vec2(t.x * 3.2, t.y * 1.6)).rgb
		+ texture(u_source, uv + vec2(-t.x * 3.2, t.y * 1.6)).rgb
		+ texture(u_source, uv + vec2(t.x * 3.2, -t.y * 1.6)).rgb
		+ texture(u_source, uv + vec2(-t.x * 3.2, -t.y * 1.6)).rgb) * 0.055;
	c += (texture(u_source, uv + vec2(t.x * 4.2, 0.0)).rgb
		+ texture(u_source, uv - vec2(t.x * 4.2, 0.0)).rgb) * 0.055;
	c += (texture(u_source, uv + vec2(0.0, t.y * 4.0)).rgb
		+ texture(u_source, uv - vec2(0.0, t.y * 4.0)).rgb) * 0.045;
	COLOR = vec4(c, 1.0);
}
