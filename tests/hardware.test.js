import { describe, it, expect } from 'vitest';
import {
  DEFAULT_HARDWARE,
  HARDWARE_SPEC,
  clampHardwareValue,
  applyHardwarePatch,
  hardwareSpecForResolution,
  parseHardwareQuery,
} from '../src/hardware.js';

describe('hardware defaults', () => {
  it('keeps every defect count at zero by default', () => {
    for (const key of [
      'deadPixels', 'weakPixels', 'stuckPixels', 'blinkPixels',
      'deadClusters', 'deadRows', 'deadCols', 'moduleFail',
    ]) {
      expect(DEFAULT_HARDWARE[key]).toBe(0);
    }
    expect(DEFAULT_HARDWARE.pwmBits).toBe(11);
    expect(DEFAULT_HARDWARE.scanHz).toBe(24);
    expect(DEFAULT_HARDWARE.camera).toBe(0);
  });

  it('exposes a spec range for every hardware key', () => {
    for (const key of Object.keys(DEFAULT_HARDWARE)) {
      expect(HARDWARE_SPEC[key], key).toHaveLength(3);
    }
    expect(Object.isFrozen(DEFAULT_HARDWARE)).toBe(true);
  });
});

describe('clampHardwareValue', () => {
  it('clamps and quantizes like the original prototype', () => {
    expect(clampHardwareValue(-5, HARDWARE_SPEC.deadPixels)).toBe(0);
    expect(clampHardwareValue(999, HARDWARE_SPEC.deadPixels)).toBe(384);
    expect(clampHardwareValue(12.6, HARDWARE_SPEC.deadPixels)).toBe(13);
    expect(clampHardwareValue(0.123, HARDWARE_SPEC.brightness)).toBe(0.12);
    expect(clampHardwareValue('not-a-number', HARDWARE_SPEC.thermal)).toBe(0);
    expect(clampHardwareValue(5, HARDWARE_SPEC.pwmBits)).toBe(6);
  });
});

describe('applyHardwarePatch', () => {
  it('ignores unknown keys and reports camera toggles', () => {
    const hw = { ...DEFAULT_HARDWARE };
    const flags = applyHardwarePatch(hw, { camera: true, unknownKey: 123 });
    expect(hw.camera).toBe(1);
    expect(hw.unknownKey).toBeUndefined();
    expect(flags.camToggled).toBe(true);
  });

  it('accepts string booleans for camera and detects scan changes', () => {
    const hw = { ...DEFAULT_HARDWARE };
    applyHardwarePatch(hw, { camera: 'true' });
    expect(hw.camera).toBe(1);
    const flags = applyHardwarePatch(hw, { scanHz: 0, responseMs: 60 });
    expect(hw.scanHz).toBe(0);
    expect(flags.scanTouched).toBe(true);
    expect(flags.responseTouched).toBe(true);
    expect(flags.camToggled).toBe(false);
  });

  it('clamps out-of-range patch values', () => {
    const hw = { ...DEFAULT_HARDWARE };
    applyHardwarePatch(hw, { pwmBits: 99, brightness: -1, deadPixels: -3, mura: 9.999 });
    expect(hw.pwmBits).toBe(14);
    expect(hw.brightness).toBe(0.1);
    expect(hw.deadPixels).toBe(0);
    expect(hw.mura).toBe(2);
  });
});

describe('parseHardwareQuery', () => {
  it('maps all legacy aliases and clamps exposure', () => {
    const res = parseHardwareQuery(
      '?ir=0.5&ripple=1.4&pwmmode=1&delay=0.3&resp=45&assembly=0.8&mura=1.2&glass=0.7&gthick=1.5&grough=0.8&greflect=1.3&gdirt=0.6&isp=0.9&hotage=1&dead=8&view=4&exposure=2',
    );
    expect(res.view).toBe(1);
    expect(res.exposure).toBe(1.2);
    expect(res.patch).toMatchObject({
      irDrop: 0.5,
      ripple: 1.4,
      pwmMode: 1,
      driverDelay: 0.3,
      responseMs: 45,
      assembly: 0.8,
      mura: 1.2,
      glass: 0.7,
      glassThickness: 1.5,
      glassRough: 0.8,
      glassReflect: 1.3,
      glassDirt: 0.6,
      isp: 0.9,
      hotAge: 1,
      deadPixels: 8,
    });
  });

  it('handles negative view values, invalid numbers and empty queries', () => {
    expect(parseHardwareQuery('?view=-1&exposure=0.01').view).toBe(2);
    expect(parseHardwareQuery('?exposure=0.01').exposure).toBe(0.05);
    expect(parseHardwareQuery('?dead=oops&view=nope').patch).toEqual({});
    expect(parseHardwareQuery('')).toEqual({ patch: {}, view: null, exposure: null, resolution: null });
  });

  it('parses ?res= into a validated resolution and ignores invalid values', () => {
    expect(parseHardwareQuery('?res=256x256').resolution).toMatchObject({ width: 256, height: 256, modsX: 8, modsY: 8, mods: 64 });
    expect(parseHardwareQuery('?res=64×128').resolution).toMatchObject({ width: 64, height: 128, mods: 8 });
    expect(parseHardwareQuery('?res=100x100').resolution).toBeNull();
    expect(parseHardwareQuery('?res=128x4096').resolution).toBeNull();
    expect(parseHardwareQuery('').resolution).toBeNull();
  });
});

describe('hardwareSpecForResolution', () => {
  it('returns the default spec for 128×256', () => {
    expect(hardwareSpecForResolution(128, 256)).toBe(HARDWARE_SPEC);
  });

  it('scales defect limits with area, modules, rows and columns', () => {
    const small = hardwareSpecForResolution(64, 128);
    expect(small.deadPixels[1]).toBe(96);
    expect(small.deadClusters[1]).toBe(3);
    expect(small.deadRows[1]).toBe(2);
    expect(small.deadCols[1]).toBe(2);
    expect(small.moduleFail[1]).toBe(1);
    const large = hardwareSpecForResolution(256, 512);
    expect(large.deadPixels[1]).toBe(1536);
    expect(large.deadClusters[1]).toBe(48);
    expect(large.deadRows[1]).toBe(8);
    expect(large.deadCols[1]).toBe(8);
    expect(large.moduleFail[1]).toBe(16);
  });

  it('can clamp existing hardware values against a scaled spec', () => {
    const hw = { ...DEFAULT_HARDWARE, deadPixels: 384, tolerance: 1.5 };
    applyHardwarePatch(hw, hw, hardwareSpecForResolution(64, 128));
    expect(hw.deadPixels).toBe(96);
    expect(hw.tolerance).toBe(1.5);
  });
});