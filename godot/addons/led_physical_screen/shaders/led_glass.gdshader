shader_type canvas_item;
render_mode unshaded;

/* GLASS pass v2.1: direction-space environment reflections on a curved cover glass.
   - Reflection vector R = reflect(-V, N) sampled from an optional equirectangular environment
     map (u_env_map, roughness -> mip LOD); when no map is configured it falls back to the
     built-in analytic room (window/softbox) in azimuth/elevation space.
   - Rounded rim Fresnel + bevel refractive bend with RGB dispersion and crisp directional edge line.
   - Roughness diffuses reflections with an anisotropic AG micro-surface; restrained veiling glare.
   - Double-surface ghost reflection, Beer-Lambert absorption, dust/scratches/smudge, tone map. */

uniform sampler2D u_panel : filter_linear, repeat_disable;
uniform sampler2D u_b3 : filter_linear, repeat_disable;
uniform sampler2D u_b4 : filter_linear, repeat_disable;
uniform sampler2D u_env_map : filter_linear_mipmap, repeat_enable;
uniform float u_env_enabled = 0.0;
uniform float u_env_rot = 0.0;
uniform float u_env_gain = 1.0;
uniform float u_env_max_lod = 8.0;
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
uniform float u_quality = 2.0;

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

/* Reflection direction -> room angular coordinates (azimuth, elevation in radians). */
vec2 env_coords(vec3 r) {
	float az = atan(r.x, r.z);
	float el = asin(clamp(r.y, -1.0, 1.0));
	return vec2(az, el);
}

/* Dark-room environment in direction space: cool ceiling/wall ambient, one HDR softbox
   panel with an interior falloff, a hot diffuser centre and subtle ribbing, plus a cool accent light. */
vec3 dark_env_dir(vec2 ang, float rough, float micro) {
	float r = clamp(rough, 0.0, 2.5);
	float az = ang.x;
	float el = ang.y;
	vec3 col = mix(vec3(0.0025, 0.0035, 0.0055), vec3(0.011, 0.015, 0.023), smoothstep(-0.60, 0.15, el));
	col = mix(col, vec3(0.022, 0.028, 0.043), smoothstep(0.10, 0.70, el));
	col += vec3(0.022, 0.030, 0.046) * exp(-(((az + 0.35) * (az + 0.35)) / 0.60 + ((el - 0.18) * (el - 0.18)) / 0.24));

	vec2 q = vec2(az, el) - vec2(0.20, 0.27);
	float rot = 0.20;
	float c = cos(rot);
	float s = sin(rot);
	vec2 qr = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
	float soft = 0.004 + 0.017 * r;
	float bx = 0.20;
	float by = 0.14;
	float d_panel = sd_round_box(qr, vec2(bx, by), 0.045);
	float panel = 1.0 - smoothstep(-soft * 1.3, soft * 1.3, d_panel);
	vec2 nrm = qr / vec2(bx, by);
	float fall = 1.0 - 0.50 * clamp(length(nrm), 0.0, 1.0);
	float hot = exp(-(pow(nrm.x * 1.00, 2.0) + pow(nrm.y * 1.15, 2.0)));
	float tube = 1.0 - smoothstep(-soft * 0.8, soft * 0.8, sd_round_box(qr, vec2(0.125, 0.026 + 0.010 * r), 0.020));
	float ribs = 0.92 + 0.08 * cos(qr.y * 95.0 + r * 2.0);
	float energy = 1.0 / (0.70 + 0.30 * r);
	col += vec3(0.62, 0.72, 0.92) * panel * (0.32 + 0.16 * r) * fall * energy * ribs;
	col += vec3(0.95, 0.98, 1.00) * panel * hot * 2.60 * energy * (0.90 + 0.15 * (micro + 0.5));
	col += vec3(0.98, 0.99, 1.00) * panel * tube * 4.40 * energy;

	vec2 q2 = vec2(az, el) - vec2(0.36, -0.14);
	float rot2 = 0.18;
	float c2 = cos(rot2);
	float s2 = sin(rot2);
	vec2 q2r = vec2(c2 * q2.x - s2 * q2.y, s2 * q2.x + c2 * q2.y);
	float d2 = sd_round_box(q2r, vec2(0.028, 0.15), 0.024);
	float strip2 = 1.0 - smoothstep(-soft * 0.8, soft * 0.8, d2);
	col += vec3(0.28, 0.55, 0.85) * strip2 * 2.10 * energy;

	float ceil = smoothstep(0.48, 0.95, el);
	col += vec3(0.014, 0.018, 0.028) * ceil;
	return max(col, vec3(0.0));
}

