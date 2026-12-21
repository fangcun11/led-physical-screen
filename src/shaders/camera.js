export const CAM_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uView;
uniform vec2 uPhys;
uniform float uTime;
uniform float uCam;
uniform float uPwmFreq;
uniform float uDuty;
uniform float uIsp;
uniform float uRipple;
uniform float uAE;
uniform vec3 uAWB;
out vec4 outColor;
float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec3 samp(vec2 uv){ return texture(uView, clamp(uv, vec2(0.0), vec2(1.0))).rgb; }
void main(){
  vec2 uv0 = gl_FragCoord.xy / uPhys;
  vec2 c = uv0 - 0.5;
  float cam = clamp(uCam, 0.0, 2.0);
  float isp = clamp(uIsp, 0.0, 2.0);
  float ip = cam * isp;

  /* 手持微抖 + 果冻效应（行间相位差横向剪切） */
  vec2 uvw = uv0;
  uvw.x += (0.0013 * sin(uTime * 1.7 + uv0.y * 2.2) + 0.0019 * (uv0.y - 0.5) * sin(uTime * 2.3)) * ip;
  uvw.y += 0.0010 * sin(uTime * 1.1) * ip;
  vec2 cw = uvw - 0.5;
  float r2 = dot(cw, cw);

  /* 镜头桶形畸变 + 轻微色差 */
  vec2 uv = 0.5 + cw * (1.0 + 0.052 * cam * r2);
  vec2 ca = cw * (0.0022 * cam * (0.25 + r2));
  vec3 col = vec3(samp(uv + ca).r, samp(uv).g, samp(uv - ca).b);

  /* 对焦呼吸 + 轻微景深 / 镜头柔化 */
  vec2 px = 1.0 / uPhys;
  float focusBreath = 0.5 + 0.5 * sin(uTime * 1.15 + 0.7);
  vec2 br = px * (1.15 * cam + 0.85 * ip * focusBreath);
  vec3 bl = (samp(uv + vec2(br.x, 0.0)) + samp(uv - vec2(br.x, 0.0)) +
             samp(uv + vec2(0.0, br.y)) + samp(uv - vec2(0.0, br.y)) + col * 2.0) / 6.0;
  col = mix(col, bl, clamp(0.5 * cam, 0.0, 0.85));
  /* 相机锐化（反相叠加高频，形成轻微锐化环） */
  col += (col - bl) * (0.42 * ip);

  /* 滚动快门拍到的 PWM 明暗条带（频率越高带越密） */
  float bands = clamp(uPwmFreq / 60.0, 2.0, 12.0);
  float ph = fract(uv0.y * bands - uTime * 0.85);
  float duty = clamp(uDuty, 0.08, 1.0);
  float stripe = 1.0;
  if (duty < 0.995) {
    float e0 = 0.5 - duty * 0.5 - 0.035;
    float e1 = 0.5 + duty * 0.5 + 0.035;
    stripe = smoothstep(e0, e0 + 0.07, ph) * (1.0 - smoothstep(e1 - 0.07, e1, ph));
  }
  col *= mix(1.0, 0.46 + 0.54 * stripe, clamp(0.86 * cam, 0.0, 0.94));
  /* 行扫描刷新暗带：即使满占空比也会在拍屏中留下轻微滚动暗带 */
  float rollBand = smoothstep(0.0, 0.12, ph) * (1.0 - smoothstep(0.12, 0.32, ph));
  col *= 1.0 - 0.075 * clamp(cam, 0.0, 1.0) * rollBand;

  /* DC-DC 电源纹波被拍成缓慢滚动的水波明暗带 */
  float rp = fract(uv0.y * (2.2 + uPwmFreq / 180.0) - uTime * 0.42 + 0.12 * sin(uv0.x * 3.1 + uTime * 0.6));
  float rWave = smoothstep(0.0, 0.22, rp) * (1.0 - smoothstep(0.22, 0.52, rp));
  col *= 1.0 - 0.070 * clamp(uRipple, 0.0, 2.0) * clamp(cam, 0.0, 1.0) * rWave;

  /* 扫描行微纹 + 镜头暗角 */
  float scan = 0.986 + 0.014 * sin(gl_FragCoord.y * 1.9 + uTime * 26.0);
  col *= mix(1.0, scan, clamp(cam, 0.0, 1.0));
  float vig = 1.0 - smoothstep(0.30, 0.86, length(c * vec2(1.0, 1.05)));
  col *= mix(1.0, 0.78 + 0.22 * vig, clamp(cam, 0.0, 1.0));

  /* 镜头眩光 / 鬼影：亮区关于画面中心镜像的淡淡彩色鬼影 */
  if (ip > 0.001) {
    vec2 gv = 0.5 - cw * 0.78;
    vec3 lg = samp(gv);
    float lgL = dot(lg, vec3(0.299, 0.587, 0.114));
    col += lg * vec3(0.95, 0.88, 1.08) * smoothstep(0.06, 0.75, lgL) * (0.038 * ip);
    vec2 gv2 = 0.5 - cw * 0.36;
    vec3 lg2 = samp(gv2);
    col += lg2 * vec3(0.82, 0.92, 1.12) * smoothstep(0.20, 0.9, dot(lg2, vec3(0.299, 0.587, 0.114))) * (0.018 * ip);
  }

  /* 相机滤光片光谱响应与 CIE 不完全匹配（同色异谱偏色）：蓝光轻微漏入绿通道、红光漏入绿通道 */
  if (ip > 0.001) {
    vec3 lin0 = pow(max(col, 0.0), vec3(2.2));
    vec3 cfa = vec3(
      lin0.r * 0.92 + lin0.g * 0.07 + lin0.b * 0.015,
      lin0.r * 0.085 + lin0.g * 0.88 + lin0.b * 0.10,
      lin0.r * 0.02 + lin0.g * 0.05 + lin0.b * 0.89
    );
    col = mix(col, pow(clamp(cfa, 0.0, 1.0), vec3(1.0 / 2.2)), clamp(0.55 * ip, 0.0, 0.85));
  }

  /* 相机 ISP：自动曝光 / 自动白平衡增益 */
  vec3 adj = vec3(uAE) * uAWB;
  col *= mix(vec3(1.0), adj, clamp(0.92 * isp, 0.0, 1.0));

  /* 手机 ISP：4:2:0 色度块抽样 + 压缩块量化噪声 */
  float blkPx = max(8.0, uPhys.y / 150.0);
  vec2 bc = (floor(gl_FragCoord.xy / blkPx) + 0.5) * blkPx / uPhys;
  vec3 blkCol = samp(bc);
  float lumC = dot(col, vec3(0.299, 0.587, 0.114));
  float lumB = dot(blkCol, vec3(0.299, 0.587, 0.114));
  vec3 chromaB = blkCol - vec3(lumB);
  col = mix(col, vec3(lumC) + chromaB, clamp(0.30 * ip, 0.0, 0.55));
  float qn = hash21(floor(gl_FragCoord.xy / blkPx) + floor(uTime * 12.0) * 3.7) - 0.5;
  col += qn * 0.011 * ip * smoothstep(0.04, 0.55, lumC);

  /* 防眩玻璃斜向反光 + 传感器颗粒 */
  float sheen = 1.0 - smoothstep(0.0, 0.55, abs(uv0.x - 0.25 + (uv0.y - 0.75) * 0.55));
  col += vec3(0.016, 0.022, 0.038) * sheen * cam;
  float gr = hash21(gl_FragCoord.xy + floor(uTime * 30.0) * 7.31);
  col += (gr - 0.5) * 0.018 * ip;

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
