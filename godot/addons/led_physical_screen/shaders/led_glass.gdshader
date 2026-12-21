shader_type canvas_item;
render_mode unshaded;

/* GLASS pass: cover glass transmission, refraction/dispersion, daylight window reflection,
   Fresnel environment, double-surface ghosting, AG haze, dust/scratches, bevel and tone map. */
uniform sampler2D u_panel : filter_linear, repeat_disable;
uniform sampler2D u_bloom : filter_linear, repeat_disable;
uniform vec2 u_grid = vec2(128.0, 256.0);
uniform float u_cell_px = 4.0;
uniform float u_hdr_scale = 4.0;
uniform float u_exposure = 0.45;
uniform float u_glass = 1.0;
uniform float u_glass_thickness = 1.0;
uniform float u_glass_rough = 1.0;
uniform float u_glass_reflect = 1.0;
uniform float u_glass_dirt = 0.4;
uniform float u_daylight = 0.0;
uniform float u_daylight_temp = 5600.0;
uniform float u_daylight_angle = 135.0;
uniform float u_camera = 0.0;
uniform float u_camera_strength = 1.0;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm2(vec2 p) {
	return 0.62 * vnoise(p) + 0.38 * vnoise(p * 2.03 + vec2(7.1, 3.7));
}

vec3 tone_map(vec3 x) {
	float a = 0.58;
	vec3 y = a + (1.0 - a) * (1.0 - exp(-(max(x, vec3(a)) - vec3(a)) / (1.0 - a)));
	return mix(x, y, step(vec3(a), x));
}

vec3 daylight_tint(float kelvin) {
	vec3 c = mix(vec3(1.00, 0.50, 0.20), vec3(1.00, 0.68, 0.38), smoothstep(2500.0, 3500.0, kelvin));
	c = mix(c, vec3(1.00, 0.84, 0.65), smoothstep(3500.0, 4500.0, kelvin));
	c = mix(c, vec3(1.00, 1.00, 1.00), smoothstep(4500.0, 5600.0, kelvin));
	c = mix(c, vec3(0.80, 0.89, 1.00), smoothstep(5600.0, 7000.0, kelvin));
	c = mix(c, vec3(0.56, 0.75, 1.00), smoothstep(7000.0, 9000.0, kelvin));
	float lum = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.001);
	return c / lum;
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

/* Daylight environment: sky diffusion + upright window reflection with mullions/clouds. */
vec3 daylight_env(vec2 p, float rough, vec3 tint, vec2 dir, float aspect) {
	float along = dot(p, dir);
	float sky_fall = 0.36 + 0.64 * smoothstep(-0.55, 0.60, along);
	float height_fall = 0.82 + 0.18 * smoothstep(-0.55, 0.55, p.y);
	vec3 col = tint * (0.036 * (1.0 + 0.35 * rough) * sky_fall * height_fall);

	vec2 center = dir * 0.185;
	vec2 q = p - center;
	vec2 half_size = vec2(0.125, 0.200);
	float soft = 0.006 + 0.022 * rough;
	float d = sd_round_box(q, half_size, 0.012);
	float in_win = 1.0 - smoothstep(-soft, soft, d);
	float halo = 1.0 - smoothstep(0.0, soft * 2.5 + 0.025, max(d, 0.0));

	float sky_up = 0.86 + 0.14 * smoothstep(-0.35, 0.45, p.y);
	float cloud = 0.88 + 0.24 * fbm2(vec2(p.x / aspect * 2.6 + 5.2, p.y * 2.4 + 1.3));
	float bar_w = 0.005 + 0.008 * rough;
	float bar = max(
		1.0 - smoothstep(bar_w * 0.50, bar_w, abs(q.x - 0.006)),
		1.0 - smoothstep(bar_w * 0.50, bar_w, abs(q.y - 0.026))
	);
	float pane = max(sky_up * cloud * (1.0 - 0.62 * bar), 0.0);
	float core = exp(-(q.x * q.x / 0.030 + q.y * q.y / 0.075));

	col += tint * in_win * (pane * 5.60 + core * 0.90);
	col += tint * halo * halo * 0.12;
	return max(col, vec3(0.0));
}

