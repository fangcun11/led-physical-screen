import { GW, GH } from '../constants.js';

export const TOUCH_EVENTS = Object.freeze(['touch', 'tap', 'doubleTap', 'longPress']);

const DEFAULT_OPTIONS = Object.freeze({
  width: GW,
  height: GH,
  longPressMs: 520,
  doubleTapMs: 340,
  moveTolerance: 14,
  preventDefault: true,
  capturePointer: true,
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function finiteOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Logical touch panel / touch-controller model for a logical-resolution screen
 * (default 128×256; update with `setResolution` after the LED panel changes).
 *
 * - Maps DOM Pointer Events (mouse, touch, pen) to logical screen pixels.
 * - Emits raw `touch` events: down / move / up / cancel.
 * - Emits basic gestures: tap / doubleTap / longPress.
 * - Supports synthetic input with `inject()` for scripts and automated tests.
 *
 * Gesture semantics intentionally stay independent from app logic: opening a
 * menu or switching views belongs to the demo/page, not to the panel.
 */
export class TouchPanel {
  constructor(target, options = {}) {
    if (!target || typeof target.addEventListener !== 'function') {
      throw new Error('TouchPanel requires a DOM event target');
    }
    this.target = target;
    this.width = Math.max(1, Math.round(finiteOr(options.width, DEFAULT_OPTIONS.width)));
    this.height = Math.max(1, Math.round(finiteOr(options.height, DEFAULT_OPTIONS.height)));
    this.longPressMs = Math.max(0, finiteOr(options.longPressMs, DEFAULT_OPTIONS.longPressMs));
    this.doubleTapMs = Math.max(0, finiteOr(options.doubleTapMs, DEFAULT_OPTIONS.doubleTapMs));
    this.moveTolerance = Math.max(0, finiteOr(options.moveTolerance, DEFAULT_OPTIONS.moveTolerance));
    this.preventDefault = options.preventDefault !== false;
    this.capturePointer = options.capturePointer !== false;
    this._now = typeof options.now === 'function' ? options.now : () => performance.now();

    this._listeners = new Map();
    this._pointers = new Map();
    this._gesture = null;
    this._lastDownTime = null;
    this._disposed = false;

    this._onPointerDown = (e) => this._handlePointerEvent('down', e);
    this._onPointerMove = (e) => this._handlePointerEvent('move', e);
    this._onPointerUp = (e) => this._handlePointerEvent('up', e);
    this._onPointerCancel = (e) => this._handlePointerEvent('cancel', e);
    this._onContextMenu = (e) => {
      if (this.preventDefault && e && typeof e.preventDefault === 'function') e.preventDefault();
    };

    target.addEventListener('pointerdown', this._onPointerDown, { passive: false });
    target.addEventListener('pointermove', this._onPointerMove);
    target.addEventListener('pointerup', this._onPointerUp);
    target.addEventListener('pointercancel', this._onPointerCancel);
    target.addEventListener('contextmenu', this._onContextMenu);
  }

  /** Update logical screen dimensions after the LED panel resolution changes. */
  setResolution(width, height) {
    this.width = Math.max(1, Math.round(finiteOr(width, this.width)));
    this.height = Math.max(1, Math.round(finiteOr(height, this.height)));
    return { width: this.width, height: this.height };
  }

  /**
   * Subscribe to `touch` | `tap` | `doubleTap` | `longPress`.
   * Returns an unsubscribe function.
   */
  on(type, handler) {
    if (!TOUCH_EVENTS.includes(type)) throw new Error('Unknown touch event: ' + type);
    if (typeof handler !== 'function') throw new TypeError('Touch event handler must be a function');
    let bucket = this._listeners.get(type);
    if (!bucket) {
      bucket = new Set();
      this._listeners.set(type, bucket);
    }
    bucket.add(handler);
    return () => this.off(type, handler);
  }

  off(type, handler) {
    const bucket = this._listeners.get(type);
    if (!bucket) return;
    bucket.delete(handler);
    if (bucket.size === 0) this._listeners.delete(type);
  }

  /**
   * Inject a synthetic touch using logical screen coordinates.
   * `type`: 'down' | 'move' | 'up' | 'cancel'
   * `x`: 0..width-1, `y`: 0..height-1
   */
  inject(type, x, y, options = {}) {
    if (this._disposed) return null;
    if (!['down', 'move', 'up', 'cancel'].includes(type)) {
      throw new Error('Unknown touch type: ' + type);
    }
    const px = clamp(Math.floor(finiteOr(x, 0)), 0, this.width - 1);
    const py = clamp(Math.floor(finiteOr(y, 0)), 0, this.height - 1);
    const id = finiteOr(options.id, 1);
    const time = finiteOr(options.time, this._now());
    const payload = {
      type,
      x: px,
      y: py,
      nx: this.width > 1 ? px / (this.width - 1) : 0,
      ny: this.height > 1 ? py / (this.height - 1) : 0,
      clientX: px,
      clientY: py,
      id,
      pointerType: options.pointerType || 'synthetic',
      time,
    };
    return this._processPointer(type, payload, { clientX: px, clientY: py, time });
  }

  /** Remove DOM listeners, cancel pending gestures and clear subscribers. */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this._gesture && this._gesture.timer) {
      clearTimeout(this._gesture.timer);
      this._gesture.timer = null;
    }
    this._gesture = null;
    for (const id of this._pointers.keys()) this._releaseCapture(id);
    this._pointers.clear();
    this._listeners.clear();
    const target = this.target;
    target.removeEventListener('pointerdown', this._onPointerDown, { passive: false });
    target.removeEventListener('pointermove', this._onPointerMove);
    target.removeEventListener('pointerup', this._onPointerUp);
    target.removeEventListener('pointercancel', this._onPointerCancel);
    target.removeEventListener('contextmenu', this._onContextMenu);
  }

  _emit(type, payload) {
    const bucket = this._listeners.get(type);
    if (!bucket || bucket.size === 0) return;
    for (const handler of Array.from(bucket)) handler(payload);
  }

  _mapClient(clientX, clientY) {
    const rect = typeof this.target.getBoundingClientRect === 'function'
      ? this.target.getBoundingClientRect()
      : { left: 0, top: 0, width: this.width, height: this.height };
    const rectW = Math.max(1, finiteOr(rect.width, this.width));
    const rectH = Math.max(1, finiteOr(rect.height, this.height));
    const left = finiteOr(rect.left, 0);
    const top = finiteOr(rect.top, 0);
    const nx = clamp((finiteOr(clientX, left) - left) / rectW, 0, 1);
    const ny = clamp((finiteOr(clientY, top) - top) / rectH, 0, 1);
    const x = Math.min(this.width - 1, Math.floor(nx * this.width));
    const y = Math.min(this.height - 1, Math.floor(ny * this.height));
    return { x, y, nx, ny };
  }

  _handlePointerEvent(type, e) {
    if (this._disposed || !e) return;
    const id = finiteOr(e.pointerId, 0);
    const pointerType = e.pointerType || 'unknown';

    if (type === 'down') {
      if (this.preventDefault && typeof e.preventDefault === 'function') e.preventDefault();
      if (this.capturePointer && typeof this.target.setPointerCapture === 'function') {
        try { this.target.setPointerCapture(id); } catch (_) { /* ignore synthetic/mock targets */ }
      }
    }

    // Mouse hover moves are not touches; only report moves for active pointers.
    if (type === 'move' && !this._pointers.has(id)) return;
    if (type === 'up' || type === 'cancel') this._releaseCapture(id);

    const time = this._now();
    const point = this._mapClient(e.clientX, e.clientY);
    const clientX = finiteOr(e.clientX, point.x);
    const clientY = finiteOr(e.clientY, point.y);
    const payload = {
      type,
      x: point.x,
      y: point.y,
      nx: point.nx,
      ny: point.ny,
      clientX,
      clientY,
      id,
      pointerType,
      time,
    };
    const meta = { clientX, clientY, time };
    this._processPointer(type, payload, meta);
  }

  _processPointer(type, payload, meta) {
    if (type === 'move' && !this._pointers.has(payload.id)) return null;
    if (type === 'down') this._pointers.set(payload.id, payload);
    else if (type === 'up' || type === 'cancel') this._pointers.delete(payload.id);

    this._emit('touch', payload);

    if (type === 'down') this._gestureDown(payload, meta);
    else if (type === 'move') this._gestureMove(payload, meta);
    else if (type === 'up') this._gestureUp(payload, meta);
    else if (type === 'cancel') this._gestureCancel(payload, meta);
    return payload;
  }

  _gestureDown(payload, meta) {
    if (this._gesture) return; // only the primary contact drives gestures
    const g = {
      id: payload.id,
      pointerType: payload.pointerType,
      startClientX: meta.clientX,
      startClientY: meta.clientY,
      lastPoint: payload,
      moved: false,
      longPressFired: false,
      suppressTap: false,
      timer: null,
    };
    this._gesture = g;

    const isDouble = this._lastDownTime !== null &&
      payload.time >= this._lastDownTime &&
      (payload.time - this._lastDownTime) < this.doubleTapMs;
    if (isDouble) {
      this._lastDownTime = null;
      g.suppressTap = true;
      this._emit('doubleTap', { ...payload, type: 'doubleTap' });
      return;
    }

    this._lastDownTime = payload.time;
    g.timer = setTimeout(() => {
      if (this._disposed || this._gesture !== g || g.moved || g.longPressFired) return;
      g.timer = null;
      g.longPressFired = true;
      this._lastDownTime = null;
      this._emit('longPress', { ...g.lastPoint, type: 'longPress', time: this._now() });
    }, this.longPressMs);
  }

  _gestureMove(payload, meta) {
    const g = this._gesture;
    if (!g || g.id !== payload.id) return;
    g.lastPoint = payload;
    if (g.moved) return;
    const dx = meta.clientX - g.startClientX;
    const dy = meta.clientY - g.startClientY;
    if (Math.hypot(dx, dy) > this.moveTolerance) {
      g.moved = true;
      if (g.timer) {
        clearTimeout(g.timer);
        g.timer = null;
      }
    }
  }

  _gestureUp(payload) {
    const g = this._gesture;
    if (!g || g.id !== payload.id) return;
    if (g.timer) {
      clearTimeout(g.timer);
      g.timer = null;
    }
    const shouldTap = !g.moved && !g.longPressFired && !g.suppressTap;
    this._gesture = null;
    if (shouldTap) this._emit('tap', { ...payload, type: 'tap' });
  }

  _gestureCancel(payload) {
    const g = this._gesture;
    if (!g || g.id !== payload.id) return;
    if (g.timer) {
      clearTimeout(g.timer);
      g.timer = null;
    }
    this._gesture = null;
  }

  _releaseCapture(id) {
    if (!this.capturePointer || typeof this.target.releasePointerCapture !== 'function') return;
    try { this.target.releasePointerCapture(id); } catch (_) { /* ignore */ }
  }
}