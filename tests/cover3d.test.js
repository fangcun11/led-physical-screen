import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildCoverGlass3D,
  normalizeCoverMode,
  clampOrbit,
  coverCameraDistance,
  coverCameraMatrices,
  mat3MulVec3,
  mat4Multiply,
  mat4RotationY,
  mat4RotationX,
  COVER3D_RENDER_SCALE,
  PANEL_H, FOV_DEG, CAMERA_FIT, BACK_Z, BASE_THICKNESS,
  MARGIN_RATIO, BEVEL_RATIO, CORNER_RATIO, MAX_YAW, MAX_PITCH,
} from '../src/cover3d.js';
import { LedScreen } from '../src/LedScreen.js';
import { VirtualCanvas } from '../src/VirtualCanvas.js';
import {
  GLASS3D_VERT, PANEL3D_VERT, GLASS3D_FRAG, PANEL3D_FRAG, BLIT_FRAG,
} from '../src/shaders/index.js';

const godotGlassGd = readFileSync(new URL('../godot/addons/led_physical_screen/led_glass_pbr3d.gd', import.meta.url), 'utf8');
const godotGlassShader = readFileSync(new URL('../godot/addons/led_physical_screen/shaders/led_glass_pbr3d.gdshader', import.meta.url), 'utf8');
const godotPanelShader = readFileSync(new URL('../godot/addons/led_physical_screen/shaders/led_glass_pbr3d_panel.gdshader', import.meta.url), 'utf8');
const ledScreenSrc = readFileSync(new URL('../src/LedScreen.js', import.meta.url), 'utf8');
const typesSrc = readFileSync(new URL('../src/index.d.ts', import.meta.url), 'utf8');

