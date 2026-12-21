shader_type canvas_item;
render_mode unshaded;

/* EMIT pass (Web src/shaders/emit.js port):
   driver IC / grayscale drive (PWM / BCM / scrambled) / low-current drift / burn-in /
   defects / per-die & module tolerance / 2D thermal field / IR drop / ripple /
   aging / response trailing -> linear LED-domain HDR radiance (stored / u_hdr_scale). */

uniform sampler2D u_scene : filter_nearest, repeat_disable;
uniform sampler2D u_burn : filter_nearest, repeat_disable;
uniform sampler2D u_prev_emit : filter_nearest, repeat_disable;
uniform sampler2D u_mod_state : filter_nearest, repeat_disable;

uniform vec2 u_heat = vec2(0.0);        // x: global avg heat, y: power rail transient
uniform vec2 u_grid = vec2(128.0, 256.0);
uniform float u_mod_cols = 4.0;
uniform float u_mod_count = 32.0;
uniform float u_hdr_scale = 4.0;
uniform float u_thermal = 1.0;
uniform float u_driver = 1.0;
uniform float u_pwm_levels = 2047.0;
uniform float u_pwm_mode = 0.0;
uniform float u_burn_amt = 0.62;
uniform float u_time = 2.0;
uniform float u_dim = 1.0;
uniform float u_dim_mode = 1.0;
uniform float u_age = 0.0;
uniform float u_ir_drop = 1.0;
uniform float u_ripple = 1.0;
uniform float u_resp_ms = 30.0;
uniform float u_dt = 0.0;
uniform vec4 u_def_a = vec4(0.0);
uniform vec4 u_def_b = vec4(0.0);
uniform vec2 u_tol = vec2(1.0, 1.0);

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

/* BCM sub-field: instantaneous brightness gain in a short exposure window. */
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

