import { describe, it, expect } from 'vitest';
import {
  VERT, EMIT_FRAG, PRE_FRAG, DOWN_FRAG, BLUR_FRAG, PRESENT_FRAG, GLASS_FRAG, CAM_FRAG,
  GLASS3D_VERT, PANEL3D_VERT, GLASS3D_FRAG, PANEL3D_FRAG, BLIT_FRAG,
} from '../src/shaders/index.js';

describe('shader sources', () => {
  it('all fragment shaders are GLSL ES 3.00', () => {
    for (const [name, src] of Object.entries({
      VERT, EMIT_FRAG, PRE_FRAG, DOWN_FRAG, BLUR_FRAG, PRESENT_FRAG, GLASS_FRAG, CAM_FRAG,
      GLASS3D_VERT, PANEL3D_VERT, GLASS3D_FRAG, PANEL3D_FRAG, BLIT_FRAG,
    })) {
      expect(src.startsWith('#version 300 es'), name).toBe(true);
    }
  });

  it('does not wrap bcmGain in a ternary (Intel/ANGLE D3D11 link failure regression)', () => {
    expect(EMIT_FRAG).toContain('bcmGain(gc.r, levels, tt)');
    expect(EMIT_FRAG).toContain('bcmGain(gc.g, levels, tt)');
    expect(EMIT_FRAG).toContain('bcmGain(gc.b, levels, tt)');
    expect(EMIT_FRAG).not.toMatch(/\?\s*bcmGain\s*\(/);
  });

  it('retains the key physical passes and resolution uniforms', () => {
    expect(EMIT_FRAG).toContain('uniform vec2 uGrid');
    expect(EMIT_FRAG).toContain('uniform int uModCols');
    expect(EMIT_FRAG).toContain('uniform sampler2D uModState');
    expect(EMIT_FRAG).not.toContain('uModState[32]');
    expect(EMIT_FRAG).toContain('uniform float uPwmLevels');
    expect(PRESENT_FRAG).toContain('uniform vec2 uGrid');
    expect(PRESENT_FRAG).not.toContain('const float GW');
    expect(PRESENT_FRAG).not.toContain('const float GH');
    expect(PRESENT_FRAG).toContain('uniform float uHdrScale');
    expect(PRESENT_FRAG).not.toContain('uniform float uGlass');
    expect(PRESENT_FRAG).not.toContain('toneMap(');
    expect(GLASS_FRAG).toContain('uniform sampler2D uPanel');
    expect(GLASS_FRAG).toContain('uniform float uGlassThickness');
    expect(GLASS_FRAG).toContain('uniform float uGlassRough');
    expect(GLASS_FRAG).toContain('uniform float uGlassReflect');
    expect(GLASS_FRAG).toContain('uniform float uGlassDirt');
    expect(CAM_FRAG).toContain('uniform vec3 uAWB');
  });
});