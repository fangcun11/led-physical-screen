shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_back;

/* Cover-glass v3: real 3D cover glass rendered with an analytic PBR BRDF.
   - Slim LED cover glass: flat face + narrow curved rim + tangent-continuous roundover
     merged with the side wall into one smooth-normal shell, plus a matte dark edge frame
     and a narrow black silkscreen (frit) border on the face perimeter.
   - GGX specular lobe + Schlick Fresnel (dielectric F0 = 0.04) with equirectangular IBL
     (roughness -> mip LOD) and analytic GGX direct highlights from the studio fixtures.
   - Physically-inspired screen-space-free refraction: view ray refracts through the glass
     slab (IOR 1.5, RGB dispersion), travels to the back surface and intersects the LED panel
     plane z = 0, then samples the PRESENT texture + bloom haze.
   - Beer-Lambert absorption along the refracted in-glass path, double-surface ghost
     reflection, AG micro-normal perturbation, dust/scratch/smudge scattering, daylight
     analytic window reflection (independent layer), exposure + tone map + gamma output. */

uniform sampler2D u_panel : filter_linear, repeat_disable;
uniform sampler2D u_b3 : filter_linear, repeat_disable;
uniform sampler2D u_b4 : filter_linear, repeat_disable;
uniform sampler2D u_env_map : filter_linear_mipmap, repeat_enable;
uniform float u_env_enabled = 0.0;
uniform float u_env_rot = 0.0;
uniform float u_env_gain = 1.0;
uniform float u_env_max_lod = 8.0;
uniform mat4 u_board_inv = mat4(1.0);
uniform mat3 u_board_to_world = mat3(1.0);
uniform vec2 u_panel_size = vec2(1.0, 2.0);
uniform vec2 u_outer_half = vec2(0.510, 1.010);
uniform float u_corner_r = 0.018;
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
uniform float u_quality = 2.0;
uniform float u_back_z = 0.010;
uniform float u_base_thickness = 0.026;
uniform float u_bevel_w = 0.012;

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

vec2 env_coords(vec3 r) {
	float az = atan(r.x, r.z);
	float el = asin(clamp(r.y, -1.0, 1.0));
	return vec2(az, el);
}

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