void fragment() {
	vec2 cell = floor(UV * u_grid);
	vec2 cell_uv = (cell + vec2(0.5)) / u_grid;
	vec3 sc = texture(u_scene, cell_uv).rgb;
	vec3 lin = pow(max(sc, vec3(0.0)), vec3(2.2));
	vec2 fip = cell;

	/* 0) System brightness / dimming strategy. */
	float dim = clamp(u_dim, 0.05, 1.0);
	float analog_amt = u_dim_mode < 0.5 ? 1.0 : (u_dim_mode > 1.5 ? 0.35 : 0.0);
	float drive_scale = pow(dim, analog_amt);

	/* 1) sRGB -> native LED primaries. */
	vec3 d = clamp(srgb_to_led(lin), vec3(0.0), vec3(1.0)) * drive_scale;
	d = pow(max(d, vec3(0.0)), vec3(0.96, 1.02, 1.07));

	/* 2) Grayscale drive: PWM / BCM sub-field / scrambled PWM. */
	float levels = max(1.0, u_pwm_levels);
	if (u_pwm_mode < 0.5) {
		d = floor(d * levels + vec3(0.5)) / levels;
	} else if (u_pwm_mode < 1.5) {
		vec3 gc = floor(d * levels + vec3(0.5));
		vec3 gq = gc / levels;
		float tt = u_time * 57.0 + (1.0 - (u_grid.y - 1.0 - fip.y) / u_grid.y) * 0.14;
		vec3 b_gain = vec3(
			bcm_gain(gc.r, levels, tt),
			bcm_gain(gc.g, levels, tt),
			bcm_gain(gc.b, levels, tt)
		);
		d = clamp(gq * b_gain, vec3(0.0), vec3(1.12));
	} else {
		vec3 gs = d * levels;
		vec3 f0 = floor(gs);
		vec3 fr = gs - f0;
		float fid = floor(u_time * 60.0);
		vec3 th = vec3(
			hash21(fip + vec2(1.3, 7.1) + vec2(fid * 0.37)),
			hash21(fip + vec2(9.7, 3.3) + vec2(fid * 0.61)),
			hash21(fip + vec2(5.1, 13.9) + vec2(fid * 0.53))
		);
		d = (f0 + step(th, fr)) / levels;
	}

	/* 3) Low-current wavelength drift. */
	float low_r = 1.0 - smoothstep(0.0, 0.16, d.r);
	float low_b = 1.0 - smoothstep(0.0, 0.20, d.b);
	float low_gain = u_tol.y * (1.0 + (1.0 - dim) * analog_amt * 1.5);
	d.g += (d.r * 0.020 * low_r + d.b * 0.030 * low_b) * low_gain;
	d.r += d.b * 0.014 * low_b * low_gain;
	d = clamp(d, vec3(0.0), vec3(1.10));

	/* 3b) Burn-in / image retention. */
	vec3 burn = texture(u_burn, cell_uv).rgb;
	d = max(d, srgb_to_led(burn) * u_burn_amt);

	/* 3c) Driver IC non-ideality: block gain, column current error, gamma error, leakage. */
	if (u_driver > 0.001) {
		float ic_k = 1.0 + (hash21(vec2(floor(fip.x / 16.0), 77.1)) - 0.5) * 0.014 * u_driver;
		float col_r = 1.0 + (hash21(vec2(fip.x, 11.3)) - 0.5) * 0.032 * u_driver;
		float col_g = 1.0 + (hash21(vec2(fip.x, 23.9)) - 0.5) * 0.026 * u_driver;
		float col_b = 1.0 + (hash21(vec2(fip.x, 37.7)) - 0.5) * 0.034 * u_driver;
		d *= ic_k * vec3(col_r, col_g, col_b);
		float gr = hash21(vec2(fip.x, 5.3)) - 0.5;
		float gg = hash21(vec2(fip.x, 17.9)) - 0.5;
		float gb = hash21(vec2(fip.x, 29.3)) - 0.5;
		d.r = clamp(d.r + d.r * (1.0 - d.r) * gr * 0.14 * u_driver, 0.0, 1.10);
		d.g = clamp(d.g + d.g * (1.0 - d.g) * gg * 0.12 * u_driver, 0.0, 1.10);
		d.b = clamp(d.b + d.b * (1.0 - d.b) * gb * 0.16 * u_driver, 0.0, 1.10);
		float lit = step(0.0006, max(d.r, max(d.g, d.b)));
		d += vec3(0.0022 * u_driver * lit * (0.5 + hash21(vec2(fip.x, 19.1))));
	}

	/* 4) Per-die and per-module manufacturing tolerance. */
	float h_a = hash21(fip + vec2(0.17, 0.31));
	float h_b = hash21(fip + vec2(37.3, 11.7));
	float h_c = hash21(fip + vec2(91.7, 53.9));
	float tol = u_tol.x;
	float cell_bright = 1.0 + (h_a - 0.5) * 0.048 * tol;
	vec3 tint = vec3(
		1.0 + (h_b - 0.5) * 0.032 * tol,
		1.0 + (h_c - 0.5) * 0.026 * tol,
		1.0 + ((h_b * 1.7 + h_c) - 1.0) * 0.042 * tol
	);

	vec2 m_idx = floor(fip / 32.0);
	float m_h1 = hash21(m_idx + vec2(11.1, 5.7));
	float m_h2 = hash21(m_idx + vec2(71.3, 23.9));
	float mod_bright = 1.0 + (m_h2 - 0.5) * 0.024 * tol;
	vec3 mod_tint = vec3(
		1.0 + (m_h1 - 0.5) * 0.030 * tol,
		1.0 + (m_h2 - 0.5) * 0.022 * tol,
		1.0 + ((m_h1 + m_h2) - 1.0) * 0.038 * tol
	);

	/* 5) Defect spectrum. */
	float row_ok = step(u_def_b.x, hash21(vec2(7.71, fip.y * 1.37 + 0.5)));
	float col_ok = step(u_def_b.y, hash21(vec2(fip.x * 1.91 + 3.3, 11.9)));
	float mod_ok = step(u_def_b.z, hash21(m_idx + vec2(31.7, 17.3)));
	float cl_h = hash21(m_idx + vec2(53.1, 29.7));
	vec2 cl_c = (m_idx + vec2(0.25) + vec2(0.5) * vec2(hash21(m_idx + vec2(5.5, 9.1)), hash21(m_idx + vec2(13.3, 21.9)))) * 32.0;
	float cl_dist = length(fip + vec2(0.5) - cl_c);
	float cluster_ok = (cl_h < u_def_b.w && cl_dist < 2.35) ? 0.0 : 1.0;
	float line_ok = row_ok * col_ok * mod_ok * cluster_ok;

	float s_r = hash21(fip + vec2(53.3, 3.7));
	float s_g = hash21(fip + vec2(57.9, 7.1));
	float s_b = hash21(fip + vec2(61.3, 2.9));
	float st_r = 0.72 + 0.28 * hash21(fip + vec2(59.1, 13.3));
	float st_g = 0.72 + 0.28 * hash21(fip + vec2(63.7, 17.9));
	float st_b = 0.72 + 0.28 * hash21(fip + vec2(67.1, 23.3));
	d.r = max(d.r, s_r < u_def_a.z ? st_r : 0.0);
	d.g = max(d.g, s_g < u_def_a.z ? st_g : 0.0);
	d.b = max(d.b, s_b < u_def_a.z ? st_b : 0.0);

	float dead_r = step(u_def_a.x, hash21(fip + vec2(3.1, 7.7)));
	float dead_g = step(u_def_a.x, hash21(fip + vec2(13.7, 3.1)));
	float dead_b = step(u_def_a.x, hash21(fip + vec2(29.3, 19.7)));
	float w_r = hash21(fip + vec2(41.3, 1.9));
	float w_g = hash21(fip + vec2(43.9, 17.3));
	float w_b = hash21(fip + vec2(47.1, 29.7));
	float weak_r = mix(1.0, 0.26 + 0.36 * w_r, 1.0 - step(u_def_a.y, w_r));
	float weak_g = mix(1.0, 0.26 + 0.36 * w_g, 1.0 - step(u_def_a.y, w_g));
	float weak_b = mix(1.0, 0.26 + 0.36 * w_b, 1.0 - step(u_def_a.y, w_b));

	float b_r = hash21(fip + vec2(71.3, 5.9));
	float b_g = hash21(fip + vec2(73.9, 11.3));
	float b_b = hash21(fip + vec2(79.1, 21.7));
	float act_r = 1.0 - step(u_def_a.w, b_r);
	float act_g = 1.0 - step(u_def_a.w, b_g);
	float act_b = 1.0 - step(u_def_a.w, b_b);
	float ph_r = fract(u_time * (1.4 + b_r * 3.6) + b_r * 31.0);
	float ph_g = fract(u_time * (1.4 + b_g * 3.6) + b_g * 37.0);
	float ph_b = fract(u_time * (1.4 + b_b * 3.6) + b_b * 43.0);
	float gate_r = mix(1.0, smoothstep(0.30, 0.44, ph_r), act_r);
	float gate_g = mix(1.0, smoothstep(0.30, 0.44, ph_g), act_g);
	float gate_b = mix(1.0, smoothstep(0.30, 0.44, ph_b), act_b);
	d *= vec3(dead_r * weak_r * gate_r, dead_g * weak_g * gate_g, dead_b * weak_b * gate_b) * line_ok;

	/* 6) 2D module thermal field + power distribution. */
	float mod_index = m_idx.y * u_mod_cols + m_idx.x;
	vec2 mod_uv = vec2((mod_index + 0.5) / max(u_mod_count, 1.0), 0.5);
	vec3 ms = texture(u_mod_state, mod_uv).xyz;
	float th_k = u_thermal;
	float h_slow = ms.x;
	float h_fast = u_heat.y;
	float load_eff = clamp(0.55 * h_fast + 0.45 * h_slow, 0.0, 1.3);
	vec3 thermal = vec3(1.0 - 0.022 * h_slow * th_k, 1.0 - 0.040 * h_slow * th_k, 1.0 - 0.058 * h_slow * th_k);
	float droop = 1.0 - 0.042 * load_eff * th_k;

	float sag = max(ms.y, 0.0) * u_ir_drop;
	float ir_k = max(0.35, 1.0 - 0.105 * sag);
	vec3 ir_tint = vec3(1.0, 1.0 - 0.028 * sag, 1.0 - 0.055 * sag);

	float rip_freq = 0.65 + 0.9 * clamp(u_heat.y, 0.0, 1.0);
	float rip = 1.0 + 0.012 * u_ripple * sin(6.28318 * (u_time * rip_freq + fip.y / u_grid.y * 1.15));

	/* 7) Aging: base aging weighted by local heat + hotspot dynamic age; blue decays fastest. */
	float local_age = u_age * (0.72 + 0.50 * h_slow) + ms.z;
	vec3 age_k = exp(-local_age / vec3(52000.0, 36000.0, 22000.0));
	float pwm_scale = dim / max(drive_scale, 0.001);

	vec3 rad = d * cell_bright * tint * mod_bright * mod_tint * thermal * droop * ir_k * ir_tint * rip * pwm_scale * 4.0 * age_k;

	/* 8) LED response trailing: finite rise/fall, slower at low current / low temperature. */
	float tau = u_resp_ms / 1000.0;
	if (tau > 0.0005 && u_dt > 0.0) {
		vec3 prev_rad = texture(u_prev_emit, cell_uv).rgb * u_hdr_scale;
		float dmax = max(d.r, max(d.g, d.b));
		float slow_k = 1.0 + (1.0 - clamp(dmax, 0.0, 1.0)) * 1.10 + max(0.0, 0.55 - h_slow) * 0.90;
		float alpha = 1.0 - exp(-u_dt / max(tau * slow_k, 0.0008));
		rad = mix(prev_rad, rad, clamp(alpha, 0.0, 1.0));
	}

	COLOR = vec4(rad / u_hdr_scale, 1.0);
}
