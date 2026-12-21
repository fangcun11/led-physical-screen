import './styles/fonts.css';
import './styles/app.css';
import { LedScreen } from '../LedScreen.js';
import { DotFont } from '../driver/dotFont.js';
import { SceneBuffer } from '../driver/SceneBuffer.js';
import { TouchPanel } from '../input/TouchPanel.js';
import { parseHardwareQuery } from '../hardware.js';
import { parseResolution } from '../constants.js';
import { initHardwarePanel } from './panel.js';
import { bindOrbitDrag } from './orbitDrag.js';
import { normalizeCoverMode } from '../cover3d.js';
import studioEnvUrl from './assets/studio_env.png';
import {
  DUR,
  buildPlayerBackground,
  drawPlayer,
  drawColorTest,
  drawDriveTest,
} from './scenes.js';

const canvas = document.getElementById('gl');
const initialQuery = parseHardwareQuery(location.search);
const pageParams = new URLSearchParams(location.search);
const initialCoverMode = pageParams.get('cover') === '0'
  ? '2d'
  : (normalizeCoverMode(pageParams.get('cover')) || 'pbr3d');

let panel = null;
let led;
let orbit = null;
try {
  const screenOptions = {
    coverMode: initialCoverMode,
    onHardwareChange() {
      if (panel) panel.sync();
    },
  };
  if (initialQuery.resolution) {
    screenOptions.width = initialQuery.resolution.width;
    screenOptions.height = initialQuery.resolution.height;
  }
  const envParam = pageParams.get('env');
  const daylightOn = Number(initialQuery.patch.daylight) > 0.2;
  const wantEnv = envParam ? envParam !== '0' : !daylightOn;
  if (wantEnv) {
    screenOptions.environmentMap = envParam && envParam !== '1' ? envParam : studioEnvUrl;
    screenOptions.environmentRotation = Number(pageParams.get('envRot') || 0) || 0;
    const gain = Number(pageParams.get('envGain') || 1);
    screenOptions.environmentGain = Number.isFinite(gain) && gain > 0 ? gain : 1;
  }
  led = new LedScreen(canvas, screenOptions);
} catch (error) {
  document.body.innerHTML = '<p style="color:#fff;font:14px sans-serif;padding:20px">当前浏览器不支持 WebGL2</p>';
  throw error;
}

const font = new DotFont();
let scene;
let playerBg;
let touch = null;
let lastKey = '';

function rebuildScene() {
  const { width, height } = led.getResolution();
  scene = new SceneBuffer(led.sceneData, font, { width, height });
  playerBg = buildPlayerBackground(width, height);
  if (touch) touch.setResolution(width, height);
}
rebuildScene();

let playing = true;
let pos = 53000;
let viewMode = 0; // 0 播放页 / 1 纯色卡 / 2 驱动与灰阶测试卡

function drawCurrentScene() {
  if (viewMode === 2) drawDriveTest(scene);
  else if (viewMode === 1) drawColorTest(scene);
  else drawPlayer(scene, playerBg, { pos, playing });
}

function redraw(now) {
  drawCurrentScene();
  return led.presentScene(typeof now === 'number' ? now : performance.now());
}

