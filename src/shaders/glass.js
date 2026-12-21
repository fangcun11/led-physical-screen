export const GLASS_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
/* GLASS pass: cover glass transmission, curved-edge refraction/dispersion, Fresnel environment,
   structured daylight window reflection, anisotropic AG haze, double-surface ghosting,
   dust/scratches/smudge, bevel highlight and tone map. */

uniform sampler2D uPanel;
uniform sampler2D uB3;
uniform sampler2D uB4;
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

/* Daylight environment: broad directional sky sheen + perspective 2x2 window reflection
   with real panes, dark mullions, frosted sky gradient and bright sun core. */
vec3 daylightEnv(vec2 p, float rough, vec3 tint, vec2 dir, float aspect) {
	vec2 nrm = vec2(-dir.y, dir.x);
	float along = dot(p, dir);
	float across = dot(p, nrm);
	float sky = 0.26 + 0.74 * smoothstep(-0.48, 0.50, along);
	vec3 col = tint * sky * (0.020 + 0.018 * rough);

	float micro = agMicro(p);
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
	float d = sdRoundBox(q, hs, 0.010);
	float inWin = 1.0 - smoothstep(-soft, soft, d);
	float halo = 1.0 - smoothstep(0.0, 0.060 + 0.085 * rough, max(d, 0.0));

	float frameW = 0.0052 + 0.0018 * rough;
	float fb = abs(d);
	float frame = 1.0 - smoothstep(frameW * 0.55, frameW, fb);
	float barW = 0.0042 + 0.0024 * rough;
	float vbar = 1.0 - smoothstep(barW * 0.50, barW, abs(q.x + 0.003));
	float hbar = 1.0 - smoothstep(barW * 0.50, barW, abs(q.y - 0.035));
	frame = max(frame, inWin * max(vbar, hbar));

	float skyUp = 0.48 + 0.68 * smoothstep(-0.19, 0.19, q.y);
	float cloud = 0.78 + 0.44 * fbm2(vec2((q.x + 0.25) * 8.0 + 2.1, q.y * 5.5 + 4.3));
	float frost = 1.0 + (0.12 + 0.14 * rough) * micro;
	float pane = max(skyUp * cloud * frost, 0.0);

	vec2 sunQ = q - vec2(dir.x * 0.040, 0.082);
	float sun = exp(-(sunQ.x * sunQ.x / 0.0035 + sunQ.y * sunQ.y / 0.0060));

	float epos = (fb - frameW) / (0.0014 + 0.0022 * rough);
	float edgeHi = exp(-epos * epos) * inWin;
	float roughSoft = smoothstep(0.0, 1.4, rough);

	/* HDR reflected sky radiance: stays above 1.0 so tone map keeps crisp highlights. */
	col += tint * inWin * pane * 4.2 * (1.0 - 0.90 * frame);
	col += tint * inWin * sun * 4.6 * (1.0 - 0.50 * roughSoft) * (1.0 - 0.75 * frame);
	col += tint * inWin * edgeHi * 0.62 * (1.0 - 0.55 * roughSoft);
	col += tint * halo * halo * (0.18 + 0.07 * rough);
	return max(col, vec3(0.0));
}

/* Procedural dark-room environment: cool ceiling pool + HDR softbox strip reflection
   with rough-controlled anisotropic core/halo + thin secondary cyan strip. */