/* Daylight environment in direction space: directional sky sheen + perspective window
   reflection with 2x2 bright panes, dark mullions, sky gradient, clouds and a sun hot spot.
   Because it is sampled by the reflection vector, the window tapers and bends near curved edges. */
vec3 day_env_dir(vec2 ang, float rough, vec3 tint, vec2 dir, float micro) {
	float r = clamp(rough, 0.0, 2.5);
	float az = ang.x;
	float el = ang.y;

	vec2 wc = vec2(dir.x * 0.37, dir.y * 0.27);
	vec2 q = vec2(az, el) - wc;
	float soft = 0.0045 + 0.018 * r;
	vec2 hs = vec2(0.185, 0.235);
	float d = sd_round_box(q, hs, 0.010);
	float in_win = 1.0 - smoothstep(-soft, soft, d);
	float halo = 1.0 - smoothstep(0.0, 0.075 + 0.13 * r, max(d, 0.0));

	float da = az - wc.x;
	float de = el - wc.y;
	float toward = exp(-(da * da / 0.60 + de * de / 0.34));
	vec3 col = tint * (0.008 + 0.030 * toward) * (0.90 + 0.35 * r);

	float frame_w = 0.012 + 0.005 * r;
	float fb = abs(d);
	float frame = 1.0 - smoothstep(frame_w * 0.55, frame_w, fb);
	float bar_w = 0.0075 + 0.0055 * r;
	float vbar = 1.0 - smoothstep(bar_w * 0.50, bar_w, abs(q.x + 0.006));
	float hbar = 1.0 - smoothstep(bar_w * 0.50, bar_w, abs(q.y - 0.055));
	frame = max(frame, in_win * max(vbar, hbar));

	float sky = 0.50 + 0.68 * smoothstep(-0.23, 0.23, q.y);
	float cloud = 0.80 + 0.40 * fbm2(vec2((q.x + 0.5) * 6.5 + 2.1, q.y * 7.5 + 4.3));
	float frost = 1.0 + (0.10 + 0.14 * r) * micro;
	float pane = max(sky * cloud * frost, 0.0);

	vec2 sun_q = q - vec2(dir.x * 0.062, 0.090);
	float sun = exp(-(sun_q.x * sun_q.x / 0.0055 + sun_q.y * sun_q.y / 0.0095));

	float epos = (fb - frame_w) / (0.0040 + 0.0060 * r);
	float edge_hi = exp(-epos * epos) * in_win;
	float rs = smoothstep(0.0, 1.4, r);

	col += tint * in_win * pane * 26.0 * (1.0 - 0.90 * frame);
	col += tint * in_win * sun * 60.0 * (1.0 - 0.50 * rs) * (1.0 - 0.75 * frame);
	col += tint * in_win * edge_hi * 5.0 * (1.0 - 0.55 * rs);
	col += tint * halo * halo * (0.90 + 0.40 * r);
	return max(col, vec3(0.0));
}

/* Equirectangular map lookup: image centre (u=0.5) faces +Z (the viewer), right is +X,
   top row is zenith (+Y). u_env_rot rotates the panorama around the vertical axis (radians).
   LDR sRGB images are linearised then multiplied by the same HDR gain as the analytic lights. */
vec2 env_uv(vec3 r, float rot) {
	float az = atan(r.x, r.z) - rot;
	float el = asin(clamp(r.y, -1.0, 1.0));
	return vec2(az / 6.28318531 + 0.5, 0.5 - el / 3.14159265);
}

