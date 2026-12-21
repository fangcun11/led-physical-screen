export const GLASS_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
/* GLASS pass v2.1: direction-space environment reflections on a curved cover glass.
   - Reflection vector R = reflect(-V, N) sampled from an optional equirectangular environment
     map (uEnvMap, roughness -> mip LOD); when no map is configured it falls back to the
     built-in analytic room (window/softbox) in azimuth/elevation space.
   - Rounded rim Fresnel + bevel refractive bend with RGB dispersion and crisp directional edge line.
   - Roughness diffuses reflections with an anisotropic AG micro-surface; restrained veiling glare.
   - Double-surface ghost reflection, Beer-Lambert absorption, dust/scratches/smudge, tone map. */

uniform sampler2D uPanel;
uniform sampler2D uB3;
uniform sampler2D uB4;
uniform sampler2D uEnvMap;
uniform float uEnvEnabled;
uniform float uEnvRot;
uniform float uEnvGain;
uniform float uEnvMaxLod;
uniform vec2 uPhys;
uniform vec2 uGrid;
uniform float uHdrScale;
uniform float uExposure;
uniform float uGlass;
uniform float uGlassThickness;
uniform float uGlassRough;
uniform float uGlassReflect;
uniform float uGlassDirt;
uniform float uDaylight;
uniform float uDaylightTemp;
uniform float uDaylightAngle;
uniform float uCam;
uniform float uQuality;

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

float agMicro(vec2 p) {
	float a = vnoise(vec2(p.x * 190.0, p.y * 34.0) + vec2(4.7, 9.1));
	float b = vnoise(vec2(p.x * 38.0 + 11.3, p.y * 175.0));
	float c = vnoise(p * 300.0 + vec2(17.9, 2.3));
	return a * 0.48 + b * 0.32 + c * 0.20 - 0.5;
}

vec3 toneMap(vec3 x) {
	float a = 0.58;
	vec3 y = a + (1.0 - a) * (1.0 - exp(-(max(x, vec3(a)) - vec3(a)) / (1.0 - a)));
	return mix(x, y, step(vec3(a), x));
}

vec3 daylightTint(float kelvin) {
	vec3 c = mix(vec3(1.00, 0.50, 0.20), vec3(1.00, 0.68, 0.38), smoothstep(2500.0, 3500.0, kelvin));
	c = mix(c, vec3(1.00, 0.84, 0.65), smoothstep(3500.0, 4500.0, kelvin));
	c = mix(c, vec3(1.00, 1.00, 1.00), smoothstep(4500.0, 5600.0, kelvin));
	c = mix(c, vec3(0.80, 0.89, 1.00), smoothstep(5600.0, 7000.0, kelvin));
	c = mix(c, vec3(0.56, 0.75, 1.00), smoothstep(7000.0, 9000.0, kelvin));
	float lum = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.001);
	return c / lum;
}

vec3 ledToSrgb(vec3 c) {
	return vec3(
		1.660364 * c.r - 0.587540 * c.g - 0.072822 * c.b,
		-0.124563 * c.r + 1.132911 * c.g - 0.008348 * c.b,
		-0.018157 * c.r - 0.100601 * c.g + 1.118759 * c.b
	);
}