vec3 envRadiance(vec2 p, float rough) {
	float r = clamp(rough, 0.0, 2.5);
	float micro = agMicro(p);
	vec3 env = mix(vec3(0.006, 0.008, 0.013), vec3(0.020, 0.026, 0.040), smoothstep(-0.50, 0.50, p.y));
	float top = (p.x - 0.02) / 0.36;
	env += vec3(0.035, 0.046, 0.074) * exp(-top * top) * smoothstep(-0.10, 0.55, p.y);

	vec2 n1 = normalize(vec2(2.0, 0.55));
	vec2 n2 = normalize(vec2(-0.55, 2.0));
	float a1 = dot(p, n1);
	float l1 = dot(p, n2);
	float wCore = 0.015 + 0.044 * r;
	float wHalo = 0.045 + 0.110 * r;
	float c1 = (a1 + 0.070 + 0.030 * r) / wCore;
	float h1 = (a1 + 0.074) / wHalo;
	float l1s = l1 - 0.055;
	float ext = 0.55 + 0.45 * exp(-(l1s * l1s) / 0.32);
	float streakMod = 0.86 + 0.30 * (micro + 0.5) * (0.45 + 0.55 * r);
	float core = exp(-c1 * c1) * ext * streakMod;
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

	/* Rounded cover-glass view vector: stronger tilt at perimeter -> Fresnel rim. */
	float edgeRim = smoothstep(0.74, 1.0, max(abs(tilt.x), abs(tilt.y)));
	float curveK = edgeRim * edgeRim;
	vec3 V = normalize(vec3(-tilt.x * (0.56 + 1.95 * curveK), -tilt.y * (0.56 + 1.95 * curveK), 1.0));
	float cosT = max(V.z, 0.22);
	float fresnel = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
	float pathCos = max(V.z, 0.32);
	float a2 = 0.25 * dot(tilt, tilt);

	/* Perimeter bevel and inward refraction bend in LED-cell units. */
	vec2 edgeDist = halfP - abs(p);
	vec2 distCells = edgeDist / max(cellP, vec2(0.00001));
	float edgeMin = min(distCells.x, distCells.y);
	float bevelW = 1.35 + 1.10 * thick;
	float bevel = 1.0 - smoothstep(0.0, bevelW, edgeMin);
	float wx = 1.0 - smoothstep(0.0, bevelW * 1.7, distCells.x);
	float wy = 1.0 - smoothstep(0.0, bevelW * 1.7, distCells.y);
	vec2 inward = vec2(-(p.x >= 0.0 ? 1.0 : -1.0) * wx * wx, -(p.y >= 0.0 ? 1.0 : -1.0) * wy * wy);
	vec2 bendCells = inward * (1.00 + 0.55 * thickGlass);
	vec2 bendP = bendCells * cellP;

	/* Bevel chromatic dispersion + parallax in RGB */
	vec2 parP = -tilt * cellP * (0.45 * thickGlass);
	float disp = min(0.18, 0.055 * thickGlass);
	float edgeDisp = min(0.30, 0.10 + 0.05 * thickGlass);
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
		panelLin *= 1.0 - (0.15 + 0.06 * thick) * bevel * min(glassK, 1.5);
		float opticalPath = thick * (1.0 + 2.4 * bevel) / pathCos;
		vec3 absorb = vec3(0.052, 0.010, 0.030);
		vec3 transTint = exp(-absorb * opticalPath * glassK * 0.86);
		panelLin *= transTint * (1.0 - 0.20 * fresnel * glassK);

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
		float occl = clamp((dust * 0.42 + scratch * 0.24 + smudge * 0.05) * dirtK, 0.0, 0.70);
		panelLin *= 1.0 - occl;

		/* Front sharp environment + blurred, offset back surface reflection. */
		vec2 envP = p + tilt * (0.008 * thickGlass);
		vec3 envFront = envRadiance(envP, rough) + daylightEnv(envP, rough, dayTint, dayDir, aspect) * dayK;
		vec2 backOff = vec2(1.25, 0.72) * cellP * thick * (0.55 + 0.45 * glassK);
		vec2 envBp = envP + backOff + tilt * (0.009 * thickGlass);
		vec2 eb1 = envBp + vec2(0.006, 0.003) * rough;
		vec2 eb2 = envBp - vec2(0.006, 0.003) * rough;
		vec3 envBack = 0.5 * (
			envRadiance(eb1, rough + 0.35) + daylightEnv(eb1, rough + 0.35, dayTint, dayDir, aspect) * dayK +
			envRadiance(eb2, rough + 0.35) + daylightEnv(eb2, rough + 0.35, dayTint, dayDir, aspect) * dayK
		);
		vec3 envCol = envFront + 0.46 * envBack * vec3(0.93, 0.97, 1.02);

		/* Anisotropic AG micro-modulation of the reflection lobe. */
		float micro = agMicro(p);
		envCol *= 1.0 + (0.10 + 0.14 * rough) * micro;

		float reflGain = reflectK * glassK * fresnel * (1.0 + 0.55 * camK);
		reflGain *= 1.0 + (dust * 1.05 + scratch * 1.45 + smudge * 0.85) * dirtK;
		vec3 reflCol = envCol * reflGain;

		vec3 dirtScatter = vec3(0.50, 0.58, 0.72) * (dust * 0.010 + scratch * 0.007) * dirtK;
		dirtScatter += dayTint * dayK * (dust * 0.045 + scratch * 0.035 + smudge * 0.030) * dirtK
			* (1.0 + 0.25 * reflectK);

		/* Daylight veiling glare: restrained so panel contrast survives. */
		vec3 veilLin = dayTint * dayK * (0.0018 + 0.0036 * rough)
			* (1.0 + 0.35 * smudge * dirtK) * (1.0 + 0.15 * camK);

		/* Double-surface ghost with thickness-driven offset and dispersion. */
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
			float hazeAmt = 0.050 * glassK * roughGain * (1.0 + 0.8 * a2);
			hazeAmt *= 1.0 + 0.32 * smudge * dirtK;
			hazeLin = max(ledToSrgb(hazeLed), vec3(0.0)) * hazeAmt;
		}

		/* Bevel highlight: sharp inner line + directional daylight edge + rim pool. */
		float linePos = (edgeMin - (0.72 + 0.32 * thick)) / (0.36 + 0.12 * thick);
		float edgeLine = exp(-linePos * linePos);
		vec2 edgeN = normalize(vec2(
			(p.x >= 0.0 ? 1.0 : -1.0) * wx * wx,
			(p.y >= 0.0 ? 1.0 : -1.0) * wy * wy
		) + vec2(0.0001, 0.0001));
		float edgeFacing = clamp(dot(edgeN, dayDir) * 0.5 + 0.5, 0.0, 1.0);
		float edgeDarkBias = 0.35 + 0.65 * clamp(dot(edgeN, normalize(vec2(-0.55, 0.83))) * 0.5 + 0.5, 0.0, 1.0);
		float edgeSpec = edgeLine * thick * min(glassK, 1.6);
		vec3 edgeGlow = envFront * edgeSpec * (0.17 + 0.26 * reflectK) * edgeDarkBias;
		edgeGlow += vec3(0.30, 0.42, 0.62) * edgeSpec * (0.05 + 0.07 * rough) * edgeDarkBias;
		edgeGlow += dayTint * edgeSpec * dayK * edgeFacing * (0.40 + 0.35 * reflectK);

		float rimBand = smoothstep(bevelW * 1.8, 0.0, edgeMin) * edgeRim;
		vec3 rimGlow = envCol * rimBand * fresnel * 0.12 * reflectK * glassK;

		vec3 total = panelLin + ghostLin + hazeLin + reflCol + dirtScatter + edgeGlow + veilLin + rimGlow;

		vec3 mapped = toneMap(max(total, vec3(0.0)) * uExposure);
		outColor = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
	}
}
`;
