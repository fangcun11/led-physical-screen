import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { LedScreen, QUALITY_LEVELS } from '../src/LedScreen.js';
import { GLASS_FRAG } from '../src/shaders/glass.js';

const godotShader = readFileSync(new URL('../godot/addons/led_physical_screen/shaders/led_glass.gdshader', import.meta.url), 'utf8');
const godotScreen = readFileSync(new URL('../godot/addons/led_physical_screen/led_screen.gd', import.meta.url), 'utf8');
const godotCanvas = readFileSync(new URL('../godot/addons/led_physical_screen/led_virtual_canvas.gd', import.meta.url), 'utf8');
const typesSource = readFileSync(new URL('../src/index.d.ts', import.meta.url), 'utf8');

function fakeGL() {
  return {
    TEXTURE_2D: 3553, TEXTURE_WRAP_S: 10242, TEXTURE_WRAP_T: 10243,
    TEXTURE_MIN_FILTER: 10241, TEXTURE_MAG_FILTER: 10240,
    REPEAT: 10497, CLAMP_TO_EDGE: 33071, LINEAR: 9729, LINEAR_MIPMAP_LINEAR: 9987,
    UNPACK_FLIP_Y_WEBGL: 37440, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 37441,
    RGBA8: 32856, RGBA: 6408, UNSIGNED_BYTE: 5121,
    activeTexture: vi.fn(), bindTexture: vi.fn(), texParameteri: vi.fn(), pixelStorei: vi.fn(),
    texImage2D: vi.fn(), generateMipmap: vi.fn(), createTexture: vi.fn(() => ({ id: 'env-tex' })),
    deleteTexture: vi.fn(),
  };
}

function makeLedStub(gl) {
  const led = Object.create(LedScreen.prototype);
  const placeholder = { id: 'placeholder' };
  Object.assign(led, {
    gl, canvas: { width: 0, height: 0 }, _envLoadToken: 0, _envEnabled: false,
    _envRotationDeg: 0, _envRot: 0, _envGain: 1, _envWidth: 0, _envHeight: 0, _envMaxLod: 8,
    _envSource: null, _envPlaceholder: placeholder, _envTex: placeholder,
  });
  return led;
}

