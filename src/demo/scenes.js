import { GW, GH, COLORS as COL } from '../constants.js';

export const DUR = 206000;
export const LYR = ['路灯把影子拉得很长', '我数着窗外的星星', '想起你微笑的模样'];

function clamp8(v) {
  return v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
}

/** Blue gradient + soft top-left glow used by the player page. */
export function buildPlayerBackground() {
  const bg = new Uint8Array(GW * GH * 4);
  const top = [46, 134, 248];
  const mid = [26, 96, 232];
  const bot = [12, 57, 196];
  const glow = [159, 224, 255];
  for (let y = 0; y < GH; y++) {
    const t = y / (GH - 1);
    let c;
    if (t < 0.52) {
      const k = t / 0.52;
      c = [top[0] + (mid[0] - top[0]) * k, top[1] + (mid[1] - top[1]) * k, top[2] + (mid[2] - top[2]) * k];
    } else {
      const k = (t - 0.52) / 0.48;
      c = [mid[0] + (bot[0] - mid[0]) * k, mid[1] + (bot[1] - mid[1]) * k, mid[2] + (bot[2] - mid[2]) * k];
    }
    for (let x = 0; x < GW; x++) {
      const dx = (x - 41) / 80;
      const dy = (y - 43) / 95;
      const r = Math.hypot(dx, dy);
      const g = Math.max(0, 1 - r);
      const ga = 0.42 * Math.pow(g, 1.65);
      const ex = Math.abs((x - 63.5) / 63.5);
      const ey = Math.abs((y - 127.5) / 127.5);
      const vig = 1 - 0.07 * (ex * ex * 0.75 + ey * ey * 0.25);
      const i = (y * GW + x) * 4;
      bg[i] = clamp8((c[0] + glow[0] * ga) * vig);
      bg[i + 1] = clamp8((c[1] + glow[1] * ga) * vig);
      bg[i + 2] = clamp8((c[2] + glow[2] * ga) * vig);
      bg[i + 3] = 255;
    }
  }
  return bg;
}

/* ---------------- 1-bit pixel icons ---------------- */
const I_BACK = [
  '....##...',
  '...##....',
  '..##.....',
  '.##......',
  '##.......',
  '.##......',
  '..##.....',
  '...##....',
  '....##...',
];
const I_HEART = [
  '..##...##..',
  '.#..#.#..#.',
  '#....#....#',
  '#.........#',
  '#.........#',
  '.#.......#.',
  '..#.....#..',
  '...#...#...',
  '....#.#....',
  '.....#.....',
];
const I_KNOB = [
  '..###..',
  '.#####.',
  '#######',
  '#######',
  '#######',
  '.#####.',
  '..###..',
];

function drawBattery(scene) {
  scene.rect(103, 12, 13, 1, COL.WHITE);
  scene.rect(103, 18, 13, 1, COL.WHITE);
  scene.rect(103, 12, 1, 7, COL.WHITE);
  scene.rect(115, 12, 1, 7, COL.WHITE);
  scene.rect(116, 14, 2, 3, COL.WHITE);
  scene.rect(105, 14, 4, 3, COL.WHITE);
  scene.rect(110, 14, 3, 3, COL.WHITE);
}

function drawCircleRing(scene, cx, cy, rOut, rIn, color) {
  const x0 = Math.floor(cx - rOut);
  const x1 = Math.ceil(cx + rOut);
  const y0 = Math.floor(cy - rOut);
  const y1 = Math.ceil(cy + rOut);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= rIn && d <= rOut) scene.pixel(x, y, color);
    }
  }
}

function drawSkip(scene, cx, cy, dir) {
  const x0 = Math.floor(cx - 8);
  const x1 = Math.ceil(cx + 8);
  const y0 = Math.floor(cy - 8);
  const y1 = Math.ceil(cy + 8);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) * dir;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      let on = r >= 6.0 && r <= 7.6;
      if (dx >= -4.3 && dx <= -3.2 && Math.abs(dy) <= 3.9) on = true;
      if (dx >= -1.3 && dx <= 4.0 && Math.abs(dy) <= (dx + 1.3) * 0.82 && Math.abs(dy) <= 3.6) on = true;
      if (on) scene.pixel(x, y, COL.WHITE);
    }
  }
}

function drawPlayPause(scene, cx, cy, playing) {
  drawCircleRing(scene, cx, cy, 11.4, 9.5, COL.WHITE);
  if (playing) {
    scene.rect(cx - 3, cy - 5, 2, 11, COL.WHITE);
    scene.rect(cx + 2, cy - 5, 2, 11, COL.WHITE);
  } else {
    for (let y = cy - 7; y <= cy + 7; y++) {
      for (let x = cx - 4; x <= cx + 8; x++) {
        if (x >= cx - 4 && x <= cx + 8 && Math.abs(y - cy) <= (cx + 8 - x) * 0.60) {
          const d = Math.hypot(x - cx, y - cy);
          if (d <= 8.2) scene.pixel(x, y, COL.WHITE);
        }
      }
    }
  }
}

function drawPlaylist(scene, cx, cy) {
  for (const dy of [-5, 0, 5]) {
    const y = cy + dy;
    scene.rect(cx - 7, y - 1, 3, 3, COL.WHITE);
    scene.rect(cx - 2, y - 1, 9, 2, COL.WHITE);
  }
}

