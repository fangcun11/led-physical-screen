export const PRESENT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uEmit;
uniform sampler2D uB1;
uniform sampler2D uB2;
uniform sampler2D uB3;
uniform sampler2D uB4;
uniform vec2 uPhys;
uniform vec2 uGrid;
uniform float uHdrScale;
uniform float uExposure;
uniform float uAmbient;
uniform float uBloom;
uniform float uGhost;
uniform float uSeam;
uniform float uViewAngle;
uniform float uTolerance;
uniform float uAssembly;
uniform float uMura;
uniform float uGlass;
out vec4 outColor;

const mat3 SRGB2LED = mat3(
  0.627452, 0.069109, 0.016398,
  0.329248, 0.919531, 0.088030,
  0.043299, 0.011360, 0.895572
);
const mat3 LED2SRGB = mat3(
  1.660364, -0.124563, -0.018157,
  -0.587540, 1.132911, -0.100601,
  -0.072822, -0.008348, 1.118759
);

float sdRoundBox(vec2 p, vec2 b, float r){
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec3 toSrgb(vec3 c){ return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }
/* 高光柔性肩部：0.58 以下保持线性以守住背景色，之上平滑滚降到 1 */
vec3 toneMap(vec3 x){
  const float a = 0.58;
  vec3 y = a + (1.0 - a) * (1.0 - exp(-(max(x, vec3(a)) - a) / (1.0 - a)));
  return mix(x, y, step(vec3(a), x));
}

void main(){
  float cellPx = uPhys.x / uGrid.x;
  vec2 gp0 = gl_FragCoord.xy / cellPx;
  vec2 mBlk = floor(gp0 / 32.0);

  /* 模组装配误差：整块 32×32 模组平移 / 轻微旋转 / 高度引起的缩放，超出模组边界露出基板暗缝 */
  float asmK = clamp(uAssembly, 0.0, 2.0);
  vec2 local = gp0 - (mBlk + 0.5) * 32.0;
  vec2 mOff = (vec2(hash21(mBlk + vec2(83.1, 7.3)), hash21(mBlk + vec2(47.9, 31.7))) - 0.5) * 0.085 * asmK;
  float mRot = (hash21(mBlk + vec2(61.3, 19.1)) - 0.5) * 0.0055 * asmK;
  float mScale = 1.0 + (hash21(mBlk + vec2(29.3, 53.7)) - 0.5) * 0.0028 * asmK;
  float mcr = cos(mRot), msr = sin(mRot);
  vec2 lp = local - mOff;
  vec2 lr = vec2(mcr * lp.x - msr * lp.y, msr * lp.x + mcr * lp.y) / mScale;
  /* 装配缝隙由模组拼缝项负责压暗；这里把模组边缘钳在灯珠阵列内，避免出现大块基板黑边 */
  lr = clamp(lr, vec2(-15.98), vec2(15.98));
  vec2 gp = clamp((mBlk + 0.5) * 32.0 + lr, vec2(0.0), vec2(uGrid.x - 0.001, uGrid.y - 0.001));
  vec2 cell = clamp(floor(gp), vec2(0.0), vec2(uGrid.x - 1.0, uGrid.y - 1.0));
  vec2 f = fract(gp);
  ivec2 ic = ivec2(cell);

  /* 局部压痕 / Mura 亮度场（物理屏面坐标） */
  float muraAmt = clamp(uMura, 0.0, 2.0);
  float muraK = 1.0;
  if (muraAmt > 0.001) {
    float cloud = sin(gp0.x * 0.085 + 1.7) * sin(gp0.y * 0.061 + 0.4)
                + 0.55 * sin(gp0.x * 0.19 - gp0.y * 0.12 + 2.2);
    float mH = hash21(mBlk + vec2(73.9, 11.3));
    vec2 mC = (mBlk + 0.25 + 0.5 * vec2(hash21(mBlk + vec2(9.1, 27.7)), hash21(mBlk + vec2(33.3, 14.9)))) * 32.0;
    vec2 md = (gp0 - mC) * vec2(1.0, 1.45);
    float mBlob = exp(-dot(md, md) / (34.0 + 70.0 * mH));
    float spot = smoothstep(0.26, 0.92, mH) * mBlob * muraAmt;
    muraK += cloud * 0.010 * muraAmt;
    muraK *= 1.0 - 0.095 * spot;
    float ring = smoothstep(0.0, 0.3, mH) * (1.0 - smoothstep(0.3, 0.62, mH));
    muraK += 0.026 * ring * exp(-dot(gp0 - mC, gp0 - mC) / 90.0) * muraAmt;
  }
  muraK = max(0.45, muraK);

  vec3 rad = texelFetch(uEmit, ic, 0).rgb * uHdrScale * muraK;

  /* 行扫描 / 电容串扰：下一行余辉与左右邻列微弱耦合 */
  vec3 ghostRow = texelFetch(uEmit, ivec2(ic.x, max(ic.y - 1, 0)), 0).rgb * uHdrScale;
  vec3 ghostSide = (texelFetch(uEmit, ivec2(max(ic.x - 1, 0), ic.y), 0).rgb +
                    texelFetch(uEmit, ivec2(min(ic.x + 1, int(uGrid.x) - 1), ic.y), 0).rgb) * uHdrScale * 0.5;

  /* 观看角度：蓝/绿/红芯片指向性不同，屏幕边缘略暗且偏暖；每个模组有微小俯仰/偏航差 */
  vec2 ang = gp0 / uGrid - 0.5;
  vec2 modTilt = (vec2(hash21(mBlk + vec2(41.3, 3.7)), hash21(mBlk + vec2(67.1, 23.3))) - 0.5) * 0.050 * uTolerance;
  vec2 angL = ang + modTilt;
  float a2 = dot(angL, angL);
  float vaK = uViewAngle;
  vec3 viewAtt = max(vec3(0.35), vec3(1.0 - 0.050 * a2 * vaK, 1.0 - 0.085 * a2 * vaK, 1.0 - 0.140 * a2 * vaK) * (1.0 - 0.035 * a2 * vaK));
  rad *= viewAtt;

  /* 逐颗灯珠的贴片偏移与封装外观微差 */
  float cH1 = hash21(cell + 0.7);
  float cH2 = hash21(cell + 19.3);
  float cH3 = hash21(cell + 57.1);
  vec2 cellJit = (vec2(cH1, cH2) - 0.5) * 0.036 * uTolerance;

  /* 模组拼缝：每 32 格一条略宽的暗缝（物理屏面网格） */
  float dxMod = abs(fract(gp0.x / 32.0 + 0.5) - 0.5) * 32.0;
  float dyMod = abs(fract(gp0.y / 32.0 + 0.5) - 0.5) * 32.0;
  float seamX = 1.0 - smoothstep(0.0, 0.070, dxMod);
  float seamY = 1.0 - smoothstep(0.0, 0.055, dyMod);
  float seam = max(seamX, seamY) * clamp(uSeam, 0.0, 2.0);

  /* 黑色格栅 + 单颗封装壳 */
  float dPkg = sdRoundBox(f - 0.5, vec2(0.478 - 0.018 * seam), 0.078) * cellPx;
  float pkg = 1.0 - smoothstep(-0.75, 0.75, dPkg);
  float pkgMicro = 0.84 + 0.32 * cH3;
  vec3 base = mix(
    vec3(0.0012, 0.0015, 0.0028),
    vec3(0.0058, 0.0070, 0.0112) * pkgMicro * (1.0 - 0.30 * seam),
    pkg
  );
  base *= mix(1.0, muraK, 0.35);
  /* 模料/透镜环境反光 + 引线框架 + 反光杯杯口 */
  float sheen = 1.0 - smoothstep(0.0, 0.62, length(f - vec2(0.25, 0.75)));
  float modSheen = 0.82 + 0.36 * hash21(mBlk + vec2(19.7, 43.1));
  base += pkg * vec3(0.0038, 0.0052, 0.0090) * sheen * (0.65 + 0.70 * uAmbient) * modSheen;
  float lead = (1.0 - smoothstep(0.0, 0.042, abs(abs(f.y - 0.5) - 0.368))) * pkg;
  base += lead * vec3(0.012, 0.014, 0.018) * (0.8 + 0.5 * uAmbient);
  float cupRim = 1.0 - smoothstep(0.0, 0.042, abs(sdRoundBox(f - 0.5, vec2(0.365), 0.118)));
  base += pkg * cupRim * vec3(0.0026, 0.0032, 0.0048);
  base *= 0.92 + 0.16 * cH1;

  /* 三枚独立芯片（R | G | B），带贴片公差 + 视角视差 */
  float cw = 0.120, ch = 0.226, cr = 0.108;
  vec2 par = angL * vec2(0.026, 0.014);
  vec2 jR = cellJit + (vec2(hash21(cell + 3.1), hash21(cell + 7.7)) - 0.5) * 0.016 * uTolerance;
  vec2 jG = cellJit + (vec2(hash21(cell + 11.3), hash21(cell + 13.9)) - 0.5) * 0.016 * uTolerance;
  vec2 jB = cellJit + (vec2(hash21(cell + 17.7), hash21(cell + 23.1)) - 0.5) * 0.016 * uTolerance;
  vec2 qR = f - vec2(0.191, 0.5) - jR - par;
  vec2 qG = f - vec2(0.500, 0.5) - jG - par;
  vec2 qB = f - vec2(0.809, 0.5) - jB - par;

  float mR = 1.0 - smoothstep(-0.65, 0.65, sdRoundBox(qR, vec2(cw, ch), cr) * cellPx);
  float mG = 1.0 - smoothstep(-0.65, 0.65, sdRoundBox(qG, vec2(cw, ch), cr) * cellPx);
  float mB = 1.0 - smoothstep(-0.65, 0.65, sdRoundBox(qB, vec2(cw, ch), cr) * cellPx);

  float coreR = exp(-(qR.x * qR.x * 80.0 + qR.y * qR.y * 26.0));
  float coreG = exp(-(qG.x * qG.x * 80.0 + qG.y * qG.y * 26.0));
  float coreB = exp(-(qB.x * qB.x * 80.0 + qB.y * qB.y * 26.0));
  vec3 core = vec3(coreR, coreG, coreB);

  /* 环氧透镜 / 反光杯形状（每颗略有形变） */
  float lensR = exp(-(qR.x * qR.x * 22.0 + qR.y * qR.y * 8.0)) * (0.90 + 0.20 * cH1);
  float lensG = exp(-(qG.x * qG.x * 22.0 + qG.y * qG.y * 8.0)) * (0.90 + 0.20 * cH2);
  float lensB = exp(-(qB.x * qB.x * 22.0 + qB.y * qB.y * 8.0)) * (0.90 + 0.20 * cH3);
  vec3 lens = vec3(lensR, lensG, lensB);

  vec3 emit = vec3(mR * rad.r, mG * rad.g, mB * rad.b) * (0.82 + 0.62 * core);
  vec3 cup = vec3(rad.r * lensR, rad.g * lensG, rad.b * lensB) * 0.58;
  float lensRadial = 0.68 + 0.32 * smoothstep(0.02, 0.46, length(f - 0.5));
  vec3 diffuseLed = pkg * rad * 0.42 * lensRadial;

  /* 电容串扰的微弱余辉（不参与芯片热点，只污染封装/格栅） */
  vec3 ghostLed = (ghostRow * 0.028 + ghostSide * 0.010) * uGhost * (0.55 + 0.45 * pkg);

  /* 未点亮芯片的暗色环氧透镜 + 反射高光 */
  vec3 offSrgb = vec3(0.0105, 0.0028, 0.0038) * mR
               + vec3(0.0024, 0.0090, 0.0038) * mG
               + vec3(0.0028, 0.0044, 0.0140) * mB;
  float glR = exp(-(pow(qR.x + 0.02, 2.0) * 180.0 + pow(qR.y - 0.035, 2.0) * 60.0));
  float glG = exp(-(pow(qG.x + 0.02, 2.0) * 180.0 + pow(qG.y - 0.035, 2.0) * 60.0));
  float glB = exp(-(pow(qB.x + 0.02, 2.0) * 180.0 + pow(qB.y - 0.035, 2.0) * 60.0));
  offSrgb += (glR * 0.022 * mR + glG * 0.028 * mG + glB * 0.040 * mB) * (0.6 + 0.7 * uAmbient) * vec3(1.0, 1.04, 1.15);

  /* 统一到 LED 原色域线性光，再做真实色域转换 */
  vec3 colLed = SRGB2LED * (base + offSrgb) + emit + cup + diffuseLed + ghostLed;

  /* 多级 HDR Bloom：紧致光晕 → 中程 → 大范围散射 */
  vec2 uvCell = vec2((cell.x + f.x) / uGrid.x, (cell.y + f.y) / uGrid.y);
  vec3 bloom = texture(uB1, uvCell).rgb * 0.24
             + texture(uB2, uvCell).rgb * 0.17
             + texture(uB3, uvCell).rgb * 0.10
             + texture(uB4, uvCell).rgb * 0.055;
  bloom *= uBloom;
  colLed += bloom * uHdrScale * (0.78 + 0.22 * (1.0 - pkg));
  colLed *= 1.0 - 0.15 * seam;

  vec3 linSrgb = max(LED2SRGB * colLed, 0.0);
  vec3 mapped = toneMap(linSrgb * uExposure);

  /* 盖板玻璃重影 + AG 防眩雾度：双层玻璃反射出偏移的次级像，粗化表面产生大角度散射 */
  float glassK = clamp(uGlass, 0.0, 2.0);
  if (glassK > 0.001) {
    vec2 guv = (gp + vec2(0.90, 0.48) * glassK) / uGrid;
    vec3 gRad = texture(uEmit, guv).rgb * uHdrScale;
    vec3 gLin = max(LED2SRGB * gRad, 0.0) * uExposure * 0.052 * glassK;
    mapped += gLin;
    vec3 haze = (texture(uB3, uvCell).rgb * 0.45 + texture(uB4, uvCell).rgb * 0.55) * uHdrScale;
    mapped += max(LED2SRGB * haze, 0.0) * uExposure * 0.055 * glassK * (1.0 + 0.8 * a2);
  }
  outColor = vec4(pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;
