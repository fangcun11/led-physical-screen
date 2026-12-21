export const GLASS_FRAG = `#version 300 es
precision highp float;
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
out vec4 outColor;

const mat3 LED2SRGB = mat3(
  1.660364, -0.124563, -0.018157,
  -0.587540, 1.132911, -0.100601,
  -0.072822, -0.008348, 1.118759
);

float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p){
  return 0.62 * vnoise(p) + 0.38 * vnoise(p * 2.03 + vec2(7.1, 3.7));
}
/* 高光柔性肩部，与旧 PRESENT 尾部保持同一色调映射曲线 */
vec3 toneMap(vec3 x){
  const float a = 0.58;
  vec3 y = a + (1.0 - a) * (1.0 - exp(-(max(x, vec3(a)) - a) / (1.0 - a)));
  return mix(x, y, step(vec3(a), x));
}

/* 自然光色温 → 归一化线性 RGB（按亮度归一，强度由 uDaylight 单独控制） */
vec3 daylightTint(float kelvin){
  vec3 c = mix(vec3(1.00, 0.50, 0.20), vec3(1.00, 0.68, 0.38), smoothstep(2500.0, 3500.0, kelvin));
  c = mix(c, vec3(1.00, 0.84, 0.65), smoothstep(3500.0, 4500.0, kelvin));
  c = mix(c, vec3(1.00, 1.00, 1.00), smoothstep(4500.0, 5600.0, kelvin));
  c = mix(c, vec3(0.80, 0.89, 1.00), smoothstep(5600.0, 7000.0, kelvin));
  c = mix(c, vec3(0.56, 0.75, 1.00), smoothstep(7000.0, 9000.0, kelvin));
  float lum = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.001);
  return c / lum;
}

float sdRoundBox(vec2 p, vec2 b, float r){
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

/* 自然光环境：天空/墙面漫射 + 窗外天空的明亮窗面反射。
   窗面保持现实中的竖直/水平方向，只随光源方向在屏面上移动；rough 越高，AG 雾面把窗框和云层边缘摊得越糊。 */
vec3 daylightEnv(vec2 p, float rough, vec3 tint, vec2 dir, float aspect){
  float along = dot(p, dir);

  /* 来自光源方向的天空漫射渐变 */
  float skyFall = 0.36 + 0.64 * smoothstep(-0.55, 0.60, along);
  float heightFall = 0.82 + 0.18 * smoothstep(-0.55, 0.55, p.y);
  vec3 col = tint * (0.036 * (1.0 + 0.35 * rough) * skyFall * heightFall);

  /* 窗面位置随光源方向移动，矩形本身保持竖直/水平 */
  vec2 center = dir * 0.185;
  vec2 q = p - center;
  vec2 halfSize = vec2(0.125, 0.200);
  float soft = 0.006 + 0.022 * rough;
  float d = sdRoundBox(q, halfSize, 0.012);
  float inWin = 1.0 - smoothstep(-soft, soft, d);
  float halo = 1.0 - smoothstep(0.0, soft * 2.5 + 0.025, max(d, 0.0));

  /* 天空渐变 + 云层缓变 + 深色十字窗棂（rough 会柔化窗棂） */
  float skyUp = 0.86 + 0.14 * smoothstep(-0.35, 0.45, p.y);
  float cloud = 0.88 + 0.24 * fbm2(vec2(p.x / aspect * 2.6 + 5.2, p.y * 2.4 + 1.3));
  float barW = 0.005 + 0.008 * rough;
  float bar = max(
    1.0 - smoothstep(barW * 0.50, barW, abs(q.x - 0.006)),
    1.0 - smoothstep(barW * 0.50, barW, abs(q.y - 0.026))
  );
  float pane = max(skyUp * cloud * (1.0 - 0.62 * bar), 0.0);
  float core = exp(-(q.x * q.x / 0.030 + q.y * q.y / 0.075));

  col += tint * inWin * (pane * 5.60 + core * 0.90);
  col += tint * halo * halo * 0.12;
  return max(col, 0.0);
}

/* 程序化暗室环境：冷色顶部渐变 + 柔和墙面 + 主斜向柔光窗 + 细辅助灯带。
   p 是以屏幕高度为 1 的居中物理坐标，rough 控制柔光边缘扩散。 */
vec3 envRadiance(vec2 p, float rough){
  float w = 0.024 + 0.092 * rough;
  vec3 env = mix(vec3(0.004, 0.005, 0.007), vec3(0.017, 0.021, 0.030), smoothstep(-0.55, 0.55, p.y));
  vec2 wq = (p - vec2(0.09, 0.08)) * vec2(1.0, 0.78);
  env += vec3(0.012, 0.015, 0.022) * exp(-dot(wq, wq) / 0.20);

  /* 主柔光条：沿用旧拍屏反光的方向，改由菲涅尔反射进入线性光 */
  float d1 = abs(2.0 * p.x + 0.55 * p.y + 0.1125);
  float b1 = 1.0 - smoothstep(w * 0.35, w * 2.65, d1);
  env += vec3(0.62, 0.75, 1.00) * b1 * 0.22;
  float c1 = 1.0 - smoothstep(0.0, w * 0.72, d1);
  env += vec3(0.46, 0.56, 0.78) * c1 * max(0.14 - 0.04 * rough, 0.0);

  /* 细窄辅助灯带，拉开前后表面反射的层次 */
  float d2 = abs(2.0 * p.x + 0.55 * p.y + 0.275);
  float b2 = 1.0 - smoothstep(w * 0.18, w * 1.05, d2);
  env += vec3(0.30, 0.40, 0.60) * b2 * 0.10;

  /* 顶部天花漫射光 */
  env += vec3(0.020, 0.025, 0.035) * smoothstep(0.08, 0.50, -p.y) * (1.0 - 0.25 * rough);
  return max(env, 0.0);
}

/* 细划痕：局部网格内随机线段，宽度下限贴近输出像素，保证多分辨率可见。
   pxScale = 逻辑格/输出像素 / 屏幕高度逻辑格数，用于把 1 个输出像素换算成局部格单位。 */
float scratchLayer(vec2 p, float scale, float pxScale, float prob){
  vec2 g = p * scale;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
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

/* 细小灰尘颗粒：每格最多一颗，中心留边避免跨格裁切 */
float dustMask(vec2 p, float pxScale){
  vec2 g = p * 68.0;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  float h0 = hash21(id + vec2(11.3, 27.9));
  float h1 = hash21(id + vec2(37.9, 4.1));
  float h2 = hash21(id + vec2(71.1, 19.3));
  float h3 = hash21(id + vec2(93.7, 51.7));
  vec2 c = (vec2(h1, h2) - 0.5) * 0.46;
  float r = max(0.035 + 0.13 * h3 * h3, 0.75 * pxScale * 68.0);
  float d = length(f - c);
  float speck = (1.0 - smoothstep(r * 0.40, r, d)) * step(0.855, h0);
  return speck * (0.45 + 0.55 * h1);
}

/* 指纹 / 油膜低频斑：fbm 斑块叠加轻微同心脊纹 */
float smudgeMask(vec2 p){
  float n = fbm2(p * 2.7 + vec2(1.7, 9.3));
  float blob = smoothstep(0.52, 0.80, n);
  vec2 c = p - vec2(-0.055, 0.105);
  float ridge = 0.5 + 0.5 * sin(length(c) * 118.0 + n * 9.0);
  return blob * (0.72 + 0.28 * ridge);
}

void main(){
  vec2 uv = gl_FragCoord.xy / uPhys;
  float aspect = uPhys.x / uPhys.y;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec2 tilt = clamp((uv - 0.5) * 2.0, vec2(-1.0), vec2(1.0));
  vec2 cellUv = 1.0 / uGrid;
  vec2 cellP = vec2(aspect / uGrid.x, 1.0 / uGrid.y);
  float cellPx = uPhys.x / uGrid.x;
  float pxCell = 1.0 / cellPx;
  float pxScale = pxCell / uGrid.y;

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

  /* 视角：屏幕平面法线 +Z，中心与边缘形成轻微视角差 */
  vec3 V = normalize(vec3(-tilt.x * 0.78, -tilt.y * 0.78, 1.0));
  float cosT = max(V.z, 0.35);
  float fresnel = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
  vec2 ang = uv - 0.5;
  float a2 = dot(ang, ang);

  /* 折射视差是几何偏移，已在 PRESENT 的解析灯珠坐标阶段完成，避免对已光栅化的
     亚像素灯珠做二次重采样而产生摩尔纹 / 竖条纹；这里只保留轻微 RGB 色散残余。 */
  float thickGlass = thick * glassK;
  vec2 parUv = -tilt * cellUv * (0.45 * thickGlass);
  float disp = min(0.18, 0.055 * thickGlass);
  vec2 parDisp = parUv * disp;
  vec2 uvR = clamp(uv + parDisp, 0.0, 1.0);
  vec2 uvG = uv;
  vec2 uvB = clamp(uv - parDisp, 0.0, 1.0);
  vec3 panelLin = vec3(
    texture(uPanel, uvR).r,
    texture(uPanel, uvG).g,
    texture(uPanel, uvB).b
  ) * uHdrScale;

  /* 总强度关闭时直通：只做曝光与色调映射，保持旧 glass=0 行为 */
  if (glassK <= 0.0005) {
    vec3 offMapped = toneMap(max(panelLin, 0.0) * uExposure);
    outColor = vec4(pow(clamp(offMapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
    return;
  }

  /* 盖板边缘倒角：透光路径更长、边缘压暗，并在倒角处出现细窄高光 */
  vec2 gp = gl_FragCoord.xy * vec2(uGrid.x / uPhys.x, uGrid.y / uPhys.y);
  vec2 edgeDist = min(gp, uGrid - gp);
  float edgeMin = min(edgeDist.x, edgeDist.y);
  float bevel = 1.0 - smoothstep(0.0, 1.25 + 0.55 * thick, edgeMin);
  float edgeCoord = (edgeMin - (0.55 + 0.22 * thick)) / 0.26;
  float edgeLine = exp(-edgeCoord * edgeCoord);
  panelLin *= 1.0 - 0.20 * bevel * min(glassK, 1.5);

  /* Beer-Lambert 吸收：厚玻璃 / 边缘路径偏青绿 */
  float opticalPath = thick * (1.0 + 2.4 * bevel) / cosT;
  vec3 absorb = vec3(0.052, 0.010, 0.030);
  vec3 transTint = exp(-absorb * opticalPath * glassK * 0.86);
  panelLin *= transTint * (1.0 - 0.22 * fresnel * glassK);

  /* 表面瑕疵：灰尘 / 细划痕 / 指纹油膜，既遮挡面板也调制反射与散射 */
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
  float occl = clamp((dust * 0.55 + scratch * 0.34 + smudge * 0.08) * dirtK, 0.0, 0.72);
  panelLin *= 1.0 - occl;

  /* 环境反射：前表面清晰像 + 后表面较虚、偏移的重影像；自然光与暗室环境相加 */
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
  float reflGain = reflectK * glassK * fresnel * (1.0 + 0.55 * camK);
  reflGain *= 1.0 + (dust * 0.85 + scratch * 1.25 + smudge * 0.48) * dirtK;
  vec3 reflCol = envCol * reflGain;

  /* 油膜 / 灰尘散射（不受 Fresnel 镜面系数约束的漫散射部分）；自然光下灰尘与指纹会提亮 */
  vec3 dirtScatter = vec3(0.50, 0.58, 0.72) * (dust * 0.014 + scratch * 0.010) * dirtK;
  dirtScatter += dayTint * dayK * (dust * 0.060 + scratch * 0.045 + smudge * 0.028) * dirtK
               * (1.0 + 0.25 * reflectK);

  /* 自然光透入后的面纱眩光 / 黑位抬升：强光下屏幕对比度下降 */
  vec3 veilLin = dayTint * dayK * (0.004 + 0.007 * rough)
               * (1.0 + 0.35 * smudge * dirtK) * (1.0 + 0.15 * camK);

  /* 双面重影：偏移随玻璃厚度与视角变化，轻微色散形成彩色边 */
  float ghostGeom = min(thick, 2.5) * (1.12 - 0.12 * rough);
  float ghostAmt = 0.052 * glassK * clamp(ghostGeom, 0.0, 3.0);
  vec2 ghostVec = vec2(0.90, 0.48) * cellUv * thick + tilt * cellUv * vec2(0.28, 0.11) * thick;
  vec3 ghostLin = vec3(0.0);
  if (ghostAmt > 0.0001) {
    ghostLin = vec3(
      texture(uPanel, clamp(uv + ghostVec * 1.03, 0.0, 1.0)).r,
      texture(uPanel, clamp(uv + ghostVec, 0.0, 1.0)).g,
      texture(uPanel, clamp(uv + ghostVec * 0.97, 0.0, 1.0)).b
    ) * uHdrScale * ghostAmt;
  }

  /* AG 防眩雾度：Bloom B3/B4 大角散射 + 微表面扰动，随粗糙度与视角变化 */
  vec3 hazeLin = vec3(0.0);
  float roughGain = pow(max(rough, 0.0), 0.85);
  if (roughGain > 0.0001) {
    vec2 nCoord = uv * vec2(uGrid.x, uGrid.y) * 0.55;
    vec2 jit = (vec2(vnoise(nCoord + vec2(3.1, 3.1)), vnoise(nCoord + vec2(27.7, 27.7))) - 0.5)
             * cellUv * (0.9 * rough);
    vec2 huv = clamp(uv + jit, 0.0, 1.0);
    vec3 hazeLed = (texture(uB3, huv).rgb * 0.45 + texture(uB4, huv).rgb * 0.55) * uHdrScale;
    float hazeAmt = 0.055 * glassK * roughGain * (1.0 + 0.8 * a2);
    hazeAmt *= 1.0 + 0.32 * smudge * dirtK;
    hazeLin = max(LED2SRGB * hazeLed, 0.0) * hazeAmt;
  }

  /* 玻璃边缘倒角高光：暗室灯带 + 自然光在玻璃边缘的散射 */
  vec3 edgeGlow = vec3(0.12, 0.15, 0.21) * edgeLine * thick * min(glassK, 1.5)
                * (0.35 + 0.35 * reflectK);
  edgeGlow += dayTint * edgeLine * thick * dayK * (0.045 + 0.075 * reflectK);

  vec3 total = panelLin + ghostLin + hazeLin + reflCol + dirtScatter + edgeGlow + veilLin;
  vec3 mapped = toneMap(max(total, 0.0) * uExposure);
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;