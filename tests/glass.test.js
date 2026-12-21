import { describe, it, expect } from 'vitest';
import {
  DEFAULT_HARDWARE,
  HARDWARE_SPEC,
  HARDWARE_QUERY_ALIASES,
  applyHardwarePatch,
  parseHardwareQuery,
} from '../src/hardware.js';
import { PRESENT_FRAG, GLASS_FRAG, CAM_FRAG } from '../src/shaders/index.js';

describe('cover glass hardware parameters', () => {
  it('defaults to a restrained but complete glass layer', () => {
    expect(DEFAULT_HARDWARE.glass).toBe(1);
    expect(DEFAULT_HARDWARE.glassThickness).toBe(1);
    expect(DEFAULT_HARDWARE.glassRough).toBe(1);
    expect(DEFAULT_HARDWARE.glassReflect).toBe(1);
    expect(DEFAULT_HARDWARE.glassDirt).toBe(0.4);
  });

  it('registers ranges and short URL aliases for every glass sub-parameter', () => {
    expect(HARDWARE_SPEC.glassThickness).toEqual([0, 3, 0]);
    expect(HARDWARE_SPEC.glassRough).toEqual([0, 2, 0]);
    expect(HARDWARE_SPEC.glassReflect).toEqual([0, 2, 0]);
    expect(HARDWARE_SPEC.glassDirt).toEqual([0, 2, 0]);
    expect(HARDWARE_QUERY_ALIASES).toMatchObject({
      glass: 'glass',
      gthick: 'glassThickness',
      grough: 'glassRough',
      greflect: 'glassReflect',
      gdirt: 'glassDirt',
    });
  });

  it('clamps glass sub-parameters through setHardware patches and URL queries', () => {
    const hw = { ...DEFAULT_HARDWARE };
    applyHardwarePatch(hw, { glassThickness: 9, glassRough: -2, glassReflect: 5, glassDirt: 3 });
    expect(hw.glassThickness).toBe(3);
    expect(hw.glassRough).toBe(0);
    expect(hw.glassReflect).toBe(2);
    expect(hw.glassDirt).toBe(2);

    const parsed = parseHardwareQuery('?gthick=4&grough=9&greflect=-1&gdirt=1.25');
    expect(parsed.patch).toEqual({
      glassThickness: 4,
      glassRough: 9,
      glassReflect: -1,
      glassDirt: 1.25,
    });
    applyHardwarePatch(hw, parsed.patch);
    expect(hw.glassThickness).toBe(3);
    expect(hw.glassRough).toBe(2);
    expect(hw.glassReflect).toBe(0);
    expect(hw.glassDirt).toBe(1.25);
  });
});

describe('glass pass shader contract', () => {
  it('PRESENT writes linear HDR panel radiance only, leaving exposure/tone mapping to GLASS', () => {
    expect(PRESENT_FRAG).toContain('outColor = vec4(linSrgb / uHdrScale, 1.0);');
    expect(PRESENT_FRAG).not.toContain('uExposure');
    expect(PRESENT_FRAG).not.toContain('uGlass');
    expect(PRESENT_FRAG).not.toContain('toneMap');
    expect(PRESENT_FRAG).not.toContain('1.0 / 2.2');
  });

  it('GLASS contains every physical glass stage and a glass=0 passthrough branch', () => {
    for (const term of [
      'if (glassK <= 0.0005)',
      'fresnel = 0.04 + 0.96 * pow(1.0 - cosT, 5.0)',
      'envRadiance(envP, rough)',
      'transTint = exp(-absorb * opticalPath',
      'ghostVec = vec2(0.90, 0.48) * cellUv * thick',
      'texture(uB3',
      'texture(uB4',
      'dustMask(p, pxScale)',
      'scratchLayer(p, 21.0, pxScale',
      'smudgeMask(p)',
      'edgeLine',
      'toneMap(max(total, 0.0) * uExposure)',
    ]) {
      expect(GLASS_FRAG, term).toContain(term);
    }
  });

  it('applies cover-glass parallax analytically in PRESENT to avoid high-resolution moire stripes', () => {
    expect(PRESENT_FRAG).toContain('uniform float uParallax;');
    expect(PRESENT_FRAG).toContain('vec2 gp0 = gpBase - screenTilt * uParallax;');
    expect(PRESENT_FRAG).not.toContain('uGlassThickness');
    expect(GLASS_FRAG).toContain('vec2 uvG = uv;');
    expect(GLASS_FRAG).toContain('vec2 parDisp = parUv * disp;');
    expect(GLASS_FRAG).not.toContain('uv + parUv * (1.0 + disp)');
  });

  it('CAM no longer hard-codes the old diagonal glass sheen', () => {
    expect(CAM_FRAG).not.toContain('vec3(0.016, 0.022, 0.038)');
    expect(CAM_FRAG).not.toContain('float sheen');
    expect(CAM_FRAG).toContain('传感器颗粒');
  });
});