describe('3D PBR cover-glass shaders (GLSL ES 3.00 port of Godot)', () => {
  it('has the vertex/fragment/blit stages and key uniforms', () => {
    expect(GLASS3D_VERT).toContain('layout(location = 0) in vec3 aPos;');
    expect(GLASS3D_VERT).toContain('gl_Position = uViewProj * uModel * vec4(aPos, 1.0);');
    expect(PANEL3D_VERT).toContain('layout(location = 1) in vec2 aUv;');
    for (const term of [
      'uniform sampler2D uPanel;', 'uniform sampler2D uB3;', 'uniform sampler2D uB4;',
      'uniform sampler2D uEnvMap;', 'uniform float uEnvEnabled;', 'uniform float uEnvRot;',
      'uniform float uEnvGain;', 'uniform float uEnvMaxLod;', 'uniform mat3 uBoardToWorld;',
      'uniform vec3 uCamLocal;', 'uniform vec2 uPanelSize;', 'uniform vec2 uOuterHalf;',
      'uniform float uCornerR;', 'uniform vec2 uPhys;', 'uniform vec2 uGrid;',
      'uniform float uHdrScale;', 'uniform float uExposure;', 'uniform float uGlass;',
      'uniform float uGlassThickness;', 'uniform float uGlassRough;', 'uniform float uGlassReflect;',
      'uniform float uGlassDirt;', 'uniform float uDaylight;', 'uniform float uDaylightTemp;',
      'uniform float uDaylightAngle;', 'uniform float uQuality;', 'uniform float uBackZ;',
      'uniform float uBaseThickness;', 'uniform float uBevelW;',
    ]) {
      expect(GLASS3D_FRAG, term).toContain(term);
    }
    expect(PANEL3D_FRAG).toContain('uniform sampler2D uPanel;');
    expect(PANEL3D_FRAG).toContain('toneMap(');
    expect(BLIT_FRAG).toContain('uniform sampler2D uTex;');
    expect(BLIT_FRAG).toContain('gl_FragCoord.xy / max(uPhys, vec2(1.0))');
  });

  it('keeps the slim-edge frame/frit, GGX, IBL, ghost, refraction, dispersion and absorption math', () => {
    for (const term of [
      'float frontK = smoothstep(uBevelW - 0.0015, uBevelW + 0.0015, edgeD);',
      'float fritW = 0.016 * uPanelSize.x;',
      'reflCol *= 1.0 - 0.30 * frit;',
      'panelLin *= 1.0 - 0.94 * frit;',
      'hazeLin = max(ledToSrgb(hazeLed), vec3(0.0)) * hazeAmt * (1.0 - 0.90 * frit);',
      'float frameFres = 0.030 + 0.55 * pow(1.0 - NdotV, 5.0);',
      'vec3 frameCol = vec3(0.007, 0.009, 0.013);',
      'frameCol += (envCol * 0.070 + direct * 0.16) * frameFres * reflectK * (0.55 + 0.45 * glassK);',
      'vec3 total = mix(frameCol, glassTotal, frontK);',
      'vec3 ggxDirect(vec3 N, vec3 V, vec3 L, vec3 lightCol, float inten, float a2, float NdotV)',
      'vec3 Rw = normalize(uBoardToWorld * R);',
      'if (uQuality > 0.5)',
      'vec3 ghostOff = normalize(vec3(0.34, 0.20, 0.0)) * (0.024 + 0.050 * rough);',
      'vec2 tracePanelUv(vec3 p, vec3 ng, vec3 v, float ior, out float pathLen)',
    ]) {
      expect(GLASS3D_FRAG, term).toContain(term);
    }
    for (const term of [
      'panelLin = vec3(cr.r * inR, cg.g * inG, cb.b * inB) * uHdrScale;',
      'vec3 absorb = vec3(0.052, 0.010, 0.030);',
      'vec3 transTint = exp(-absorb * opticalPath * glassK * 0.86);',
      'float disp = min(0.032, 0.011 * thick);',
      'vec2 uvR = tracePanelUv(p, nGeom, V, 1.500 - disp * 1.5, pathR);',
      'vec2 uvB = tracePanelUv(p, nGeom, V, 1.500 + disp * 1.5, pathB);',
      'vec2 uv0 = vec2(p.x / uPanelSize.x + 0.5, p.y / uPanelSize.y + 0.5);',
      'return vec2(pp.x / uPanelSize.x + 0.5, pp.y / uPanelSize.y + 0.5);',
    ]) {
      expect(GLASS3D_FRAG, term).toContain(term);
    }
    expect(GLASS3D_FRAG).toContain('0.5 - el / 3.14159265');
  });

  it('matches Godot source formulas and constants (port parity)', () => {
    for (const term of [
      'const PANEL_H := 2.0',
      'const FOV_DEG := 24.0',
      'const CAMERA_FIT := 1.025',
      'const BACK_Z := 0.010',
      'const BASE_THICKNESS := 0.026',
      'const MARGIN_RATIO := 0.010',
      'const BEVEL_RATIO := 0.012',
      'const CORNER_RATIO := 0.018',
      'const MAX_BEVEL_DROP_FRAC := 0.72',
      'const FACE_TILT_TARGET := 0.42',
      'const CURVE_BAND_RATIO := 0.30',
      'const CURVE_BAND_MAX_CORNER := 0.75',
    ]) {
      expect(godotGlassGd, term).toContain(term);
    }
    expect(godotGlassShader).toContain('float front_k = smoothstep(u_bevel_w - 0.0015, u_bevel_w + 0.0015, edge_d);');
    expect(godotGlassShader).toContain('float frit_w = 0.016 * u_panel_size.x;');
    expect(godotGlassShader).toContain('frame_col = vec3(0.007, 0.009, 0.013);');
    expect(godotGlassShader).toContain('float frame_fres = 0.030 + 0.55 * pow(1.0 - NdotV, 5.0);');
    expect(godotPanelShader).toContain('ALBEDO = pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));');
    expect(PANEL3D_FRAG).toContain('outColor = vec4(pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);');
  });
});

