shader_type canvas_item;
render_mode unshaded;

/* GLASS pass: cover glass transmission, curved-edge refraction/dispersion, Fresnel environment,
   structured daylight window reflection, anisotropic AG haze, double-surface ghosting,
   dust/scratches/smudge, bevel highlight and tone map. */

uniform sampler2D u_panel : filter_linear, repeat_disable;
uniform sampler2D u_b3 : filter_linear, repeat_disable;
uniform sampler2D u_b4 : filter_linear, repeat_disable;
uniform vec2 u_phys = vec2(336.0, 672.0);
uniform vec2 u_grid = vec2(128.0, 256.0);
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
uniform float u_cam = 0.0;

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

/* Fine anisotropic anti-glare micro-surface: slightly brushed grain that stretches
   reflections sideways instead of acting as isotropic blur. */
float ag_micro(vec2 p) {
	float a = vnoise(vec2(p.x * 190.0, p.y * 34.0) + vec2(4.7, 9.1));
	float b = vnoise(vec2(p.x * 38.0 + 11.3, p.y * 175.0));
	float c = vnoise(p * 300.0 + vec2(17.9, 2.3));
	return a * 0.48 + b * 0.32 + c * 0.20 - 0.5;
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

vec2 p_to_uv(vec2 pp, float aspect) {
	vec2 h = vec2(aspect * 0.5, 0.5);
	pp = clamp(pp, -h, h);
	return vec2(pp.x / max(aspect, 0.001) + 0.5, 0.5 - pp.y);
}

/* Daylight environment: broad directional sky sheen + perspective 2x2 window reflection
   with real panes, dark mullions, frosted sky gradient and bright sun core. */
vec3 daylight_env(vec2 p, float rough, vec3 tint, vec2 dir, float aspect) {
	vec2 nrm = vec2(-dir.y, dir.x);
	float along = dot(p, dir);
	float across = dot(p, nrm);
	float sky = 0.26 + 0.74 * smoothstep(-0.48, 0.50, along);
	vec3 col = tint * sky * (0.020 + 0.018 * rough);

	float micro = ag_micro(p);
	/* Floor-to-ceiling soft sheen perpendicular to incoming daylight. */
	float sw = 0.028 + 0.085 * rough;
	float sl = (across - 0.045 + 0.035 * dir.x) / sw;
	float streak = exp(-sl * sl);
	streak *= 0.35 + 0.65 * smoothstep(-0.50, 0.30, along + 0.12);
	streak *= 0.88 + 0.26 * (0.55 + 0.45 * rough) * (micro + 0.5);
	col += tint * streak * (0.18 + 0.15 * rough);

	/* Main reflected window: perspective-tapered upright frame with 2x2 panes. */
	vec2 center = vec2(dir.x * 0.105, dir.y * 0.115);
	vec2 q = p - center;
	float roll = 0.050 + 0.018 * dir.x;
	float cr = cos(roll);
	float sr = sin(roll);
	q = vec2(cr * q.x - sr * q.y, sr * q.x + cr * q.y);
	q.x /= max(1.0 + q.y * 0.50, 0.62);
	vec2 hs = vec2(0.102, 0.180);
	float soft = 0.0022 + 0.0060 * rough;
	float d = sd_round_box(q, hs, 0.010);
	float in_win = 1.0 - smoothstep(-soft, soft, d);
	float halo = 1.0 - smoothstep(0.0, 0.060 + 0.085 * rough, max(d, 0.0));

	float frame_w = 0.0052 + 0.0018 * rough;
	float fb = abs(d);
	float frame = 1.0 - smoothstep(frame_w * 0.55, frame_w, fb);
	float bar_w = 0.0042 + 0.0024 * rough;
	float vbar = 1.0 - smoothstep(bar_w * 0.50, bar_w, abs(q.x + 0.003));
	float hbar = 1.0 - smoothstep(bar_w * 0.50, bar_w, abs(q.y - 0.035));
	frame = max(frame, in_win * max(vbar, hbar));

	float sky_up = 0.48 + 0.68 * smoothstep(-0.19, 0.19, q.y);
	float cloud = 0.78 + 0.44 * fbm2(vec2((q.x + 0.25) * 8.0 + 2.1, q.y * 5.5 + 4.3));
	float frost = 1.0 + (0.12 + 0.14 * rough) * micro;
	float pane = max(sky_up * cloud * frost, 0.0);

	vec2 sun_q = q - vec2(dir.x * 0.040, 0.082);
	float sun = exp(-(sun_q.x * sun_q.x / 0.0035 + sun_q.y * sun_q.y / 0.0060));

	float epos = (fb - frame_w) / (0.0014 + 0.0022 * rough);
	float edge_hi = exp(-epos * epos) * in_win;
	float rough_soft = smoothstep(0.0, 1.4, rough);

	/* HDR reflected sky radiance: stays above 1.0 so tone map keeps crisp highlights. */
	col += tint * in_win * pane * 4.2 * (1.0 - 0.90 * frame);
	col += tint * in_win * sun * 4.6 * (1.0 - 0.50 * rough_soft) * (1.0 - 0.75 * frame);
	col += tint * in_win * edge_hi * 0.62 * (1.0 - 0.55 * rough_soft);
	col += tint * halo * halo * (0.18 + 0.07 * rough);
	return max(col, vec3(0.0));
}

/* Procedural dark-room environment: cool ceiling pool + HDR softbox strip reflection
   with rough-controlled anisotropic core/halo + thin secondary cyan strip. */
vec3 env_radiance(vec2 p, float rough) {
	float r = clamp(rough, 0.0, 2.5);
	float micro = ag_micro(p);
	vec3 env = mix(vec3(0.006, 0.008, 0.013), vec3(0.020, 0.026, 0.040), smoothstep(-0.50, 0.50, p.y));
	float top = (p.x - 0.02) / 0.36;
	env += vec3(0.035, 0.046, 0.074) * exp(-top * top) * smoothstep(-0.10, 0.55, p.y);

	vec2 n1 = normalize(vec2(2.0, 0.55));
	vec2 n2 = normalize(vec2(-0.55, 2.0));
	float a1 = dot(p, n1);
	float l1 = dot(p, n2);
	float w_core = 0.015 + 0.044 * r;
	float w_halo = 0.045 + 0.110 * r;
	float c1 = (a1 + 0.070 + 0.030 * r) / w_core;
	float h1 = (a1 + 0.074) / w_halo;
	float l1s = l1 - 0.055;
	float ext = 0.55 + 0.45 * exp(-(l1s * l1s) / 0.32);
	float streak_mod = 0.86 + 0.30 * (micro + 0.5) * (0.45 + 0.55 * r);
	float core = exp(-c1 * c1) * ext * streak_mod;
	float halo = exp(-h1 * h1) * ext;
	float energy = 1.0 / (0.72 + 0.28 * r);
	env += vec3(0.68, 0.80, 1.00) * core * 1.15 * energy;
	env += vec3(0.28, 0.37, 0.54) * halo * 0.08 * energy;

	float a2 = dot(p, normalize(vec2(1.20, 1.55)));
	float c2 = (a2 + 0.155) / (0.010 + 0.032 * r);
	float core2 = exp(-c2 * c2);
	core2 *= 0.45 + 0.55 * smoothstep(-0.52, 0.10, p.y);
	env += vec3(0.30, 0.55, 0.78) * core2 * 0.09 * energy;

	env += vec3(0.016, 0.020, 0.030) * smoothstep(0.05, 0.50, -p.y);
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
	float aspect = u_phys.x / max(u_phys.y, 1.0);
	vec2 p = vec2((uv.x - 0.5) * aspect, 0.5 - uv.y);
	vec2 half_p = vec2(aspect * 0.5, 0.5);
	vec2 tilt = clamp(vec2(p.x / max(half_p.x, 0.001), p.y / max(half_p.y, 0.001)), vec2(-1.0), vec2(1.0));
	vec2 cell_p = vec2(aspect / u_grid.x, 1.0 / u_grid.y);
	float px_scale = 1.0 / max((u_phys.x / u_grid.x) * u_grid.y, 1.0);

	float glass_k = clamp(u_glass, 0.0, 2.0);
	float thick = clamp(u_glass_thickness, 0.0, 3.0);
	float rough = clamp(u_glass_rough, 0.0, 2.0);
	float reflect_k = clamp(u_glass_reflect, 0.0, 2.0);
	float dirt = clamp(u_glass_dirt, 0.0, 2.0);
	float cam_k = clamp(u_cam, 0.0, 2.0);
	float day_amt = clamp(u_daylight, 0.0, 2.0);
	float day_k = day_amt * glass_k;
	vec3 day_tint = daylight_tint(u_daylight_temp);
	float day_rad = radians(u_daylight_angle);
	vec2 day_dir = vec2(cos(day_rad), sin(day_rad));

	float thick_glass = thick * glass_k;

	/* Rounded cover-glass view vector: stronger tilt at perimeter -> Fresnel rim. */
	float edge_rim = smoothstep(0.74, 1.0, max(abs(tilt.x), abs(tilt.y)));
	float curve_k = edge_rim * edge_rim;
	vec3 V = normalize(vec3(-tilt.x * (0.56 + 1.95 * curve_k), -tilt.y * (0.56 + 1.95 * curve_k), 1.0));
	float cos_t = max(V.z, 0.22);
	float fresnel = 0.04 + 0.96 * pow(1.0 - cos_t, 5.0);
	float path_cos = max(V.z, 0.32);
	float a2 = 0.25 * dot(tilt, tilt);

	/* Perimeter bevel and inward refraction bend in LED-cell units. */
	vec2 edge_dist = half_p - abs(p);
	vec2 dist_cells = edge_dist / max(cell_p, vec2(0.00001));
	float edge_min = min(dist_cells.x, dist_cells.y);
	float bevel_w = 1.35 + 1.10 * thick;
	float bevel = 1.0 - smoothstep(0.0, bevel_w, edge_min);
	float wx = 1.0 - smoothstep(0.0, bevel_w * 1.7, dist_cells.x);
	float wy = 1.0 - smoothstep(0.0, bevel_w * 1.7, dist_cells.y);
	vec2 inward = vec2(-(p.x >= 0.0 ? 1.0 : -1.0) * wx * wx, -(p.y >= 0.0 ? 1.0 : -1.0) * wy * wy);
	vec2 bend_cells = inward * (1.00 + 0.55 * thick_glass);
	vec2 bend_p = bend_cells * cell_p;

	/* Bevel chromatic dispersion + parallax in RGB */
	vec2 par_p = -tilt * cell_p * (0.45 * thick_glass);
	float disp = min(0.18, 0.055 * thick_glass);
	float edge_disp = min(0.30, 0.10 + 0.05 * thick_glass);
	vec2 bend_r = bend_p * (1.0 + edge_disp);
	vec2 bend_b = bend_p * (1.0 - edge_disp);
	vec3 panel_lin = vec3(
		texture(u_panel, p_to_uv(p + bend_r + par_p * (1.0 + disp * 1.8), aspect)).r,
		texture(u_panel, p_to_uv(p + bend_p + par_p, aspect)).g,
		texture(u_panel, p_to_uv(p + bend_b + par_p * (1.0 - disp * 1.8), aspect)).b
	) * u_hdr_scale;

	if (glass_k <= 0.0005) {
		vec3 off_mapped = tone_map(max(panel_lin, vec3(0.0)) * u_exposure);
		COLOR = vec4(pow(clamp(off_mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
	} else {
		/* Edge compression / darkening + Beer-Lambert absorption. */
		panel_lin *= 1.0 - (0.15 + 0.06 * thick) * bevel * min(glass_k, 1.5);
		float optical_path = thick * (1.0 + 2.4 * bevel) / path_cos;
		vec3 absorb = vec3(0.052, 0.010, 0.030);
		vec3 trans_tint = exp(-absorb * optical_path * glass_k * 0.86);
		panel_lin *= trans_tint * (1.0 - 0.20 * fresnel * glass_k);

		/* Surface contamination: dust, fine scratches, oily smudge. */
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
		float edge_dust = 1.15 - 0.30 * smoothstep(0.06, 0.42, edge_min);
		dust *= edge_dust;
		float occl = clamp((dust * 0.42 + scratch * 0.24 + smudge * 0.05) * dirt_k, 0.0, 0.70);
		panel_lin *= 1.0 - occl;

		/* Front sharp environment + blurred, offset back surface reflection. */
		vec2 env_p = p + tilt * (0.008 * thick_glass);
		vec3 env_front = env_radiance(env_p, rough) + daylight_env(env_p, rough, day_tint, day_dir, aspect) * day_k;
		vec2 back_off = vec2(1.25, 0.72) * cell_p * thick * (0.55 + 0.45 * glass_k);
		vec2 env_bp = env_p + back_off + tilt * (0.009 * thick_glass);
		vec2 eb1 = env_bp + vec2(0.006, 0.003) * rough;
		vec2 eb2 = env_bp - vec2(0.006, 0.003) * rough;
		vec3 env_back = 0.5 * (
			env_radiance(eb1, rough + 0.35) + daylight_env(eb1, rough + 0.35, day_tint, day_dir, aspect) * day_k +
			env_radiance(eb2, rough + 0.35) + daylight_env(eb2, rough + 0.35, day_tint, day_dir, aspect) * day_k
		);
		vec3 env_col = env_front + 0.46 * env_back * vec3(0.93, 0.97, 1.02);

		/* Anisotropic AG micro-modulation of the reflection lobe. */
		float micro = ag_micro(p);
		env_col *= 1.0 + (0.10 + 0.14 * rough) * micro;

		float refl_gain = reflect_k * glass_k * fresnel * (1.0 + 0.55 * cam_k);
		refl_gain *= 1.0 + (dust * 1.05 + scratch * 1.45 + smudge * 0.85) * dirt_k;
		vec3 refl_col = env_col * refl_gain;

		vec3 dirt_scatter = vec3(0.50, 0.58, 0.72) * (dust * 0.010 + scratch * 0.007) * dirt_k;
		dirt_scatter += day_tint * day_k * (dust * 0.045 + scratch * 0.035 + smudge * 0.030) * dirt_k
			* (1.0 + 0.25 * reflect_k);

		/* Daylight veiling glare: restrained so panel contrast survives. */
		vec3 veil_lin = day_tint * day_k * (0.0018 + 0.0036 * rough)
			* (1.0 + 0.35 * smudge * dirt_k) * (1.0 + 0.15 * cam_k);

		/* Double-surface ghost with thickness-driven offset and dispersion. */
		float ghost_geom = min(thick, 2.5) * (1.12 - 0.12 * rough);
		float ghost_amt = 0.052 * glass_k * clamp(ghost_geom, 0.0, 3.0);
		vec2 ghost_vec = vec2(0.90, 0.48) * cell_p * thick + tilt * cell_p * vec2(0.28, 0.11) * thick;
		vec3 ghost_lin = vec3(0.0);
		if (ghost_amt > 0.0001) {
			ghost_lin = vec3(
				texture(u_panel, p_to_uv(p + ghost_vec * 1.03, aspect)).r,
				texture(u_panel, p_to_uv(p + ghost_vec, aspect)).g,
				texture(u_panel, p_to_uv(p + ghost_vec * 0.97, aspect)).b
			) * u_hdr_scale * ghost_amt;
		}

		/* AG haze: B3/B4 bloom scatter + micro-jitter, scales with roughness. */
		vec3 haze_lin = vec3(0.0);
		float rough_gain = pow(max(rough, 0.0), 0.85);
		if (rough_gain > 0.0001) {
			vec2 n_coord = p * vec2(u_grid.x / aspect, u_grid.y) * 0.55;
			vec2 jit = (vec2(vnoise(n_coord + vec2(3.1, 3.1)), vnoise(n_coord + vec2(27.7, 27.7))) - vec2(0.5))
				* cell_p * (0.9 * rough);
			vec2 huv = p_to_uv(p + jit, aspect);
			vec3 haze_led = (texture(u_b3, huv).rgb * 0.45 + texture(u_b4, huv).rgb * 0.55) * u_hdr_scale;
			float haze_amt = 0.050 * glass_k * rough_gain * (1.0 + 0.8 * a2);
			haze_amt *= 1.0 + 0.32 * smudge * dirt_k;
			haze_lin = max(led_to_srgb(haze_led), vec3(0.0)) * haze_amt;
		}

		/* Bevel highlight: sharp inner line + directional daylight edge + rim pool. */
		float line_pos = (edge_min - (0.72 + 0.32 * thick)) / (0.36 + 0.12 * thick);
		float edge_line = exp(-line_pos * line_pos);
		vec2 edge_n = normalize(vec2(
			(p.x >= 0.0 ? 1.0 : -1.0) * wx * wx,
			(p.y >= 0.0 ? 1.0 : -1.0) * wy * wy
		) + vec2(0.0001, 0.0001));
		float edge_facing = clamp(dot(edge_n, day_dir) * 0.5 + 0.5, 0.0, 1.0);
		float edge_dark_bias = 0.35 + 0.65 * clamp(dot(edge_n, normalize(vec2(-0.55, 0.83))) * 0.5 + 0.5, 0.0, 1.0);
		float edge_spec = edge_line * thick * min(glass_k, 1.6);
		vec3 edge_glow = env_front * edge_spec * (0.17 + 0.26 * reflect_k) * edge_dark_bias;
		edge_glow += vec3(0.30, 0.42, 0.62) * edge_spec * (0.05 + 0.07 * rough) * edge_dark_bias;
		edge_glow += day_tint * edge_spec * day_k * edge_facing * (0.40 + 0.35 * reflect_k);

		float rim_band = smoothstep(bevel_w * 1.8, 0.0, edge_min) * edge_rim;
		vec3 rim_glow = env_col * rim_band * fresnel * 0.12 * reflect_k * glass_k;

		vec3 total = panel_lin + ghost_lin + haze_lin + refl_col + dirt_scatter + edge_glow + veil_lin + rim_glow;

		vec3 mapped = tone_map(max(total, vec3(0.0)) * u_exposure);
		COLOR = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
	}
}