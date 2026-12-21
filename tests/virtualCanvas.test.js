import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { VirtualCanvas, VirtualCanvas as PublicVirtualCanvas } from '../src/index.js';

const { created } = vi.hoisted(() => ({ created: [] }));

vi.mock('../src/LedScreen.js', () => {
  class MockLedScreen {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.options = options;
      const res = options.resolution || {};
      this.width = options.width ?? (Array.isArray(res) ? res[0] : res.width) ?? 128;
      this.height = options.height ?? (Array.isArray(res) ? res[1] : res.height) ?? 256;
      this.submitReturn = false;
      this.maybeRenderReturn = false;
      this.calls = {
        advance: [], submitFrame: [], maybeRender: [], layout: [], setResolution: [], dispose: 0,
        envMap: [], envTransform: [], envClear: 0, quality: [],
        coverMode: [], viewOrbit: [], resetView: 0, orbitDrag: [],
      };
      this.coverMode = '2d';
      this.viewOrbit = { yaw: 0, pitch: 0 };
      this.envInfo = { enabled: true, rotation: 0, gain: 1, width: 2048, height: 1024, maxLod: 11 };
      created.push(this);
    }
    setEnvironmentMap(source, options) {
      this.calls.envMap.push([source, options]);
      return Promise.resolve(this.envInfo);
    }
    setEnvironmentMapTransform(options) {
      this.calls.envTransform.push(options);
      return this.envInfo;
    }
    clearEnvironmentMap() {
      this.calls.envClear += 1;
      return Promise.resolve({ ...this.envInfo, enabled: false });
    }
    getEnvironmentMap() { return this.envInfo; }
    setQuality(level) { this.calls.quality.push(level); return level; }
    getQuality() { return 'high'; }
    setCoverMode(mode) { this.calls.coverMode.push(mode); this.coverMode = mode; return mode; }
    getCoverMode() { return this.coverMode; }
    setViewOrbit(yaw, pitch) { this.calls.viewOrbit.push([yaw, pitch]); this.viewOrbit = { yaw, pitch }; return { ...this.viewOrbit }; }
    getViewOrbit() { return { ...this.viewOrbit }; }
    resetView() { this.calls.resetView += 1; this.viewOrbit = { yaw: 0, pitch: 0 }; return { ...this.viewOrbit }; }
    orbitDrag(dx, dy) { this.calls.orbitDrag.push([dx, dy]); return { ...this.viewOrbit }; }
    advance(dt) { this.calls.advance.push(dt); }
    submitFrame(rgba, now) {
      this.calls.submitFrame.push({ rgba: new Uint8ClampedArray(rgba), now });
      return this.submitReturn;
    }
    maybeRender(now, force) {
      this.calls.maybeRender.push({ now, force });
      return this.maybeRenderReturn;
    }
    layout(w, h, dpr) { this.calls.layout.push([w, h, dpr]); }
    setResolution(w, h) {
      this.calls.setResolution.push([w, h]);
      this.width = w;
      this.height = h;
      return { width: w, height: h, modsX: w / 32, modsY: h / 32, mods: (w / 32) * (h / 32) };
    }
    dispose() { this.calls.dispose += 1; }
  }
  return { LedScreen: MockLedScreen };
});

class Fake2DContext {
  constructor(canvas) {
    this.canvas = canvas;
    this.fillStyle = '#000000';
    this.getImageDataCalls = 0;
    this.pixels = new Uint8ClampedArray(canvas.width * canvas.height * 4);
  }
  _resetPixels() {
    this.pixels = new Uint8ClampedArray(this.canvas.width * this.canvas.height * 4);
  }
  _rgb() {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(this.fillStyle);
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
  }
  _paintRect(x, y, w, h) {
    const [r, g, b] = this._rgb();
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    for (let yy = Math.max(0, y); yy < Math.min(ch, y + h); yy++) {
      for (let xx = Math.max(0, x); xx < Math.min(cw, x + w); xx++) {
        const i = (yy * cw + xx) * 4;
        this.pixels[i] = r;
        this.pixels[i + 1] = g;
        this.pixels[i + 2] = b;
        this.pixels[i + 3] = 255;
      }
    }
  }
  fillRect(x, y, w, h) { this._paintRect(x, y, w, h); }
  strokeRect() { this._paintRect(0, 0, 1, 1); }
  clearRect(x, y, w, h) {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    for (let yy = Math.max(0, y); yy < Math.min(ch, y + h); yy++) {
      for (let xx = Math.max(0, x); xx < Math.min(cw, x + w); xx++) {
        const i = (yy * cw + xx) * 4;
        this.pixels[i] = this.pixels[i + 1] = this.pixels[i + 2] = this.pixels[i + 3] = 0;
      }
    }
  }
  fillText() { this._paintRect(0, 0, 1, 1); }
  strokeText() { this._paintRect(0, 0, 1, 1); }
  drawImage() { this._paintRect(0, 0, 1, 1); }
  putImageData(imageData) {
    this.pixels.set(imageData.data.subarray(0, this.pixels.length));
  }
  fill() { this._paintRect(0, 0, 1, 1); }
  stroke() { this._paintRect(0, 0, 1, 1); }
  drawFocusIfNeeded() { this._paintRect(0, 0, 1, 1); }
  reset() { this._resetPixels(); }
  save() {}
  restore() {}
  translate() {}
  beginPath() {}
  moveTo() {}
  lineTo() {}
  closePath() {}
  measureText(text) { return { width: String(text).length * 5 }; }
  getImageData(x, y, w, h) {
    this.getImageDataCalls += 1;
    return { data: new Uint8ClampedArray(this.pixels), width: w, height: h };
  }
}

