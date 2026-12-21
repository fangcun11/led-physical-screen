/**
 * Hardware parameter drawer for the demo page.
 * Kept separate from the engine so LedScreen has no DOM/UI dependency.
 */
import { RESOLUTION_PRESETS } from '../constants.js';

export const HW_TABS = [
  ['drive', '驱动'],
  ['fault', '缺陷'],
  ['optics', '光学 / 拍屏'],
];

export const HW_FIELDS = [
  { k: 'pwmBits', tab: 'drive', label: 'PWM 灰度位深', min: 6, max: 14, step: 1, unit: 'bit' },
  { k: 'pwmFreq', tab: 'drive', label: 'PWM 调光频率', min: 120, max: 720, step: 20, unit: 'Hz' },
  { k: 'scanHz', tab: 'drive', label: '行扫描刷新率', min: 0, max: 60, step: 2, unit: 'Hz' },
  { k: 'driverIC', tab: 'drive', label: '驱动 IC 误差', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'brightness', tab: 'drive', label: '系统亮度', min: 0.1, max: 1, step: 0.05, unit: '%' },
  { k: 'dimMode', tab: 'drive', label: '调光方式', kind: 'select', options: ['电流模拟', 'PWM', '混合'] },
  { k: 'pwmMode', tab: 'drive', label: '灰阶驱动方式', kind: 'select', options: ['普通 PWM', 'BCM 子场扫描', '打散 PWM'] },
  { k: 'thermal', tab: 'drive', label: '动态热 / 压降', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'heatTau', tab: 'drive', label: '热时间常数', min: 0.5, max: 20, step: 0.5, unit: 's' },
  { k: 'irDrop', tab: 'drive', label: '供电 IR 压降', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'ripple', tab: 'drive', label: 'DC-DC 电源纹波', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'driverDelay', tab: 'drive', label: '行驱动传播延迟', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'responseMs', tab: 'drive', label: '灯珠响应拖尾', min: 0, max: 150, step: 5, unit: 'ms' },
  { k: 'ghosting', tab: 'drive', label: '行列串扰余辉', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'lowDrive', tab: 'drive', label: '低电流漂移', min: 0, max: 2, step: 0.1, unit: '×' },

  { k: 'deadPixels', tab: 'fault', label: '坏点子像素', min: 0, max: 128, step: 2, unit: '颗' },
  { k: 'weakPixels', tab: 'fault', label: '弱灯子像素', min: 0, max: 192, step: 4, unit: '颗' },
  { k: 'stuckPixels', tab: 'fault', label: '常亮子像素', min: 0, max: 96, step: 2, unit: '颗' },
  { k: 'blinkPixels', tab: 'fault', label: '闪烁子像素', min: 0, max: 96, step: 2, unit: '颗' },
  { k: 'deadClusters', tab: 'fault', label: '坏点簇', min: 0, max: 12, step: 1, unit: '簇' },
  { k: 'deadRows', tab: 'fault', label: '失效整行', min: 0, max: 4, step: 1, unit: '行' },
  { k: 'deadCols', tab: 'fault', label: '失效整列', min: 0, max: 4, step: 1, unit: '列' },
  { k: 'moduleFail', tab: 'fault', label: '失效模组', min: 0, max: 4, step: 1, unit: '块' },
  { k: 'burnIn', tab: 'fault', label: '烧屏残影速率', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'hotAge', tab: 'fault', label: '热点加速老化', min: 0, max: 2, step: 0.1, unit: '×' },

  { k: 'tolerance', tab: 'optics', label: '逐颗 / 模组公差', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'seam', tab: 'optics', label: '模组拼缝', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'assembly', tab: 'optics', label: '模组装配误差', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'mura', tab: 'optics', label: '压痕 / Mura 亮度场', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'bloom', tab: 'optics', label: 'HDR Bloom', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'viewAngle', tab: 'optics', label: '视角衰减', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'glass', tab: 'optics', label: '盖板玻璃层强度', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'glassThickness', tab: 'optics', label: '玻璃厚度 / 重影偏移', min: 0, max: 3, step: 0.1, unit: '×' },
  { k: 'glassRough', tab: 'optics', label: 'AG 表面粗糙度', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'glassReflect', tab: 'optics', label: '玻璃环境反射', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'glassDirt', tab: 'optics', label: '玻璃灰尘 / 划痕 / 指纹', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'daylight', tab: 'optics', label: '自然光强度', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'daylightTemp', tab: 'optics', label: '自然光色温', min: 2500, max: 9000, step: 100, unit: 'K' },
  { k: 'daylightAngle', tab: 'optics', label: '自然光方向', min: 0, max: 360, step: 5, unit: '°' },
  { k: 'agingHours', tab: 'optics', label: '老化时长', min: 0, max: 30000, step: 500, unit: 'h' },
  { k: 'camera', tab: 'optics', label: '拍屏模式', kind: 'toggle' },
  { k: 'cameraStrength', tab: 'optics', label: '拍屏效果强度', min: 0, max: 2, step: 0.1, unit: '×' },
  { k: 'isp', tab: 'optics', label: '相机 ISP 强度', min: 0, max: 2, step: 0.1, unit: '×' },
];

