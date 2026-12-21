/**
 * 1-bit dot-matrix font baker.
 *
 * The subset WOFF2 fonts are embedded by the demo (src/demo/styles/fonts.css).
 * Glyph alpha is thresholded into crisp 1-bit pixels instead of relying on canvas
 * anti-aliasing, which differs between DirectWrite (Windows) and FreeType (Linux).
 */
export const FONT_SPECS = Object.freeze({
  '12': Object.freeze({ font: '12px Led12, monospace', asc: 9, desc: 3, h: 12 }),
  '10': Object.freeze({ font: '10px Led10, monospace', asc: 8, desc: 2, h: 10 }),
});

/**
 * Windows DirectWrite can rasterize pixel-font edges as 93/129 gray levels.
 * 88 lit those edges up into a blurry bold stroke; 160 keeps only solid (≈228+) ink
 * and matches Linux FreeType's 0/255 output. See tests/dotFont.test.js.
 */
export const GLYPH_ALPHA_THRESHOLD = 160;
export const BAKE_SIZE = 32;
export const BAKE_ORIGIN_X = 4;
export const BAKE_BASELINE = 20;

/** Pure helper: crop the 32×32 glyph bake into a 1-bit bitmap. */
export function glyphBitsFromImage(imageData, adv, asc, h, threshold = GLYPH_ALPHA_THRESHOLD, stride = BAKE_SIZE) {
  const bits = new Uint8Array(adv * h);
  const y0 = BAKE_BASELINE - asc;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < adv; xx++) {
      const a = imageData[((y0 + yy) * stride + (BAKE_ORIGIN_X + xx)) * 4 + 3];
      if (a > threshold) bits[yy * adv + xx] = 1;
    }
  }
  return bits;
}

export class DotFont {
  constructor() {
    this.cache = new Map();
    this.canvas = document.createElement('canvas');
    this.canvas.width = BAKE_SIZE;
    this.canvas.height = BAKE_SIZE;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!this.ctx) throw new Error('2D canvas context is required for dot-font baking');
  }

  /** Wait for the embedded @font-face subsets before baking glyphs. */
  async ready() {
    if (typeof document === 'undefined' || !document.fonts) return;
    try {
      await Promise.all([
        document.fonts.load('12px Led12', '我数着窗外的星星若你碰到他蔡健雅'),
        document.fonts.load('10px Led10', '蔡健雅0123456789:/ABRGBLEDTESTHDRIVEMLO'),
      ]);
    } catch (_) {
      /* Fall back to whatever face the browser resolved; bake still runs. */
    }
  }

  glyph(fk, ch) {
    const key = fk + '|' + ch;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const sp = FONT_SPECS[fk];
    if (!sp) throw new Error('Unknown dot-font size: ' + fk);
    const ctx = this.ctx;
    ctx.clearRect(0, 0, BAKE_SIZE, BAKE_SIZE);
    ctx.font = sp.font;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    const adv = Math.max(1, Math.round(ctx.measureText(ch).width));
    ctx.fillText(ch, BAKE_ORIGIN_X, BAKE_BASELINE);
    const data = ctx.getImageData(0, 0, BAKE_SIZE, BAKE_SIZE).data;
    const bits = glyphBitsFromImage(data, adv, sp.asc, sp.h);
    const glyph = { w: adv, h: sp.h, bits };
    this.cache.set(key, glyph);
    return glyph;
  }

  textWidth(str, fk) {
    let width = 0;
    for (const ch of str) width += this.glyph(fk, ch).w;
    return width;
  }
}