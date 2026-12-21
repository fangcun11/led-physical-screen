import { LedScreen } from './LedScreen.js';

/* 2D Canvas 中会立即改写画布像素的方法；调用它们时标记脏帧，由内部 rAF 统一采样提交。 */
const DRAW_METHODS = new Set([
  'clearRect', 'fillRect', 'strokeRect',
  'fillText', 'strokeText',
  'drawImage', 'putImageData',
  'fill', 'stroke', 'drawFocusIfNeeded', 'reset',
]);

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * VirtualCanvas — 与 LED 物理屏绑定的逻辑分辨率 2D 画布。
 *
 * 构造时传入页面上的真实 canvas；内部创建一个逻辑分辨率（默认 128×256）的
 * 2D canvas 并自动创建 LedScreen。调用方只需要像普通 canvas 一样绘制：
 *
 *   const vc = new VirtualCanvas(realCanvas, { hardware: { daylight: 1 } });
 *   const ctx = vc.getContext('2d');
 *   ctx.fillStyle = '#0b1230'; ctx.fillRect(0, 0, vc.width, vc.height);
 *
 * VirtualCanvas 会在每个动画帧自动：读取有改动的画面 → submitFrame →
 * 推进扫描线/热场/相机 ISP → 渲染到真实 canvas。也提供 step()/flush() 供
 * 非 rAF 环境或测试驱动。
 */
export class VirtualCanvas {
  constructor(displayCanvas, options = {}) {
    if (!displayCanvas) throw new Error('VirtualCanvas requires a real canvas element');
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      throw new Error('VirtualCanvas requires a DOM environment');
    }

    this.displayCanvas = displayCanvas;
    this.led = new LedScreen(displayCanvas, options);

    this._disposed = false;
    this._running = false;
    this._rafId = 0;
    this._lastTick = null;
    this._dirty = false;
    this._forceSync = false;
    this._contextAttributes = options.contextAttributes || {};
    this._boundResize = null;

    this._width = this.led.width;
    this._height = this.led.height;
    this._lastFrame = new Uint8ClampedArray(this._width * this._height * 4);
    this._hasFrame = false;

    /* 内部逻辑分辨率画布：不插入 DOM，仅作为 2D 绘制表面。 */
    this.canvas = document.createElement('canvas');
    this.canvas.width = this._width;
    this.canvas.height = this._height;
    this._ctxNative = null;
    this._ctx = null;

