import { GW, GH, COLORS as COL } from '../constants.js';
import { SceneBuffer } from '../driver/SceneBuffer.js';

export const DUR = 206000;
export const LYR = ['路灯把影子拉得很长', '我数着窗外的星星', '想起你微笑的模样'];

function clamp8(v) {
  return v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
}

/** Blue gradient + soft top-left glow used by the player page. */
export function buildPlayerBackground(width = GW, height = GH) {
  const bg = new Uint8Array(width * height * 4);
  const top = [46, 134, 248];
  const mid = [26, 96, 232];
  const bot = [12, 57, 196];
  const glow = [159, 224, 255];
  const cx = width * 41 / 128;
  const cy = height * 43 / 256;
  const rx = width * 80 / 128;
  const ry = height * 95 / 256;
  const hx = (width - 1) / 2;
  const hy = (height - 1) / 2;
  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    let c;
    if (t < 0.52) {
      const k = t / 0.52;
      c = [top[0] + (mid[0] - top[0]) * k, top[1] + (mid[1] - top[1]) * k, top[2] + (mid[2] - top[2]) * k];
    } else {
      const k = (t - 0.52) / 0.48;
      c = [mid[0] + (bot[0] - mid[0]) * k, mid[1] + (bot[1] - mid[1]) * k, mid[2] + (bot[2] - mid[2]) * k];
    }
    for (let x = 0; x < width; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const r = Math.hypot(dx, dy);
      const g = Math.max(0, 1 - r);
      const ga = 0.42 * Math.pow(g, 1.65);
      const ex = hx > 0 ? Math.abs((x - hx) / hx) : 0;
      const ey = hy > 0 ? Math.abs((y - hy) / hy) : 0;
      const vig = 1 - 0.07 * (ex * ex * 0.75 + ey * ey * 0.25);
      const i = (y * width + x) * 4;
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

function drawBattery(scene, x0 = 103, y0 = 12) {
  scene.rect(x0, y0, 13, 1, COL.WHITE);
  scene.rect(x0, y0 + 6, 13, 1, COL.WHITE);
  scene.rect(x0, y0, 1, 7, COL.WHITE);
  scene.rect(x0 + 12, y0, 1, 7, COL.WHITE);
  scene.rect(x0 + 13, y0 + 2, 2, 3, COL.WHITE);
  scene.rect(x0 + 2, y0 + 2, 4, 3, COL.WHITE);
  scene.rect(x0 + 7, y0 + 2, 3, 3, COL.WHITE);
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

/** Wrap a SceneBuffer so icon helpers can draw around (0,0) at an arbitrary scale. */
function scaledTarget(scene, ox, oy, scale) {
  if (scale === 1) {
    return {
      pixel(x, y, color) { scene.pixel(Math.round(ox + x), Math.round(oy + y), color); },
      rect(x, y, w, h, color) { scene.rect(Math.round(ox + x), Math.round(oy + y), w, h, color); },
    };
  }
  return {
    pixel(x, y, color) {
      scene.pixel(Math.round(ox + x * scale), Math.round(oy + y * scale), color);
    },
    rect(x, y, w, h, color) {
      const x0 = Math.round(ox + x * scale);
      const y0 = Math.round(oy + y * scale);
      const x1 = Math.round(ox + (x + w) * scale);
      const y1 = Math.round(oy + (y + h) * scale);
      scene.rect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0), color);
    },
  };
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

function drawPlayerBase(scene, background, { pos, playing }) {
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

let baseSceneFont = null;
let baseScene = null;
let baseSceneBg = null;

function getBasePlayerScene(font) {
  if (!baseScene || baseSceneFont !== font) {
    baseScene = new SceneBuffer(null, font);
    baseSceneFont = font;
    baseSceneBg = buildPlayerBackground(GW, GH);
  }
  return { scene: baseScene, background: baseSceneBg };
}

function resampleBaseInto(src, dest) {
  const sw = GW;
  const sh = GH;
  const dw = dest.width;
  const dh = dest.height;
  const out = dest.data;
  if (dw * 2 === sw && dh * 2 === sh) {
    /* exact 2× downsample: average 2×2 blocks */
    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        let r = 0, g = 0, b = 0;
        for (let oy = 0; oy < 2; oy++) {
          for (let ox = 0; ox < 2; ox++) {
            const j = ((y * 2 + oy) * sw + (x * 2 + ox)) * 4;
            r += src[j]; g += src[j + 1]; b += src[j + 2];
          }
        }
        const i = (y * dw + x) * 4;
        out[i] = Math.round(r / 4);
        out[i + 1] = Math.round(g / 4);
        out[i + 2] = Math.round(b / 4);
        out[i + 3] = 255;
      }
    }
    return;
  }
  if (dw === sw * 2 && dh === sh * 2) {
    for (let y = 0; y < dh; y++) {
      const sy = y >> 1;
      for (let x = 0; x < dw; x++) {
        const si = (sy * sw + (x >> 1)) * 4;
        const di = (y * dw + x) * 4;
        out[di] = src[si];
        out[di + 1] = src[si + 1];
        out[di + 2] = src[si + 2];
        out[di + 3] = 255;
      }
    }
    return;
  }
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor((y + 0.5) * sh / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor((x + 0.5) * sw / dw));
      const si = (sy * sw + sx) * 4;
      const di = (y * dw + x) * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = 255;
    }
  }
}

