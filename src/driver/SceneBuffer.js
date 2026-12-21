import { GW, GH } from '../constants.js';
import { FONT_SPECS } from './dotFont.js';

/**
 * RGBA driver buffer written by scene code and uploaded as the LED input.
 * One buffer cell maps to one physical LED package in the shader pipeline.
 *
 * Defaults to the 128×256 panel; pass `{ width, height }` as the third
 * argument when wrapping a buffer for another logical resolution.
 */
export class SceneBuffer {
  constructor(data = null, font = null, options = {}) {
    const width = Math.max(1, Math.floor(Number(options.width ?? GW)));
    const height = Math.max(1, Math.floor(Number(options.height ?? GH)));
    const expected = width * height * 4;
    if (data === null || data === undefined) {
      data = new Uint8Array(expected);
    } else if (!data || typeof data.length !== 'number' || data.length !== expected) {
      throw new RangeError(`SceneBuffer expects ${expected} RGBA bytes (${width}×${height}×4)`);
    }
    this.data = data;
    this.font = font;
    this.width = width;
    this.height = height;
  }

  pixel(x, y, color) {
    x = x | 0;
    y = y | 0;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    this.data[i] = color[0];
    this.data[i + 1] = color[1];
    this.data[i + 2] = color[2];
    this.data[i + 3] = 255;
  }

  rect(x, y, w, h, color) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) this.pixel(xx, yy, color);
    }
  }

  clear(color = [0, 0, 0]) {
    this.rect(0, 0, this.width, this.height, color);
  }

  copyFrom(source) {
    this.data.set(source);
  }

  drawBitmap(rows, x0, y0, color, scale = 1) {
    const s = Math.max(1, Math.floor(Number(scale) || 1));
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        if (rows[y][x] !== '#') continue;
        if (s === 1) {
          this.pixel(x0 + x, y0 + y, color);
        } else {
          this.rect(x0 + x * s, y0 + y * s, s, s, color);
        }
      }
    }
  }

  textWidth(str, fk = '12') {
    if (!this.font) throw new Error('SceneBuffer.drawText requires a DotFont instance');
    return this.font.textWidth(str, fk);
  }

  drawText(str, x, baseline, color, fk = '12', align = 'left', scale = 1) {
    if (!this.font) throw new Error('SceneBuffer.drawText requires a DotFont instance');
    const sp = FONT_SPECS[fk];
    if (!sp) throw new Error('Unknown dot-font size: ' + fk);
    const s = Math.max(1, Math.floor(Number(scale) || 1));
    const rawWidth = this.font.textWidth(str, fk);
    const total = rawWidth * s;
    let cx = align === 'center' ? Math.round(x - total / 2) : (align === 'right' ? x - total : x);
    const top = baseline - sp.asc * s;
    for (const ch of str) {
      const glyph = this.font.glyph(fk, ch);
      for (let yy = 0; yy < glyph.h; yy++) {
        for (let xx = 0; xx < glyph.w; xx++) {
          if (!glyph.bits[yy * glyph.w + xx]) continue;
          if (s === 1) {
            this.pixel(cx + xx, top + yy, color);
          } else {
            this.rect(cx + xx * s, top + yy * s, s, s, color);
          }
        }
      }
      cx += glyph.w * s;
    }
    return total;
  }
}