function fieldMarkup(f) {
  const id = `hw-${f.k}`;
  if (f.kind === 'toggle') {
    return `<div class="hw-row"><label class="hw-label" for="${id}">${f.label}</label>` +
      `<input id="${id}" type="checkbox" data-k="${f.k}"><span class="hw-val" data-v="${f.k}"></span></div>`;
  }
  if (f.kind === 'select') {
    return `<div class="hw-row"><label class="hw-label" for="${id}">${f.label}</label>` +
      `<select id="${id}" data-k="${f.k}">${f.options.map((o, i) => `<option value="${i}">${o}</option>`).join('')}</select>` +
      `<span class="hw-val" data-v="${f.k}" style="display:none"></span></div>`;
  }
  return `<div class="hw-row"><label class="hw-label" for="${id}">${f.label}</label>` +
    `<input id="${id}" type="range" data-k="${f.k}" min="${f.min}" max="${f.max}" step="${f.step}">` +
    `<span class="hw-val" data-v="${f.k}"></span></div>`;
}

export function formatHardwareValue(f, v) {
  if (f.kind === 'toggle') return v > 0.5 ? '开' : '关';
  if (f.kind === 'select') return f.options[Math.round(v)] || '';
  switch (f.unit) {
    case 'bit': return Math.round(v) + ' bit';
    case '颗': return Math.round(v) + ' 颗';
    case '簇': return Math.round(v) + ' 簇';
    case '行': return Math.round(v) + ' 行';
    case '列': return Math.round(v) + ' 列';
    case '块': return Math.round(v) + ' 块';
    case 'Hz': return Math.round(v) + ' Hz';
    case 's': return Number(v).toFixed(1) + ' s';
    case 'ms': return Math.round(v) + ' ms';
    case 'h': return Math.round(v) + ' h';
    case 'K': return Math.round(v) + ' K';
    case '°': return Math.round(v) + '°';
    case '%': return Math.round(v * 100) + '%';
    default: return Number(v).toFixed(1) + '×';
  }
}