function drawPlayerResponsive(scene, background, { pos, playing }) {
  const W = scene.width;
  const H = scene.height;
  const compact = H < 200;
  const narrow = W < 110;
  const iconScale = compact ? 0.62 : Math.max(0.75, Math.min(1.5, Math.min(W / 128, H / 256)));
  const headerFont = narrow ? '10' : '12';
  const lyricFont = narrow ? '10' : '12';
  const xCenter = W / 2;

  scene.copyFrom(background);
  /* 顶栏 */
  const backX = Math.round(W * 12 / 128);
  const backY = Math.round(H * 12 / 256);
  if (!narrow) scene.drawBitmap(I_BACK, backX, backY, COL.CYAN);
  scene.drawText('0041/0101', xCenter, Math.max(10, Math.round(H * 21 / 256)), COL.WHITE, headerFont, 'center');
  const batteryX = W - Math.round(W * 10 / 128) - 15;
  drawBattery(scene, batteryX, backY);

  if (!narrow) {
    /* 歌词三行 */
    scene.drawText(LYR[0], xCenter, Math.round(H * 67 / 256), COL.TXT2, lyricFont, 'center');
    scene.drawText(LYR[1], xCenter, Math.round(H * 92 / 256), COL.PINK, lyricFont, 'center');
    scene.drawText(LYR[2], xCenter, Math.round(H * 117 / 256), COL.TXT2, lyricFont, 'center');
    /* 心 + 歌名 + AB */
    const titleBase = Math.round(H * 150 / 256);
    const heartY = titleBase - 10;
    scene.drawBitmap(I_HEART, Math.round(W * 15 / 128), heartY, COL.WHITE);
    scene.drawText('若你碰到他', xCenter, titleBase, COL.WHITE, lyricFont, 'center');
    if (!compact) scene.drawText('AB', Math.round(W * 115 / 128), titleBase, COL.WHITE, '10', 'right');
    if (!compact) scene.drawText('蔡健雅', xCenter, Math.round(H * 164 / 256), COL.TXT3, '10', 'center');
  } else {
    const titleBase = Math.round(H * 150 / 256);
    scene.drawText('若你碰到他', xCenter, titleBase, COL.WHITE, '10', 'center');
  }

  /* 时间 + 进度 */
  const frac = Math.max(0, Math.min(1, pos / DUR));
  const timeBase = Math.round(H * 184 / 256);
  scene.drawText(fmt(pos), Math.round(W * 12 / 128), timeBase, COL.TXT2, '10', 'left');
  scene.drawText(fmt(DUR), Math.round(W * 116 / 128), timeBase, COL.TXT2, '10', 'right');
  const barX = Math.round(W * 24 / 128);
  const barW = Math.round(W * 80 / 128);
  const barY = Math.round(H * 192 / 256);
  scene.rect(barX, barY, barW, 2, COL.TRACK);
  const fillW = Math.max(1, Math.round(barW * frac));
  scene.rect(barX, barY, fillW, 2, COL.CYAN);
  const kx = barX + Math.round(barW * frac);
  scene.drawBitmap(I_KNOB, kx - 3, barY - 2, COL.WHITE);

  /* 底部五个线性图标 */
  const ctrlY = Math.round(H * 224 / 256);
  const xs = [14, 42, 64, 85, 106].map((v) => Math.round(W * v / 128));
  drawShuffle(scaledTarget(scene, xs[0], ctrlY - 6 * iconScale, iconScale), 0, 0);
  drawSkip(scaledTarget(scene, xs[1], ctrlY, iconScale), 0, 0, 1);
  drawPlayPause(scaledTarget(scene, xs[2], ctrlY, iconScale), 0, 0, playing);
  drawSkip(scaledTarget(scene, xs[3], ctrlY, iconScale), 0, 0, -1);
  drawPlaylist(scaledTarget(scene, xs[4], ctrlY, iconScale), 0, 0);
}