/* Procedural dark-room environment reflection. */
vec3 env_radiance(vec2 p, float rough) {
	float w = 0.024 + 0.092 * rough;
	vec3 env = mix(vec3(0.004, 0.005, 0.007), vec3(0.017, 0.021, 0.030), smoothstep(-0.55, 0.55, p.y));
	vec2 wq = (p - vec2(0.09, 0.08)) * vec2(1.0, 0.78);
	env += vec3(0.012, 0.015, 0.022) * exp(-dot(wq, wq) / 0.20);

	float d1 = abs(2.0 * p.x + 0.55 * p.y + 0.1125);
	float b1 = 1.0 - smoothstep(w * 0.35, w * 2.65, d1);
	env += vec3(0.62, 0.75, 1.00) * b1 * 0.22;
	float c1 = 1.0 - smoothstep(0.0, w * 0.72, d1);
	env += vec3(0.46, 0.56, 0.78) * c1 * max(0.14 - 0.04 * rough, 0.0);

	float d2 = abs(2.0 * p.x + 0.55 * p.y + 0.275);
	float b2 = 1.0 - smoothstep(w * 0.18, w * 1.05, d2);
	env += vec3(0.30, 0.40, 0.60) * b2 * 0.10;
	env += vec3(0.020, 0.025, 0.035) * smoothstep(0.08, 0.50, -p.y) * (1.0 - 0.25 * rough);
	return max(env, vec3(0.0));
}

float scratch_layer(vec2 p, float scale, float px_scale, float prob) {
	vec2 g = p * scale;
	vec2 id = floor(g);
	vec2 f = fract(g) - vec2(0.5);
	float h = hash21(id + vec2(17.3, 5.9));
	if (h < prob) {
		return 0.0;
	}
	float ang = hash21(id + vec2(41.7, 23.1)) * 6.2831853;
	vec2 dir = vec2(cos(ang), sin(ang));
	float along = dot(f, dir);
	float across = abs(dot(f, vec2(-dir.y, dir.x)));
	float len = 0.10 + 0.27 * hash21(id + vec2(5.1, 63.7));
	float width = max(0.010, 0.85 * px_scale * scale);
	float taper = 1.0 - smoothstep(len * 0.70, len, abs(along));
	float line = 1.0 - smoothstep(0.0, width, across);
	return line * taper * (0.35 + 0.65 * hash21(id + vec2(53.9, 11.3)));
}

float dust_mask(vec2 p, float px_scale) {
	vec2 g = p * 68.0;
	vec2 id = floor(g);
	vec2 f = fract(g) - vec2(0.5);
	float h0 = hash21(id + vec2(11.3, 27.9));
	float h1 = hash21(id + vec2(37.9, 4.1));
	float h2 = hash21(id + vec2(71.1, 19.3));
	float h3 = hash21(id + vec2(93.7, 51.7));
	vec2 c = (vec2(h1, h2) - vec2(0.5)) * 0.46;
	float r = max(0.035 + 0.13 * h3 * h3, 0.75 * px_scale * 68.0);
	float d = length(f - c);
	float speck = (1.0 - smoothstep(r * 0.40, r, d)) * step(0.855, h0);
	return speck * (0.45 + 0.55 * h1);
}

float smudge_mask(vec2 p) {
	float n = fbm2(p * 2.7 + vec2(1.7, 9.3));
	float blob = smoothstep(0.52, 0.80, n);
	vec2 c = p - vec2(-0.055, 0.105);
	float ridge = 0.5 + 0.5 * sin(length(c) * 118.0 + n * 9.0);
	return blob * (0.72 + 0.28 * ridge);
}