export function initHardwarePanel(led, options = {}) {
  const hwPanel = document.getElementById('hwPanel');
  const hwBody = document.getElementById('hwBody');
  const hwTabs = document.getElementById('hwTabs');
  const hwResPresets = document.getElementById('hwResPresets');
  const hwResInfo = document.getElementById('hwResInfo');
  const hwCover3D = document.getElementById('hwCover3D');
  const hwCoverMode = document.getElementById('hwCoverMode');
  const hwOrbitYaw = document.getElementById('hwOrbitYaw');
  const hwOrbitVal = document.getElementById('hwOrbitVal');
  const hwOrbitReset = document.getElementById('hwOrbitReset');
  if (!hwPanel || !hwBody || !hwTabs) throw new Error('Hardware panel markup is missing');

  let activeTab = 'drive';
  let renderedTab = '';
  let panelOpen = false;
  let lastOrbitKey = '';

  function selectResolution(width, height) {
    if (typeof options.onResolutionChange === 'function') {
      options.onResolutionChange(width, height);
    } else {
      led.setResolution(width, height);
    }
  }

  function syncResolution() {
    const res = led.getResolution();
    const key = res.width + 'x' + res.height;
    if (hwResPresets) {
      hwResPresets.querySelectorAll('button[data-res]').forEach((btn) => {
        const on = btn.dataset.res === key;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    if (hwResInfo) hwResInfo.textContent = res.width + '×' + res.height + ' · ' + res.mods + ' 模组';
  }

  if (hwResPresets) {
    hwResPresets.innerHTML = RESOLUTION_PRESETS
      .map((p) => `<button type="button" data-res="${p.key}" aria-pressed="false">${p.width}×${p.height}</button>`)
      .join('');
    hwResPresets.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-res]') : null;
      if (!btn) return;
      const [width, height] = btn.dataset.res.split('x').map(Number);
      const cur = led.getResolution();
      if (cur.width === width && cur.height === height) return;
      selectResolution(width, height);
      syncResolution();
    });
  }

  function renderTab() {
    if (renderedTab === activeTab) return;
    renderedTab = activeTab;
    hwBody.innerHTML = HW_FIELDS.filter((f) => f.tab === activeTab).map(fieldMarkup).join('');
    hwTabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === activeTab));
  }

  function syncOrbit() {
    const mode = typeof led.getCoverMode === 'function' ? led.getCoverMode() : '2d';
    const orbit = typeof led.getViewOrbit === 'function' ? led.getViewOrbit() : { yaw: 0, pitch: 0 };
    const is3D = mode === 'pbr3d';
    const yaw = Math.round(orbit.yaw || 0);
    const pitch = Math.round(orbit.pitch || 0);
    const key = (is3D ? '3d' : '2d') + '|' + yaw + '|' + pitch;
    if (key === lastOrbitKey) return;
    lastOrbitKey = key;
    if (hwCover3D) hwCover3D.checked = is3D;
    if (hwCoverMode) hwCoverMode.textContent = is3D ? '3D PBR' : '2D';
    if (hwOrbitYaw && document.activeElement !== hwOrbitYaw) hwOrbitYaw.value = String(yaw);
    if (hwOrbitVal) hwOrbitVal.textContent = yaw + '° / ' + pitch + '°';
  }

  function sync() {
    if (renderedTab !== activeTab) renderTab();
    syncResolution();
    syncOrbit();
    const hw = led.getHardware();
    for (const f of HW_FIELDS) {
      if (f.tab !== activeTab) continue;
      const inp = hwBody.querySelector(`[data-k="${f.k}"]`);
      const out = hwBody.querySelector(`[data-v="${f.k}"]`);
      if (!inp) continue;
      if (f.kind === 'toggle') {
        inp.checked = hw[f.k] > 0.5;
        if (out) out.textContent = formatHardwareValue(f, hw[f.k]);
      } else if (f.kind === 'select') {
        if (document.activeElement !== inp) inp.value = String(Math.round(hw[f.k]));
      } else {
        if (document.activeElement !== inp) inp.value = hw[f.k];
        if (out) out.textContent = formatHardwareValue(f, hw[f.k]);
      }
    }
  }

  function setOpen(v) {
    panelOpen = !!v;
    hwPanel.classList.toggle('open', panelOpen);
    hwPanel.setAttribute('aria-hidden', panelOpen ? 'false' : 'true');
    if (panelOpen) sync();
  }

  hwTabs.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('button[data-tab]') : null;
    if (!btn) return;
    activeTab = btn.dataset.tab;
    sync();
  });
  hwBody.addEventListener('input', (e) => {
    if (!e.target || e.target.type !== 'range') return;
    const k = e.target.dataset.k;
    if (k) led.setHardware({ [k]: Number(e.target.value) });
  });
  hwBody.addEventListener('change', (e) => {
    const t = e.target;
    if (!t || t.type === 'range' || !t.dataset.k) return;
    const k = t.dataset.k;
    led.setHardware({ [k]: t.type === 'checkbox' ? (t.checked ? 1 : 0) : Number(t.value) });
  });
  if (hwCover3D) {
    hwCover3D.addEventListener('change', () => {
      led.setCoverMode(hwCover3D.checked ? 'pbr3d' : '2d');
      syncOrbit();
    });
  }
  if (hwOrbitYaw) {
    hwOrbitYaw.addEventListener('input', () => {
      if (led.getCoverMode() !== 'pbr3d') led.setCoverMode('pbr3d');
      const cur = led.getViewOrbit();
      led.setViewOrbit(Number(hwOrbitYaw.value), cur.pitch);
      syncOrbit();
    });
  }
  if (hwOrbitReset) {
    hwOrbitReset.addEventListener('click', () => {
      if (led.getCoverMode() !== 'pbr3d') led.setCoverMode('pbr3d');
      led.resetView();
      syncOrbit();
    });
  }
  document.getElementById('hwClose').addEventListener('click', () => setOpen(false));
  document.getElementById('hwReset').addEventListener('click', () => led.resetHardware());
  document.getElementById('hwClear').addEventListener('click', () => led.clearBurnIn());
  sync();

  return {
    sync,
    syncOrbit,
    setOpen,
    isOpen: () => panelOpen,
  };
}