class FakeCanvas {
  constructor(w = 300, h = 150) {
    this._w = w;
    this._h = h;
    this.style = {};
    this._ctx = null;
  }
  get width() { return this._w; }
  set width(v) {
    this._w = v;
    if (this._ctx) this._ctx._resetPixels();
  }
  get height() { return this._h; }
  set height(v) {
    this._h = v;
    if (this._ctx) this._ctx._resetPixels();
  }
  getContext(type) {
    if (type !== '2d') return null;
    if (!this._ctx) this._ctx = new Fake2DContext(this);
    return this._ctx;
  }
}

function setup(options = {}) {
  created.length = 0;
  const realCanvas = new FakeCanvas();
  const createdCanvases = [];
  vi.stubGlobal('document', {
    createElement(tag) {
      expect(tag).toBe('canvas');
      const c = new FakeCanvas();
      createdCanvases.push(c);
      return c;
    },
  });
  const vc = new VirtualCanvas(realCanvas, {
    autoStart: false,
    autoLayout: false,
    resolution: { width: 32, height: 64 },
    ...options,
  });
  const led = created[0];
  return { vc, realCanvas, createdCanvases, led };
}

beforeEach(() => {
  created.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
  created.length = 0;
});

describe('VirtualCanvas', () => {
  it('requires a real canvas and a DOM environment', () => {
    expect(PublicVirtualCanvas).toBe(VirtualCanvas);
    expect(() => new VirtualCanvas(null)).toThrow(/real canvas/);
    expect(() => new VirtualCanvas(new FakeCanvas())).toThrow(/DOM environment/);
  });

  it('creates a logical-resolution 2D surface bound to LedScreen and passes options through', () => {
    const { vc, realCanvas, createdCanvases, led } = setup({
      resolution: { width: 64, height: 128 },
      hardware: { daylight: 1 },
      exposure: 0.6,
    });
    expect(created).toHaveLength(1);
    expect(led.canvas).toBe(realCanvas);
    expect(led.options.hardware).toEqual({ daylight: 1 });
    expect(led.options.exposure).toBe(0.6);
    expect(vc.displayCanvas).toBe(realCanvas);
    expect(vc.width).toBe(64);
    expect(vc.height).toBe(128);
    expect(createdCanvases).toHaveLength(1);
    expect(vc.canvas).toBe(createdCanvases[0]);
    expect(vc.canvas.width).toBe(64);
    expect(vc.canvas.height).toBe(128);

    const ctx = vc.getContext('2d');
    expect(vc.getContext('2d')).toBe(ctx);
    expect(ctx.canvas).toBe(vc.canvas);
    expect(ctx.measureText('abc').width).toBe(15);
    expect(() => vc.getContext('webgl2')).toThrow(/only supports/);
  });

  it('submits only when pixels change and preserves scan scheduling semantics', () => {
    const { vc, led } = setup();
    const ctx = vc.getContext('2d');
    const nativeCtx = vc.canvas.getContext('2d');

    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 2, 2);
    expect(led.calls.submitFrame).toHaveLength(0);

    expect(vc.step(100)).toBe(true);
    expect(nativeCtx.getImageDataCalls).toBe(1);
    expect(led.calls.submitFrame).toHaveLength(1);
    const first = led.calls.submitFrame[0];
    expect(first.now).toBe(100);
    expect(first.rgba).toHaveLength(32 * 64 * 4);
    expect(Array.from(first.rgba.slice(0, 8))).toEqual([255, 0, 0, 255, 255, 0, 0, 255]);
    /* submitFrame 返回 false → 立即强制渲染一帧启动扫描 */
    expect(led.calls.maybeRender[0]).toEqual({ now: 100, force: true });

    /* 无绘制：不采样、不提交，仅推进时间与 maybeRender */
    expect(vc.step(116)).toBe(false);
    expect(nativeCtx.getImageDataCalls).toBe(1);
    expect(led.calls.submitFrame).toHaveLength(1);
    expect(led.calls.advance[led.calls.advance.length - 1]).toBeCloseTo(0.016, 6);
    expect(led.calls.maybeRender[led.calls.maybeRender.length - 1]).toEqual({ now: 116, force: false });

    /* 重绘相同像素：采样后比较，不重复提交，也不重新触发扫描 */
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 2, 2);
    expect(vc.step(132)).toBe(false);
    expect(nativeCtx.getImageDataCalls).toBe(2);
    expect(led.calls.submitFrame).toHaveLength(1);
    expect(led.calls.maybeRender[led.calls.maybeRender.length - 1]).toEqual({ now: 132, force: false });

    /* 像素变化 + submitFrame 返回 true（立即完成）→ 不强制再次渲染 */
    led.submitReturn = true;
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(0, 0, 1, 1);
    expect(vc.step(148)).toBe(true);
    expect(led.calls.submitFrame).toHaveLength(2);
    expect(Array.from(led.calls.submitFrame[1].rgba.slice(0, 4))).toEqual([0, 255, 0, 255]);
    expect(led.calls.maybeRender[led.calls.maybeRender.length - 1]).toEqual({ now: 148, force: false });
  });

  it('marks dirty only for drawing operations, not state or path helpers', () => {
    const { vc, led } = setup();
    const ctx = vc.getContext('2d');
    const nativeCtx = vc.canvas.getContext('2d');

    ctx.fillStyle = '#123456';
    ctx.save();
    ctx.translate(4, 4);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(10, 10);
    ctx.restore();
    expect(vc.step(10)).toBe(false);
    expect(nativeCtx.getImageDataCalls).toBe(0);
    expect(led.calls.submitFrame).toHaveLength(0);

    ctx.fill();
    expect(vc.step(26)).toBe(true);
    expect(nativeCtx.getImageDataCalls).toBe(1);
    expect(led.calls.submitFrame).toHaveLength(1);

    ctx.clearRect(0, 0, 32, 64);
    expect(vc.step(42)).toBe(true);
    expect(led.calls.submitFrame).toHaveLength(2);
    expect(led.calls.submitFrame[1].rgba[0]).toBe(0);
  });

  it('supports flush() for immediate refresh and invalidate() after direct native drawing', () => {
    const { vc, led } = setup();
    const ctx = vc.getContext('2d');
    const nativeCtx = vc.canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 1, 1);
    expect(vc.flush(500)).toBe(true);
    expect(led.calls.submitFrame).toHaveLength(1);
    expect(led.calls.submitFrame[0].now).toBe(500);
    expect(led.calls.maybeRender[0]).toEqual({ now: 500, force: true });
    expect(led.calls.advance).toHaveLength(0);

    /* 内容未变时不重复提交 */
    expect(vc.flush(510)).toBe(false);
    expect(led.calls.submitFrame).toHaveLength(1);
    expect(led.calls.maybeRender[led.calls.maybeRender.length - 1]).toEqual({ now: 510, force: false });

    /* 绕过代理直接改像素：需要 invalidate() 才会被下一帧采样 */
    nativeCtx.fillStyle = '#0000ff';
    nativeCtx.fillRect(3, 3, 2, 2);
    expect(vc.step(526)).toBe(false);
    expect(led.calls.submitFrame).toHaveLength(1);
    expect(vc.invalidate()).toBe(vc);
    expect(vc.step(542)).toBe(true);
    expect(led.calls.submitFrame).toHaveLength(2);
    expect(Array.from(led.calls.submitFrame[1].rgba.slice((3 * 32 + 3) * 4, (3 * 32 + 3) * 4 + 4)))
      .toEqual([0, 0, 255, 255]);
  });

  it('resizes the virtual surface, delegates layout and resets frame tracking on setResolution', () => {
    const { vc, led } = setup();
    const ctx = vc.getContext('2d');
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 1, 1);
    vc.flush(100);
    expect(led.calls.submitFrame).toHaveLength(1);

    expect(vc.setResolution(64, 128)).toMatchObject({ width: 64, height: 128, mods: 8 });
    expect(led.calls.setResolution).toEqual([[64, 128]]);
    expect(vc.width).toBe(64);
    expect(vc.height).toBe(128);
    expect(vc.canvas.width).toBe(64);
    expect(vc.canvas.height).toBe(128);
    expect(vc.getContext('2d')).toBe(ctx);

    /* 分辨率变化清空帧快照并重建缓冲：下一次提交按新尺寸 */
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(0, 0, 1, 1);
    expect(vc.step(116)).toBe(true);
    expect(led.calls.submitFrame).toHaveLength(2);
    expect(led.calls.submitFrame[1].rgba).toHaveLength(64 * 128 * 4);
    expect(Array.from(led.calls.submitFrame[1].rgba.slice(0, 4))).toEqual([0, 255, 0, 255]);

    expect(vc.layout(400, 800, 2)).toBe(vc);
    expect(led.calls.layout[0]).toEqual([400, 800, 2]);
  });

  it('auto layout fits the viewport and cleans up the resize listener on dispose', () => {
    const resizeListeners = new Set();
    const win = {
      innerWidth: 500,
      innerHeight: 900,
      devicePixelRatio: 2,
      addEventListener(type, fn) { if (type === 'resize') resizeListeners.add(fn); },
      removeEventListener(type, fn) { if (type === 'resize') resizeListeners.delete(fn); },
    };
    vi.stubGlobal('window', win);
    created.length = 0;
    vi.stubGlobal('document', {
      createElement() { return new FakeCanvas(); },
    });
    const vc = new VirtualCanvas(new FakeCanvas(), {
      autoStart: false,
      resolution: { width: 32, height: 64 },
    });
    const led = created[0];
    expect(resizeListeners.size).toBe(1);
    expect(led.calls.layout[0]).toEqual([500, 900, 2]);

    win.innerWidth = 600;
    win.innerHeight = 1000;
    for (const fn of resizeListeners) fn();
    expect(led.calls.layout[1]).toEqual([600, 1000, 2]);

    vc.dispose();
    expect(resizeListeners.size).toBe(0);
    expect(led.calls.dispose).toBe(1);
    expect(vc.flush(100)).toBe(false);
    expect(vc.step(116)).toBe(false);
    expect(() => vc.getContext('2d')).toThrow(/disposed/);
    expect(() => vc.setResolution(32, 64)).toThrow(/disposed/);
    vc.dispose();
    expect(led.calls.dispose).toBe(1);
  });

  it('forwards the environment map API to LedScreen', async () => {
    const { vc, led } = setup({ autoStart: false });
    const opts = { rotation: 30, gain: 1.5 };
    await expect(vc.setEnvironmentMap('studio.png', opts)).resolves.toEqual(led.envInfo);
    expect(led.calls.envMap).toEqual([['studio.png', opts]]);
    expect(vc.setEnvironmentMapTransform({ rotation: 90 })).toEqual(led.envInfo);
    expect(led.calls.envTransform).toEqual([{ rotation: 90 }]);
    expect(vc.getEnvironmentMap()).toBe(led.envInfo);
    await expect(vc.clearEnvironmentMap()).resolves.toMatchObject({ enabled: false });
    expect(led.calls.envClear).toBe(1);
    vc.dispose();
  });

  it('forwards 3D cover mode and orbit controls to LedScreen', () => {
    const { vc, led } = setup({ autoStart: false, coverMode: 'pbr3d' });
    expect(led.options.coverMode).toBe('pbr3d');
    expect(vc.setCoverMode('2d')).toBe('2d');
    expect(vc.getCoverMode()).toBe('2d');
    expect(vc.setViewOrbit(-45, 12)).toEqual({ yaw: -45, pitch: 12 });
    expect(vc.getViewOrbit()).toEqual({ yaw: -45, pitch: 12 });
    expect(vc.orbitDrag(10, -4)).toEqual({ yaw: -45, pitch: 12 });
    expect(vc.resetView()).toEqual({ yaw: 0, pitch: 0 });
    expect(led.calls.coverMode).toEqual(['2d']);
    expect(led.calls.viewOrbit).toEqual([[-45, 12]]);
    expect(led.calls.orbitDrag).toEqual([[10, -4]]);
    expect(led.calls.resetView).toBe(1);
    vc.dispose();
  });

  it('forwards quality tier selection to LedScreen', () => {
    const { vc, led } = setup({ autoStart: false });
    expect(vc.setQuality('low')).toBe('low');
    expect(vc.getQuality()).toBe('high');
    expect(led.calls.quality).toEqual(['low']);
    vc.dispose();
  });

  it('auto starts and stops its internal requestAnimationFrame loop', () => {
    let pending = null;
    const raf = vi.fn((cb) => { pending = cb; return 7; });
    const caf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    const { vc, led, realCanvas } = setup({ autoStart: false });
    vc.dispose();

    created.length = 0;
    vi.stubGlobal('document', { createElement() { return new FakeCanvas(); } });
    const loopVc = new VirtualCanvas(realCanvas, {
      autoLayout: false,
      resolution: { width: 32, height: 64 },
    });
    const loopLed = created[0];
    expect(raf).toHaveBeenCalledTimes(1);
    expect(typeof pending).toBe('function');
    pending(1000);
    expect(raf).toHaveBeenCalledTimes(2);
    expect(typeof pending).toBe('function');
    loopVc.stop();
    expect(caf).toHaveBeenCalledWith(7);
    expect(loopVc.step(1020)).toBe(false);
    loopVc.dispose();
    expect(loopLed.calls.dispose).toBe(1);
  });
});
