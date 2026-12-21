import { GW, GH, MODULE_SIZE, MODS, parseResolution } from './constants.js';

/**
 * Hardware simulation parameters.
 *
 * Every defect count defaults to 0 on purpose: the screen is meant to look like
 * a good panel out of the box, while production / QA can inject failures per unit.
 */
export const DEFAULT_HARDWARE = Object.freeze({
  deadPixels: 0,     // 坏点子像素总数（按 3×128×256 子像素计）
  weakPixels: 0,     // 弱灯子像素总数
  stuckPixels: 0,    // 常亮子像素总数
  blinkPixels: 0,    // 接触不良 / 间歇闪烁子像素
  deadClusters: 0,   // 坏点簇数量（随机落在 32×32 模组内）
  deadRows: 0,       // 整行驱动失效
  deadCols: 0,       // 整列驱动失效
  moduleFail: 0,     // 整块 32×32 模组失效
  tolerance: 1,      // 逐颗灯珠 / 模组制造公差倍率
  seam: 1,           // 32×32 模组拼缝强度
  bloom: 1,          // HDR Bloom 强度
  viewAngle: 1,      // 视角衰减倍率
  driverIC: 1,       // 驱动 IC 非理想性（恒流误差 / 灰度曲线 / 漏电）
  ghosting: 1,       // 行 / 列电容串扰余辉
  lowDrive: 1,       // 低电流波长漂移
  pwmBits: 11,       // PWM 灰度位深
  pwmFreq: 360,      // PWM 调光频率（Hz），决定拍屏条带密度
  scanHz: 24,        // 行扫描刷新率（Hz），0 = 关闭逐行更新
  thermal: 1,        // 动态热 / 电源轨响应倍率
  heatTau: 5.5,      // 热时间常数（秒）
  agingHours: 0,     // 累计老化时长（小时），蓝光衰减最快
  burnIn: 0,         // 烧屏残影累积速率（演示加速倍率）
  brightness: 1,     // 系统亮度 0.1~1
  dimMode: 1,        // 调光策略：0 电流模拟 / 1 PWM / 2 混合
  camera: 0,         // 拍屏模式开关
  cameraStrength: 1, // 拍屏效果强度
  irDrop: 1,         // 电源分配网络 IR 压降倍率
  ripple: 1,         // DC-DC 电源纹波倍率
  pwmMode: 0,        // 灰阶驱动：0 普通 PWM / 1 BCM 子场 / 2 打散 PWM
  driverDelay: 1,    // 行驱动传播延迟（扫描线列间斜切）
  responseMs: 30,    // 灯珠响应时间常数（毫秒）
  assembly: 1,       // 模组装配错位 / 旋转 / 高度误差倍率
  mura: 1,           // 局部压痕 / Mura 亮度场倍率
  glass: 1,          // 盖板玻璃层总强度（0 = 直通）
  glassThickness: 1, // 盖板玻璃厚度倍率（折射视差 / 双面重影 / 吸收 / 倒角）
  glassRough: 1,     // AG 防眩表面粗糙度（雾度与散射）
  glassReflect: 1,   // 环境反射强度（菲涅尔反射 / 柔光窗）
  glassDirt: 0.4,    // 表面灰尘 / 细划痕 / 指纹油膜强度
  daylight: 0,       // 自然光 / 窗光强度（0 = 关闭，保持暗室观感）
  daylightTemp: 5600,// 自然光色温 K（2500 暖黄 ~ 9000 冷蓝）
  daylightAngle: 135,// 自然光方向（度，0=右，90=上，135=左上）
  isp: 1,            // 相机 ISP 强度（AE/AWB / 锐化 / 色度抽样 / 眩光）
  hotAge: 0,         // 热点加速老化倍率（0 = 关闭，避免默认长时间停留后色衰）
});

/** [min, max, integer] for each hardware key; unknown keys are ignored by setHardware. */
export const HARDWARE_SPEC = Object.freeze({
  deadPixels: [0, 384, 1], weakPixels: [0, 384, 1], stuckPixels: [0, 128, 1], blinkPixels: [0, 128, 1],
  deadClusters: [0, 12, 1], deadRows: [0, 4, 1], deadCols: [0, 4, 1], moduleFail: [0, 4, 1],
  tolerance: [0, 2, 0], seam: [0, 2, 0], bloom: [0, 2, 0], viewAngle: [0, 2, 0],
  driverIC: [0, 2, 0], ghosting: [0, 2, 0], lowDrive: [0, 2, 0],
  pwmBits: [6, 14, 1], pwmFreq: [120, 720, 1], scanHz: [0, 60, 1], thermal: [0, 2, 0], heatTau: [0.5, 20, 0],
  agingHours: [0, 30000, 1], burnIn: [0, 2, 0], brightness: [0.1, 1, 0], dimMode: [0, 2, 1],
  camera: [0, 1, 1], cameraStrength: [0, 2, 0],
  irDrop: [0, 2, 0], ripple: [0, 2, 0], pwmMode: [0, 2, 1], driverDelay: [0, 2, 0], responseMs: [0, 150, 1],
  assembly: [0, 2, 0], mura: [0, 2, 0], glass: [0, 2, 0], glassThickness: [0, 3, 0],
  glassRough: [0, 2, 0], glassReflect: [0, 2, 0], glassDirt: [0, 2, 0], isp: [0, 2, 0], hotAge: [0, 2, 0],
  daylight: [0, 2, 0], daylightTemp: [2500, 9000, 0], daylightAngle: [0, 360, 0],
});

