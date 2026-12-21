/**
 * WebGL2 / GLSL ES 3.00 port of the Godot 3D PBR cover-glass shaders:
 *   - GLASS3D_VERT: board-local mesh transform (panel + glass shell)
 *   - GLASS3D_FRAG: slim LED-style cover glass (GGX + Fresnel + equirect IBL + slab refraction)
 *   - PANEL3D_VERT / PANEL3D_FRAG: LED panel backdrop quad (tone map + gamma)
 *   - BLIT_FRAG: scaled 3D viewport resolve to the destination target
 *
 * Coordinate note: WebGL framebuffer textures use a bottom-left origin, so panel UVs use
 * `p.y / h + 0.5` (Godot uses `0.5 - p.y / h` for its top-left viewport textures).
 */

export const GLASS3D_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNormal;
void main() {
  vPos = aPos;
  vNormal = aNormal;
  gl_Position = uViewProj * uModel * vec4(aPos, 1.0);
}
`;

export const PANEL3D_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = uViewProj * uModel * vec4(aPos, 1.0);
}
`;

export const GLASS3D_FRAG = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uPanel;
uniform sampler2D uB3;
uniform sampler2D uB4;
uniform sampler2D uEnvMap;
uniform float uEnvEnabled;
uniform float uEnvRot;
uniform float uEnvGain;
uniform float uEnvMaxLod;
uniform mat3 uBoardToWorld;
uniform vec3 uCamLocal;
uniform vec2 uPanelSize;
uniform vec2 uOuterHalf;
uniform float uCornerR;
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
uniform float uQuality;
uniform float uBackZ;
uniform float uBaseThickness;
uniform float uBevelW;

in vec3 vPos;
in vec3 vNormal;
out vec4 outColor;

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

vec2 envCoords(vec3 r) {
  float az = atan(r.x, r.z);
  float el = asin(clamp(r.y, -1.0, 1.0));
  return vec2(az, el);
}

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

vec3 reflectEnv(vec3 reflW, float rough, float dayK, vec3 tint, vec2 dayDir, float micro) {
  vec3 col;
  if (uEnvEnabled > 0.5) {
    col = envMapRadiance(reflW, rough);
  } else {
    col = darkEnvDir(envCoords(reflW), rough, micro);
  }
  if (dayK > 0.0001) {
    col += dayEnvDir(envCoords(reflW), rough, tint, dayDir, micro) * dayK;
  }
  return max(col, vec3(0.0));
}

float scratchLayer(vec2 p, float scale, float pxScale, float prob) {
  vec2 g = p * scale;
  vec2 id = floor(g);
  vec2 f = fract(g) - vec2(0.5);
  float h = hash21(id + vec2(17.3, 5.9));
  if (h < prob) return 0.0;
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

vec3 ggxDirect(vec3 N, vec3 V, vec3 L, vec3 lightCol, float inten, float a2, float NdotV) {
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0001) return vec3(0.0);
  vec3 H = normalize(V + L);
  float NdotH = max(dot(N, H), 0.0);
  float VdotH = max(dot(V, H), 0.0);
  float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159265 * d * d + 1e-5);
  float k = a2 * 0.5;
  float G = (NdotL / (NdotL * (1.0 - k) + k)) * (NdotV / (NdotV * (1.0 - k) + k));
  vec3 Fh = vec3(0.04) + vec3(0.96) * pow(1.0 - VdotH, 5.0);
  return lightCol * inten * (D * G * Fh / (4.0 * NdotV * NdotL + 1e-4)) * NdotL;
}