function fitText(scene, str, fk, maxWidth) {
  const chars = [...str];
  while (chars.length > 1 && scene.textWidth(chars.join(''), fk) > maxWidth) chars.pop();
  return chars.join('');
}

/** Native tiny-panel layout (e.g. 64×128): no blurry downscale, truncate lines to fit. */
function drawPlayerTiny(scene, background, { pos, playing }) {
  const W = scene.width;
  const H = scene.height;
  const cx = W / 2;
  scene.copyFrom(background);
  /* 顶栏：只保留居中的序号 */
  scene.drawText(fitText(scene, '0041/0101', '10', W - 4), cx, Math.max(10, Math.round(H * 21 / 256)), COL.WHITE, '10', 'center');
  /* 歌词三行，每行按宽度截断 */
  const lyricBase = [67, 92, 117].map((v) => Math.round(H * v / 256));
  scene.drawText(fitText(scene, LYR[0], '12', W - 4), cx, lyricBase[0], COL.TXT2, '12', 'center');
  scene.drawText(fitText(scene, LYR[1], '12', W - 4), cx, lyricBase[1], COL.PINK, '12', 'center');
  scene.drawText(fitText(scene, LYR[2], '12', W - 4), cx, lyricBase[2], COL.TXT2, '12', 'center');
  /* 歌名（省略心形 / AB / 歌手，避免小屏重叠） */
  scene.drawText(fitText(scene, '若你碰到他', '12', W - 4), cx, Math.round(H * 150 / 256), COL.WHITE, '12', 'center');
  /* 时间只显示当前播放时间 */
  scene.drawText(fitText(scene, fmt(pos), '10', W - 4), cx, Math.round(H * 184 / 256), COL.TXT2, '10', 'center');
  /* 进度条 */
  const frac = Math.max(0, Math.min(1, pos / DUR));
  const barX = Math.round(W * 12 / 128);
  const barW = Math.max(8, W - barX * 2);
  const barY = Math.round(H * 192 / 256);
  scene.rect(barX, barY, barW, 2, COL.TRACK);
  const fillW = Math.max(1, Math.round(barW * frac));
  scene.rect(barX, barY, fillW, 2, COL.CYAN);
  const kx = barX + Math.round(barW * frac);
  scene.drawBitmap(I_KNOB, kx - 3, barY - 2, COL.WHITE);
  /* 底部五个线性图标，按 0.5 倍缩小并收紧间距 */
  const ctrlY = Math.round(H * 224 / 256);
  const s = 0.5;
  const xs = [14, 42, 64, 85, 106].map((v) => Math.round(W * v / 128));
  drawShuffle(scaledTarget(scene, xs[0], ctrlY - 6 * s, s), 0, 0);
  drawSkip(scaledTarget(scene, xs[1], ctrlY, s), 0, 0, 1);
  drawPlayPause(scaledTarget(scene, xs[2], ctrlY, s), 0, 0, playing);
  drawSkip(scaledTarget(scene, xs[3], ctrlY, s), 0, 0, -1);
  drawPlaylist(scaledTarget(scene, xs[4], ctrlY, s), 0, 0);
}

export function drawPlayer(scene, background, { pos, playing }) {
  const W = scene.width;
  const H = scene.height;
  if (W === GW && H === GH) {
    drawPlayerBase(scene, background, { pos, playing });
    return;
  }
  if (Math.abs(W * 2 - H) <= 1) {
    if (W >= GW && H >= GH) {
      /* larger 1:2 panel (e.g. 256×512): exact integer upscale keeps the original layout crisp */
      const base = getBasePlayerScene(scene.font);
      drawPlayerBase(base.scene, base.background, { pos, playing });
      resampleBaseInto(base.scene.data, scene);
      return;
    }
    /* smaller 1:2 panel (e.g. 64×128): draw natively at its own resolution */
    drawPlayerTiny(scene, background, { pos, playing });
    return;
  }
  drawPlayerResponsive(scene, background, { pos, playing });
}