    if (options.autoLayout !== false) {
      this._bindAutoLayout();
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        this.layout();
      }
    }

    if (options.autoStart !== false) this.start();
  }

  get width() {
    return this._width;
  }

  get height() {
    return this._height;
  }

  /** Forwarded to the internal LedScreen: select performance tier ('low' | 'medium' | 'high'). */
  setQuality(level) {
    return this.led.setQuality(level);
  }

  getQuality() {
    return this.led.getQuality();
  }

  /** Forwarded to the internal LedScreen: select cover-glass renderer ('2d' | 'pbr3d'). */
  setCoverMode(mode) {
    return this.led.setCoverMode(mode);
  }

  getCoverMode() {
    return this.led.getCoverMode();
  }

  /** Forwarded to the internal LedScreen: 3D view orbit in degrees (yaw ±58°, pitch ±36°). */
  setViewOrbit(yawDeg = 0, pitchDeg = 0) {
    return this.led.setViewOrbit(yawDeg, pitchDeg);
  }

  getViewOrbit() {
    return this.led.getViewOrbit();
  }

  resetView() {
    return this.led.resetView();
  }

  /** Forwarded to the internal LedScreen: drag-to-orbit delta in CSS pixels (pbr3d only). */
  orbitDrag(dx = 0, dy = 0) {
    return this.led.orbitDrag(dx, dy);
  }

  /** Forwarded to the internal LedScreen: set an equirectangular reflection environment. */
  setEnvironmentMap(source, options = {}) {
    return this.led.setEnvironmentMap(source, options);
  }

  /** Forwarded to the internal LedScreen: change rotation/gain without re-uploading. */
  setEnvironmentMapTransform(options = {}) {
    return this.led.setEnvironmentMapTransform(options);
  }

  /** Forwarded to the internal LedScreen: clear the environment map (analytic fallback). */
  clearEnvironmentMap() {
    return this.led.clearEnvironmentMap();
  }

  /** Forwarded to the internal LedScreen: current environment map state. */
  getEnvironmentMap() {
    return this.led.getEnvironmentMap();
  }

  _bindAutoLayout() {
    if (this._boundResize || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    this._boundResize = () => {
      if (!this._disposed) this.layout();
    };
    window.addEventListener('resize', this._boundResize);
  }

  /** 返回 2D 绘制上下文（同一实例始终返回同一个代理对象）。 */
  getContext(type, attributes) {
    if (this._disposed) throw new Error('VirtualCanvas has been disposed');
    if (type !== '2d') throw new Error("VirtualCanvas only supports getContext('2d')");
    if (!this._ctxNative) {
      /* getImageData 需要逐帧读取，默认 willReadFrequently 让浏览器走 CPU 画布，避免 GPU 回读停顿。 */
      const ctx = this.canvas.getContext('2d', {
        willReadFrequently: true,
        ...(this._contextAttributes || {}),
        ...(attributes || {}),
      });
      if (!ctx) throw new Error('2D canvas context is not supported');
      this._ctxNative = ctx;
      this._ctx = this._wrapContext(ctx);
    }
    return this._ctx;
  }

  _wrapContext(ctx) {
    if (typeof Proxy !== 'function') {
      /* 极老环境无 Proxy：退化为每帧比较像素（仅在像素变化时才提交）。 */
      this._forceSync = true;
      return ctx;
    }
    const self = this;
    const methodCache = new Map();
    return new Proxy(ctx, {
      get(target, prop) {
        if (typeof prop !== 'string') return Reflect.get(target, prop, target);
        const value = target[prop];
        if (typeof value !== 'function') return value;
        let fn = methodCache.get(prop);
        if (!fn) {
          const draw = DRAW_METHODS.has(prop);
          fn = (...args) => {
            if (draw) self._dirty = true;
            return value.apply(target, args);
          };
          methodCache.set(prop, fn);
        }
        return fn;
      },
      set(target, prop, value) {
        target[prop] = value;
        if (typeof prop === 'string') methodCache.delete(prop);
        return true;
      },
      has(target, prop) {
        return prop in target;
      },
      getPrototypeOf(target) {
        return Object.getPrototypeOf(target);
      },
    });
  }

  /** 手动标记一帧需要重新采样（仅当绕过返回的 2D 上下文直接改动画布时才需要）。 */
  invalidate() {
    this._dirty = true;
    return this;
  }

  /** 启动内部 rAF 循环；构造时默认已启动（autoStart !== false）。 */
  start() {
    if (this._disposed || this._running) return this;
    const raf = typeof globalThis.requestAnimationFrame === 'function'
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : null;
    if (!raf) return this;
    this._running = true;
    this._lastTick = null;
    const loop = (now) => {
      if (!this._running || this._disposed) return;
      this.step(now);
      if (!this._running || this._disposed) return;
      this._rafId = raf(loop);
    };
    this._rafId = raf(loop);
    return this;
  }

  /** 停止内部 rAF 循环；已绘制的画面保留在真实 canvas 上。 */
  stop() {
    if (!this._running) return;
    this._running = false;
    if (this._rafId && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this._rafId);
    }
    this._rafId = 0;
    this._lastTick = null;
  }

  /** 调整真实 canvas 的显示尺寸与 WebGL 后备缓冲（默认贴合视口）。 */
  layout(viewportW, viewportH, dpr) {
    if (this._disposed) return this;
    const win = typeof window !== 'undefined' ? window : null;
    const w = Number.isFinite(viewportW)
      ? viewportW
      : (win ? win.innerWidth : (this.displayCanvas.width || 1));
    const h = Number.isFinite(viewportH)
      ? viewportH
      : (win ? win.innerHeight : (this.displayCanvas.height || 1));
    const d = Number.isFinite(dpr)
      ? dpr
      : (win && Number.isFinite(win.devicePixelRatio) ? win.devicePixelRatio : 1);
    this.led.layout(w, h, d);
    return this;
  }

  /**
   * 修改 LED 逻辑分辨率。内部虚拟画布随之重建（内容清空），下一次绘制按新尺寸生效。
   */
  setResolution(width, height) {
    if (this._disposed) throw new Error('VirtualCanvas has been disposed');
    const res = this.led.setResolution(width, height);
    if (res.width !== this._width || res.height !== this._height) {
      this._width = res.width;
      this._height = res.height;
      this.canvas.width = res.width;
      this.canvas.height = res.height;
      this._lastFrame = new Uint8ClampedArray(res.width * res.height * 4);
      this._hasFrame = false;
      this._dirty = false;
    }
    return res;
  }

  _framesDiffer(data) {
    const last = this._lastFrame;
    if (!data || data.length !== last.length) return true;
    for (let i = 0; i < last.length; i++) {
      if (data[i] !== last[i]) return true;
    }
    return false;
  }

  _sync(t) {
    if (!this._ctxNative) return { submitted: false, immediate: false };
    const data = this._ctxNative.getImageData(0, 0, this._width, this._height).data;
    if (this._hasFrame && !this._framesDiffer(data)) {
      return { submitted: false, immediate: false };
    }
    this._lastFrame.set(data);
    this._hasFrame = true;
    const immediate = this.led.submitFrame(this._lastFrame, t);
    return { submitted: true, immediate: !!immediate };
  }

  /**
   * 推进一帧：推进物理模拟 → 若画布有改动则采样提交 → 调度扫描线/持续效果渲染。
   * @returns {boolean} 本帧是否提交了新画面或执行了渲染。
   */
  step(now) {
    if (this._disposed) return false;
    const t = Number.isFinite(now) ? now : nowMs();
    const last = this._lastTick;
    const dt = last === null ? 0 : Math.max(0, Math.min(0.1, (t - last) / 1000));
    this._lastTick = t;
    if (dt > 0) this.led.advance(dt);

    let synced = { submitted: false, immediate: false };
    if (this._dirty || this._forceSync) {
      this._dirty = false;
      synced = this._sync(t);
    }
    const rendered = this.led.maybeRender(t, synced.submitted && !synced.immediate);
    return synced.submitted || rendered;
  }

  /**
   * 立即采样当前虚拟画布并提交（不推进时间）。内容与上一帧相同时不会重复提交，
   * 避免无故重新触发扫描线。用于非 rAF 场景需要立刻刷新时。
   */
  flush(now) {
    if (this._disposed) return false;
    const t = Number.isFinite(now) ? now : nowMs();
    this._dirty = false;
    const synced = this._sync(t);
    const rendered = this.led.maybeRender(t, synced.submitted && !synced.immediate);
    return synced.submitted || rendered;
  }

  /** 停止循环、移除监听并释放 WebGL 资源（不会移除传入的真实 canvas 元素）。 */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.stop();
    if (this._boundResize && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this._boundResize);
    }
    this._boundResize = null;
    this._dirty = false;
    this._ctx = null;
    this._ctxNative = null;
    this._lastFrame = null;
    if (this.led && typeof this.led.dispose === 'function') this.led.dispose();
  }
}
