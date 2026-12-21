shader_type canvas_item;
render_mode unshaded;

/* PRESENT pass (Web src/shaders/present.js port):
   refraction parallax at analytic LED coordinates, 32x32 module assembly error, Mura,
   view-angle attenuation, package / lead-frame / reflector cup, three independent RGB
   dies with placement tolerance, capacitive crosstalk, 4-level HDR bloom and colorimetric
   conversion -> linear HDR panel light (stored / u_hdr_scale). */

uniform sampler2D u_emit : filter_nearest, repeat_disable;
uniform sampler2D u_b1 : filter_linear, repeat_disable;
uniform sampler2D u_b2 : filter_linear, repeat_disable;
uniform sampler2D u_b3 : filter_linear, repeat_disable;
uniform sampler2D u_b4 : filter_linear, repeat_disable;

uniform vec2 u_phys = vec2(336.0, 672.0);
uniform vec2 u_grid = vec2(128.0, 256.0);
uniform float u_hdr_scale = 4.0;
uniform float u_ambient = 0.55;
uniform float u_bloom = 1.0;
uniform float u_ghosting = 1.0;
uniform float u_seam = 1.0;
uniform float u_view_angle = 1.0;
uniform float u_tolerance = 1.0;
uniform float u_assembly = 1.0;
uniform float u_mura = 1.0;
uniform float u_parallax = 0.0;


float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

vec3 srgb_to_led(vec3 c) {
	return vec3(
		0.627452 * c.r + 0.329248 * c.g + 0.043299 * c.b,
		0.069109 * c.r + 0.919531 * c.g + 0.011360 * c.b,
		0.016398 * c.r + 0.088030 * c.g + 0.895572 * c.b
	);
}

vec3 led_to_srgb(vec3 c) {
	return vec3(
		1.660364 * c.r - 0.587540 * c.g - 0.072822 * c.b,
		-0.124563 * c.r + 1.132911 * c.g - 0.008348 * c.b,
		-0.018157 * c.r - 0.100601 * c.g + 1.118759 * c.b
	);
}

