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

  it('adds natural daylight controls that stay off by default', () => {
    expect(DEFAULT_HARDWARE.daylight).toBe(0);
    expect(DEFAULT_HARDWARE.daylightTemp).toBe(5600);
    expect(DEFAULT_HARDWARE.daylightAngle).toBe(135);
    expect(HARDWARE_SPEC.daylight).toEqual([0, 2, 0]);
    expect(HARDWARE_SPEC.daylightTemp).toEqual([2500, 9000, 0]);
    expect(HARDWARE_SPEC.daylightAngle).toEqual([0, 360, 0]);
    expect(HARDWARE_QUERY_ALIASES).toMatchObject({
      daylight: 'daylight',
      daytemp: 'daylightTemp',
      dayangle: 'daylightAngle',
    });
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

  it('clamps natural daylight intensity, color temperature and direction through patches and URL aliases', () => {
    const hw = { ...DEFAULT_HARDWARE };
    applyHardwarePatch(hw, { daylight: 9, daylightTemp: 1000, daylightAngle: -40 });
    expect(hw.daylight).toBe(2);
    expect(hw.daylightTemp).toBe(2500);
    expect(hw.daylightAngle).toBe(0);
    applyHardwarePatch(hw, { daylight: -1, daylightTemp: 12000, daylightAngle: 999 });
    expect(hw.daylight).toBe(0);
    expect(hw.daylightTemp).toBe(9000);
    expect(hw.daylightAngle).toBe(360);

    const parsed = parseHardwareQuery('?daylight=1.4&daytemp=4200&dayangle=270');
    expect(parsed.patch).toEqual({ daylight: 1.4, daylightTemp: 4200, daylightAngle: 270 });
    applyHardwarePatch(hw, parsed.patch);
    expect(hw.daylight).toBe(1.4);
    expect(hw.daylightTemp).toBe(4200);
    expect(hw.daylightAngle).toBe(270);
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
      'ghostVec = vec2(0.90, 0.48) * cellP * thick',
      'texture(uB3',
      'texture(uB4',
      'dustMask(p, pxScale)',
      'scratchLayer(p, 21.0, pxScale',
      'smudgeMask(p)',
      'edgeLine',
      'agMicro(p)',
      'bendR + parP * (1.0 + disp * 1.8)',
      'toneMap(max(total, vec3(0.0)) * uExposure)',
    ]) {
      expect(GLASS_FRAG, term).toContain(term);
    }
  });

  it('GLASS models natural daylight reflection, contrast washout and dirt/edge lighting', () => {
    for (const term of [
      'uniform float uDaylight;',
      'uniform float uDaylightTemp;',
      'uniform float uDaylightAngle;',
      'vec3 daylightTint(float kelvin)',
      'vec3 daylightEnv(vec2 p, float rough, vec3 tint, vec2 dir, float aspect)',
      'float sdRoundBox(vec2 p, vec2 b, float r)',
      'daylightEnv(envP, rough, dayTint, dayDir, aspect) * dayK',
      'daylightEnv(eb1, rough + 0.35, dayTint, dayDir, aspect) * dayK',
      'vec2 hs = vec2(0.102, 0.180);',
      '1.0 - smoothstep(barW * 0.50, barW, abs(q.x + 0.003))',
      'col += tint * inWin * pane * 4.2 * (1.0 - 0.90 * frame);',
      'col += tint * inWin * sun * 4.6',
      'dirtScatter += dayTint * dayK',
      'vec3 veilLin = dayTint * dayK',
      'edgeGlow += dayTint * edgeSpec * dayK',
      'reflCol + dirtScatter + edgeGlow + veilLin + rimGlow',
      'float dayK = dayAmt * glassK;',
    ]) {
      expect(GLASS_FRAG, term).toContain(term);
    }
    expect(GLASS_FRAG).toContain('vec2 dayDir = vec2(cos(dayRad), sin(dayRad));');
    expect(GLASS_FRAG).toContain('vec3(1.00, 0.50, 0.20)');
    expect(GLASS_FRAG).toContain('vec3(0.56, 0.75, 1.00)');
    expect(GLASS_FRAG).toContain('smoothstep(4500.0, 5600.0, kelvin)');
  });

  it('applies cover-glass parallax analytically in PRESENT and only residual dispersion + edge bend in GLASS', () => {
    expect(PRESENT_FRAG).toContain('uniform float uParallax;');
    expect(PRESENT_FRAG).toContain('vec2 gp0 = gpBase - screenTilt * uParallax;');
    expect(PRESENT_FRAG).not.toContain('uGlassThickness');
    expect(GLASS_FRAG).toContain('vec2 parP = -tilt * cellP * (0.45 * thickGlass);');
    expect(GLASS_FRAG).toContain('texture(uPanel, pToUv(p + bendP + parP, aspect)).g');
    expect(GLASS_FRAG).toContain('bendB + parP * (1.0 - disp * 1.8)');
    expect(GLASS_FRAG).not.toContain('uv + parUv * (1.0 + disp)');
  });

  it('CAM no longer hard-codes the old diagonal glass sheen', () => {
    expect(CAM_FRAG).not.toContain('vec3(0.016, 0.022, 0.038)');
    expect(CAM_FRAG).not.toContain('float sheen');
    expect(CAM_FRAG).toContain('传感器颗粒');
  });
});