function layout() {
  led.layout(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
}

function changeResolution(width, height) {
  const current = led.getResolution();
  if (current.width === width && current.height === height) return current;
  led.setResolution(width, height);
  rebuildScene();
  layout();
  led.resetEmitHistory();
  lastKey = '';
  redraw();
  try {
    const url = new URL(location.href);
    url.searchParams.set('res', width + 'x' + height);
    history.replaceState(null, '', url);
  } catch (_) {
    /* history / URL unavailable in some embedded contexts */
  }
  return led.getResolution();
}

panel = initHardwarePanel(led, { onResolutionChange: changeResolution });
window.addEventListener('resize', () => layout());

function applyQuery() {
  const { patch, view, exposure } = initialQuery;
  if (view !== null) viewMode = view;
  if (exposure !== null) led.setExposure(exposure);
  if (pageParams.has('yaw') || pageParams.has('pitch')) {
    led.setViewOrbit(Number(pageParams.get('yaw') || 0), Number(pageParams.get('pitch') || 0));
  }
  if (Object.keys(patch).length) led.setHardware(patch);
}

/* ---------------- 交互 ---------------- */
function cycleView() {
  viewMode = (viewMode + 1) % 3;
  redraw();
}

touch = new TouchPanel(canvas, {
  longPressMs: 520,
  doubleTapMs: 340,
  moveTolerance: 14,
});
touch.setResolution(led.width, led.height);
touch.on('doubleTap', () => {
  if (!panel.isOpen()) cycleView();
});
touch.on('longPress', () => {
  if (orbit && orbit.draggedSincePress()) return;
  panel.setOpen(!panel.isOpen());
});
orbit = bindOrbitDrag(touch, canvas, led);

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyH') {
    e.preventDefault();
    panel.setOpen(!panel.isOpen());
    return;
  }
  if (e.code === 'Escape' && panel.isOpen()) {
    e.preventDefault();
    panel.setOpen(false);
    return;
  }
  if (panel.isOpen()) return;
  if (e.code === 'Space') {
    e.preventDefault();
    playing = !playing;
    redraw();
  } else if (e.code === 'KeyT') {
    cycleView();
  } else if (e.code === 'KeyC') {
    e.preventDefault();
    led.setHardware({ camera: led.getHardware().camera ? 0 : 1 });
  }
});

/* ---------------- 启动与动态调度 ---------------- */
let keyNow = '';
let lastT = performance.now();

function tick(now) {
  if (panel) panel.syncOrbit();
  const dt = Math.min(0.1, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  if (playing) pos = (pos + dt * 1000) % DUR;
  led.advance(dt);

  const sec = Math.floor(pos / 1000);
  const kn = Math.round((pos / DUR) * 80);
  /* 纯色卡与驱动测试卡是静态画面：播放进度变化不应触发重绘 */
  keyNow = viewMode === 0
    ? viewMode + '|' + sec + '|' + kn + '|' + (playing ? 1 : 0)
    : viewMode + '|' + (playing ? 1 : 0);

  let contentChanged = false;
  let immediateRendered = false;
  if (keyNow !== lastKey) {
    lastKey = keyNow;
    immediateRendered = redraw(now);
    contentChanged = true;
  }
  led.maybeRender(now, contentChanged && !immediateRendered);
  requestAnimationFrame(tick);
}

async function boot() {
  applyQuery();
  await font.ready();
  layout();
  led.resetEmitHistory();
  lastKey = '';
  redraw();
  lastKey = '';
  requestAnimationFrame(tick);
}

window.__led = {
  toggleTest() { cycleView(); },
  setView(v) { viewMode = ((v % 3) + 3) % 3; redraw(); },
  setTest(v) { viewMode = v ? 1 : 0; redraw(); },
  setExposure(v) { return led.setExposure(v); },
  setPos(ms) { pos = ms; redraw(); },
  setHardware(patch) { return led.setHardware(patch); },
  getHardware() { return led.getHardware(); },
  getResolution() { return led.getResolution(); },
  setResolution(width, height) {
    if (typeof width === 'string') {
      const parsed = parseResolution(width);
      if (!parsed) throw new RangeError('Resolution must be WIDTHxHEIGHT, multiples of 32');
      return changeResolution(parsed.width, parsed.height);
    }
    return changeResolution(Number(width), Number(height));
  },
  setCamera(v) { return led.setHardware({ camera: v ? 1 : 0 }); },
  clearBurnIn() { led.clearBurnIn(); },
  openPanel(v) { panel.setOpen(v === undefined ? true : !!v); panel.syncOrbit(); },
  setCoverMode(mode) { const r = led.setCoverMode(mode); panel.syncOrbit(); return r; },
  getCoverMode() { return led.getCoverMode(); },
  getEnvironmentMap() { return led.getEnvironmentMap(); },
  setViewOrbit(yaw, pitch) { const r = led.setViewOrbit(yaw, pitch); panel.syncOrbit(); return r; },
  getViewOrbit() { return led.getViewOrbit(); },
  resetView() { const r = led.resetView(); panel.syncOrbit(); return r; },
  orbitDrag(dx, dy) { const r = led.orbitDrag(dx, dy); panel.syncOrbit(); return r; },
  getState() {
    return {
      pos,
      playing,
      viewMode,
      exposure: led.exposure,
      ...led.getState(),
    };
  },
};

boot();