vec3 reflect_env(vec3 refl_w, float rough, float day_k, vec3 tint, vec2 day_dir, float micro) {
	vec3 col;
	if (u_env_enabled > 0.5) {
		col = env_map_radiance(refl_w, rough);
	} else {
		col = dark_env_dir(env_coords(refl_w), rough, micro);
	}
	if (day_k > 0.0001) {
		col += day_env_dir(env_coords(refl_w), rough, tint, day_dir, micro) * day_k;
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

/* GGX microfacet direct specular (Smith-Schlick visibility, Schlick Fresnel). */
vec3 ggx_direct(vec3 N, vec3 V, vec3 L, vec3 light_col, float inten, float a2, float NdotV) {
	float NdotL = max(dot(N, L), 0.0);
	if (NdotL <= 0.0001) {
		return vec3(0.0);
	}
	vec3 H = normalize(V + L);
	float NdotH = max(dot(N, H), 0.0);
	float VdotH = max(dot(V, H), 0.0);
	float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
	float D = a2 / (3.14159265 * d * d + 1e-5);
	float k = a2 * 0.5;
	float G = (NdotL / (NdotL * (1.0 - k) + k)) * (NdotV / (NdotV * (1.0 - k) + k));
	vec3 Fh = vec3(0.04) + vec3(0.96) * pow(1.0 - VdotH, 5.0);
	return light_col * inten * (D * G * Fh / (4.0 * NdotV * NdotL + 1e-4)) * NdotL;
}

vec3 rotate_y(vec3 v, float a) {
	float c = cos(a);
	float s = sin(a);
	return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

/* Trace a ray through the slab to the LED panel plane z = 0; returns the panel uv and
   the in-glass path length (0 when the ray misses / total internal reflection). */
vec2 trace_panel_uv(vec3 p, vec3 ng, vec3 v, float ior, out float path_len) {
	vec3 I = refract(-v, ng, 1.0 / ior);
	path_len = 0.0;
	if (dot(I, I) < 0.5) {
		// Grazing / bevel total internal reflection: project straight to the panel plane.
		float ts = (0.0 - p.z) / min(v.z, -0.05);
		vec3 ps = p + v * ts;
		return vec2(ps.x / u_panel_size.x + 0.5, 0.5 - ps.y / u_panel_size.y);
	}
	float dz = I.z;
	if (dz > -1e-4) {
		float ts = (0.0 - p.z) / min(v.z, -0.05);
		vec3 ps = p + v * ts;
		return vec2(ps.x / u_panel_size.x + 0.5, 0.5 - ps.y / u_panel_size.y);
	}
	float t = (u_back_z - p.z) / dz;
	if (t < 0.0) {
		t = 0.0;
	}
	vec3 pb = p + I * t;
	path_len = t;
	// Glass -> air at the back surface (outward normal facing the incoming ray is +Z).
	vec3 I2 = refract(I, vec3(0.0, 0.0, 1.0), ior);
	if (dot(I2, I2) < 0.5 || I2.z > -1e-4) {
		I2 = I;
	}
	float t2 = (0.0 - pb.z) / min(I2.z, -1e-4);
	vec3 pp = pb + I2 * max(t2, 0.0);
	return vec2(pp.x / u_panel_size.x + 0.5, 0.5 - pp.y / u_panel_size.y);
}

float panel_inside(vec2 uv) {
	vec2 e = smoothstep(vec2(0.0), vec2(0.004), uv) * smoothstep(vec2(0.0), vec2(0.004), vec2(1.0) - uv);
	return e.x * e.y;
}

void fragment() {
	vec3 wpos = (INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 wn = normalize(mat3(INV_VIEW_MATRIX) * NORMAL);
	vec3 wv = normalize(mat3(INV_VIEW_MATRIX) * VIEW);
	vec3 p = (u_board_inv * vec4(wpos, 1.0)).xyz;
	mat3 binv3 = mat3(u_board_inv);
	vec3 n_geom = normalize(binv3 * wn);
	vec3 v = normalize(binv3 * wv);
	if (dot(n_geom, v) < 0.0) {
		n_geom = -n_geom;
	}

	float glass_k = clamp(u_glass, 0.0, 2.0);
	if (glass_k <= 0.0005) {
		vec2 uv0 = vec2(p.x / u_panel_size.x + 0.5, 0.5 - p.y / u_panel_size.y);
		vec3 lin = texture(u_panel, clamp(uv0, vec2(0.0), vec2(1.0))).rgb * u_hdr_scale;
		vec3 mapped = tone_map(max(lin, vec3(0.0)) * u_exposure);
		ALBEDO = pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));
		ALPHA = 1.0;
	} else {
		float aspect = u_panel_size.x / max(u_panel_size.y, 0.001);
		vec2 g = vec2(p.x / u_panel_size.y, p.y / u_panel_size.y);
		vec2 g_tilt = clamp(g / vec2(aspect * 0.5, 0.5), vec2(-1.0), vec2(1.0));
		float px_scale = 1.0 / max((u_phys.x / u_grid.x) * u_grid.y, 1.0);

		float thick = clamp(u_glass_thickness, 0.0, 3.0);
		float rough = clamp(u_glass_rough, 0.0, 2.0);
		float reflect_k = clamp(u_glass_reflect, 0.0, 2.0);
		float dirt = clamp(u_glass_dirt, 0.0, 2.0);
		float day_amt = clamp(u_daylight, 0.0, 2.0);
		float day_k = day_amt * glass_k;
		vec3 day_tint = daylight_tint(u_daylight_temp);
		float day_rad = radians(u_daylight_angle);
		vec2 day_dir = vec2(cos(day_rad), sin(day_rad));

		/* Surface contamination masks (same 2D pattern as the legacy GLASS pass). */
		float dust = 0.0;
		float scratch = 0.0;
		float smudge = 0.0;
		float dirt_k = dirt * glass_k;
		if (dirt_k > 0.001) {
			dust = dust_mask(g, px_scale);
			scratch = max(
				scratch_layer(g, 21.0, px_scale, 0.78),
				0.65 * scratch_layer(g + vec2(2.3, 5.1), 43.0, px_scale, 0.84)
			);
			smudge = smudge_mask(g);
		}
		float glass_sdf = sd_round_box(vec2(p.x, p.y), u_outer_half, u_corner_r);
		float edge_d = max(-glass_sdf, 0.0); // inward distance from the outer silhouette
		float edge_w = 0.11 * u_panel_size.x;
		float edge_dust = 1.15 - 0.30 * smoothstep(0.0, edge_w, edge_d);
		dust *= edge_dust;
		float occl = clamp((dust * 0.28 + scratch * 0.14 + smudge * 0.03) * dirt_k, 0.0, 0.60);

		/* Micro-surface: AG roughness perturbs the 3D normal & reflection lobe. */
		float micro = ag_micro(g);
		vec2 ag_jit = vec2(
			vnoise(g * 115.0 + vec2(3.1, 8.7)),
			vnoise(g * 115.0 + vec2(27.7, 14.3))
		) - 0.5;
		float micro_amp = (0.00035 + 0.00080 * rough) * glass_k;
		vec3 N = normalize(n_geom + vec3(ag_jit.x, ag_jit.y, 0.0) * micro_amp);
		vec3 V = normalize(v);
		float NdotV = clamp(dot(N, V), 1e-4, 1.0);
		vec3 R = reflect(-V, N);
		vec3 Rw = normalize(u_board_to_world * R);

		float alpha_g = clamp(0.025 + 0.30 * pow(rough, 1.15), 0.02, 0.92);
		float a2 = alpha_g * alpha_g;

		/* Schlick Fresnel for a dielectric cover glass (F0 = 0.04, IOR ~1.5). */
		float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 5.0);
		vec3 F = vec3(fresnel);

		/* Equirectangular IBL / analytic fallback + independent analytic daylight layer. */
		vec3 env_front = reflect_env(Rw, rough, day_k, day_tint, day_dir, micro);
		vec3 env_col = env_front * (1.0 + (0.08 + 0.14 * rough) * micro);
		if (u_quality > 0.5) {
			// Coherent secondary lobe (double-surface ghost reflection): a deterministic offset keeps it smooth.
			vec3 ghost_off = normalize(vec3(0.34, 0.20, 0.0)) * (0.024 + 0.050 * rough);
			vec3 Rg = normalize(R + ghost_off);
			vec3 Rwg = normalize(u_board_to_world * Rg);
			vec3 env_back = reflect_env(Rwg, rough + 0.45, day_k, day_tint, day_dir, micro);
			env_col += 0.16 * env_back * vec3(0.93, 0.97, 1.02);
		}

		/* Direct GGX highlights from studio fixtures (rotated with the panorama). */
		float env_rot = (u_env_enabled > 0.5) ? u_env_rot : 0.0;
		vec3 L_soft = normalize(rotate_y(vec3(0.52, 0.24, 0.82), env_rot));
		vec3 L_win = normalize(rotate_y(vec3(-0.62, 0.10, 0.78), env_rot));
		vec3 L_top = normalize(rotate_y(vec3(0.10, 0.62, 0.78), env_rot));
		vec3 direct = vec3(0.0);
		direct += ggx_direct(N, V, L_soft, vec3(0.94, 0.97, 1.00), 2.4, a2, NdotV);
		direct += ggx_direct(N, V, L_win, vec3(0.72, 0.84, 1.00), 1.5, a2, NdotV);
		direct += ggx_direct(N, V, L_top, vec3(0.85, 0.92, 1.00), 0.9, a2, NdotV);

		float dirt_boost = 1.0 + (dust * 1.05 + scratch * 1.45 + smudge * 0.85) * dirt_k;
		float refl_gain = reflect_k * glass_k * dirt_boost;
		vec3 refl_col = (env_col + direct) * F * refl_gain;

		/* Front face vs slim dark bezel: the roundover + side wall are matte dark frame,
		   and a narrow black silkscreen band sits just inside the clear glass perimeter. */
		float front_k = smoothstep(u_bevel_w - 0.0015, u_bevel_w + 0.0015, edge_d);
		float frit_w = 0.016 * u_panel_size.x;
		float frit = (1.0 - smoothstep(u_bevel_w, u_bevel_w + frit_w, edge_d)) * front_k;
		refl_col *= 1.0 - 0.30 * frit;

		/* Refraction through the 3D slab to the LED panel plane (IOR 1.5, RGB dispersion). */
		float path_len = 0.0;
		vec2 uv_g = trace_panel_uv(p, n_geom, V, 1.500, path_len);
		float disp = min(0.032, 0.011 * thick);
		vec3 panel_lin;
		if (u_quality > 0.5) {
			float path_r = 0.0;
			float path_b = 0.0;
			vec2 uv_r = trace_panel_uv(p, n_geom, V, 1.500 - disp * 1.5, path_r);
			vec2 uv_b = trace_panel_uv(p, n_geom, V, 1.500 + disp * 1.5, path_b);
			vec3 cr = texture(u_panel, clamp(uv_r, vec2(0.0), vec2(1.0))).rgb;
			vec3 cg = texture(u_panel, clamp(uv_g, vec2(0.0), vec2(1.0))).rgb;
			vec3 cb = texture(u_panel, clamp(uv_b, vec2(0.0), vec2(1.0))).rgb;
			float in_r = panel_inside(uv_r);
			float in_g = panel_inside(uv_g);
			float in_b = panel_inside(uv_b);
			panel_lin = vec3(cr.r * in_r, cg.g * in_g, cb.b * in_b) * u_hdr_scale;
		} else {
			vec3 cc = texture(u_panel, clamp(uv_g, vec2(0.0), vec2(1.0))).rgb;
			panel_lin = cc * panel_inside(uv_g) * u_hdr_scale;
		}

		/* Beer-Lambert absorption along the in-glass path + edge compression. */
		float optical_path = clamp(path_len / max(u_base_thickness, 0.002), 0.0, 12.0);
		vec3 absorb = vec3(0.052, 0.010, 0.030);
		vec3 trans_tint = exp(-absorb * optical_path * glass_k * 0.86);
		panel_lin *= trans_tint;
		panel_lin *= (1.0 - occl) * (1.0 - fresnel * glass_k * 0.92);
		panel_lin *= 1.0 - 0.94 * frit;

		/* AG haze from B3/B4 bloom at the refracted panel coordinate. */
		vec3 haze_lin = vec3(0.0);
		float rough_gain = pow(max(rough, 0.0), 0.85);
		if (rough_gain > 0.0001) {
			vec2 jit = ag_jit * (0.018 * rough);
			vec2 huv = clamp(uv_g + jit, vec2(0.0), vec2(1.0));
			vec3 haze_led = (texture(u_b3, huv).rgb * 0.45 + texture(u_b4, huv).rgb * 0.55) * u_hdr_scale;
			float a2_shade = 0.25 * dot(g_tilt, g_tilt);
			float haze_amt = 0.045 * glass_k * rough_gain * (1.0 + 0.8 * a2_shade);
			haze_amt *= 1.0 + 0.32 * smudge * dirt_k;
			haze_lin = max(led_to_srgb(haze_led), vec3(0.0)) * haze_amt * (1.0 - 0.90 * frit);
		}

		/* Dirt scattering + restrained daylight veiling glare. */
		vec3 dirt_scatter = vec3(0.50, 0.58, 0.72) * (dust * 0.010 + scratch * 0.007) * dirt_k;
		dirt_scatter += day_tint * day_k * (dust * 0.040 + scratch * 0.032 + smudge * 0.026) * dirt_k
			* (1.0 + 0.25 * reflect_k);
		vec3 veil_lin = day_tint * day_k * (0.0012 + 0.0026 * rough)
			* (1.0 + 0.35 * smudge * dirt_k);

		/* Slim matte dark LED edge frame: dark anodized / black frit body, with a restrained
		   Fresnel + GGX rim highlight from the roundover instead of a thick crystal side wall. */
		float frame_fres = 0.030 + 0.55 * pow(1.0 - NdotV, 5.0);
		vec3 frame_col = vec3(0.007, 0.009, 0.013);
		frame_col += (env_col * 0.070 + direct * 0.16) * frame_fres * reflect_k * (0.55 + 0.45 * glass_k);
		frame_col *= 1.0 - occl * 0.5;
		frame_col += dirt_scatter * 0.5;
		vec3 glass_total = panel_lin + haze_lin + refl_col + dirt_scatter + veil_lin;
		vec3 total = mix(frame_col, glass_total, front_k);
		vec3 mapped = tone_map(max(total, vec3(0.0)) * u_exposure);
		ALBEDO = pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));
		ALPHA = 1.0;
	}
}
