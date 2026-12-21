import { describe, it, expect } from 'vitest';
import {
  GW, GH, MODULE_SIZE, MAX_MODULES, MODS_X, MODS_Y, MODS,
  RESOLUTION_PRESETS, normalizeResolution, parseResolution,
} from '../src/constants.js';

describe('resolution constants', () => {
  it('keeps the default 128×256 geometry and exposes module size', () => {
    expect([GW, GH]).toEqual([128, 256]);
    expect(MODULE_SIZE).toBe(32);
    expect([MODS_X, MODS_Y, MODS]).toEqual([4, 8, 32]);
    expect(MAX_MODULES).toBe(128);
  });

  it('lists sorted presets with consistent module counts', () => {
    expect(RESOLUTION_PRESETS.map((p) => p.key)).toEqual([
      '64x128', '128x128', '128x256', '256x256', '256x512',
    ]);
    for (const p of RESOLUTION_PRESETS) {
      expect(p.modsX * p.modsY).toBe(p.mods);
      expect(p.width).toBe(p.modsX * MODULE_SIZE);
      expect(p.height).toBe(p.modsY * MODULE_SIZE);
      expect(Object.isFrozen(p)).toBe(true);
    }
  });
});

describe('normalizeResolution', () => {
  it('accepts valid multiples of 32 and defaults to 128×256', () => {
    expect(normalizeResolution()).toEqual({ width: 128, height: 256, modsX: 4, modsY: 8, mods: 32 });
    expect(normalizeResolution(32, 32)).toEqual({ width: 32, height: 32, modsX: 1, modsY: 1, mods: 1 });
    expect(normalizeResolution(256, 512)).toEqual({ width: 256, height: 512, modsX: 8, modsY: 16, mods: 128 });
  });

  it('rejects non-integers, small sizes, non-multiples and too many modules', () => {
    expect(() => normalizeResolution(128.5, 256)).toThrow(RangeError);
    expect(() => normalizeResolution(0, 128)).toThrow(RangeError);
    expect(() => normalizeResolution(128, 32)).not.toThrow();
    expect(() => normalizeResolution(100, 128)).toThrow(/multiple of 32/);
    expect(() => normalizeResolution(128, 100)).toThrow(/multiple of 32/);
    expect(() => normalizeResolution(256, 1024)).toThrow(/exceeds 128 modules/);
  });

  it('returns frozen resolution info', () => {
    const res = normalizeResolution(64, 128);
    expect(Object.isFrozen(res)).toBe(true);
    expect(res).toEqual({ width: 64, height: 128, modsX: 2, modsY: 4, mods: 8 });
  });
});

describe('parseResolution', () => {
  it('accepts x, X and × separators with optional spaces', () => {
    expect(parseResolution('256x256')).toEqual({ width: 256, height: 256, modsX: 8, modsY: 8, mods: 64 });
    expect(parseResolution(' 64 X 128 ')).toEqual({ width: 64, height: 128, modsX: 2, modsY: 4, mods: 8 });
    expect(parseResolution('128×256')).toEqual({ width: 128, height: 256, modsX: 4, modsY: 8, mods: 32 });
  });

  it('returns null for malformed or invalid resolutions', () => {
    expect(parseResolution('')).toBeNull();
    expect(parseResolution('128')).toBeNull();
    expect(parseResolution('128*256')).toBeNull();
    expect(parseResolution('100x200')).toBeNull();
    expect(parseResolution('256x1024')).toBeNull();
    expect(parseResolution(null)).toBeNull();
    expect(parseResolution(256)).toBeNull();
  });
});