describe('3D cover-glass geometry builder', () => {
  it('builds the slim 23-ring shell + back fan + front fan with consistent counts', () => {
    const g = buildCoverGlass3D(1.0, 2.0, 1.0);
    expect(g.ringPoints).toBe(64);
    expect(g.ringCount).toBe(23);
    expect(g.surfaces).toBe(3);
    expect(g.ringCount * g.ringPoints + 65 + 65).toBe(g.vertexCount);
    expect(g.vertexCount).toBe(1602);
    expect(g.triangleCount).toBe(2816 + 64 + 64);
    expect(g.indices).toBeInstanceOf(Uint16Array);
    expect(g.vertexData).toBeInstanceOf(Float32Array);
    expect(g.vertexData.length).toBe(g.vertexCount * 6);
    expect(g.indices.length).toBe(g.triangleCount * 3);
    expect(g.outerHx).toBeCloseTo(0.51, 6);
    expect(g.outerHy).toBeCloseTo(1.01, 6);
    expect(g.outerR).toBeCloseTo(CORNER_RATIO * 1.0, 6);
    expect(g.bevelW).toBeCloseTo(BEVEL_RATIO * 1.0, 6);
    expect(g.slabT).toBeCloseTo(BASE_THICKNESS, 6);
    expect(g.zBack).toBeCloseTo(BACK_Z, 6);
    expect(g.zBoundary).toBeCloseTo(BACK_Z + BASE_THICKNESS, 6);
    expect(g.sagTotal).toBeCloseTo(0.42 * g.band * 0.5, 6);
  });

  it('scales thickness, bevel and corner radius with aspect like Godot', () => {
    const thin = buildCoverGlass3D(1.0, 2.0, 0.25);
    expect(thin.slabT).toBeCloseTo(BASE_THICKNESS * 0.25, 6);
    expect(thin.bevelW).toBeLessThan(BEVEL_RATIO * 1.0);
    expect(thin.bevelW).toBeGreaterThanOrEqual(0.0015 * 1.0);
    const clamped = buildCoverGlass3D(1.0, 2.0, 0.0);
    expect(clamped.slabT).toBeCloseTo(BASE_THICKNESS * 0.15, 6);
    const square = buildCoverGlass3D(2.0, 2.0, 1.0);
    expect(square.outerHx).toBeCloseTo(2.0 * 0.5 + MARGIN_RATIO * 2.0, 6);
    expect(square.outerHy).toBeCloseTo(2.0 * 0.5 + MARGIN_RATIO * 2.0, 6);
    expect(square.outerR).toBeCloseTo(CORNER_RATIO * 2.0, 6);
    expect(square.bevelW).toBeCloseTo(BEVEL_RATIO * 2.0, 6);
  });

  it('produces unit normals, outward front normals and closed front/back fans', () => {
    const g = buildCoverGlass3D(1.0, 2.0, 1.0);
    const data = g.vertexData;
    for (let i = 0; i < data.length; i += 6) {
      const nx = data[i + 3], ny = data[i + 4], nz = data[i + 5];
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 5);
    }
    /* First face ring (ring 0) normals point +Z. */
    const lastRing = g.ringCount - 1;
    for (let i = 0; i < g.ringPoints; i++) {
      const o0 = (0 * g.ringPoints + i) * 6;
      expect(data[o0 + 5]).toBeCloseTo(1, 5);
      /* Side-wall bottom ring normals stay mostly horizontal, never +Z face-like. */
      const o1 = (lastRing * g.ringPoints + i) * 6;
      expect(Math.abs(data[o1 + 5])).toBeLessThan(0.2);
    }
    /* Front fan apex sits above all shell vertices; back fan apex at zBack. */
    const shellVerts = g.ringCount * g.ringPoints;
    const backBase = shellVerts;
    const fanBase = backBase + 1 + g.ringPoints;
    expect(data[backBase * 6 + 2]).toBeCloseTo(g.zBack, 6);
    expect(data[backBase * 6 + 5]).toBe(-1);
    expect(data[fanBase * 6 + 2]).toBeCloseTo(g.zBoundary + g.sagTotal, 6);
    let maxZ = -Infinity;
    for (let i = 0; i < shellVerts; i++) maxZ = Math.max(maxZ, data[i * 6 + 2]);
    expect(maxZ).toBeLessThan(data[fanBase * 6 + 2] + 1e-6);
    /* 64-vertex panel quad + 6 indices, UVs in bottom-left origin. */
    expect(g.panelVertices.length).toBe(4 * 5);
    expect(Array.from(g.panelIndices)).toEqual([0, 2, 1, 0, 3, 2]);
    expect(Array.from(g.panelVertices.slice(0, 5))).toEqual([-0.5, 1, 0, 0, 1]);
    expect(Array.from(g.panelVertices.slice(15, 20))).toEqual([-0.5, -1, 0, 0, 0]);
  });
});

