import { describe, it, expect, vi, afterEach } from 'vitest';
import { TouchPanel, TOUCH_EVENTS } from '../src/input/TouchPanel.js';

function makeTarget(rect = { left: 0, top: 0, width: 128, height: 256 }) {
  const listeners = new Map();
  const captureLog = [];
  return {
    listeners,
    captureLog,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (listeners.has(type)) listeners.get(type).delete(fn);
    },
    getBoundingClientRect() {
      return rect;
    },
    setPointerCapture(id) {
      captureLog.push(['capture', id]);
    },
    releasePointerCapture(id) {
      captureLog.push(['release', id]);
    },
    dispatch(type, init = {}) {
      const ev = {
        pointerId: 1,
        pointerType: 'touch',
        clientX: 0,
        clientY: 0,
        defaultPrevented: false,
        preventDefault() {
          ev.defaultPrevented = true;
        },
        ...init,
      };
      for (const fn of Array.from(listeners.get(type) || [])) fn(ev);
      return ev;
    },
  };
}

function createPanel(rect, options = {}) {
  let now = 0;
  const target = makeTarget(rect);
  const panel = new TouchPanel(target, { now: () => now, ...options });
  return {
    target,
    panel,
    setNow(value) { now = value; },
    advanceClock(ms) { now += ms; },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('TouchPanel', () => {
  it('exports the public touch event names', () => {
    expect(TOUCH_EVENTS).toEqual(['touch', 'tap', 'doubleTap', 'longPress']);
  });

  it('maps DOM coordinates to logical pixels and normalizes them', () => {
    const { target, panel } = createPanel({ left: 100, top: 50, width: 256, height: 512 });
    const raw = [];
    panel.on('touch', (e) => raw.push(e));

    const down = target.dispatch('pointerdown', { clientX: 100, clientY: 50, pointerId: 7, pointerType: 'pen' });
    expect(down.defaultPrevented).toBe(true);
    expect(target.captureLog).toEqual([['capture', 7]]);
    expect(raw[0]).toMatchObject({
      type: 'down', x: 0, y: 0, nx: 0, ny: 0, id: 7, pointerType: 'pen',
      clientX: 100, clientY: 50,
    });

    target.dispatch('pointermove', { clientX: 355.5, clientY: 561.9, pointerId: 7 });
    expect(raw[1].type).toBe('move');
    expect(raw[1].x).toBe(127);
    expect(raw[1].y).toBe(255);
    expect(raw[1].clientX).toBe(355.5);
    expect(raw[1].clientY).toBe(561.9);
    expect(raw[1].nx).toBeCloseTo(0.998046, 5);
    expect(raw[1].ny).toBeCloseTo(0.999804, 5);

    target.dispatch('pointerup', { clientX: 355.5, clientY: 561.9, pointerId: 7 });
    expect(raw[2].type).toBe('up');
    expect(target.captureLog).toEqual([['capture', 7], ['release', 7]]);
  });

  it('clamps out-of-bounds positions to the screen edge', () => {
    const { target, panel } = createPanel();
    const events = [];
    panel.on('touch', (e) => events.push(e));

    target.dispatch('pointerdown', { clientX: -50, clientY: -20 });
    expect(events[0]).toMatchObject({ x: 0, y: 0, nx: 0, ny: 0 });
    target.dispatch('pointermove', { clientX: 999, clientY: 999 });
    expect(events[1]).toMatchObject({ x: 127, y: 255, nx: 1, ny: 1 });
  });

  it('ignores hover moves without an active pointer and emits tap on release', () => {
    const { target, panel } = createPanel();
    const raw = [];
    const taps = [];
    panel.on('touch', (e) => raw.push(e));
    panel.on('tap', (e) => taps.push(e));

    target.dispatch('pointermove', { pointerId: 99, clientX: 40, clientY: 40 });
    expect(raw).toHaveLength(0);

    target.dispatch('pointerdown', { pointerId: 3, clientX: 64, clientY: 128 });
    target.dispatch('pointerup', { pointerId: 3, clientX: 64, clientY: 128 });
    expect(raw.map((e) => e.type)).toEqual(['down', 'up']);
    expect(taps).toHaveLength(1);
    expect(taps[0]).toMatchObject({ type: 'tap', x: 64, y: 128, id: 3 });
  });

  it('emits raw multi-touch events but only recognizes gestures from the primary pointer', () => {
    const { target, panel } = createPanel();
    const raw = [];
    const taps = [];
    panel.on('touch', (e) => raw.push(e));
    panel.on('tap', (e) => taps.push(e));

    target.dispatch('pointerdown', { pointerId: 1, clientX: 10, clientY: 20 });
    target.dispatch('pointerdown', { pointerId: 2, clientX: 80, clientY: 120 });
    target.dispatch('pointermove', { pointerId: 2, clientX: 85, clientY: 125 });
    target.dispatch('pointerup', { pointerId: 2, clientX: 85, clientY: 125 });
    target.dispatch('pointerup', { pointerId: 1, clientX: 10, clientY: 20 });

    expect(raw.map((e) => [e.type, e.id])).toEqual([
      ['down', 1], ['down', 2], ['move', 2], ['up', 2], ['up', 1],
    ]);
    expect(taps).toHaveLength(1);
    expect(taps[0].id).toBe(1);
  });

  it('cancels tap and long-press after moving beyond the tolerance', () => {
    vi.useFakeTimers();
    const { target, panel, advanceClock } = createPanel();
    const taps = [];
    const longPresses = [];
    panel.on('tap', (e) => taps.push(e));
    panel.on('longPress', (e) => longPresses.push(e));

    target.dispatch('pointerdown', { clientX: 10, clientY: 10 });
    target.dispatch('pointermove', { clientX: 10, clientY: 25 }); // 15 CSS px > 14
    advanceClock(600);
    vi.advanceTimersByTime(600);
    target.dispatch('pointerup', { clientX: 10, clientY: 25 });
    expect(longPresses).toHaveLength(0);
    expect(taps).toHaveLength(0);
  });

  it('keeps tap and long-press alive for movement within tolerance', () => {
    const { target, panel } = createPanel();
    const taps = [];
    panel.on('tap', (e) => taps.push(e));
    target.dispatch('pointerdown', { clientX: 10, clientY: 10 });
    target.dispatch('pointermove', { clientX: 10, clientY: 24 }); // 14 CSS px == tolerance
    target.dispatch('pointerup', { clientX: 10, clientY: 24 });
    expect(taps).toHaveLength(1);
  });

  it('fires longPress after the hold threshold once and suppresses the following tap', () => {
    vi.useFakeTimers();
    const { target, panel, advanceClock } = createPanel();
    const events = [];
    panel.on('longPress', (e) => events.push(e));
    panel.on('tap', (e) => events.push(e));
    panel.on('doubleTap', (e) => events.push(e));

    target.dispatch('pointerdown', { clientX: 64, clientY: 100 });
    advanceClock(519);
    vi.advanceTimersByTime(519);
    expect(events).toHaveLength(0);
    advanceClock(1);
    vi.advanceTimersByTime(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'longPress', x: 64, y: 100 });

    target.dispatch('pointerup', { clientX: 64, clientY: 100 });
    expect(events.map((e) => e.type)).toEqual(['longPress']);

    // Long press resets double-tap tracking.
    advanceClock(10);
    target.dispatch('pointerdown', { clientX: 64, clientY: 100 });
    target.dispatch('pointerup', { clientX: 64, clientY: 100 });
    expect(events.map((e) => e.type)).toEqual(['longPress', 'tap']);
  });

  it('fires doubleTap on the second press and does not schedule longPress for it', () => {
    vi.useFakeTimers();
    const { target, panel, advanceClock } = createPanel();
    const events = [];
    panel.on('tap', (e) => events.push(e));
    panel.on('doubleTap', (e) => events.push(e));
    panel.on('longPress', (e) => events.push(e));

    target.dispatch('pointerdown', { clientX: 30, clientY: 40 });
    advanceClock(50);
    target.dispatch('pointerup', { clientX: 30, clientY: 40 });
    advanceClock(150); // second down 200ms after first down (< 340ms)
    target.dispatch('pointerdown', { clientX: 30, clientY: 40 });
    expect(events.map((e) => e.type)).toEqual(['tap', 'doubleTap']);
    target.dispatch('pointerup', { clientX: 30, clientY: 40 });
    advanceClock(600);
    vi.advanceTimersByTime(600);
    expect(events.map((e) => e.type)).toEqual(['tap', 'doubleTap']);
  });

  it('does not treat two slow presses as doubleTap', () => {
    const { target, panel, advanceClock } = createPanel();
    const events = [];
    panel.on('tap', (e) => events.push(e));
    panel.on('doubleTap', (e) => events.push(e));

    target.dispatch('pointerdown', { clientX: 30, clientY: 40 });
    target.dispatch('pointerup', { clientX: 30, clientY: 40 });
    advanceClock(340);
    target.dispatch('pointerdown', { clientX: 30, clientY: 40 });
    target.dispatch('pointerup', { clientX: 30, clientY: 40 });
    expect(events.map((e) => e.type)).toEqual(['tap', 'tap']);
  });

  it('supports synthetic injection with logical coordinates and gestures', () => {
    const { panel } = createPanel();
    const raw = [];
    const taps = [];
    panel.on('touch', (e) => raw.push(e));
    panel.on('tap', (e) => taps.push(e));

    expect(panel.inject('move', 10, 20)).toBeNull(); // no active contact
    const down = panel.inject('down', 10, 20, { id: 5 });
    expect(down).toMatchObject({
      type: 'down', x: 10, y: 20, id: 5, pointerType: 'synthetic',
    });
    expect(down.nx).toBeCloseTo(10 / 127, 6);
    expect(down.ny).toBeCloseTo(20 / 255, 6);

    panel.inject('move', 11.9, 20.9, { id: 5 });
    expect(raw[1]).toMatchObject({ type: 'move', x: 11, y: 20 });
    panel.inject('up', 12, 21, { id: 5 });
    expect(taps).toHaveLength(1);
    expect(taps[0]).toMatchObject({ type: 'tap', x: 12, y: 21, id: 5 });
  });

  it('unsubscribes cleanly and dispose removes listeners and pending timers', () => {
    vi.useFakeTimers();
    const { target, panel, advanceClock } = createPanel();
    const calls = [];
    const off = panel.on('tap', (e) => calls.push(e));
    panel.on('longPress', (e) => calls.push(e));

    off();
    target.dispatch('pointerdown', { clientX: 5, clientY: 5 });
    target.dispatch('pointerup', { clientX: 5, clientY: 5 });
    expect(calls).toHaveLength(0);

    target.dispatch('pointerdown', { clientX: 5, clientY: 5 });
    panel.dispose();
    advanceClock(600);
    vi.advanceTimersByTime(600);
    expect(calls).toHaveLength(0);

    target.dispatch('pointerdown', { clientX: 5, clientY: 5 });
    target.dispatch('pointerup', { clientX: 5, clientY: 5 });
    expect(calls).toHaveLength(0);
    expect(() => panel.inject('down', 1, 1)).not.toThrow();
  });

  it('rejects invalid event names and injection types', () => {
    const { panel } = createPanel();
    expect(() => panel.on('nope', () => {})).toThrow(/Unknown touch event/);
    expect(() => panel.on('tap', null)).toThrow(/must be a function/);
    expect(() => panel.inject('hover', 1, 1)).toThrow(/Unknown touch type/);
  });

  it('setResolution updates logical mapping for a new resolution', () => {
    const { target, panel } = createPanel({ left: 0, top: 0, width: 200, height: 200 });
    const raw = [];
    panel.on('touch', (e) => raw.push(e));
    expect(panel.setResolution(256, 256)).toEqual({ width: 256, height: 256 });
    target.dispatch('pointerdown', { clientX: 100, clientY: 50, pointerId: 3 });
    target.dispatch('pointerup', { clientX: 100, clientY: 50, pointerId: 3 });
    expect(raw[0]).toMatchObject({ type: 'down', x: 128, y: 64 });
    expect(raw[1]).toMatchObject({ type: 'up', x: 128, y: 64 });
    expect(panel.setResolution(64, 128)).toEqual({ width: 64, height: 128 });
    target.dispatch('pointerdown', { clientX: 100, clientY: 50, pointerId: 4 });
    expect(raw[2]).toMatchObject({ type: 'down', x: 32, y: 32 });
  });
});