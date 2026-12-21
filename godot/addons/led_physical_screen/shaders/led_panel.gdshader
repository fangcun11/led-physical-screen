shader_type canvas_item;
render_mode unshaded;

/* Combined EMIT + PRESENT pass: logical scene texture -> physical LED cell radiance.
   Output is linear panel light divided by u_hdr_scale (RGBA8-friendly HDR storage). */
uniform sampler2D u_scene : filter_linear, repeat_disable;
uniform sampler2D u_bloom : filter_linear, repeat_disable;
uniform vec2 u_grid = vec2(128.0, 256.0);
uniform float u_cell_px = 4.0;
uniform float u_hdr_scale = 4.0;
uniform float u_bloom_strength = 1.0;
uniform float u_seam = 1.0;
uniform float u_tolerance = 1.0;
uniform float u_view_angle = 1.0;
uniform float u_ghosting = 1.0;
uniform float u_mura = 1.0;
uniform float u_assembly = 1.0;
uniform float u_parallax = 0.0;
uniform float u_driver = 1.0;
uniform float u_pwm_bits = 11.0;
uniform float u_pwm_mode = 0.0;
uniform float u_dim_mode = 1.0;
uniform float u_brightness = 1.0;
uniform float u_low_drive = 1.0;
uniform float u_aging_hours = 0.0;
uniform vec4 u_def_a = vec4(0.0);
uniform vec4 u_def_b = vec4(0.0);

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

/* GLSL mat3(SRGB2LED) * v, written explicitly to avoid column-major ambiguity. */
vec3 srgb_to_led(vec3 c) {
	return vec3(
		0.627452 * c.r + 0.329248 * c.g + 0.043299 * c.b,
		0.069109 * c.r + 0.919531 * c.g + 0.011360 * c.b,
		0.016398 * c.r + 0.088030 * c.g + 0.895572 * c.b
	);
}

/* GLSL mat3(LED2SRGB) * v. */
vec3 led_to_srgb(vec3 c) {
	return vec3(
		1.660364 * c.r - 0.587540 * c.g - 0.072822 * c.b,
		-0.124563 * c.r + 1.132911 * c.g - 0.008348 * c.b,
		-0.018157 * c.r - 0.100601 * c.g + 1.118759 * c.b
	);
}