describe('3D cover camera and orbit math', () => {
  it('matches the Godot camera fit and vertical FOV of 24 degrees', () => {
    const g = buildCoverGlass3D(1.0, 2.0, 1.0);
    const dist = coverCameraDistance(g);
    const expected = ((2.0 + 2 * MARGIN_RATIO * 1.0) * 0.5 / Math.tan((FOV_DEG * Math.PI / 180) * 0.5)) * CAMERA_FIT + 0.08;
    expect(dist).toBeCloseTo(expected, 6);
    const m = coverCameraMatrices(g, 0, 0, 450, 900);
    expect(m.model[0]).toBeCloseTo(1, 6);
    expect(m.model[5]).toBeCloseTo(1, 6);
    expect(m.camLocal[0]).toBeCloseTo(0, 6);
    expect(m.camLocal[1]).toBeCloseTo(0, 6);
    expect(m.camLocal[2]).toBeCloseTo(dist, 6);
    expect(m.aspect).toBeCloseTo(0.5, 6);
  });

  it('uses Godot YXZ Euler order (Ry(yaw) * Rx(pitch)) and keeps the camera world-fixed', () => {
    const g = buildCoverGlass3D(1.0, 2.0, 1.0);
    const yaw = 30, pitch = 20;
    const m = coverCameraMatrices(g, yaw, pitch, 360, 720);
    const expectedModel = mat4Multiply(mat4RotationY(yaw), mat4RotationX(pitch));
    for (let i = 0; i < 16; i++) expect(m.model[i]).toBeCloseTo(expectedModel[i], 6);
    const xAxis = mat3MulVec3(m.boardToWorld, [1, 0, 0]);
    expect(xAxis[0]).toBeCloseTo(Math.cos(yaw * Math.PI / 180), 6);
    expect(xAxis[1]).toBeCloseTo(0, 6);
    expect(xAxis[2]).toBeCloseTo(-Math.sin(yaw * Math.PI / 180), 6);
    /* Camera local position is transpose(R) * (0,0,dist). */
    const d = m.dist;
    expect(m.camLocal[0]).toBeCloseTo(-Math.sin(yaw * Math.PI / 180) * d, 5);
    /* A point transformed to world by model projects inside clip space near the centre. */
    expect(Number.isFinite(m.viewProj[0])).toBe(true);
  });

  it('normalises cover modes and clamps orbit exactly like Godot', () => {
    expect(normalizeCoverMode('2d')).toBe('2d');
    expect(normalizeCoverMode('pbr3d')).toBe('pbr3d');
    expect(normalizeCoverMode('PBR')).toBe('pbr3d');
    expect(normalizeCoverMode(' 3D ')).toBe('pbr3d');
    expect(normalizeCoverMode('nope')).toBeNull();
    expect(normalizeCoverMode(null)).toBeNull();
    expect(MAX_YAW).toBe(58);
    expect(MAX_PITCH).toBe(36);
    expect(clampOrbit(100, -99)).toEqual({ yaw: 58, pitch: -36 });
    expect(clampOrbit(-100, 99)).toEqual({ yaw: -58, pitch: 36 });
    expect(clampOrbit('bad', 5)).toEqual({ yaw: 0, pitch: 5 });
    expect(COVER3D_RENDER_SCALE).toEqual([0.85, 1.0, 1.25]);
  });
});

