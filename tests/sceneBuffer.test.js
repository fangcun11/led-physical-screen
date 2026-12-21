import { describe, it, expect } from 'vitest';
import { SceneBuffer } from '../src/driver/SceneBuffer.js';
import { GW, GH } from '../src/constants.js';

const fakeFont = {
  textWidth(str, fk) {
    return [...str].length * (fk === '10' ? 2 : 3);
  },
  glyph(fk, ch) {
    const w = fk === '10' ? 2 : 3;
    const h = 2;
    const bits = new Uint8Array(w * h);
    bits[0] = 1;
    bits[bits.length - 1] = 1;
    return { w, h, bits };
  },
};

describe('SceneBuffer', () => {
  it('writes RGBA pixels with alpha 255 and clips to bounds', () => {
    const buf = new SceneBuffer();
    buf.pixel(0, 0, [10, 20, 30]);
    expect(Array.from(buf.data.slice(0, 4))).toEqual([10, 20, 30, 255]);
    buf.pixel(-1, 0, [1, 2, 3]);
    buf.pixel(GW, GH, [1, 2, 3]);
    expect(buf.data[0]).toBe(10);
  });

  it('draws rects and copies whole buffers', () => {
    const buf = new SceneBuffer();
    buf.rect(2, 3, 2, 2, [255, 0, 0]);
    expect(buf.data[(3 * GW + 2) * 4]).toBe(255);
    expect(buf.data[(4 * GW + 3) * 4]).toBe(255);
    expect(buf.data[(3 * GW + 4) * 4]).toBe(0);
    const copy = new Uint8Array(buf.data);
    buf.clear([1, 2, 3]);
    expect(buf.data[0]).toBe(1);
    expect(Array.from(copy.slice((3 * GW + 2) * 4, (3 * GW + 2) * 4 + 4))).toEqual([255, 0, 0, 255]);
    buf.copyFrom(copy);
    expect(buf.data[(3 * GW + 2) * 4]).toBe(255);
  });

  it('draws bitmaps and centered/right-aligned dot text', () => {
    const buf = new SceneBuffer(new Uint8Array(GW * GH * 4), fakeFont);
    buf.drawBitmap(['#.', '.#'], 5, 6, [255, 255, 255]);
    expect(buf.data[(6 * GW + 5) * 4]).toBe(255);
    expect(buf.data[(7 * GW + 6) * 4]).toBe(255);
    expect(buf.textWidth('AB', '12')).toBe(6);
    buf.drawText('AB', 10, 20, [255, 0, 0], '12', 'center');
    // total width 6 → starts at x=7, baseline 20 with asc 9 → top=11
    expect(buf.data[(11 * GW + 7) * 4]).toBe(255);
    expect(buf.data[(11 * GW + 10) * 4]).toBe(255);
    expect(buf.data[(12 * GW + 9) * 4]).toBe(255);
    expect(buf.drawText('AB', 20, 20, [0, 255, 0], '12', 'right')).toBe(6);
    // right aligned → starts at 14
    expect(buf.data[(11 * GW + 14) * 4]).toBe(0);
    expect(buf.data[(11 * GW + 14) * 4 + 1]).toBe(255);
  });

  it('supports custom logical dimensions and validates buffer length', () => {
    const buf = new SceneBuffer(null, null, { width: 64, height: 128 });
    expect(buf.width).toBe(64);
    expect(buf.height).toBe(128);
    expect(buf.data.length).toBe(64 * 128 * 4);
    buf.pixel(63, 127, [1, 2, 3]);
    expect(buf.data[(127 * 64 + 63) * 4]).toBe(1);
    buf.pixel(64, 127, [9, 9, 9]);
    buf.pixel(63, 128, [9, 9, 9]);
    expect(buf.data[(127 * 64 + 63) * 4]).toBe(1);
    expect(buf.data[(127 * 64 + 63) * 4 + 1]).toBe(2);
    expect(() => new SceneBuffer(new Uint8Array(10), null, { width: 64, height: 128 })).toThrow(RangeError);
    const wrapped = new Uint8Array(64 * 128 * 4);
    expect(new SceneBuffer(wrapped, null, { width: 64, height: 128 }).data).toBe(wrapped);
  });

  it('scales bitmaps and dot text by an integer factor', () => {
    const buf = new SceneBuffer(null, fakeFont, { width: 64, height: 64 });
    buf.drawBitmap(['#.', '.#'], 4, 5, [255, 0, 0], 2);
    expect(buf.data[(5 * 64 + 4) * 4]).toBe(255);
    expect(buf.data[(6 * 64 + 5) * 4]).toBe(255);
    expect(buf.data[(7 * 64 + 6) * 4]).toBe(255);
    expect(buf.data[(5 * 64 + 6) * 4]).toBe(0);
    expect(buf.data[(7 * 64 + 4) * 4]).toBe(0);

    expect(buf.drawText('AB', 10, 30, [0, 255, 0], '12', 'left', 2)).toBe(12);
    // total 12 wide, top = 30 - 9*2 = 12; first glyph scaled 3×2 → 6×4 px
    expect(buf.data[(12 * 64 + 10) * 4 + 1]).toBe(255);
    expect(buf.data[(15 * 64 + 15) * 4 + 1]).toBe(255);
    // second glyph starts at 10 + 6 = 16; its last lit bit sits at local (2,1)
    expect(buf.data[(14 * 64 + 20) * 4 + 1]).toBe(255);
    expect(buf.data[(15 * 64 + 16) * 4 + 1]).toBe(0);
  });
});