float sdRoundBox(vec2 p, vec2 b, float r) {
	vec2 q = abs(p) - b + r;
	return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

vec2 pToUv(vec2 pp, float aspect) {
	vec2 h = vec2(aspect * 0.5, 0.5);
	pp = clamp(pp, -h, h);
	return vec2(pp.x / max(aspect, 0.001) + 0.5, pp.y + 0.5);
}

/* Reflection direction -> room angular coordinates (azimuth, elevation in radians). */
vec2 envCoords(vec3 r) {
	float az = atan(r.x, r.z);
	float el = asin(clamp(r.y, -1.0, 1.0));
	return vec2(az, el);
}

/* Dark-room environment in direction space: cool ceiling/wall ambient, one HDR softbox
   panel with an interior falloff, a hot diffuser centre and subtle ribbing, plus a cool accent light. */
vec3 darkEnvDir(vec2 ang, float rough, float micro) {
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
	float dPanel = sdRoundBox(qr, vec2(bx, by), 0.045);
	float panel = 1.0 - smoothstep(-soft * 1.3, soft * 1.3, dPanel);
	vec2 nrm = qr / vec2(bx, by);
	float fall = 1.0 - 0.50 * clamp(length(nrm), 0.0, 1.0);
	float hot = exp(-(pow(nrm.x * 1.00, 2.0) + pow(nrm.y * 1.15, 2.0)));
	float tube = 1.0 - smoothstep(-soft * 0.8, soft * 0.8, sdRoundBox(qr, vec2(0.125, 0.026 + 0.010 * r), 0.020));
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
	float d2 = sdRoundBox(q2r, vec2(0.028, 0.15), 0.024);
	float strip2 = 1.0 - smoothstep(-soft * 0.8, soft * 0.8, d2);
	col += vec3(0.28, 0.55, 0.85) * strip2 * 2.10 * energy;

	float ceil = smoothstep(0.48, 0.95, el);
	col += vec3(0.014, 0.018, 0.028) * ceil;
	return max(col, vec3(0.0));
}

/* Daylight environment in direction space: directional sky sheen + perspective window
   reflection with 2x2 bright panes, dark mullions, sky gradient, clouds and a sun hot spot.
   Because it is sampled by the reflection vector, the window tapers and bends near curved edges. */
vec3 dayEnvDir(vec2 ang, float rough, vec3 tint, vec2 dir, float micro) {
	float r = clamp(rough, 0.0, 2.5);
	float az = ang.x;
	float el = ang.y;

	vec2 wc = vec2(dir.x * 0.37, dir.y * 0.27);
	vec2 q = vec2(az, el) - wc;
	float soft = 0.0045 + 0.018 * r;
	vec2 hs = vec2(0.185, 0.235);
	float d = sdRoundBox(q, hs, 0.010);
	float inWin = 1.0 - smoothstep(-soft, soft, d);
	float halo = 1.0 - smoothstep(0.0, 0.075 + 0.13 * r, max(d, 0.0));

	float da = az - wc.x;
	float de = el - wc.y;
	float toward = exp(-(da * da / 0.60 + de * de / 0.34));
	vec3 col = tint * (0.008 + 0.030 * toward) * (0.90 + 0.35 * r);

	float frameW = 0.012 + 0.005 * r;
	float fb = abs(d);
	float frame = 1.0 - smoothstep(frameW * 0.55, frameW, fb);
	float barW = 0.0075 + 0.0055 * r;
	float vbar = 1.0 - smoothstep(barW * 0.50, barW, abs(q.x + 0.006));
	float hbar = 1.0 - smoothstep(barW * 0.50, barW, abs(q.y - 0.055));
	frame = max(frame, inWin * max(vbar, hbar));

	float sky = 0.50 + 0.68 * smoothstep(-0.23, 0.23, q.y);
	float cloud = 0.80 + 0.40 * fbm2(vec2((q.x + 0.5) * 6.5 + 2.1, q.y * 7.5 + 4.3));
	float frost = 1.0 + (0.10 + 0.14 * r) * micro;
	float pane = max(sky * cloud * frost, 0.0);

	vec2 sunQ = q - vec2(dir.x * 0.062, 0.090);
	float sun = exp(-(sunQ.x * sunQ.x / 0.0055 + sunQ.y * sunQ.y / 0.0095));

	float epos = (fb - frameW) / (0.0040 + 0.0060 * r);
	float edgeHi = exp(-epos * epos) * inWin;
	float rs = smoothstep(0.0, 1.4, r);

	col += tint * inWin * pane * 26.0 * (1.0 - 0.90 * frame);
	col += tint * inWin * sun * 60.0 * (1.0 - 0.50 * rs) * (1.0 - 0.75 * frame);
	col += tint * inWin * edgeHi * 5.0 * (1.0 - 0.55 * rs);
	col += tint * halo * halo * (0.90 + 0.40 * r);
	return max(col, vec3(0.0));
}

/* Equirectangular map lookup: image centre (u=0.5) faces +Z (the viewer), right is +X,
   top row is zenith (+Y). uEnvRot rotates the panorama around the vertical axis (radians).
   LDR sRGB images are linearised then multiplied by the same HDR gain as the analytic lights. */
vec2 envUv(vec3 r, float rot) {
	float az = atan(r.x, r.z) - rot;
	float el = asin(clamp(r.y, -1.0, 1.0));
	return vec2(az / 6.28318531 + 0.5, 0.5 - el / 3.14159265);
}

vec3 envMapRadiance(vec3 refl, float rough) {
	float lod = clamp(rough * 2.4, 0.0, uEnvMaxLod);
	vec3 c = textureLod(uEnvMap, envUv(refl, uEnvRot), lod).rgb;
	return pow(max(c, vec3(0.0)), vec3(2.2)) * 30.0 * uEnvGain;
}

vec3 reflectEnv(vec3 refl, float rough, float dayK, vec3 tint, vec2 dayDir, float micro) {
	vec3 col;
	if (uEnvEnabled > 0.5) {
		col = envMapRadiance(refl, rough);
	} else {
		col = darkEnvDir(envCoords(refl), rough, micro);
	}
	if (dayK > 0.0001) {
		col += dayEnvDir(envCoords(refl), rough, tint, dayDir, micro) * dayK;
	}
	return max(col, vec3(0.0));
}

float scratchLayer(vec2 p, float scale, float pxScale, float prob) {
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
	float width = max(0.010, 0.85 * pxScale * scale);
	float taper = 1.0 - smoothstep(len * 0.70, len, abs(along));
	float line = 1.0 - smoothstep(0.0, width, across);
	return line * taper * (0.35 + 0.65 * hash21(id + vec2(53.9, 11.3)));
}

float dustMask(vec2 p, float pxScale) {
	vec2 g = p * 68.0;
	vec2 id = floor(g);
	vec2 f = fract(g) - vec2(0.5);
	float h0 = hash21(id + vec2(11.3, 27.9));
	float h1 = hash21(id + vec2(37.9, 4.1));
	float h2 = hash21(id + vec2(71.1, 19.3));
	float h3 = hash21(id + vec2(93.7, 51.7));
	vec2 c = (vec2(h1, h2) - vec2(0.5)) * 0.46;
	float r = max(0.035 + 0.13 * h3 * h3, 0.75 * pxScale * 68.0);
	float d = length(f - c);
	float speck = (1.0 - smoothstep(r * 0.40, r, d)) * step(0.855, h0);
	return speck * (0.45 + 0.55 * h1);
}

float smudgeMask(vec2 p) {
	float n = fbm2(p * 2.7 + vec2(1.7, 9.3));
	float blob = smoothstep(0.52, 0.80, n);
	vec2 c = p - vec2(-0.055, 0.105);
	float ridge = 0.5 + 0.5 * sin(length(c) * 118.0 + n * 9.0);
	return blob * (0.72 + 0.28 * ridge);
}

void main() {
	vec2 uv = gl_FragCoord.xy / uPhys;
	float aspect = uPhys.x / max(uPhys.y, 1.0);
	vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
	vec2 halfP = vec2(aspect * 0.5, 0.5);
	vec2 tilt = clamp(vec2(p.x / max(halfP.x, 0.001), p.y / max(halfP.y, 0.001)), vec2(-1.0), vec2(1.0));
	vec2 cellP = vec2(aspect / uGrid.x, 1.0 / uGrid.y);
	float pxScale = 1.0 / max((uPhys.x / uGrid.x) * uGrid.y, 1.0);

	float glassK = clamp(uGlass, 0.0, 2.0);
	float thick = clamp(uGlassThickness, 0.0, 3.0);
	float rough = clamp(uGlassRough, 0.0, 2.0);
	float reflectK = clamp(uGlassReflect, 0.0, 2.0);
	float dirt = clamp(uGlassDirt, 0.0, 2.0);
	float camK = clamp(uCam, 0.0, 2.0);
	float dayAmt = clamp(uDaylight, 0.0, 2.0);
	float dayK = dayAmt * glassK;
	vec3 dayTint = daylightTint(uDaylightTemp);
	float dayRad = radians(uDaylightAngle);
	vec2 dayDir = vec2(cos(dayRad), sin(dayRad));

	float thickGlass = thick * glassK;

	/* View vector, rounded-rim normal (for curved reflection), stronger perimeter Fresnel. */
	float edgeRim = smoothstep(0.74, 1.0, max(abs(tilt.x), abs(tilt.y)));
	float curveK = edgeRim * edgeRim;
	vec3 V = normalize(vec3(-tilt.x * 0.52, -tilt.y * 0.52, 1.0));
	vec3 N = normalize(vec3(tilt.x * 0.42 * curveK, tilt.y * 0.42 * curveK, 1.0));
	vec3 R = reflect(-V, N);
	vec3 Vf = normalize(vec3(-tilt.x * (0.56 + 2.20 * curveK), -tilt.y * (0.56 + 2.20 * curveK), 1.0));
	float cosT = max(Vf.z, 0.18);
	float fresnel = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
	float pathCos = max(Vf.z, 0.32);
	float a2 = 0.25 * dot(tilt, tilt);

	/* Perimeter bevel and inward refraction bend in LED-cell units. */
	vec2 edgeDist = halfP - abs(p);
	vec2 distCells = edgeDist / max(cellP, vec2(0.00001));
	float edgeMin = min(distCells.x, distCells.y);
	float bevelW = 1.50 + 1.15 * thick;
	float bevel = 1.0 - smoothstep(0.0, bevelW, edgeMin);
	float wx = 1.0 - smoothstep(0.0, bevelW * 1.7, distCells.x);
	float wy = 1.0 - smoothstep(0.0, bevelW * 1.7, distCells.y);
	vec2 inward = vec2(-(p.x >= 0.0 ? 1.0 : -1.0) * wx * wx, -(p.y >= 0.0 ? 1.0 : -1.0) * wy * wy);
	vec2 bendCells = inward * (1.25 + 0.65 * thickGlass);
	vec2 bendP = bendCells * cellP;

	/* Bevel chromatic dispersion + parallax in RGB */
	vec2 parP = -tilt * cellP * (0.45 * thickGlass);
	float disp = min(0.18, 0.055 * thickGlass);
	float edgeDisp = min(0.30, 0.09 + 0.05 * thickGlass);
	vec2 bendR = bendP * (1.0 + edgeDisp);
	vec2 bendB = bendP * (1.0 - edgeDisp);
	vec3 panelLin = vec3(
		texture(uPanel, pToUv(p + bendR + parP * (1.0 + disp * 1.8), aspect)).r,
		texture(uPanel, pToUv(p + bendP + parP, aspect)).g,
		texture(uPanel, pToUv(p + bendB + parP * (1.0 - disp * 1.8), aspect)).b
	) * uHdrScale;

	if (glassK <= 0.0005) {
		vec3 offMapped = toneMap(max(panelLin, vec3(0.0)) * uExposure);
		outColor = vec4(pow(clamp(offMapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
	} else {
		/* Edge compression / darkening + Beer-Lambert absorption. */
		panelLin *= 1.0 - (0.14 + 0.06 * thick) * bevel * min(glassK, 1.5);
		float opticalPath = thick * (1.0 + 2.4 * bevel) / pathCos;
		vec3 absorb = vec3(0.052, 0.010, 0.030);
		vec3 transTint = exp(-absorb * opticalPath * glassK * 0.86);
		panelLin *= transTint * (1.0 - 0.18 * fresnel * glassK);

		/* Surface contamination: dust, fine scratches, oily smudge. */
		float dust = 0.0;
		float scratch = 0.0;
		float smudge = 0.0;
		float dirtK = dirt * glassK;
		if (dirtK > 0.001) {
			dust = dustMask(p, pxScale);
			scratch = max(
				scratchLayer(p, 21.0, pxScale, 0.78),
				0.65 * scratchLayer(p + vec2(2.3, 5.1), 43.0, pxScale, 0.84)
			);
			smudge = smudgeMask(p);
		}
		float edgeDust = 1.15 - 0.30 * smoothstep(0.06, 0.42, edgeMin);
		dust *= edgeDust;
		float occl = clamp((dust * 0.28 + scratch * 0.14 + smudge * 0.03) * dirtK, 0.0, 0.60);
		panelLin *= 1.0 - occl;

		/* AG micro-surface lobe + noise-driven double-surface blur direction. */
		float micro = agMicro(p);
		vec2 agJit = vec2(
			vnoise(p * 115.0 + vec2(3.1, 8.7)),
			vnoise(p * 115.0 + vec2(27.7, 14.3))
		) - 0.5;

		/* Direction-space environment reflection: front + softly blurred double-surface ghost.
		   Low quality (uQuality < 0.5) skips the two back-surface taps: 3 -> 1 env samples/pixel. */
		vec3 envFront = reflectEnv(R, rough, dayK, dayTint, dayDir, micro);
		vec3 envCol = envFront;
		if (uQuality > 0.5) {
			vec2 backShift = tilt * (0.006 + 0.008 * thick) + agJit * (0.012 * (rough + 0.35));
			vec3 rb1 = normalize(R + vec3(backShift.x, backShift.y, 0.0));
			vec3 rb2 = normalize(R - vec3(backShift.x, backShift.y, 0.0));
			vec3 envBack = 0.5 * (
				reflectEnv(rb1, rough + 0.35, dayK, dayTint, dayDir, micro) +
				reflectEnv(rb2, rough + 0.35, dayK, dayTint, dayDir, micro)
			);
			envCol += 0.22 * envBack * vec3(0.93, 0.97, 1.02);
		}
		envCol *= 1.0 + (0.08 + 0.14 * rough) * micro;

		float reflGain = reflectK * glassK * fresnel * (1.0 + 0.12 * camK);
		reflGain *= 1.0 + (dust * 1.05 + scratch * 1.45 + smudge * 0.85) * dirtK;
		vec3 reflCol = envCol * reflGain;

		vec3 dirtScatter = vec3(0.50, 0.58, 0.72) * (dust * 0.010 + scratch * 0.007) * dirtK;
		dirtScatter += dayTint * dayK * (dust * 0.040 + scratch * 0.032 + smudge * 0.026) * dirtK
			* (1.0 + 0.25 * reflectK);

		/* Restrained veiling glare: keep panel contrast under strong daylight. */
		vec3 veilLin = dayTint * dayK * (0.0012 + 0.0026 * rough)
			* (1.0 + 0.35 * smudge * dirtK) * (1.0 + 0.15 * camK);

		/* Double-surface panel ghost with thickness-driven offset and dispersion. */
		float ghostGeom = min(thick, 2.5) * (1.12 - 0.12 * rough);
		float ghostAmt = 0.052 * glassK * clamp(ghostGeom, 0.0, 3.0);
		vec2 ghostVec = vec2(0.90, 0.48) * cellP * thick + tilt * cellP * vec2(0.28, 0.11) * thick;
		vec3 ghostLin = vec3(0.0);
		if (ghostAmt > 0.0001) {
			ghostLin = vec3(
				texture(uPanel, pToUv(p + ghostVec * 1.03, aspect)).r,
				texture(uPanel, pToUv(p + ghostVec, aspect)).g,
				texture(uPanel, pToUv(p + ghostVec * 0.97, aspect)).b
			) * uHdrScale * ghostAmt;
		}

		/* AG haze: B3/B4 bloom scatter + micro-jitter, scales with roughness. */
		vec3 hazeLin = vec3(0.0);
		float roughGain = pow(max(rough, 0.0), 0.85);
		if (roughGain > 0.0001) {
			vec2 nCoord = p * vec2(uGrid.x / aspect, uGrid.y) * 0.55;
			vec2 jit = (vec2(vnoise(nCoord + vec2(3.1, 3.1)), vnoise(nCoord + vec2(27.7, 27.7))) - vec2(0.5))
				* cellP * (0.9 * rough);
			vec2 huv = pToUv(p + jit, aspect);
			vec3 hazeLed = (texture(uB3, huv).rgb * 0.45 + texture(uB4, huv).rgb * 0.55) * uHdrScale;
			float hazeAmt = 0.045 * glassK * roughGain * (1.0 + 0.8 * a2);
			hazeAmt *= 1.0 + 0.32 * smudge * dirtK;
			hazeLin = max(ledToSrgb(hazeLed), vec3(0.0)) * hazeAmt;
		}

		/* Crisp directional bevel highlight: only the light-facing rim catches a sharp line. */
		float linePos = (edgeMin - (0.62 + 0.28 * thick)) / (0.26 + 0.09 * thick);
		float edgeLine = exp(-linePos * linePos);
		vec2 edgeN = normalize(vec2(
			(p.x >= 0.0 ? 1.0 : -1.0) * wx * wx,
			(p.y >= 0.0 ? 1.0 : -1.0) * wy * wy
		) + vec2(0.0001, 0.0001));
		float edgeFacing = pow(clamp(dot(edgeN, dayDir) * 0.5 + 0.5, 0.0, 1.0), 1.6);
		float darkDir = clamp(dot(edgeN, normalize(vec2(-0.55, 0.83))), 0.0, 1.0);
		float edgeSpec = edgeLine * thick * min(glassK, 1.5);
		vec3 edgeGlow = envFront * edgeSpec * (0.42 + 0.50 * reflectK) * (0.20 + 0.80 * darkDir) * 0.60;
		edgeGlow += vec3(0.80, 0.90, 1.00) * edgeSpec * (0.88 + 0.20 * thick) * pow(darkDir, 2.2) * (0.45 + 0.40 * reflectK);
		edgeGlow += dayTint * edgeSpec * dayK * edgeFacing * (0.72 + 0.45 * reflectK);
		edgeGlow += vec3(0.24, 0.32, 0.48) * edgeSpec * (0.025 + 0.035 * rough) * (0.15 + 0.85 * darkDir);

		vec3 total = panelLin + ghostLin + hazeLin + reflCol + dirtScatter + edgeGlow + veilLin;
		vec3 mapped = toneMap(max(total, vec3(0.0)) * uExposure);
		outColor = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
	}
}
`;