void fragment() {
	vec2 uv = UV;
	float aspect = u_grid.x / u_grid.y;
	vec2 p = vec2((uv.x - 0.5) * aspect, 0.5 - uv.y);
	vec2 tilt = clamp(vec2((uv.x - 0.5) * 2.0, (0.5 - uv.y) * 2.0), vec2(-1.0), vec2(1.0));
	vec2 cell_uv = vec2(1.0 / u_grid.x, 1.0 / u_grid.y);
	float cell_px = max(1.0, u_cell_px);
	float px_scale = 1.0 / max(cell_px * u_grid.y, 1.0);

	float glass_k = clamp(u_glass, 0.0, 2.0);
	float thick = clamp(u_glass_thickness, 0.0, 3.0);
	float rough = clamp(u_glass_rough, 0.0, 2.0);
	float reflect_k = clamp(u_glass_reflect, 0.0, 2.0);
	float dirt = clamp(u_glass_dirt, 0.0, 2.0);
	float cam_k = clamp(u_camera, 0.0, 1.0) * clamp(u_camera_strength, 0.0, 2.0);
	float day_amt = clamp(u_daylight, 0.0, 2.0);
	float day_k = day_amt * glass_k;
	vec3 day_tint = daylight_tint(u_daylight_temp);
	float day_rad = radians(u_daylight_angle);
	vec2 day_dir = vec2(cos(day_rad), sin(day_rad));

	vec3 V = normalize(vec3(-tilt.x * 0.78, -tilt.y * 0.78, 1.0));
	float cos_t = max(V.z, 0.35);
	float fresnel = 0.04 + 0.96 * pow(1.0 - cos_t, 5.0);
	vec2 ang = uv - vec2(0.5);
	float a2 = dot(ang, ang);

	float thick_glass = thick * glass_k;
	vec2 par_uv = -tilt * cell_uv * (0.45 * thick_glass);
	float disp = min(0.18, 0.055 * thick_glass);
	vec2 par_disp = par_uv * disp;
	vec2 uv_r = clamp(uv + par_disp, vec2(0.0), vec2(1.0));
	vec2 uv_g = uv;
	vec2 uv_b = clamp(uv - par_disp, vec2(0.0), vec2(1.0));
	vec3 panel_lin = vec3(
		texture(u_panel, uv_r).r,
		texture(u_panel, uv_g).g,
		texture(u_panel, uv_b).b
	) * u_hdr_scale;

	vec3 total = panel_lin;
	if (glass_k > 0.0005) {
		vec2 gp = uv * u_grid;
		vec2 edge_dist = min(gp, u_grid - gp);
		float edge_min = min(edge_dist.x, edge_dist.y);
		float bevel = 1.0 - smoothstep(0.0, 1.25 + 0.55 * thick, edge_min);
		float edge_coord = (edge_min - (0.55 + 0.22 * thick)) / 0.26;
		float edge_line = exp(-edge_coord * edge_coord);
		panel_lin *= 1.0 - 0.20 * bevel * min(glass_k, 1.5);

		float optical_path = thick * (1.0 + 2.4 * bevel) / cos_t;
		vec3 absorb = vec3(0.052, 0.010, 0.030);
		vec3 trans_tint = exp(-absorb * optical_path * glass_k * 0.86);
		panel_lin *= trans_tint * (1.0 - 0.22 * fresnel * glass_k);

		float dust = 0.0;
		float scratch = 0.0;
		float smudge = 0.0;
		float dirt_k = dirt * glass_k;
		if (dirt_k > 0.001) {
			dust = dust_mask(p, px_scale);
			scratch = max(
				scratch_layer(p, 21.0, px_scale, 0.78),
				0.65 * scratch_layer(p + vec2(2.3, 5.1), 43.0, px_scale, 0.84)
			);
			smudge = smudge_mask(p);
		}
		float occl = clamp((dust * 0.55 + scratch * 0.34 + smudge * 0.08) * dirt_k, 0.0, 0.72);
		panel_lin *= 1.0 - occl;

		vec2 env_p = p + tilt * (0.008 * thick_glass);
		vec3 env_front = env_radiance(env_p, rough) + daylight_env(env_p, rough, day_tint, day_dir, aspect) * day_k;
		vec2 cell_p = vec2(aspect / u_grid.x, 1.0 / u_grid.y);
		vec2 back_off = vec2(1.25, 0.72) * cell_p * thick * (0.55 + 0.45 * glass_k);
		vec2 env_bp = env_p + back_off + tilt * (0.009 * thick_glass);
		vec2 eb1 = env_bp + vec2(0.006, 0.003) * rough;
		vec2 eb2 = env_bp - vec2(0.006, 0.003) * rough;
		vec3 env_back = 0.5 * (
			env_radiance(eb1, rough + 0.35) + daylight_env(eb1, rough + 0.35, day_tint, day_dir, aspect) * day_k
			+ env_radiance(eb2, rough + 0.35) + daylight_env(eb2, rough + 0.35, day_tint, day_dir, aspect) * day_k
		);
		vec3 env_col = env_front + 0.46 * env_back * vec3(0.93, 0.97, 1.02);
		float refl_gain = reflect_k * glass_k * fresnel * (1.0 + 0.55 * cam_k);
		refl_gain *= 1.0 + (dust * 0.85 + scratch * 1.25 + smudge * 0.48) * dirt_k;
		vec3 refl_col = env_col * refl_gain;

		vec3 dirt_scatter = vec3(0.50, 0.58, 0.72) * (dust * 0.014 + scratch * 0.010) * dirt_k;
		dirt_scatter += day_tint * day_k * (dust * 0.060 + scratch * 0.045 + smudge * 0.028) * dirt_k
			* (1.0 + 0.25 * reflect_k);

		vec3 veil_lin = day_tint * day_k * (0.004 + 0.007 * rough)
			* (1.0 + 0.35 * smudge * dirt_k) * (1.0 + 0.15 * cam_k);

		float ghost_geom = min(thick, 2.5) * (1.12 - 0.12 * rough);
		float ghost_amt = 0.052 * glass_k * clamp(ghost_geom, 0.0, 3.0);
		vec2 ghost_vec = vec2(0.90, 0.48) * cell_uv * thick + tilt * cell_uv * vec2(0.28, 0.11) * thick;
		vec3 ghost_lin = vec3(0.0);
		if (ghost_amt > 0.0001) {
			ghost_lin = vec3(
				texture(u_panel, clamp(uv + ghost_vec * 1.03, vec2(0.0), vec2(1.0))).r,
				texture(u_panel, clamp(uv + ghost_vec, vec2(0.0), vec2(1.0))).g,
				texture(u_panel, clamp(uv + ghost_vec * 0.97, vec2(0.0), vec2(1.0))).b
			) * u_hdr_scale * ghost_amt;
		}

		vec3 haze_lin = vec3(0.0);
		float rough_gain = pow(max(rough, 0.0), 0.85);
		if (rough_gain > 0.0001) {
			vec2 n_coord = uv * u_grid * 0.55;
			vec2 jit = (vec2(vnoise(n_coord + vec2(3.1, 3.1)), vnoise(n_coord + vec2(27.7, 27.7))) - vec2(0.5))
				* cell_uv * (0.9 * rough);
			vec2 huv = clamp(uv + jit, vec2(0.0), vec2(1.0));
			vec3 haze_srgb = pow(max(texture(u_bloom, huv).rgb, vec3(0.0)), vec3(2.2));
			vec3 haze_led = haze_srgb * u_hdr_scale;
			float haze_amt = 0.055 * glass_k * rough_gain * (1.0 + 0.8 * a2);
			haze_amt *= 1.0 + 0.32 * smudge * dirt_k;
			haze_lin = max(led_to_srgb(haze_led), vec3(0.0)) * haze_amt;
		}

		vec3 edge_glow = vec3(0.12, 0.15, 0.21) * edge_line * thick * min(glass_k, 1.5)
			* (0.35 + 0.35 * reflect_k);
		edge_glow += day_tint * edge_line * thick * day_k * (0.045 + 0.075 * reflect_k);

		total = panel_lin + ghost_lin + haze_lin + refl_col + dirt_scatter + edge_glow + veil_lin;
	}

	vec3 mapped = tone_map(max(total, vec3(0.0)) * u_exposure);
	COLOR = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
}