vec3 env_map_radiance(vec3 refl, float rough) {
	float lod = clamp(rough * 2.4, 0.0, u_env_max_lod);
	vec3 c = textureLod(u_env_map, env_uv(refl, u_env_rot), lod).rgb;
	return pow(max(c, vec3(0.0)), vec3(2.2)) * 30.0 * u_env_gain;
}

vec3 reflect_env(vec3 refl, float rough, float day_k, vec3 tint, vec2 day_dir, float micro) {
	vec3 col;
	if (u_env_enabled > 0.5) {
		col = env_map_radiance(refl, rough);
	} else {
		col = dark_env_dir(env_coords(refl), rough, micro);
	}
	if (day_k > 0.0001) {
		col += day_env_dir(env_coords(refl), rough, tint, day_dir, micro) * day_k;
	}
	return max(col, vec3(0.0));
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

	/* View vector, rounded-rim normal (for curved reflection), stronger perimeter Fresnel. */
	float edge_rim = smoothstep(0.74, 1.0, max(abs(tilt.x), abs(tilt.y)));
	float curve_k = edge_rim * edge_rim;
	vec3 V = normalize(vec3(-tilt.x * 0.52, -tilt.y * 0.52, 1.0));
	vec3 N = normalize(vec3(tilt.x * 0.42 * curve_k, tilt.y * 0.42 * curve_k, 1.0));
	vec3 R = reflect(-V, N);
	vec3 Vf = normalize(vec3(-tilt.x * (0.56 + 2.20 * curve_k), -tilt.y * (0.56 + 2.20 * curve_k), 1.0));
	float cos_t = max(Vf.z, 0.18);
	float fresnel = 0.04 + 0.96 * pow(1.0 - cos_t, 5.0);
	float path_cos = max(Vf.z, 0.32);
	float a2 = 0.25 * dot(tilt, tilt);

	/* Perimeter bevel and inward refraction bend in LED-cell units. */
	vec2 edge_dist = half_p - abs(p);
	vec2 dist_cells = edge_dist / max(cell_p, vec2(0.00001));
	float edge_min = min(dist_cells.x, dist_cells.y);
	float bevel_w = 1.50 + 1.15 * thick;
	float bevel = 1.0 - smoothstep(0.0, bevel_w, edge_min);
	float wx = 1.0 - smoothstep(0.0, bevel_w * 1.7, dist_cells.x);
	float wy = 1.0 - smoothstep(0.0, bevel_w * 1.7, dist_cells.y);
	vec2 inward = vec2(-(p.x >= 0.0 ? 1.0 : -1.0) * wx * wx, -(p.y >= 0.0 ? 1.0 : -1.0) * wy * wy);
	vec2 bend_cells = inward * (1.25 + 0.65 * thick_glass);
	vec2 bend_p = bend_cells * cell_p;

	/* Bevel chromatic dispersion + parallax in RGB */
	vec2 par_p = -tilt * cell_p * (0.45 * thick_glass);
	float disp = min(0.18, 0.055 * thick_glass);
	float edge_disp = min(0.30, 0.09 + 0.05 * thick_glass);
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
		panel_lin *= 1.0 - (0.14 + 0.06 * thick) * bevel * min(glass_k, 1.5);
		float optical_path = thick * (1.0 + 2.4 * bevel) / path_cos;
		vec3 absorb = vec3(0.052, 0.010, 0.030);
		vec3 trans_tint = exp(-absorb * optical_path * glass_k * 0.86);
		panel_lin *= trans_tint * (1.0 - 0.18 * fresnel * glass_k);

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
		float occl = clamp((dust * 0.28 + scratch * 0.14 + smudge * 0.03) * dirt_k, 0.0, 0.60);
		panel_lin *= 1.0 - occl;

		/* AG micro-surface perturbs reflection direction + reflection lobe. */
		float micro = ag_micro(p);
		vec2 ag_jit = vec2(
			vnoise(p * 115.0 + vec2(3.1, 8.7)),
			vnoise(p * 115.0 + vec2(27.7, 14.3))
		) - 0.5;

		/* Direction-space environment reflection: front + softly blurred double-surface ghost.
		   Low quality (u_quality < 0.5) skips the two back-surface taps: 3 -> 1 env samples/pixel. */
		vec3 R_ag = R;
		vec3 env_front = reflect_env(R_ag, rough, day_k, day_tint, day_dir, micro);
		vec3 env_col = env_front;
		if (u_quality > 0.5) {
			vec2 back_shift = tilt * (0.006 + 0.008 * thick) + ag_jit * (0.012 * (rough + 0.35));
			vec3 rb1 = normalize(R + vec3(back_shift.x, back_shift.y, 0.0));
			vec3 rb2 = normalize(R - vec3(back_shift.x, back_shift.y, 0.0));
			vec3 env_back = 0.5 * (
				reflect_env(rb1, rough + 0.35, day_k, day_tint, day_dir, micro) +
				reflect_env(rb2, rough + 0.35, day_k, day_tint, day_dir, micro)
			);
			env_col += 0.22 * env_back * vec3(0.93, 0.97, 1.02);
		}
		env_col *= 1.0 + (0.08 + 0.14 * rough) * micro;

		float refl_gain = reflect_k * glass_k * fresnel * (1.0 + 0.12 * cam_k);
		refl_gain *= 1.0 + (dust * 1.05 + scratch * 1.45 + smudge * 0.85) * dirt_k;
		vec3 refl_col = env_col * refl_gain;

		vec3 dirt_scatter = vec3(0.50, 0.58, 0.72) * (dust * 0.010 + scratch * 0.007) * dirt_k;
		dirt_scatter += day_tint * day_k * (dust * 0.040 + scratch * 0.032 + smudge * 0.026) * dirt_k
			* (1.0 + 0.25 * reflect_k);

		/* Restrained veiling glare: keep panel contrast under strong daylight. */
		vec3 veil_lin = day_tint * day_k * (0.0012 + 0.0026 * rough)
			* (1.0 + 0.35 * smudge * dirt_k) * (1.0 + 0.15 * cam_k);

		/* Double-surface panel ghost with thickness-driven offset and dispersion. */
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
			float haze_amt = 0.045 * glass_k * rough_gain * (1.0 + 0.8 * a2);
			haze_amt *= 1.0 + 0.32 * smudge * dirt_k;
			haze_lin = max(led_to_srgb(haze_led), vec3(0.0)) * haze_amt;
		}

		/* Crisp directional bevel highlight: only the light-facing rim catches a sharp line. */
		float line_pos = (edge_min - (0.62 + 0.28 * thick)) / (0.26 + 0.09 * thick);
		float edge_line = exp(-line_pos * line_pos);
		vec2 edge_n = normalize(vec2(
			(p.x >= 0.0 ? 1.0 : -1.0) * wx * wx,
			(p.y >= 0.0 ? 1.0 : -1.0) * wy * wy
		) + vec2(0.0001, 0.0001));
		float edge_facing = pow(clamp(dot(edge_n, day_dir) * 0.5 + 0.5, 0.0, 1.0), 1.6);
		float dark_dir = clamp(dot(edge_n, normalize(vec2(-0.55, 0.83))), 0.0, 1.0);
		float edge_spec = edge_line * thick * min(glass_k, 1.5);
		vec3 edge_glow = env_front * edge_spec * (0.42 + 0.50 * reflect_k) * (0.20 + 0.80 * dark_dir) * 0.60;
		edge_glow += vec3(0.80, 0.90, 1.00) * edge_spec * (0.88 + 0.20 * thick) * pow(dark_dir, 2.2) * (0.45 + 0.40 * reflect_k);
		edge_glow += day_tint * edge_spec * day_k * edge_facing * (0.72 + 0.45 * reflect_k);
		edge_glow += vec3(0.24, 0.32, 0.48) * edge_spec * (0.025 + 0.035 * rough) * (0.15 + 0.85 * dark_dir);

		vec3 total = panel_lin + ghost_lin + haze_lin + refl_col + dirt_scatter + edge_glow + veil_lin;
		vec3 mapped = tone_map(max(total, vec3(0.0)) * u_exposure);
		COLOR = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
	}
}