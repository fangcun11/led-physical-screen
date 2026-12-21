import { describe, it, expect } from 'vitest';
import {
  GLYPH_ALPHA_THRESHOLD,
  FONT_SPECS,
  glyphBitsFromImage,
} from '../src/driver/dotFont.js';

function makeImage(alphaAt) {
  const size = 32;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = alphaAt ? alphaAt(x, y) : 0;
    }
  }
  return data;
}

describe('DotFont 1-bit baking threshold', () => {
  it('keeps the Windows DirectWrite regression threshold at 160', () => {
    expect(GLYPH_ALPHA_THRESHOLD).toBe(160);
  });

  it('drops gray anti-aliased edges (93 / 129 / 160) and keeps solid ink (228 / 255)', () => {
    const sp = FONT_SPECS['12']; // asc 9, h 12 → crop starts at y = 20 - 9 = 11, x = 4
    const alphas = [93, 129, 160, 228, 255];
    const image = makeImage((x, y) => {
      if (y < 11 || y >= 11 + sp.h) return 255; // outside vertical crop
      if (x >= 4 && x < 4 + alphas.length) return alphas[x - 4];
      return 255; // outside horizontal crop
    });
    const adv = alphas.length;
    const bits = glyphBitsFromImage(image, adv, sp.asc, sp.h);
    expect(Array.from(bits.slice(0, adv))).toEqual([0, 0, 0, 1, 1]);
    // Every cropped row has the same result; nothing from the margin leaks in.
    expect(bits[adv]).toBe(0);
    expect(bits[adv * 3 + 0]).toBe(0);
    expect(bits[adv * 11 + 4]).toBe(1);
    expect(bits.length).toBe(adv * sp.h);
  });

  it('maps the 10px font crop correctly', () => {
    const sp = FONT_SPECS['10']; // asc 8, h 10 → crop starts at y = 12
    const image = makeImage((x, y) => (x === 4 + 2 && y === 12 + 3 ? 255 : 0));
    const bits = glyphBitsFromImage(image, 4, sp.asc, sp.h);
    expect(bits[3 * 4 + 2]).toBe(1);
    expect(bits.reduce((a, b) => a + b, 0)).toBe(1);
  });
});