function drawShuffle(scene, x0, y0) {
  const w = 14;
  const h = 12;
  const g = Array.from({ length: h }, () => new Uint8Array(w));
  function line(x1, y1, x2, y2) {
    const dx = Math.abs(x2 - x1);
    const sx = x1 < x2 ? 1 : -1;
    const dy = -Math.abs(y2 - y1);
    const sy = y1 < y2 ? 1 : -1;
    let err = dx + dy;
    let x = x1;
    let y = y1;
    for (let n = 0; n < 64; n++) {
      if (x >= 0 && x < w && y >= 0 && y < h) g[y][x] = 1;
      if (x === x2 && y === y2) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }
  line(0, 3, 4, 3);
  line(4, 3, 10, 9);
  line(10, 9, 12, 9);
  line(0, 8, 4, 8);
  line(4, 8, 10, 2);
  line(10, 2, 12, 2);
  for (const [x, y] of [[11, 7], [12, 8], [13, 9], [12, 10], [11, 11], [11, 0], [12, 1], [13, 2], [12, 3], [11, 4]]) {
    g[y][x] = 1;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (g[y][x]) scene.pixel(x0 + x, y0 + y, COL.WHITE);
  }
}

/* ---------------- scenes ---------------- */
export function fmt(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const p = (n) => String(n).padStart(2, '0');
  return p(h) + ':' + p(m) + ':' + p(s);
}

export function drawPlayer(scene, background, { pos, playing }) {
  scene.copyFrom(background);
  /* 顶栏 */
  scene.drawBitmap(I_BACK, 12, 12, COL.CYAN);
  scene.drawText('0041/0101', 64, 21, COL.WHITE, '12', 'center');
  drawBattery(scene);
  /* 歌词三行 */
  scene.drawText(LYR[0], 64, 67, COL.TXT2, '12', 'center');
  scene.drawText(LYR[1], 64, 92, COL.PINK, '12', 'center');
  scene.drawText(LYR[2], 64, 117, COL.TXT2, '12', 'center');
  /* 心 + 歌名 + AB */
  scene.drawBitmap(I_HEART, 15, 140, COL.WHITE);
  scene.drawText('若你碰到他', 65, 150, COL.WHITE, '12', 'center');
  scene.drawText('AB', 115, 150, COL.WHITE, '10', 'right');
  scene.drawText('蔡健雅', 64, 164, COL.TXT3, '10', 'center');
  /* 时间 + 进度 */
  const frac = Math.max(0, Math.min(1, pos / DUR));
  scene.drawText(fmt(pos), 12, 184, COL.TXT2, '10', 'left');
  scene.drawText(fmt(DUR), 116, 184, COL.TXT2, '10', 'right');
  scene.rect(24, 192, 80, 2, COL.TRACK);
  const fillW = Math.max(1, Math.round(80 * frac));
  scene.rect(24, 192, fillW, 2, COL.CYAN);
  const kx = 24 + Math.round(80 * frac);
  scene.drawBitmap(I_KNOB, kx - 3, 190, COL.WHITE);
  /* 底部五个线性图标 */
  drawShuffle(scene, 14, 218);
  drawSkip(scene, 42, 224, 1);
  drawPlayPause(scene, 64, 224, playing);
  drawSkip(scene, 85, 224, -1);
  drawPlaylist(scene, 106, 224);
}

export function drawColorTest(scene) {
  scene.rect(0, 0, GW, GH, [4, 6, 12]);
  scene.drawText('RGB LED TEST', 64, 17, COL.WHITE, '10', 'center');
  const cols = [8, 68];
  const ys = [24, 80, 136, 192];
  const blocks = [
    [[255, 0, 0], [0, 255, 0]],
    [[0, 0, 255], [255, 255, 255]],
    [[0, 255, 255], [255, 0, 255]],
    [[255, 255, 0], [128, 128, 128]],
  ];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 2; c++) {
      scene.rect(cols[c], ys[r], 52, 50, blocks[r][c]);
    }
  }
}

export function drawDriveTest(scene) {
  scene.rect(0, 0, GW, GH, [4, 6, 11]);
  scene.drawText('LED DRIVE TEST', 64, 16, COL.WHITE, '10', 'center');
  /* 灰阶斜坡：看暗部 PWM/低电流色偏 → 高光滚降 */
  for (let x = 0; x < GW; x++) {
    const v = Math.round((x / (GW - 1)) * 255);
    scene.rect(x, 23, 1, 32, [v, v, v]);
  }
  /* 黑底上的高光细线：看 HDR Bloom / 封装溢光 / 行余辉 */
  scene.rect(16, 79, 96, 1, COL.WHITE);
  scene.rect(63, 68, 2, 24, COL.WHITE);
  scene.rect(24, 69, 1, 15, COL.WHITE);
  scene.rect(103, 69, 1, 15, COL.WHITE);
  /* 三通道斜坡：看真实 LED 色域映射与效率差异 */
  for (let x = 0; x < GW; x++) {
    const v = Math.round((x / (GW - 1)) * 255);
    scene.rect(x, 108, 1, 24, [v, 0, 0]);
    scene.rect(x, 140, 1, 24, [0, v, 0]);
    scene.rect(x, 172, 1, 24, [0, 0, v]);
  }
  /* 低占空比阶梯：看 PWM 量化、低电流漂移与弱灯 */
  const vals = [8, 12, 18, 28, 48, 96, 176, 255];
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    scene.rect(7 + i * 15, 212, 13, 28, [v, v, v]);
  }
}