vec3 rotateY(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

vec2 tracePanelUv(vec3 p, vec3 ng, vec3 v, float ior, out float pathLen) {
  vec3 I = refract(-v, ng, 1.0 / ior);
  pathLen = 0.0;
  if (dot(I, I) < 0.5) {
    float ts = (0.0 - p.z) / min(v.z, -0.05);
    vec3 ps = p + v * ts;
    return vec2(ps.x / uPanelSize.x + 0.5, ps.y / uPanelSize.y + 0.5);
  }
  float dz = I.z;
  if (dz > -1e-4) {
    float ts = (0.0 - p.z) / min(v.z, -0.05);
    vec3 ps = p + v * ts;
    return vec2(ps.x / uPanelSize.x + 0.5, ps.y / uPanelSize.y + 0.5);
  }
  float t = (uBackZ - p.z) / dz;
  if (t < 0.0) t = 0.0;
  vec3 pb = p + I * t;
  pathLen = t;
  vec3 I2 = refract(I, vec3(0.0, 0.0, 1.0), ior);
  if (dot(I2, I2) < 0.5 || I2.z > -1e-4) I2 = I;
  float t2 = (0.0 - pb.z) / min(I2.z, -1e-4);
  vec3 pp = pb + I2 * max(t2, 0.0);
  return vec2(pp.x / uPanelSize.x + 0.5, pp.y / uPanelSize.y + 0.5);
}

float panelInside(vec2 uv) {
  vec2 e = smoothstep(vec2(0.0), vec2(0.004), uv) * smoothstep(vec2(0.0), vec2(0.004), vec2(1.0) - uv);
  return e.x * e.y;
}

void main() {
  vec3 p = vPos;
  vec3 nGeom = normalize(vNormal);
  vec3 v = normalize(uCamLocal - p);
  if (dot(nGeom, v) < 0.0) {
    nGeom = -nGeom;
  }

  float glassK = clamp(uGlass, 0.0, 2.0);
  if (glassK <= 0.0005) {
    vec2 uv0 = vec2(p.x / uPanelSize.x + 0.5, p.y / uPanelSize.y + 0.5);
    vec3 lin = texture(uPanel, clamp(uv0, vec2(0.0), vec2(1.0))).rgb * uHdrScale;
    vec3 mapped = toneMap(max(lin, vec3(0.0)) * uExposure);
    outColor = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
  } else {
    float aspect = uPanelSize.x / max(uPanelSize.y, 0.001);
    vec2 g = vec2(p.x / uPanelSize.y, p.y / uPanelSize.y);
    vec2 gTilt = clamp(g / vec2(aspect * 0.5, 0.5), vec2(-1.0), vec2(1.0));
    float pxScale = 1.0 / max((uPhys.x / uGrid.x) * uGrid.y, 1.0);

    float thick = clamp(uGlassThickness, 0.0, 3.0);
    float rough = clamp(uGlassRough, 0.0, 2.0);
    float reflectK = clamp(uGlassReflect, 0.0, 2.0);
    float dirt = clamp(uGlassDirt, 0.0, 2.0);
    float dayAmt = clamp(uDaylight, 0.0, 2.0);
    float dayK = dayAmt * glassK;
    vec3 dayTint = daylightTint(uDaylightTemp);
    float dayRad = uDaylightAngle * 0.01745329252;
    vec2 dayDir = vec2(cos(dayRad), sin(dayRad));

    float dust = 0.0;
    float scratch = 0.0;
    float smudge = 0.0;
    float dirtK = dirt * glassK;
    if (dirtK > 0.001) {
      dust = dustMask(g, pxScale);
      scratch = max(
        scratchLayer(g, 21.0, pxScale, 0.78),
        0.65 * scratchLayer(g + vec2(2.3, 5.1), 43.0, pxScale, 0.84)
      );
      smudge = smudgeMask(g);
    }
    float glassSdf = sdRoundBox(vec2(p.x, p.y), uOuterHalf, uCornerR);
    float edgeD = max(-glassSdf, 0.0);
    float edgeW = 0.11 * uPanelSize.x;
    float edgeDust = 1.15 - 0.30 * smoothstep(0.0, edgeW, edgeD);
    dust *= edgeDust;
    float occl = clamp((dust * 0.28 + scratch * 0.14 + smudge * 0.03) * dirtK, 0.0, 0.60);

    float micro = agMicro(g);
    vec2 agJit = vec2(
      vnoise(g * 115.0 + vec2(3.1, 8.7)),
      vnoise(g * 115.0 + vec2(27.7, 14.3))
    ) - 0.5;
    float microAmp = (0.00035 + 0.00080 * rough) * glassK;
    vec3 N = normalize(nGeom + vec3(agJit.x, agJit.y, 0.0) * microAmp);
    vec3 V = normalize(v);
    float NdotV = clamp(dot(N, V), 1e-4, 1.0);
    vec3 R = reflect(-V, N);
    vec3 Rw = normalize(uBoardToWorld * R);

    float alphaG = clamp(0.025 + 0.30 * pow(rough, 1.15), 0.02, 0.92);
    float a2 = alphaG * alphaG;

    float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 5.0);
    vec3 F = vec3(fresnel);

    vec3 envFront = reflectEnv(Rw, rough, dayK, dayTint, dayDir, micro);
    vec3 envCol = envFront * (1.0 + (0.08 + 0.14 * rough) * micro);
    if (uQuality > 0.5) {
      vec3 ghostOff = normalize(vec3(0.34, 0.20, 0.0)) * (0.024 + 0.050 * rough);
      vec3 Rg = normalize(R + ghostOff);
      vec3 Rwg = normalize(uBoardToWorld * Rg);
      vec3 envBack = reflectEnv(Rwg, rough + 0.45, dayK, dayTint, dayDir, micro);
      envCol += 0.16 * envBack * vec3(0.93, 0.97, 1.02);
    }

    float envRot = (uEnvEnabled > 0.5) ? uEnvRot : 0.0;
    vec3 Lsoft = normalize(rotateY(vec3(0.52, 0.24, 0.82), envRot));
    vec3 Lwin = normalize(rotateY(vec3(-0.62, 0.10, 0.78), envRot));
    vec3 Ltop = normalize(rotateY(vec3(0.10, 0.62, 0.78), envRot));
    vec3 direct = vec3(0.0);
    direct += ggxDirect(N, V, Lsoft, vec3(0.94, 0.97, 1.00), 2.4, a2, NdotV);
    direct += ggxDirect(N, V, Lwin, vec3(0.72, 0.84, 1.00), 1.5, a2, NdotV);
    direct += ggxDirect(N, V, Ltop, vec3(0.85, 0.92, 1.00), 0.9, a2, NdotV);

    float dirtBoost = 1.0 + (dust * 1.05 + scratch * 1.45 + smudge * 0.85) * dirtK;
    float reflGain = reflectK * glassK * dirtBoost;
    vec3 reflCol = (envCol + direct) * F * reflGain;

    float frontK = smoothstep(uBevelW - 0.0015, uBevelW + 0.0015, edgeD);
    float fritW = 0.016 * uPanelSize.x;
    float frit = (1.0 - smoothstep(uBevelW, uBevelW + fritW, edgeD)) * frontK;
    reflCol *= 1.0 - 0.30 * frit;

    float pathLen = 0.0;
    vec2 uvG = tracePanelUv(p, nGeom, V, 1.500, pathLen);
    float disp = min(0.032, 0.011 * thick);
    vec3 panelLin;
    if (uQuality > 0.5) {
      float pathR = 0.0;
      float pathB = 0.0;
      vec2 uvR = tracePanelUv(p, nGeom, V, 1.500 - disp * 1.5, pathR);
      vec2 uvB = tracePanelUv(p, nGeom, V, 1.500 + disp * 1.5, pathB);
      vec3 cr = texture(uPanel, clamp(uvR, vec2(0.0), vec2(1.0))).rgb;
      vec3 cg = texture(uPanel, clamp(uvG, vec2(0.0), vec2(1.0))).rgb;
      vec3 cb = texture(uPanel, clamp(uvB, vec2(0.0), vec2(1.0))).rgb;
      float inR = panelInside(uvR);
      float inG = panelInside(uvG);
      float inB = panelInside(uvB);
      panelLin = vec3(cr.r * inR, cg.g * inG, cb.b * inB) * uHdrScale;
    } else {
      vec3 cc = texture(uPanel, clamp(uvG, vec2(0.0), vec2(1.0))).rgb;
      panelLin = cc * panelInside(uvG) * uHdrScale;
    }

    float opticalPath = clamp(pathLen / max(uBaseThickness, 0.002), 0.0, 12.0);
    vec3 absorb = vec3(0.052, 0.010, 0.030);
    vec3 transTint = exp(-absorb * opticalPath * glassK * 0.86);
    panelLin *= transTint;
    panelLin *= (1.0 - occl) * (1.0 - fresnel * glassK * 0.92);
    panelLin *= 1.0 - 0.94 * frit;

    vec3 hazeLin = vec3(0.0);
    float roughGain = pow(max(rough, 0.0), 0.85);
    if (roughGain > 0.0001) {
      vec2 jit = agJit * (0.018 * rough);
      vec2 huv = clamp(uvG + jit, vec2(0.0), vec2(1.0));
      vec3 hazeLed = (texture(uB3, huv).rgb * 0.45 + texture(uB4, huv).rgb * 0.55) * uHdrScale;
      float a2Shade = 0.25 * dot(gTilt, gTilt);
      float hazeAmt = 0.045 * glassK * roughGain * (1.0 + 0.8 * a2Shade);
      hazeAmt *= 1.0 + 0.32 * smudge * dirtK;
      hazeLin = max(ledToSrgb(hazeLed), vec3(0.0)) * hazeAmt * (1.0 - 0.90 * frit);
    }

    vec3 dirtScatter = vec3(0.50, 0.58, 0.72) * (dust * 0.010 + scratch * 0.007) * dirtK;
    dirtScatter += dayTint * dayK * (dust * 0.040 + scratch * 0.032 + smudge * 0.026) * dirtK
      * (1.0 + 0.25 * reflectK);
    vec3 veilLin = dayTint * dayK * (0.0012 + 0.0026 * rough)
      * (1.0 + 0.35 * smudge * dirtK);

    float frameFres = 0.030 + 0.55 * pow(1.0 - NdotV, 5.0);
    vec3 frameCol = vec3(0.007, 0.009, 0.013);
    frameCol += (envCol * 0.070 + direct * 0.16) * frameFres * reflectK * (0.55 + 0.45 * glassK);
    frameCol *= 1.0 - occl * 0.5;
    frameCol += dirtScatter * 0.5;
    vec3 glassTotal = panelLin + hazeLin + reflCol + dirtScatter + veilLin;
    vec3 total = mix(frameCol, glassTotal, frontK);
    vec3 mapped = toneMap(max(total, vec3(0.0)) * uExposure);
    outColor = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
  }
}
`;

export const PANEL3D_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPanel;
uniform float uHdrScale;
uniform float uExposure;
in vec2 vUv;
out vec4 outColor;

vec3 toneMap(vec3 x) {
  float a = 0.58;
  vec3 y = a + (1.0 - a) * (1.0 - exp(-(max(x, vec3(a)) - vec3(a)) / (1.0 - a)));
  return mix(x, y, step(vec3(a), x));
}

void main() {
  vec3 lin = texture(uPanel, vUv).rgb * uHdrScale;
  vec3 mapped = toneMap(max(lin, vec3(0.0)) * uExposure);
  outColor = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
}
`;

export const BLIT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uPhys;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / max(uPhys, vec2(1.0));
  outColor = vec4(texture(uTex, uv).rgb, 1.0);
}
`;
