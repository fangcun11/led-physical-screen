import './styles/fonts.css';
import './styles/app.css';
import { GW } from '../constants.js';
import { LedScreen } from '../LedScreen.js';
import { DotFont } from '../driver/dotFont.js';
import { SceneBuffer } from '../driver/SceneBuffer.js';
import { parseHardwareQuery } from '../hardware.js';
import { initHardwarePanel } from './panel.js';
import {
  DUR,
  buildPlayerBackground,
  drawPlayer,
  drawColorTest,
  drawDriveTest,
} from './scenes.js';

const canvas = document.getElementById('gl');

let panel = null;
let led;
try {
  led = new LedScreen(canvas, {
    onHardwareChange() {
      if (panel) panel.sync();
    },
  });
} catch (error) {
  document.body.innerHTML = '<p style="color:#fff;font:14px sans-serif;padding:20px">当前浏览器不支持 WebGL2</p>';
  throw error;
}

const font = new DotFont();
const scene = new SceneBuffer(led.sceneData, font);
const playerBg = buildPlayerBackground();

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

panel = initHardwarePanel(led);
window.addEventListener('resize', () => layout());

function applyQuery() {
  const { patch, view, exposure } = parseHardwareQuery(location.search);
  if (view !== null) viewMode = view;
  if (exposure !== null) led.setExposure(exposure);
  if (Object.keys(patch).length) led.setHardware(patch);
}

/* ---------------- 交互 ---------------- */
function cycleView() {
  viewMode = (viewMode + 1) % 3;
  redraw();
}

let lastTap = 0;
let pressTimer = 0;
let downX = 0;
let downY = 0;

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  downX = e.clientX;
  downY = e.clientY;
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    lastTap = 0;
    panel.setOpen(!panel.isOpen());
  }, 520);
  const now = performance.now();
  if (!panel.isOpen() && now - lastTap < 340) {
    clearTimeout(pressTimer);
    cycleView();
    lastTap = 0;
  } else {
    lastTap = now;
  }
});
canvas.addEventListener('pointerup', () => clearTimeout(pressTimer));
canvas.addEventListener('pointercancel', () => clearTimeout(pressTimer));
canvas.addEventListener('pointermove', (e) => {
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 14) clearTimeout(pressTimer);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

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
let lastKey = '';
let lastT = performance.now();

function tick(now) {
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
  setCamera(v) { return led.setHardware({ camera: v ? 1 : 0 }); },
  clearBurnIn() { led.clearBurnIn(); },
  openPanel(v) { panel.setOpen(v === undefined ? true : !!v); },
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