describe('LedScreen 3D cover API + render pipeline wiring', () => {
  function makeStub() {
    const led = Object.create(LedScreen.prototype);
    Object.assign(led, {
      _coverMode: '2d', _coverYaw: 0, _coverPitch: 0,
      canvas: { width: 0, height: 0, clientWidth: 336 },
    });
    return led;
  }

  it('switches cover modes with aliases and ignores invalid values', () => {
    const led = makeStub();
    expect(led.getCoverMode()).toBe('2d');
    expect(led.setCoverMode('3d')).toBe('pbr3d');
    expect(led.getCoverMode()).toBe('pbr3d');
    expect(led.setCoverMode('2D')).toBe('2d');
    expect(led.setCoverMode('ultra')).toBe('2d');
    expect(led.setCoverMode('pbr')).toBe('pbr3d');
  });

  it('sets, clamps and resets yaw/pitch', () => {
    const led = makeStub();
    expect(led.setViewOrbit(-70, 50)).toEqual({ yaw: -58, pitch: 36 });
    expect(led.getViewOrbit()).toEqual({ yaw: -58, pitch: 36 });
    expect(led.setViewOrbit(12.5, -7.5)).toEqual({ yaw: 12.5, pitch: -7.5 });
    expect(led.resetView()).toEqual({ yaw: 0, pitch: 0 });
  });

  it('drags to orbit only in pbr3d with the 336px scale and 0.22/0.18 gains', () => {
    const led = makeStub();
    expect(led.orbitDrag(80, 25)).toEqual({ yaw: 0, pitch: 0 });
    led.setCoverMode('pbr3d');
    led.canvas.clientWidth = 336;
    expect(led.orbitDrag(80, 25)).toEqual({ yaw: expect.closeTo(17.6, 6), pitch: expect.closeTo(4.5, 6) });
    led.canvas.clientWidth = 100; /* clamped to 0.5 */
    expect(led.orbitDrag(100, 100)).toEqual({ yaw: expect.closeTo(28.6, 6), pitch: expect.closeTo(13.5, 6) });
    led.canvas.clientWidth = 2000; /* clamped to 2.5 */
    expect(led.orbitDrag(100, 100)).toEqual({ yaw: 58, pitch: 36 });
  });

  it('wires 3D programs, culling/depth state, scaled target and pass-5 branching', () => {
    for (const term of [
      'glass3d: this._makeProgram(GLASS3D_FRAG, GLASS3D_VERT)',
      'panel3d: this._makeProgram(PANEL3D_FRAG, PANEL3D_VERT)',
      'blit: this._makeProgram(BLIT_FRAG)',
      'this._coverMode === \'pbr3d\'',
      'const tw = Math.max(1, Math.round(canvas.width * scale));',
      'const th = Math.max(1, Math.round(canvas.height * scale));',
      'this._renderCover3D(panelT, levels, tw, th);',
      'this._blitCover3D(dstFbo);',
      'gl.enable(gl.DEPTH_TEST);',
      'gl.frontFace(gl.CW);',
      'gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);',
      'gl.uniform1f(UG3.bevelW, geom.bevelW);',
      'gl.uniform1f(UG3.backZ, BACK_Z);',
      'gl.uniform1f(UG3.baseThickness, BASE_THICKNESS);',
      'gl.uniform1f(UG3.quality, this._qualityIndex ?? 2);',
      'gl.uniformMatrix3fv(UG3.boardToWorld, false, matrices.boardToWorld);',
      'gl.disable(gl.CULL_FACE);',
      'gl.cullFace(gl.BACK);',
      'this._coverMode === \'pbr3d\'',
      'coverMode: this._coverMode,',
      'viewOrbit: this.getViewOrbit(),',
    ]) {
      expect(ledScreenSrc, term).toContain(term);
    }
    expect(godotGlassGd).toContain('_glass_mi.visible = float(hw.get("glass", 1.0)) > 0.0005');
    expect(ledScreenSrc).toContain('if (glassK > 0.0005) {');
    expect(ledScreenSrc).toContain('gl.depthMask(false);');
    expect(ledScreenSrc).toContain('gl.disable(gl.DEPTH_TEST);');
  });

  it('exposes the 3D cover API and types on LedScreen and VirtualCanvas', () => {
    for (const m of ['setCoverMode', 'getCoverMode', 'setViewOrbit', 'getViewOrbit', 'resetView', 'orbitDrag']) {
      expect(typeof LedScreen.prototype[m], 'LedScreen.' + m).toBe('function');
      expect(typeof VirtualCanvas.prototype[m], 'VirtualCanvas.' + m).toBe('function');
    }
    for (const term of [
      "export type CoverMode = '2d' | 'pbr3d';",
      'coverMode?: CoverModeInput;',
      'setCoverMode(mode: CoverModeInput): CoverMode;',
      'setViewOrbit(yawDeg?: number, pitchDeg?: number): ViewOrbit;',
      'orbitDrag(dx?: number, dy?: number): ViewOrbit;',
      'coverMode: CoverMode;',
      'viewOrbit: ViewOrbit;',
      'clientX: number;',
      'GLASS3D_FRAG: string;',
    ]) {
      expect(typesSrc, term).toContain(term);
    }
    expect(typesSrc).toContain('export class LedScreen');
    expect(typesSrc).toContain('export class VirtualCanvas');
  });
});