float sd_round_box(vec2 p, vec2 b, float r) {
	vec2 q = abs(p) - b + r;
	return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float bcm_gain(float code, float levels, float tt) {
	if (code < 0.5) {
		return 1.0;
	}
	float acc = 0.0;
	for (int i = 0; i < 6; i++) {
		float u = fract(tt + 0.34 * (float(i) / 5.0 - 0.5));
		float s = u * levels + 0.0001;
		float k = floor(log(s + 1.0) / log(2.0));
		float bitv = mod(floor(code / pow(2.0, k)), 2.0);
		acc += step(0.5, bitv);
	}
	float raw = (acc / 6.0) / (code / levels);
	return clamp(1.0 + (raw - 1.0) * 0.16, 0.82, 1.20);
}

vec3 coarse_scene_rad(vec2 c) {
	vec2 suv = (clamp(c, vec2(0.0), u_grid - vec2(1.0)) + vec2(0.5)) / u_grid;
	vec3 lin = pow(max(texture(u_scene, suv).rgb, vec3(0.0)), vec3(2.2));
	return clamp(srgb_to_led(lin), vec3(0.0), vec3(1.0)) * 4.0 * clamp(u_brightness, 0.1, 1.0);
}

void fragment() {
	/* 0) Refraction parallax, module assembly error and logical cell coordinates. */
	vec2 gp0 = UV * u_grid;
	vec2 tilt = clamp(UV * 2.0 - 1.0, vec2(-1.0), vec2(1.0));
	gp0 -= tilt * u_parallax;
	vec2 m_blk = floor(gp0 / 32.0);
	vec2 local = gp0 - (m_blk + vec2(0.5)) * 32.0;
	float asm_k = clamp(u_assembly, 0.0, 2.0);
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
	vec2 scene_uv = (cell + vec2(0.5)) / u_grid;

	/* 1) Scene sample -> linear light -> LED primary matrix -> dim / grayscale drive. */
	vec3 sc = texture(u_scene, scene_uv).rgb;
	vec3 lin = pow(max(sc, vec3(0.0)), vec3(2.2));
	float dim = clamp(u_brightness, 0.1, 1.0);
	float analog_amt = u_dim_mode < 0.5 ? 1.0 : (u_dim_mode > 1.5 ? 0.35 : 0.0);
	float drive_scale = pow(dim, analog_amt);
	vec3 d = clamp(srgb_to_led(lin), vec3(0.0), vec3(1.0)) * drive_scale;
	d = pow(max(d, vec3(0.0)), vec3(0.96, 1.02, 1.07));

	float levels = max(1.0, pow(2.0, u_pwm_bits) - 1.0);
	if (u_pwm_mode < 0.5) {
		d = floor(d * levels + vec3(0.5)) / levels;
	} else if (u_pwm_mode < 1.5) {
		vec3 gc = floor(d * levels + vec3(0.5));
		vec3 gq = gc / levels;
		float tt = TIME * 57.0 + (1.0 - (1.0 - gp.y / u_grid.y)) * 0.14;
		d = clamp(gq * vec3(bcm_gain(gc.r, levels, tt), bcm_gain(gc.g, levels, tt), bcm_gain(gc.b, levels, tt)), vec3(0.0), vec3(1.12));
	} else {
		vec3 gs = d * levels;
		vec3 f0 = floor(gs);
		vec3 fr = gs - f0;
		float fid = floor(TIME * 60.0);
		vec3 th = vec3(
			hash21(cell + vec2(1.3, 7.1) + vec2(fid * 0.37)),
			hash21(cell + vec2(9.7, 3.3) + vec2(fid * 0.61)),
			hash21(cell + vec2(5.1, 13.9) + vec2(fid * 0.53))
		);
		d = (f0 + step(th, fr)) / levels;
	}

	/* 2) Low-current wavelength drift. */
	float low_r = 1.0 - smoothstep(0.0, 0.16, d.r);
	float low_b = 1.0 - smoothstep(0.0, 0.20, d.b);
	float low_gain = u_low_drive * (1.0 + (1.0 - dim) * analog_amt * 1.5);
	d.g += (d.r * 0.020 * low_r + d.b * 0.030 * low_b) * low_gain;
	d.r += d.b * 0.014 * low_b * low_gain;
	d = clamp(d, vec3(0.0), vec3(1.10));

	/* 3) Driver IC non-ideality: block/column current error, gamma error, leakage. */
	if (u_driver > 0.001) {
		float ic_k = 1.0 + (hash21(vec2(floor(cell.x / 16.0), 77.1)) - 0.5) * 0.014 * u_driver;
		float col_r = 1.0 + (hash21(vec2(cell.x, 11.3)) - 0.5) * 0.032 * u_driver;
		float col_g = 1.0 + (hash21(vec2(cell.x, 23.9)) - 0.5) * 0.026 * u_driver;
		float col_b = 1.0 + (hash21(vec2(cell.x, 37.7)) - 0.5) * 0.034 * u_driver;
		d *= ic_k * vec3(col_r, col_g, col_b);
		float gr = hash21(vec2(cell.x, 5.3)) - 0.5;
		float gg = hash21(vec2(cell.x, 17.9)) - 0.5;
		float gb = hash21(vec2(cell.x, 29.3)) - 0.5;
		d.r = clamp(d.r + d.r * (1.0 - d.r) * gr * 0.14 * u_driver, 0.0, 1.10);
		d.g = clamp(d.g + d.g * (1.0 - d.g) * gg * 0.12 * u_driver, 0.0, 1.10);
		d.b = clamp(d.b + d.b * (1.0 - d.b) * gb * 0.16 * u_driver, 0.0, 1.10);
		float lit = step(0.0006, max(d.r, max(d.g, d.b)));
		d += vec3(0.0022 * u_driver * lit * (0.5 + hash21(vec2(cell.x, 19.1))));
	}

	/* 4) Per-die and per-module manufacturing tolerance. */
	float h_a = hash21(cell + vec2(0.17, 0.31));
	float h_b = hash21(cell + vec2(37.3, 11.7));
	float h_c = hash21(cell + vec2(91.7, 53.9));
	float tol = u_tolerance;
	float cell_bright = 1.0 + (h_a - 0.5) * 0.048 * tol;
	vec3 tint = vec3(
		1.0 + (h_b - 0.5) * 0.032 * tol,
		1.0 + (h_c - 0.5) * 0.026 * tol,
		1.0 + ((h_b * 1.7 + h_c) - 1.0) * 0.042 * tol
	);
	float m_h1 = hash21(m_blk + vec2(11.1, 5.7));
	float m_h2 = hash21(m_blk + vec2(71.3, 23.9));
	float mod_bright = 1.0 + (m_h2 - 0.5) * 0.024 * tol;
	vec3 mod_tint = vec3(
		1.0 + (m_h1 - 0.5) * 0.030 * tol,
		1.0 + (m_h2 - 0.5) * 0.022 * tol,
		1.0 + ((m_h1 + m_h2) - 1.0) * 0.038 * tol
	);

	/* 5) Defect spectrum: rows / cols / module / cluster / subpixels. */
	float row_ok = step(u_def_b.x, hash21(vec2(7.71, cell.y * 1.37 + 0.5)));
	float col_ok = step(u_def_b.y, hash21(vec2(cell.x * 1.91 + 3.3, 11.9)));
	float mod_ok = step(u_def_b.z, hash21(m_blk + vec2(31.7, 17.3)));
	float cl_h = hash21(m_blk + vec2(53.1, 29.7));
	vec2 cl_c = (m_blk + vec2(0.25) + vec2(0.5) * vec2(hash21(m_blk + vec2(5.5, 9.1)), hash21(m_blk + vec2(13.3, 21.9)))) * 32.0;
	float cl_dist = length(cell + vec2(0.5) - cl_c);
	float cluster_ok = (cl_h < u_def_b.w && cl_dist < 2.35) ? 0.0 : 1.0;
	float line_ok = row_ok * col_ok * mod_ok * cluster_ok;

	float s_r = hash21(cell + vec2(53.3, 3.7));
	float s_g = hash21(cell + vec2(57.9, 7.1));
	float s_b = hash21(cell + vec2(61.3, 2.9));
	float st_r = 0.72 + 0.28 * hash21(cell + vec2(59.1, 13.3));
	float st_g = 0.72 + 0.28 * hash21(cell + vec2(63.7, 17.9));
	float st_b = 0.72 + 0.28 * hash21(cell + vec2(67.1, 23.3));
	d.r = max(d.r, s_r < u_def_a.z ? st_r : 0.0);
	d.g = max(d.g, s_g < u_def_a.z ? st_g : 0.0);
	d.b = max(d.b, s_b < u_def_a.z ? st_b : 0.0);

	float dead_r = step(u_def_a.x, hash21(cell + vec2(3.1, 7.7)));
	float dead_g = step(u_def_a.x, hash21(cell + vec2(13.7, 3.1)));
	float dead_b = step(u_def_a.x, hash21(cell + vec2(29.3, 19.7)));
	float w_r = hash21(cell + vec2(41.3, 1.9));
	float w_g = hash21(cell + vec2(43.9, 17.3));
	float w_b = hash21(cell + vec2(47.1, 29.7));
	float weak_r = mix(1.0, 0.26 + 0.36 * w_r, 1.0 - step(u_def_a.y, w_r));
	float weak_g = mix(1.0, 0.26 + 0.36 * w_g, 1.0 - step(u_def_a.y, w_g));
	float weak_b = mix(1.0, 0.26 + 0.36 * w_b, 1.0 - step(u_def_a.y, w_b));

	float b_r = hash21(cell + vec2(71.3, 5.9));
	float b_g = hash21(cell + vec2(73.9, 11.3));
	float b_b = hash21(cell + vec2(79.1, 21.7));
	float act_r = 1.0 - step(u_def_a.w, b_r);
	float act_g = 1.0 - step(u_def_a.w, b_g);
	float act_b = 1.0 - step(u_def_a.w, b_b);
	float ph_r = fract(TIME * (1.4 + b_r * 3.6) + b_r * 31.0);
	float ph_g = fract(TIME * (1.4 + b_g * 3.6) + b_g * 37.0);
	float ph_b = fract(TIME * (1.4 + b_b * 3.6) + b_b * 43.0);
	float gate_r = mix(1.0, smoothstep(0.30, 0.44, ph_r), act_r);
	float gate_g = mix(1.0, smoothstep(0.30, 0.44, ph_g), act_g);
	float gate_b = mix(1.0, smoothstep(0.30, 0.44, ph_b), act_b);
	d *= vec3(dead_r * weak_r * gate_r, dead_g * weak_g * gate_g, dead_b * weak_b * gate_b) * line_ok;

	/* 6) Aging, radiance, view attenuation. */
	float pwm_scale = dim / max(drive_scale, 0.001);
	vec3 age_k = exp(-vec3(u_aging_hours) / vec3(52000.0, 36000.0, 22000.0));
	vec3 rad = d * cell_bright * tint * mod_bright * mod_tint * pwm_scale * 4.0 * age_k;

	/* 7) Mura brightness field. */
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
	rad *= mura_k;

	vec2 ang = gp0 / u_grid - vec2(0.5);
	vec2 mod_tilt = (vec2(hash21(m_blk + vec2(41.3, 3.7)), hash21(m_blk + vec2(67.1, 23.3))) - vec2(0.5)) * 0.050 * u_tolerance;
	vec2 ang_l = ang + mod_tilt;
	float a2 = dot(ang_l, ang_l);
	vec3 view_att = max(vec3(0.35), vec3(
		1.0 - 0.050 * a2 * u_view_angle,
		1.0 - 0.085 * a2 * u_view_angle,
		1.0 - 0.140 * a2 * u_view_angle
	) * (1.0 - 0.035 * a2 * u_view_angle));
	rad *= view_att;

	/* 8) Package, seams, three independent RGB chips, lens and dark die reflections. */
	float cell_px = max(1.0, u_cell_px);
	float c_h1 = hash21(cell + vec2(0.7));
	float c_h2 = hash21(cell + vec2(19.3));
	float c_h3 = hash21(cell + vec2(57.1));
	vec2 cell_jit = (vec2(c_h1, c_h2) - vec2(0.5)) * 0.036 * u_tolerance;

	float dx_mod = abs(fract(gp0.x / 32.0 + 0.5) - 0.5) * 32.0;
	float dy_mod = abs(fract(gp0.y / 32.0 + 0.5) - 0.5) * 32.0;
	float seam_x = 1.0 - smoothstep(0.0, 0.070, dx_mod);
	float seam_y = 1.0 - smoothstep(0.0, 0.055, dy_mod);
	float seam = max(seam_x, seam_y) * clamp(u_seam, 0.0, 2.0);

	float d_pkg = sd_round_box(f - vec2(0.5), vec2(0.478 - 0.018 * seam), 0.078) * cell_px;
	float pkg = 1.0 - smoothstep(-0.75, 0.75, d_pkg);
	float pkg_micro = 0.84 + 0.32 * c_h3;
	vec3 pkg_base = mix(
		vec3(0.0012, 0.0015, 0.0028),
		vec3(0.0058, 0.0070, 0.0112) * pkg_micro * (1.0 - 0.30 * seam),
		pkg
	);
	pkg_base *= mix(1.0, mura_k, 0.35);
	float sheen = 1.0 - smoothstep(0.0, 0.62, length(f - vec2(0.25, 0.75)));
	float mod_sheen = 0.82 + 0.36 * hash21(m_blk + vec2(19.7, 43.1));
	pkg_base += pkg * vec3(0.0038, 0.0052, 0.0090) * sheen * (0.65 + 0.35) * mod_sheen;
	float lead = (1.0 - smoothstep(0.0, 0.042, abs(abs(f.y - 0.5) - 0.368))) * pkg;
	pkg_base += lead * vec3(0.012, 0.014, 0.018) * 1.0;
	float cup_rim = 1.0 - smoothstep(0.0, 0.042, abs(sd_round_box(f - vec2(0.5), vec2(0.365), 0.118)));
	pkg_base += pkg * cup_rim * vec3(0.0026, 0.0032, 0.0048);
	pkg_base *= 0.92 + 0.16 * c_h1;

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

	/* 9) Faint capacitive crosstalk from neighbor cells. */
	vec3 ghost_led = vec3(0.0);
	if (u_ghosting > 0.001) {
		vec3 ghost_row = coarse_scene_rad(cell + vec2(0.0, -1.0));
		vec3 ghost_side = (coarse_scene_rad(cell + vec2(-1.0, 0.0)) + coarse_scene_rad(cell + vec2(1.0, 0.0))) * 0.5;
		ghost_led = (ghost_row * 0.028 + ghost_side * 0.010) * u_ghosting * (0.55 + 0.45 * pkg);
	}

	/* 10) Off-chip epoxy lenses and specular glints. */
	vec3 off_srgb = vec3(0.0105, 0.0028, 0.0038) * m_r
		+ vec3(0.0024, 0.0090, 0.0038) * m_g
		+ vec3(0.0028, 0.0044, 0.0140) * m_b;
	float gl_r = exp(-(pow(q_r.x + 0.02, 2.0) * 180.0 + pow(q_r.y - 0.035, 2.0) * 60.0));
	float gl_g = exp(-(pow(q_g.x + 0.02, 2.0) * 180.0 + pow(q_g.y - 0.035, 2.0) * 60.0));
	float gl_b = exp(-(pow(q_b.x + 0.02, 2.0) * 180.0 + pow(q_b.y - 0.035, 2.0) * 60.0));
	off_srgb += (gl_r * 0.022 * m_r + gl_g * 0.028 * m_g + gl_b * 0.040 * m_b) * 1.05 * vec3(1.0, 1.04, 1.15);

	vec3 col_led = srgb_to_led(pkg_base + off_srgb) + emit + cup + diffuse_led + ghost_led;

	/* 11) HDR bloom from the half-resolution blur viewport. */
	vec3 bloom = pow(max(texture(u_bloom, scene_uv).rgb, vec3(0.0)), vec3(2.2));
	vec3 bloom_led = srgb_to_led(bloom) * u_hdr_scale * u_bloom_strength * (0.78 + 0.22 * (1.0 - pkg));
	col_led += bloom_led;
	col_led *= 1.0 - 0.15 * seam;

	vec3 lin_srgb = max(led_to_srgb(col_led), vec3(0.0));
	COLOR = vec4(lin_srgb / u_hdr_scale, 1.0);
}
