shader_type canvas_item;
render_mode unshaded;

/* CAM pass (Web src/shaders/camera.js port): handheld shake / rolling shutter shear,
   barrel distortion + lateral CA, focus breathing / softness / sharpening, PWM rolling
   bands, refresh rolling band, ripple waves, scanline micro-pattern + vignette, lens
   ghosts, CFA crosstalk, AE/AWB, 4:2:0 chroma blocks + quantization noise + sensor grain. */
uniform sampler2D u_view : filter_linear, repeat_disable;
uniform vec2 u_phys = vec2(336.0, 672.0);
uniform float u_time = 2.0;
uniform float u_cam = 0.0;
uniform float u_pwm_freq = 360.0;
uniform float u_duty = 1.0;
uniform float u_isp = 1.0;
uniform float u_ripple = 1.0;
uniform float u_ae = 1.0;
uniform vec3 u_awb = vec3(1.0);

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

vec3 samp(vec2 uv) {
	return texture(u_view, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
}

void fragment() {
	vec2 uv0 = UV;
	vec2 c = uv0 - vec2(0.5);
	float cam = clamp(u_cam, 0.0, 2.0);
	float isp = clamp(u_isp, 0.0, 2.0);
	float ip = cam * isp;

	/* Handheld micro shake + rolling-shutter horizontal shear. */
	vec2 uvw = uv0;
	uvw.x += (0.0013 * sin(u_time * 1.7 + uv0.y * 2.2) + 0.0019 * (uv0.y - 0.5) * sin(u_time * 2.3)) * ip;
	uvw.y += 0.0010 * sin(u_time * 1.1) * ip;
	vec2 cw = uvw - vec2(0.5);
	float r2 = dot(cw, cw);

	/* Barrel distortion + lateral chromatic aberration. */
	vec2 uv = vec2(0.5) + cw * (1.0 + 0.052 * cam * r2);
	vec2 ca = cw * (0.0022 * cam * (0.25 + r2));
	vec3 col = vec3(samp(uv + ca).r, samp(uv).g, samp(uv - ca).b);

	/* Focus breathing + slight lens softness; sharpening ring. */
	vec2 px = vec2(1.0) / u_phys;
	float focus_breath = 0.5 + 0.5 * sin(u_time * 1.15 + 0.7);
	vec2 br = px * (1.15 * cam + 0.85 * ip * focus_breath);
	vec3 bl = (samp(uv + vec2(br.x, 0.0)) + samp(uv - vec2(br.x, 0.0))
		+ samp(uv + vec2(0.0, br.y)) + samp(uv - vec2(0.0, br.y)) + col * 2.0) / 6.0;
	col = mix(col, bl, clamp(0.5 * cam, 0.0, 0.85));
	col += (col - bl) * (0.42 * ip);

	/* Rolling-shutter PWM bands (higher PWM frequency = denser bands). */
	float bands = clamp(u_pwm_freq / 60.0, 2.0, 12.0);
	float ph = fract(uv0.y * bands - u_time * 0.85);
	float duty = clamp(u_duty, 0.08, 1.0);
	float stripe = 1.0;
	if (duty < 0.995) {
		float e0 = 0.5 - duty * 0.5 - 0.035;
		float e1 = 0.5 + duty * 0.5 + 0.035;
		stripe = smoothstep(e0, e0 + 0.07, ph) * (1.0 - smoothstep(e1 - 0.07, e1, ph));
	}
	col *= mix(1.0, 0.46 + 0.54 * stripe, clamp(0.86 * cam, 0.0, 0.94));
	float roll_band = smoothstep(0.0, 0.12, ph) * (1.0 - smoothstep(0.12, 0.32, ph));
	col *= 1.0 - 0.075 * clamp(cam, 0.0, 1.0) * roll_band;

	/* DC-DC ripple rolling waves. */
	float rp = fract(uv0.y * (2.2 + u_pwm_freq / 180.0) - u_time * 0.42 + 0.12 * sin(uv0.x * 3.1 + u_time * 0.6));
	float r_wave = smoothstep(0.0, 0.22, rp) * (1.0 - smoothstep(0.22, 0.52, rp));
	col *= 1.0 - 0.070 * clamp(u_ripple, 0.0, 2.0) * clamp(cam, 0.0, 1.0) * r_wave;

	/* Scanline micro-pattern + lens vignette. */
	vec2 frag = uv0 * u_phys;
	float scan = 0.986 + 0.014 * sin(frag.y * 1.9 + u_time * 26.0);
	col *= mix(1.0, scan, clamp(cam, 0.0, 1.0));
	float vig = 1.0 - smoothstep(0.30, 0.86, length(c * vec2(1.0, 1.05)));
	col *= mix(1.0, 0.78 + 0.22 * vig, clamp(cam, 0.0, 1.0));

	/* Lens ghosts mirrored around frame center. */
	if (ip > 0.001) {
		vec2 gv = vec2(0.5) - cw * 0.78;
		vec3 lg = samp(gv);
		float lg_l = dot(lg, vec3(0.299, 0.587, 0.114));
		col += lg * vec3(0.95, 0.88, 1.08) * smoothstep(0.06, 0.75, lg_l) * (0.038 * ip);
		vec2 gv2 = vec2(0.5) - cw * 0.36;
		vec3 lg2 = samp(gv2);
		col += lg2 * vec3(0.82, 0.92, 1.12) * smoothstep(0.20, 0.9, dot(lg2, vec3(0.299, 0.587, 0.114))) * (0.018 * ip);
	}

	/* CFA spectral crosstalk (metameric color shift). */
	if (ip > 0.001) {
		vec3 lin0 = pow(max(col, vec3(0.0)), vec3(2.2));
		vec3 cfa = vec3(
			lin0.r * 0.92 + lin0.g * 0.07 + lin0.b * 0.015,
			lin0.r * 0.085 + lin0.g * 0.88 + lin0.b * 0.10,
			lin0.r * 0.02 + lin0.g * 0.05 + lin0.b * 0.89
		);
		col = mix(col, pow(clamp(cfa, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), clamp(0.55 * ip, 0.0, 0.85));
	}

	/* Camera ISP AE / AWB. */
	vec3 adj = vec3(u_ae) * u_awb;
	col *= mix(vec3(1.0), adj, clamp(0.92 * isp, 0.0, 1.0));

	/* Phone ISP: 4:2:0 chroma blocks + quantization noise. */
	float blk_px = max(8.0, u_phys.y / 150.0);
	vec2 bc = (floor(frag / blk_px) + vec2(0.5)) * blk_px / u_phys;
	vec3 blk_col = samp(bc);
	float lum_c = dot(col, vec3(0.299, 0.587, 0.114));
	float lum_b = dot(blk_col, vec3(0.299, 0.587, 0.114));
	vec3 chroma_b = blk_col - vec3(lum_b);
	col = mix(col, vec3(lum_c) + chroma_b, clamp(0.30 * ip, 0.0, 0.55));
	float qn = hash21(floor(frag / blk_px) + floor(u_time * 12.0) * 3.7) - 0.5;
	col += qn * 0.011 * ip * smoothstep(0.04, 0.55, lum_c);

	/* Sensor grain. */
	float gr = hash21(frag + floor(u_time * 30.0) * 7.31);
	col += (gr - 0.5) * 0.018 * ip;

	COLOR = vec4(clamp(col, vec3(0.0), vec3(1.0)), 1.0);
}
