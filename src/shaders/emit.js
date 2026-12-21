export const EMIT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBurn;
uniform sampler2D uPrevEmit;
uniform vec2 uHeat;       // x: 全屏平均热, y: 电源轨瞬态（快）
uniform vec2 uGrid;       // 逻辑点阵宽高
uniform int uModCols;     // 模组列数
uniform sampler2D uModState; // 模组状态纹理：x 局部温度, y 供电 IR 压降, z 热点动态老化小时
uniform float uHdrScale;
uniform vec4 uDefA;       // x: 坏点, y: 弱灯, z: 常亮, w: 闪烁（子像素阈值）
uniform vec4 uDefB;       // x: 整行, y: 整列, z: 失效模组, w: 坏点簇（阈值）
uniform vec2 uTol;        // x: 制造公差倍率, y: 低电流漂移倍率
uniform float uThermal;   // 热 / 压降响应倍率
uniform float uDriver;    // 驱动 IC 非理想性倍率
uniform float uPwmLevels; // 灰度级数 = 2^bits - 1
uniform float uPwmMode;   // 0 = 普通 PWM, 1 = BCM 子场, 2 = 打散 PWM
uniform float uBurnAmt;   // 残影显示强度
uniform float uTime;      // 硬件时钟（秒）
uniform float uDim;       // 系统亮度 0.05..1
uniform float uDimMode;   // 0 = 电流模拟, 1 = PWM, 2 = 混合
uniform float uAge;       // 基础老化小时
uniform float uIrDrop;    // 电源 IR 压降倍率
uniform float uRipple;    // DC-DC 纹波倍率
uniform float uRespMs;    // 灯珠响应时间常数（毫秒）
uniform float uDt;        // 距上一发光帧的时间（秒），0 = 首帧
out vec4 outColor;

/* sRGB → 真实 LED 原色域（R 625nm / G 525nm / B 465nm，D65 白点配平）。 */
const mat3 SRGB2LED = mat3(
  0.627452, 0.069109, 0.016398,
  0.329248, 0.919531, 0.088030,
  0.043299, 0.011360, 0.895572
);

float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
/* BCM 子场：把灰度拆成 1,2,4… 的二进制子场，这里计算短曝光窗内的瞬时亮度增益 */
float bcmGain(float code, float levels, float tt){
  if (code < 0.5) return 1.0;
  float acc = 0.0;
  for (int i = 0; i < 6; i++) {
    float u = fract(tt + 0.34 * (float(i) / 5.0 - 0.5));
    float s = u * levels + 0.0001;
    float k = floor(log2(s + 1.0));
    float bitv = mod(floor(code / exp2(k)), 2.0);
    acc += step(0.5, bitv);
  }
  float raw = (acc / 6.0) / (code / levels);
  /* 单帧短曝光看到的是子场瞬时亮度；压缩到轻微行间闪烁/灰阶抖动，避免过强色块 */
  return clamp(1.0 + (raw - 1.0) * 0.16, 0.82, 1.20);
}