function drawColorTestBase(scene) {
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

function drawColorTestResponsive(scene) {
  const W = scene.width;
  const H = scene.height;
  const titleScale = W >= 224 && H >= 200 ? 2 : 1;
  scene.rect(0, 0, W, H, [4, 6, 12]);
  const titleText = W < 96 ? 'RGB TEST' : 'RGB LED TEST';
  scene.drawText(fitText(scene, titleText, '10', W - 4), W / 2, Math.max(10 * titleScale, Math.round(H * 17 / 256)), COL.WHITE, '10', 'center', titleScale);
  const margin = Math.round(W * 8 / 128);
  const gap = Math.round(W * 8 / 128);
  const blockW = Math.floor((W - margin * 2 - gap) / 2);
  const top = Math.round(H * 24 / 256);
  const bottom = Math.round(H * 14 / 256);
  const rowGap = Math.max(1, Math.round(H * 6 / 256));
  const blockH = Math.floor((H - top - bottom - rowGap * 3) / 4);
  const blocks = [
    [[255, 0, 0], [0, 255, 0]],
    [[0, 0, 255], [255, 255, 255]],
    [[0, 255, 255], [255, 0, 255]],
    [[255, 255, 0], [128, 128, 128]],
  ];
  for (let r = 0; r < 4; r++) {
    const y = top + r * (blockH + rowGap);
    scene.rect(margin, y, blockW, blockH, blocks[r][0]);
    scene.rect(margin + blockW + gap, y, blockW, blockH, blocks[r][1]);
  }
}

export function drawColorTest(scene) {
  const W = scene.width;
  const H = scene.height;
  if (W === GW && H === GH) {
    drawColorTestBase(scene);
    return;
  }
  if (Math.abs(W * 2 - H) <= 1 && W >= GW && H >= GH) {
    const base = getBasePlayerScene(scene.font);
    drawColorTestBase(base.scene);
    resampleBaseInto(base.scene.data, scene);
    return;
  }
  drawColorTestResponsive(scene);
}

function drawDriveTestBase(scene) {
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

function drawDriveTestResponsive(scene) {
  const W = scene.width;
  const H = scene.height;
  const titleScale = W >= 224 && H >= 200 ? 2 : 1;
  scene.rect(0, 0, W, H, [4, 6, 11]);
  const titleText = W < 96 ? 'DRIVE' : 'LED DRIVE TEST';
  scene.drawText(fitText(scene, titleText, '10', W - 4), W / 2, Math.max(10 * titleScale, Math.round(H * 16 / 256)), COL.WHITE, '10', 'center', titleScale);
  /* 灰阶斜坡 */
  const rampY = Math.round(H * 23 / 256);
  const rampH = Math.max(4, Math.round(H * 32 / 256));
  for (let x = 0; x < W; x++) {
    const v = Math.round((x / (W - 1)) * 255);
    scene.rect(x, rampY, 1, rampH, [v, v, v]);
  }
  /* 高光细线 */
  const lineY = Math.round(H * 79 / 256);
  scene.rect(Math.round(W * 16 / 128), lineY, Math.round(W * 96 / 128), 1, COL.WHITE);
  scene.rect(Math.round(W * 63 / 128), Math.round(H * 68 / 256), Math.max(1, Math.round(W * 2 / 128)), Math.max(2, Math.round(H * 24 / 256)), COL.WHITE);
  scene.rect(Math.round(W * 24 / 128), Math.round(H * 69 / 256), 1, Math.max(2, Math.round(H * 15 / 256)), COL.WHITE);
  scene.rect(Math.round(W * 103 / 128), Math.round(H * 69 / 256), 1, Math.max(2, Math.round(H * 15 / 256)), COL.WHITE);
  /* 三通道斜坡 */
  const chans = [
    { y: 108, color: (v) => [v, 0, 0] },
    { y: 140, color: (v) => [0, v, 0] },
    { y: 172, color: (v) => [0, 0, v] },
  ];
  const chanH = Math.max(3, Math.round(H * 24 / 256));
  for (const ch of chans) {
    const y = Math.round(H * ch.y / 256);
    for (let x = 0; x < W; x++) {
      const v = Math.round((x / (W - 1)) * 255);
      scene.rect(x, y, 1, chanH, ch.color(v));
    }
  }
  /* 低占空比阶梯 */
  const vals = [8, 12, 18, 28, 48, 96, 176, 255];
  const margin = Math.round(W * 5 / 128);
  const gap = Math.max(1, Math.round(W * 2 / 128));
  const bw = Math.floor((W - margin * 2 - gap * (vals.length - 1)) / vals.length);
  const boxY = Math.round(H * 212 / 256);
  const boxH = Math.max(3, Math.round(H * 28 / 256));
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    scene.rect(margin + i * (bw + gap), boxY, bw, boxH, [v, v, v]);
  }
}

export function drawDriveTest(scene) {
  const W = scene.width;
  const H = scene.height;
  if (W === GW && H === GH) {
    drawDriveTestBase(scene);
    return;
  }
  if (Math.abs(W * 2 - H) <= 1 && W >= GW && H >= GH) {
    const base = getBasePlayerScene(scene.font);
    drawDriveTestBase(base.scene);
    resampleBaseInto(base.scene.data, scene);
    return;
  }
  drawDriveTestResponsive(scene);
}