float sd_round_box(vec2 p, vec2 b, float r) {
	vec2 q = abs(p) - b + r;
	return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

vec3 emit_at(vec2 c) {
	vec2 cc = clamp(c, vec2(0.0), u_grid - vec2(1.0));
	return texture(u_emit, (cc + vec2(0.5)) / u_grid).rgb * u_hdr_scale;
}

void fragment() {
	float cell_px = max(1.0, u_phys.x / u_grid.x);
	vec2 gp_base = UV * u_grid;
	vec2 screen_tilt = clamp(UV * 2.0 - 1.0, vec2(-1.0), vec2(1.0));
	vec2 gp0 = gp_base - screen_tilt * u_parallax;
	vec2 m_blk = floor(gp0 / 32.0);

	/* 32x32 module assembly error: translation / slight rotation / height scale. */
	float asm_k = clamp(u_assembly, 0.0, 2.0);
	vec2 local = gp0 - (m_blk + vec2(0.5)) * 32.0;
	vec2 m_off = (vec2(hash21(m_blk + vec2(83.1, 7.3)), hash21(m_blk + vec2(47.9, 31.7))) - vec2(0.5)) * 0.085 * asm_k;
	float m_rot = (hash21(m_blk + vec2(61.3, 19.1)) - 0.5) * 0.0055 * asm_k;
	float m_scale = 1.0 + (hash21(m_blk + vec2(29.3, 53.7)) - 0.5) * 0.0028 * asm_k;
	float mcr = cos(m_rot);
	float msr = sin(m_rot);
	vec2 lp = local - m_off;
	vec2 lr = vec2(mcr * lp.x - msr * lp.y, msr * lp.x + mcr * lp.y) / m_scale;
	lr = clamp(lr, vec2(-15.98), vec2(15.98));
	vec2 gp = clamp((m_blk + vec2(0.5)) * 32.0 + lr, vec2(0.0), u_grid - vec2(0.001));
	vec2 cell = clamp(floor(gp), vec2(0.0), u_grid - vec2(1.0));
	vec2 f = fract(gp);

	/* Local pressure / Mura brightness field. */
	float mura_amt = clamp(u_mura, 0.0, 2.0);
	float mura_k = 1.0;
	if (mura_amt > 0.001) {
		float cloud = sin(gp0.x * 0.085 + 1.7) * sin(gp0.y * 0.061 + 0.4)
			+ 0.55 * sin(gp0.x * 0.19 - gp0.y * 0.12 + 2.2);
		float m_h = hash21(m_blk + vec2(73.9, 11.3));
		vec2 m_c = (m_blk + vec2(0.25) + vec2(0.5) * vec2(hash21(m_blk + vec2(9.1, 27.7)), hash21(m_blk + vec2(33.3, 14.9)))) * 32.0;
		vec2 md = (gp0 - m_c) * vec2(1.0, 1.45);
		float m_blob = exp(-dot(md, md) / (34.0 + 70.0 * m_h));
		float spot = smoothstep(0.26, 0.92, m_h) * m_blob * mura_amt;
		mura_k += cloud * 0.010 * mura_amt;
		mura_k *= 1.0 - 0.095 * spot;
		float ring = smoothstep(0.0, 0.3, m_h) * (1.0 - smoothstep(0.3, 0.62, m_h));
		mura_k += 0.026 * ring * exp(-dot(gp0 - m_c, gp0 - m_c) / 90.0) * mura_amt;
	}
	mura_k = max(0.45, mura_k);

	vec3 rad = emit_at(cell) * mura_k;

	/* Row / column capacitive crosstalk afterglow from real EMIT neighbours. */
	vec3 ghost_row = emit_at(cell + vec2(0.0, -1.0));
	vec3 ghost_side = (emit_at(cell + vec2(-1.0, 0.0)) + emit_at(cell + vec2(1.0, 0.0))) * 0.5;

	/* Viewing angle: different R/G/B directivity + per-module tilt. */
	vec2 ang = gp0 / u_grid - vec2(0.5);
	vec2 mod_tilt = (vec2(hash21(m_blk + vec2(41.3, 3.7)), hash21(m_blk + vec2(67.1, 23.3))) - vec2(0.5)) * 0.050 * u_tolerance;
	vec2 ang_l = ang + mod_tilt;
	float a2 = dot(ang_l, ang_l);
	float va_k = u_view_angle;
	vec3 view_att = max(vec3(0.35), vec3(
		1.0 - 0.050 * a2 * va_k,
		1.0 - 0.085 * a2 * va_k,
		1.0 - 0.140 * a2 * va_k
	) * (1.0 - 0.035 * a2 * va_k));
	rad *= view_att;

	/* Per-die placement offset and package variation. */
	float c_h1 = hash21(cell + vec2(0.7));
	float c_h2 = hash21(cell + vec2(19.3));
	float c_h3 = hash21(cell + vec2(57.1));
	vec2 cell_jit = (vec2(c_h1, c_h2) - vec2(0.5)) * 0.036 * u_tolerance;

	/* 32x32 module seams. */
	float dx_mod = abs(fract(gp0.x / 32.0 + 0.5) - 0.5) * 32.0;
	float dy_mod = abs(fract(gp0.y / 32.0 + 0.5) - 0.5) * 32.0;
	float seam_x = 1.0 - smoothstep(0.0, 0.070, dx_mod);
	float seam_y = 1.0 - smoothstep(0.0, 0.055, dy_mod);
	float seam = max(seam_x, seam_y) * clamp(u_seam, 0.0, 2.0);

	/* Black grille + single SMD package. */
	float d_pkg = sd_round_box(f - vec2(0.5), vec2(0.478 - 0.018 * seam), 0.078) * cell_px;
	float pkg = 1.0 - smoothstep(-0.75, 0.75, d_pkg);
	float pkg_micro = 0.84 + 0.32 * c_h3;
	vec3 base = mix(
		vec3(0.0012, 0.0015, 0.0028),
		vec3(0.0058, 0.0070, 0.0112) * pkg_micro * (1.0 - 0.30 * seam),
		pkg
	);
	base *= mix(1.0, mura_k, 0.35);
	float sheen = 1.0 - smoothstep(0.0, 0.62, length(f - vec2(0.25, 0.75)));
	float mod_sheen = 0.82 + 0.36 * hash21(m_blk + vec2(19.7, 43.1));
	base += pkg * vec3(0.0038, 0.0052, 0.0090) * sheen * (0.65 + 0.70 * u_ambient) * mod_sheen;
	float lead = (1.0 - smoothstep(0.0, 0.042, abs(abs(f.y - 0.5) - 0.368))) * pkg;
	base += lead * vec3(0.012, 0.014, 0.018) * (0.8 + 0.5 * u_ambient);
	float cup_rim = 1.0 - smoothstep(0.0, 0.042, abs(sd_round_box(f - vec2(0.5), vec2(0.365), 0.118)));
	base += pkg * cup_rim * vec3(0.0026, 0.0032, 0.0048);
	base *= 0.92 + 0.16 * c_h1;

	/* Three independent chips (R | G | B) with placement tolerance and view parallax. */
	float cw = 0.120;
	float ch = 0.226;
	float cr = 0.108;
	vec2 par = ang_l * vec2(0.026, 0.014);
	vec2 j_r = cell_jit + (vec2(hash21(cell + vec2(3.1)), hash21(cell + vec2(7.7))) - vec2(0.5)) * 0.016 * u_tolerance;
	vec2 j_g = cell_jit + (vec2(hash21(cell + vec2(11.3)), hash21(cell + vec2(13.9))) - vec2(0.5)) * 0.016 * u_tolerance;
	vec2 j_b = cell_jit + (vec2(hash21(cell + vec2(17.7)), hash21(cell + vec2(23.1))) - vec2(0.5)) * 0.016 * u_tolerance;
	vec2 q_r = f - vec2(0.191, 0.5) - j_r - par;
	vec2 q_g = f - vec2(0.500, 0.5) - j_g - par;
	vec2 q_b = f - vec2(0.809, 0.5) - j_b - par;

	float m_r = 1.0 - smoothstep(-0.65, 0.65, sd_round_box(q_r, vec2(cw, ch), cr) * cell_px);
	float m_g = 1.0 - smoothstep(-0.65, 0.65, sd_round_box(q_g, vec2(cw, ch), cr) * cell_px);
	float m_b = 1.0 - smoothstep(-0.65, 0.65, sd_round_box(q_b, vec2(cw, ch), cr) * cell_px);

	float core_r = exp(-(q_r.x * q_r.x * 80.0 + q_r.y * q_r.y * 26.0));
	float core_g = exp(-(q_g.x * q_g.x * 80.0 + q_g.y * q_g.y * 26.0));
	float core_b = exp(-(q_b.x * q_b.x * 80.0 + q_b.y * q_b.y * 26.0));
	vec3 core = vec3(core_r, core_g, core_b);

	float lens_r = exp(-(q_r.x * q_r.x * 22.0 + q_r.y * q_r.y * 8.0)) * (0.90 + 0.20 * c_h1);
	float lens_g = exp(-(q_g.x * q_g.x * 22.0 + q_g.y * q_g.y * 8.0)) * (0.90 + 0.20 * c_h2);
	float lens_b = exp(-(q_b.x * q_b.x * 22.0 + q_b.y * q_b.y * 8.0)) * (0.90 + 0.20 * c_h3);
	vec3 lens = vec3(lens_r, lens_g, lens_b);

	vec3 emit = vec3(m_r * rad.r, m_g * rad.g, m_b * rad.b) * (0.82 + 0.62 * core);
	vec3 cup = vec3(rad.r * lens_r, rad.g * lens_g, rad.b * lens_b) * 0.58;
	float lens_radial = 0.68 + 0.32 * smoothstep(0.02, 0.46, length(f - vec2(0.5)));
	vec3 diffuse_led = pkg * rad * 0.42 * lens_radial;

	vec3 ghost_led = (ghost_row * 0.028 + ghost_side * 0.010) * u_ghosting * (0.55 + 0.45 * pkg);

	/* Unlit dark epoxy lens + specular glint. */
	vec3 off_srgb = vec3(0.0105, 0.0028, 0.0038) * m_r
		+ vec3(0.0024, 0.0090, 0.0038) * m_g
		+ vec3(0.0028, 0.0044, 0.0140) * m_b;
	float gl_r = exp(-(pow(q_r.x + 0.02, 2.0) * 180.0 + pow(q_r.y - 0.035, 2.0) * 60.0));
	float gl_g = exp(-(pow(q_g.x + 0.02, 2.0) * 180.0 + pow(q_g.y - 0.035, 2.0) * 60.0));
	float gl_b = exp(-(pow(q_b.x + 0.02, 2.0) * 180.0 + pow(q_b.y - 0.035, 2.0) * 60.0));
	off_srgb += (gl_r * 0.022 * m_r + gl_g * 0.028 * m_g + gl_b * 0.040 * m_b) * (0.6 + 0.7 * u_ambient) * vec3(1.0, 1.04, 1.15);

	vec3 col_led = srgb_to_led(base + off_srgb) + emit + cup + diffuse_led + ghost_led;

	/* 4-level HDR bloom: tight halo -> mid -> wide scatter. */
	vec2 uv_cell = clamp((cell + f) / u_grid, vec2(0.0), vec2(1.0));
	vec3 bloom = texture(u_b1, uv_cell).rgb * 0.24
		+ texture(u_b2, uv_cell).rgb * 0.17
		+ texture(u_b3, uv_cell).rgb * 0.10
		+ texture(u_b4, uv_cell).rgb * 0.055;
	bloom *= u_bloom;
	col_led += bloom * u_hdr_scale * (0.78 + 0.22 * (1.0 - pkg));
	col_led *= 1.0 - 0.15 * seam;

	vec3 lin_srgb = max(led_to_srgb(col_led), vec3(0.0));
	COLOR = vec4(lin_srgb / u_hdr_scale, 1.0);
}
