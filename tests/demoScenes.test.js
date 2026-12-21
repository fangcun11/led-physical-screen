import { describe, it, expect } from 'vitest';
import { RESOLUTION_PRESETS } from '../src/constants.js';
import {
  buildPlayerBackground,
  drawPlayer,
  drawColorTest,
  drawDriveTest,
  DUR,
} from '../src/demo/scenes.js';
import { SceneBuffer } from '../src/driver/SceneBuffer.js';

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

describe('demo scenes with multiple resolutions', () => {
  it('builds a background covering every pixel for each preset', () => {
    for (const p of RESOLUTION_PRESETS) {
      const bg = buildPlayerBackground(p.width, p.height);
      expect(bg.length, p.key).toBe(p.width * p.height * 4);
      let opaque = 0;
      for (let i = 3; i < bg.length; i += 4) if (bg[i] === 255) opaque++;
      expect(opaque, p.key).toBe(p.width * p.height);
    }
  });

  it('draws all three scenes without throwing and fills each canvas', () => {
    for (const p of RESOLUTION_PRESETS) {
      const bg = buildPlayerBackground(p.width, p.height);
      const scene = new SceneBuffer(null, fakeFont, { width: p.width, height: p.height });
      expect(scene.width).toBe(p.width);
      expect(scene.height).toBe(p.height);

      drawPlayer(scene, bg, { pos: DUR * 0.25, playing: true });
      expect(scene.data[3], p.key + ' player alpha').toBe(255);

      drawColorTest(scene);
      expect(scene.data[3], p.key + ' color alpha').toBe(255);
      expect(scene.data.some((v) => v !== 0), p.key + ' color content').toBe(true);

      drawDriveTest(scene);
      expect(scene.data[3], p.key + ' drive alpha').toBe(255);
      expect(scene.data.some((v) => v !== 0), p.key + ' drive content').toBe(true);
    }
  });

  it('animates the default player scene when position or playing state changes', () => {
    const a = new SceneBuffer(null, fakeFont);
    const b = new SceneBuffer(null, fakeFont);
    const bg = buildPlayerBackground();
    drawPlayer(a, bg, { pos: 0, playing: true });
    drawPlayer(b, bg, { pos: 0, playing: false });
    let diff = 0;
    for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) diff++;
    expect(diff).toBeGreaterThan(0);
  });

  it('produces non-empty support for non-preset valid resolutions', () => {
    for (const [w, h] of [[192, 192], [96, 192], [128, 64]]) {
      const bg = buildPlayerBackground(w, h);
      const scene = new SceneBuffer(null, fakeFont, { width: w, height: h });
      drawPlayer(scene, bg, { pos: 1000, playing: true });
      expect(scene.data[3]).toBe(255);
      drawColorTest(scene);
      expect(scene.data[3]).toBe(255);
      drawDriveTest(scene);
      expect(scene.data[3]).toBe(255);
    }
  });
});