void main(){
  ivec2 ip = ivec2(gl_FragCoord.xy);
  ivec2 scIp = ivec2(ip.x, int(uGrid.y) - 1 - ip.y);
  vec3 sc = texelFetch(uScene, scIp, 0).rgb;
  vec3 lin = pow(max(sc, 0.0), vec3(2.2));
  vec2 fip = vec2(float(ip.x), float(ip.y));

  /* 0) 系统亮度 / 调光策略：电流模拟会降电流（引发漂移），PWM 只切占空比 */
  float dim = clamp(uDim, 0.05, 1.0);
  float analogAmt = uDimMode < 0.5 ? 1.0 : (uDimMode > 1.5 ? 0.35 : 0.0);
  float driveScale = pow(dim, analogAmt);

  /* 1) 色域映射到真实 LED 三原色 */
  vec3 d = clamp(SRGB2LED * lin, 0.0, 1.0) * driveScale;
  /* 2) 每路电光非线性 */
  d = pow(d, vec3(0.96, 1.02, 1.07));

  /* 3) 灰阶驱动：普通 PWM / BCM 子场 / 打散 PWM */
  float levels = max(1.0, uPwmLevels);
  if (uPwmMode < 0.5) {
    d = floor(d * levels + 0.5) / levels;
  } else if (uPwmMode < 1.5) {
    vec3 gc = floor(d * levels + 0.5);
    vec3 gq = gc / levels;
    float tt = uTime * 57.0 + (1.0 - fip.y / uGrid.y) * 0.14;
    /* 函数内部已处理 code<0.5；避免三元表达式内调用带循环的函数，部分 ANGLE/D3D11 驱动会在此链接失败。 */
    vec3 bGain = vec3(
      bcmGain(gc.r, levels, tt),
      bcmGain(gc.g, levels, tt),
      bcmGain(gc.b, levels, tt)
    );
    d = clamp(gq * bGain, 0.0, 1.12);
  } else {
    vec3 gs = d * levels;
    vec3 f0 = floor(gs);
    vec3 fr = gs - f0;
    float fid = floor(uTime * 60.0);
    vec3 th = vec3(
      hash21(fip + vec2(1.3, 7.1) + fid * 0.37),
      hash21(fip + vec2(9.7, 3.3) + fid * 0.61),
      hash21(fip + vec2(5.1, 13.9) + fid * 0.53)
    );
    d = (f0 + step(th, fr)) / levels;
  }

  /* 4) 低电流波长漂移（模拟调光时漂移更明显） */
  float lowR = 1.0 - smoothstep(0.0, 0.16, d.r);
  float lowB = 1.0 - smoothstep(0.0, 0.20, d.b);
  float lowGain = uTol.y * (1.0 + (1.0 - dim) * analogAmt * 1.5);
  d.g += (d.r * 0.020 * lowR + d.b * 0.030 * lowB) * lowGain;
  d.r += d.b * 0.014 * lowB * lowGain;
  d = clamp(d, 0.0, 1.10);

  /* 4b) 烧屏 / 残影：固定高亮长期停留留下的持续发光痕迹 */
  vec3 burn = texelFetch(uBurn, scIp, 0).rgb;
  d = max(d, (SRGB2LED * burn) * uBurnAmt);

  /* 4c) 驱动 IC 非理想性：驱动块增益、逐列恒流误差、通道灰度曲线误差、暗部漏电 */
  float drv = uDriver;
  if (drv > 0.001) {
    float icK = 1.0 + (hash21(vec2(floor(fip.x / 16.0), 77.1)) - 0.5) * 0.014 * drv;
    float colR = 1.0 + (hash21(vec2(fip.x, 11.3)) - 0.5) * 0.032 * drv;
    float colG = 1.0 + (hash21(vec2(fip.x, 23.9)) - 0.5) * 0.026 * drv;
    float colB = 1.0 + (hash21(vec2(fip.x, 37.7)) - 0.5) * 0.034 * drv;
    d *= icK * vec3(colR, colG, colB);
    float gr = hash21(vec2(fip.x, 5.3)) - 0.5;
    float gg = hash21(vec2(fip.x, 17.9)) - 0.5;
    float gb = hash21(vec2(fip.x, 29.3)) - 0.5;
    d.r = clamp(d.r + d.r * (1.0 - d.r) * gr * 0.14 * drv, 0.0, 1.10);
    d.g = clamp(d.g + d.g * (1.0 - d.g) * gg * 0.12 * drv, 0.0, 1.10);
    d.b = clamp(d.b + d.b * (1.0 - d.b) * gb * 0.16 * drv, 0.0, 1.10);
    float lit = step(0.0006, max(d.r, max(d.g, d.b)));
    d += vec3(0.0022 * drv * lit * (0.5 + hash21(vec2(fip.x, 19.1))));
  }

  /* 5) 逐颗灯珠分档公差：亮度 ±2.4%、色温微差 */
  float hA = hash21(fip + vec2(0.17, 0.31));
  float hB = hash21(fip + vec2(37.3, 11.7));
  float hC = hash21(fip + vec2(91.7, 53.9));
  float tol = uTol.x;
  float cellBright = 1.0 + (hA - 0.5) * 0.048 * tol;
  vec3 tint = vec3(
    1.0 + (hB - 0.5) * 0.032 * tol,
    1.0 + (hC - 0.5) * 0.026 * tol,
    1.0 + ((hB * 1.7 + hC) - 1.0) * 0.042 * tol
  );

  /* 6) 模组片（32×32）分档公差 */
  vec2 mIdx = floor(fip / 32.0);
  float mH1 = hash21(mIdx + vec2(11.1, 5.7));
  float mH2 = hash21(mIdx + vec2(71.3, 23.9));
  float modBright = 1.0 + (mH2 - 0.5) * 0.024 * tol;
  vec3 modTint = vec3(
    1.0 + (mH1 - 0.5) * 0.030 * tol,
    1.0 + (mH2 - 0.5) * 0.022 * tol,
    1.0 + ((mH1 + mH2) - 1.0) * 0.038 * tol
  );

  /* 7) 缺陷谱系：整行 / 整列 / 模组 / 坏点簇 + 子像素级坏点 / 弱灯 / 常亮 / 闪烁 */
  float deadThr = uDefA.x, weakThr = uDefA.y, stuckThr = uDefA.z, blinkThr = uDefA.w;
  float rowThr = uDefB.x, colThr = uDefB.y, modThr = uDefB.z, clusterThr = uDefB.w;
  float rowOk = step(rowThr, hash21(vec2(7.71, fip.y * 1.37 + 0.5)));
  float colOk = step(colThr, hash21(vec2(fip.x * 1.91 + 3.3, 11.9)));
  float modOk = step(modThr, hash21(mIdx + vec2(31.7, 17.3)));
  float clH = hash21(mIdx + vec2(53.1, 29.7));
  vec2 clC = (mIdx + 0.25 + 0.5 * vec2(hash21(mIdx + vec2(5.5, 9.1)), hash21(mIdx + vec2(13.3, 21.9)))) * 32.0;
  float clDist = length(fip + 0.5 - clC);
  float clusterOk = (clH < clusterThr && clDist < 2.35) ? 0.0 : 1.0;
  float lineOk = rowOk * colOk * modOk * clusterOk;

  /* 常亮子像素：不受内容控制，暗屏时依然发亮 */
  float sR = hash21(fip + vec2(53.3, 3.7));
  float sG = hash21(fip + vec2(57.9, 7.1));
  float sB = hash21(fip + vec2(61.3, 2.9));
  float stR = 0.72 + 0.28 * hash21(fip + vec2(59.1, 13.3));
  float stG = 0.72 + 0.28 * hash21(fip + vec2(63.7, 17.9));
  float stB = 0.72 + 0.28 * hash21(fip + vec2(67.1, 23.3));
  d.r = max(d.r, sR < stuckThr ? stR : 0.0);
  d.g = max(d.g, sG < stuckThr ? stG : 0.0);
  d.b = max(d.b, sB < stuckThr ? stB : 0.0);

  /* 坏点 / 弱灯子像素：阈值单调递增不重排 */
  float deadR = step(deadThr, hash21(fip + vec2(3.1, 7.7)));
  float deadG = step(deadThr, hash21(fip + vec2(13.7, 3.1)));
  float deadB = step(deadThr, hash21(fip + vec2(29.3, 19.7)));
  float wR = hash21(fip + vec2(41.3, 1.9));
  float wG = hash21(fip + vec2(43.9, 17.3));
  float wB = hash21(fip + vec2(47.1, 29.7));
  float weakR = mix(1.0, 0.26 + 0.36 * wR, 1.0 - step(weakThr, wR));
  float weakG = mix(1.0, 0.26 + 0.36 * wG, 1.0 - step(weakThr, wG));
  float weakB = mix(1.0, 0.26 + 0.36 * wB, 1.0 - step(weakThr, wB));

  /* 接触不良：按独立相位间歇掉电 */
  float bR = hash21(fip + vec2(71.3, 5.9));
  float bG = hash21(fip + vec2(73.9, 11.3));
  float bB = hash21(fip + vec2(79.1, 21.7));
  float actR = 1.0 - step(blinkThr, bR);
  float actG = 1.0 - step(blinkThr, bG);
  float actB = 1.0 - step(blinkThr, bB);
  float phR = fract(uTime * (1.4 + bR * 3.6) + bR * 31.0);
  float phG = fract(uTime * (1.4 + bG * 3.6) + bG * 37.0);
  float phB = fract(uTime * (1.4 + bB * 3.6) + bB * 43.0);
  float gateR = mix(1.0, smoothstep(0.30, 0.44, phR), actR);
  float gateG = mix(1.0, smoothstep(0.30, 0.44, phG), actG);
  float gateB = mix(1.0, smoothstep(0.30, 0.44, phB), actB);

  d *= vec3(deadR * weakR * gateR, deadG * weakG * gateG, deadB * weakB * gateB) * lineOk;

  /* 8) 二维模组热场 + 电源分配：局部温升色偏 / 压降 / IR 梯度 / 纹波 */
  int modIndex = int(mIdx.y) * uModCols + int(mIdx.x);
  vec3 ms = texelFetch(uModState, ivec2(modIndex, 0), 0).xyz;
  float thK = uThermal;
  float hSlow = ms.x;
  float hFast = uHeat.y;
  float loadEff = clamp(0.55 * hFast + 0.45 * hSlow, 0.0, 1.3);
  vec3 thermal = vec3(1.0 - 0.022 * hSlow * thK, 1.0 - 0.040 * hSlow * thK, 1.0 - 0.058 * hSlow * thK);
  float droop = 1.0 - 0.042 * loadEff * thK;

  float s = max(ms.y, 0.0) * uIrDrop;
  float irK = max(0.35, 1.0 - 0.105 * s);
  vec3 irTint = vec3(1.0, 1.0 - 0.028 * s, 1.0 - 0.055 * s);

  float ripFreq = 0.65 + 0.9 * clamp(uHeat.y, 0.0, 1.0);
  float rip = 1.0 + 0.012 * uRipple * sin(6.28318 * (uTime * ripFreq + fip.y / uGrid.y * 1.15));

  /* 9) 老化：基础老化 × 局部温度权重 + 热点动态累积；蓝光衰减最快 */
  float localAge = uAge * (0.72 + 0.50 * hSlow) + ms.z;
  vec3 ageK = exp(-localAge / vec3(52000.0, 36000.0, 22000.0));
  float pwmScale = dim / max(driveScale, 0.001);

  vec3 rad = d * cellBright * tint * modBright * modTint * thermal * droop * irK * irTint * rip * pwmScale * 4.0 * ageK;

  /* 10) 灯珠响应拖尾：有限上升/下降沿，低电流与低温更慢 */
  float tau = uRespMs / 1000.0;
  if (tau > 0.0005 && uDt > 0.0) {
    vec3 prevRad = texelFetch(uPrevEmit, ip, 0).rgb * uHdrScale;
    float dmax = max(d.r, max(d.g, d.b));
    float slowK = 1.0 + (1.0 - clamp(dmax, 0.0, 1.0)) * 1.10 + max(0.0, 0.55 - hSlow) * 0.90;
    float alpha = 1.0 - exp(-uDt / max(tau * slowK, 0.0008));
    rad = mix(prevRad, rad, clamp(alpha, 0.0, 1.0));
  }

  outColor = vec4(rad / uHdrScale, 1.0);
}`;
