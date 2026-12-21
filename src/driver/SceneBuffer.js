import { GW, GH } from '../constants.js';
import { FONT_SPECS } from './dotFont.js';

/**
 * 128×256 RGBA driver buffer written by scene code and uploaded as the LED input.
 * One buffer cell maps to one physical LED package in the shader pipeline.
 */
export class SceneBuffer {
  constructor(data = new Uint8Array(GW * GH * 4), font = null) {
    this.data = data;
    this.font = font;
  }

  pixel(x, y, color) {
    if (x < 0 || y < 0 || x >= GW || y >= GH) return;
    const i = (y * GW + x) * 4;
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
    this.rect(0, 0, GW, GH, color);
  }

  copyFrom(source) {
    this.data.set(source);
  }

  drawBitmap(rows, x0, y0, color) {
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        if (rows[y][x] === '#') this.pixel(x0 + x, y0 + y, color);
      }
    }
  }

  textWidth(str, fk = '12') {
    if (!this.font) throw new Error('SceneBuffer.drawText requires a DotFont instance');
    return this.font.textWidth(str, fk);
  }

  drawText(str, x, baseline, color, fk = '12', align = 'left') {
    if (!this.font) throw new Error('SceneBuffer.drawText requires a DotFont instance');
    const sp = FONT_SPECS[fk];
    if (!sp) throw new Error('Unknown dot-font size: ' + fk);
    const total = this.font.textWidth(str, fk);
    let cx = align === 'center' ? Math.round(x - total / 2) : (align === 'right' ? x - total : x);
    const top = baseline - sp.asc;
    for (const ch of str) {
      const glyph = this.font.glyph(fk, ch);
      for (let yy = 0; yy < glyph.h; yy++) {
        for (let xx = 0; xx < glyph.w; xx++) {
          if (glyph.bits[yy * glyph.w + xx]) this.pixel(cx + xx, top + yy, color);
        }
      }
      cx += glyph.w;
    }
    return total;
  }
}