/**
 * Scale defect-count limits with the screen area / module count / row / column count.
 * The default 128×256 panel returns the exported HARDWARE_SPEC unchanged.
 */
export function hardwareSpecForResolution(width = GW, height = GH) {
  if (width === GW && height === GH) return HARDWARE_SPEC;
  const areaK = (width * height) / (GW * GH);
  const mods = (width / MODULE_SIZE) * (height / MODULE_SIZE);
  const modK = mods / MODS;
  const scaled = (base, k) => Math.max(1, Math.round(base * k));
  return Object.freeze({
    ...HARDWARE_SPEC,
    deadPixels: [0, scaled(384, areaK), 1],
    weakPixels: [0, scaled(384, areaK), 1],
    stuckPixels: [0, scaled(128, areaK), 1],
    blinkPixels: [0, scaled(128, areaK), 1],
    deadClusters: [0, scaled(12, modK), 1],
    deadRows: [0, Math.max(1, Math.round(4 * height / GH)), 1],
    deadCols: [0, Math.max(1, Math.round(4 * width / GW)), 1],
    moduleFail: [0, scaled(4, modK), 1],
  });
}

/** Short URL query keys kept compatible with the original single-file prototype. */
export const HARDWARE_QUERY_ALIASES = Object.freeze({
  dead: 'deadPixels', weak: 'weakPixels', stuck: 'stuckPixels', blink: 'blinkPixels',
  clusters: 'deadClusters', rows: 'deadRows', cols: 'deadCols', modfail: 'moduleFail',
  tol: 'tolerance', seam: 'seam', bloom: 'bloom', ghost: 'ghosting', thermal: 'thermal',
  heattau: 'heatTau', angle: 'viewAngle', driver: 'driverIC', pwm: 'pwmBits', pwmfreq: 'pwmFreq',
  scan: 'scanHz', low: 'lowDrive', age: 'agingHours', burn: 'burnIn', bright: 'brightness',
  dim: 'dimMode', camera: 'camera', cam: 'cameraStrength',
  ir: 'irDrop', ripple: 'ripple', pwmmode: 'pwmMode', delay: 'driverDelay', resp: 'responseMs',
  assembly: 'assembly', mura: 'mura', glass: 'glass', gthick: 'glassThickness', grough: 'glassRough',
  greflect: 'glassReflect', gdirt: 'glassDirt', isp: 'isp', hotage: 'hotAge',
  daylight: 'daylight', daytemp: 'daylightTemp', dayangle: 'daylightAngle',
});

/** Clamp + quantize one hardware value exactly like the prototype did. */
export function clampHardwareValue(value, spec) {
  const [lo, hi, int] = spec;
  let v = Number(value);
  if (!Number.isFinite(v)) return lo;
  v = Math.max(lo, Math.min(hi, v));
  return int ? Math.round(v) : Math.round(v * 100) / 100;
}

/**
 * Mutates `hardware` in place from a partial patch.
 * Returns side-effect flags so the WebGL layer can react (reset AE/AWB, finish scan, etc.).
 */
export function applyHardwarePatch(hardware, patch, spec = HARDWARE_SPEC) {
  const flags = { camToggled: false, scanTouched: false, responseTouched: false };
  if (!patch || typeof patch !== 'object') return flags;
  const prevCam = hardware.camera > 0.5;
  for (const key of Object.keys(spec)) {
    if (!(key in patch)) continue;
    let value = patch[key];
    if (key === 'camera') value = (value === true || value === 1 || value === '1' || value === 'true') ? 1 : 0;
    if (key === 'scanHz' && hardware.scanHz !== Math.round(Number(value))) flags.scanTouched = true;
    if (key === 'responseMs') flags.responseTouched = true;
    hardware[key] = clampHardwareValue(value, spec[key]);
  }
  if ((hardware.camera > 0.5) !== prevCam) flags.camToggled = true;
  return flags;
}

/**
 * Parse the demo's URL query string into { patch, view, exposure, resolution }.
 * Pure function so it can be unit tested outside the browser.
 */
export function parseHardwareQuery(search) {
  const q = new URLSearchParams(search || '');
  const result = { patch: {}, view: null, exposure: null, resolution: null };
  if (!q.toString()) return result;

  for (const [key, prop] of Object.entries(HARDWARE_QUERY_ALIASES)) {
    if (!q.has(key)) continue;
    const n = Number(q.get(key));
    if (Number.isFinite(n)) result.patch[prop] = n;
  }
  if (q.has('view')) {
    const n = Number.parseInt(q.get('view'), 10);
    if (Number.isFinite(n)) result.view = ((n % 3) + 3) % 3;
  }
  if (q.has('exposure')) {
    const n = Number(q.get('exposure'));
    if (Number.isFinite(n)) result.exposure = Math.max(0.05, Math.min(1.2, n));
  }
  if (q.has('res')) result.resolution = parseResolution(q.get('res'));
  return result;
}