describe('equirectangular environment map reflection', () => {
  it('Web GLASS shader samples an optional equirectangular map with roughness mip LOD and analytic fallback', () => {
    for (const term of [
      'uniform sampler2D uEnvMap;',
      'uniform float uEnvEnabled;',
      'uniform float uEnvRot;',
      'uniform float uEnvGain;',
      'uniform float uEnvMaxLod;',
      'vec2 envUv(vec3 r, float rot)',
      'float az = atan(r.x, r.z) - rot;',
      'return vec2(az / 6.28318531 + 0.5, 0.5 - el / 3.14159265);',
      'vec3 envMapRadiance(vec3 refl, float rough)',
      'float lod = clamp(rough * 2.4, 0.0, uEnvMaxLod);',
      'textureLod(uEnvMap, envUv(refl, uEnvRot), lod).rgb',
      'pow(max(c, vec3(0.0)), vec3(2.2)) * 30.0 * uEnvGain',
      'if (uEnvEnabled > 0.5)',
      'col = envMapRadiance(refl, rough);',
      'col = darkEnvDir(envCoords(refl), rough, micro);',
      'if (dayK > 0.0001)',
      'col += dayEnvDir(envCoords(refl), rough, tint, dayDir, micro) * dayK;',
    ]) {
      expect(GLASS_FRAG, term).toContain(term);
    }
  });

  it('Godot shader mirrors the Web environment reflection math (snake_case, mipmapped sampler)', () => {
    for (const term of [
      'uniform sampler2D u_env_map : filter_linear_mipmap, repeat_enable;',
      'uniform float u_env_enabled = 0.0;',
      'uniform float u_env_rot = 0.0;',
      'uniform float u_env_gain = 1.0;',
      'uniform float u_env_max_lod = 8.0;',
      'vec2 env_uv(vec3 r, float rot)',
      'float az = atan(r.x, r.z) - rot;',
      'return vec2(az / 6.28318531 + 0.5, 0.5 - el / 3.14159265);',
      'vec3 env_map_radiance(vec3 refl, float rough)',
      'float lod = clamp(rough * 2.4, 0.0, u_env_max_lod);',
      'textureLod(u_env_map, env_uv(refl, u_env_rot), lod).rgb',
      'pow(max(c, vec3(0.0)), vec3(2.2)) * 30.0 * u_env_gain',
      'if (u_env_enabled > 0.5)',
      'col = env_map_radiance(refl, rough);',
      'col = dark_env_dir(env_coords(refl), rough, micro);',
      'if (day_k > 0.0001)',
      'col += day_env_dir(env_coords(refl), rough, tint, day_dir, micro) * day_k;',
    ]) {
      expect(godotShader, term).toContain(term);
    }
  });

  it('both renderers expose the same environment API surface', () => {
    for (const m of ['setEnvironmentMap', 'setEnvironmentMapTransform', 'clearEnvironmentMap', 'getEnvironmentMap']) {
      expect(typeof LedScreen.prototype[m]).toBe('function');
    }
    for (const term of [
      'bindTex(3, this._envTex || this._envPlaceholder)',
      'gl.uniform1i(UG.envMap, 3)',
      'gl.uniform1f(UG.envEnabled, this._envEnabled ? 1.0 : 0.0)',
      'gl.uniform1f(UG.envRot, this._envRot)',
      'gl.uniform1f(UG.envGain, this._envGain)',
      'gl.uniform1f(UG.envMaxLod, this._envMaxLod)',
      'gl.generateMipmap(gl.TEXTURE_2D)',
      'gl.TEXTURE_WRAP_S, gl.REPEAT',
    ]) {
      expect(readFileSync(new URL('../src/LedScreen.js', import.meta.url), 'utf8'), term).toContain(term);
    }
    for (const term of [
      'func set_environment_map(texture: Texture2D, rotation_deg: float = 0.0, gain: float = 1.0)',
      'func set_environment_map_transform(rotation_deg: float = 0.0, gain: float = 1.0)',
      'func clear_environment_map()',
      'func get_environment_map()',
      'copy.generate_mipmaps()',
      'u_env_enabled',
      'u_env_max_lod',
      '_push_env_params()',
    ]) {
      expect(godotScreen, term).toContain(term);
    }
    for (const term of ['set_environment_map(', 'set_environment_map_transform(', 'clear_environment_map(', 'get_environment_map(']) {
      expect(godotCanvas, term).toContain(term);
    }
    for (const term of ['setEnvironmentMap(', 'setEnvironmentMapTransform(', 'clearEnvironmentMap(', 'getEnvironmentMap(', 'EnvironmentMapOptions', 'EnvironmentMapInfo']) {
      expect(typesSource, term).toContain(term);
    }
  });

  it('clamps rotation and gain options predictably', () => {
    const led = makeLedStub(fakeGL());
    led._applyEnvTransform({ rotation: -90, gain: 20 });
    expect(led._envRotationDeg).toBe(270);
    expect(led._envRot).toBeCloseTo(Math.PI * 1.5, 6);
    expect(led._envGain).toBe(16);
    led._applyEnvTransform({ rotation: 450, gain: -3 });
    expect(led._envRotationDeg).toBe(90);
    expect(led._envRot).toBeCloseTo(Math.PI / 2, 6);
    expect(led._envGain).toBe(0);
    led._applyEnvTransform({ rotation: 'bad', gain: NaN });
    expect(led._envRotationDeg).toBe(90);
    expect(led._envGain).toBe(0);
  });

  it('uploads an image source as a repeat-X mipmapped RGBA texture and clears back to analytic fallback', async () => {
    const gl = fakeGL();
    const led = makeLedStub(gl);
    const source = { width: 1024, height: 512 };
    const info = await led.setEnvironmentMap(source, { rotation: 15, gain: 2 });
    expect(info).toMatchObject({ enabled: true, rotation: 15, gain: 2, width: 1024, height: 512, maxLod: 10 });
    expect(led._envTex).toEqual({ id: 'env-tex' });
    expect(gl.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    expect(gl.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    expect(gl.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    expect(gl.pixelStorei).toHaveBeenCalledWith(gl.UNPACK_FLIP_Y_WEBGL, false);
    expect(gl.texImage2D).toHaveBeenCalledWith(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    expect(gl.generateMipmap).toHaveBeenCalledWith(gl.TEXTURE_2D);

    const cleared = await led.clearEnvironmentMap();
    expect(cleared).toMatchObject({ enabled: false, width: 0, height: 0, maxLod: 8 });
    expect(led._envTex).toBe(led._envPlaceholder);
    expect(gl.deleteTexture).toHaveBeenCalledWith({ id: 'env-tex' });

    await expect(led.setEnvironmentMap({ width: 0, height: 0 })).rejects.toThrow(/no pixels/);
  });

  it('exposes low / medium / high quality tiers that gate reflection taps in both shaders', () => {
    expect(QUALITY_LEVELS).toEqual(['low', 'medium', 'high']);
    expect(GLASS_FRAG).toContain('uniform float uQuality;');
    expect(GLASS_FRAG).toContain('if (uQuality > 0.5) {');
    expect(godotShader).toContain('uniform float u_quality = 2.0;');
    expect(godotShader).toContain('if (u_quality > 0.5) {');
    expect(readFileSync(new URL('../src/LedScreen.js', import.meta.url), 'utf8')).toContain('const QUALITY_DPR_CAP = Object.freeze([1.5, 2.5, 3.5]);');
    for (const term of [
      'func set_quality(level: String)',
      'func get_quality() -> String',
      'const QUALITY_CAPS := {"low": 1024, "medium": 1536, "high": 2048}',
      'set_shader_parameter("u_quality"',
    ]) {
      expect(godotScreen, term).toContain(term);
    }
    expect(typesSource).toContain("quality?: QualityLevel;");
    expect(typesSource).toContain('setQuality(level: QualityLevel): QualityLevel;');
    expect(typesSource).toContain("export type QualityLevel = 'low' | 'medium' | 'high';");

    const gl = fakeGL();
    const led = makeLedStub(gl);
    led._qualityIndex = 2;
    led._lastLayout = [500, 900, 3];
    const layout = vi.fn();
    led.layout = layout;
    expect(LedScreen.prototype.setQuality.call(led, 'low')).toBe('low');
    expect(layout).toHaveBeenCalledWith(500, 900, 3);
    expect(LedScreen.prototype.getQuality.call(led)).toBe('low');
    expect(LedScreen.prototype.setQuality.call(led, 'MEDIUM')).toBe('medium');
    expect(LedScreen.prototype.setQuality.call(led, 'ultra')).toBe('medium');
    expect(LedScreen.prototype.setQuality.call(led, 0)).toBe('low');
    expect(LedScreen.prototype.setQuality.call(led, 99)).toBe('high');
  });

  it('supports transform updates without re-uploading', () => {
    const gl = fakeGL();
    const led = makeLedStub(gl);
    led._envEnabled = true;
    const info = led.setEnvironmentMapTransform({ rotation: 45, gain: 0.5 });
    expect(info).toMatchObject({ enabled: true, rotation: 45, gain: 0.5 });
    expect(gl.texImage2D).not.toHaveBeenCalled();
  });
});
