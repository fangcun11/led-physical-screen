import { describe, it, expect, vi } from 'vitest';
import { bindOrbitDrag } from '../src/demo/orbitDrag.js';

function fakeTouch() {
  const handlers = new Set();
  return {
    on(type, fn) {
      expect(type).toBe('touch');
      handlers.add(fn);
      return () => handlers.delete(fn);
    },
    emit(e) { for (const h of Array.from(handlers)) h(e); },
    count: () => handlers.size,
  };
}

function fakeLed(mode = 'pbr3d') {
  let orbit = { yaw: 0, pitch: 0 };
  return {
    getCoverMode: () => mode,
    setMode(m) { mode = m; },
    orbitDrag: vi.fn((dx, dy) => {
      orbit = { yaw: orbit.yaw + dx * 0.2, pitch: orbit.pitch + dy * 0.2 };
      return { ...orbit };
    }),
    getOrbit: () => ({ ...orbit }),
  };
}

describe('bindOrbitDrag', () => {
  it('waits for the 5px drag threshold, then forwards accumulated and per-move deltas', () => {
    const touch = fakeTouch();
    const led = fakeLed('pbr3d');
    const orbit = bindOrbitDrag(touch, {}, led);
    touch.emit({ type: 'down', id: 1, clientX: 100, clientY: 100 });
    touch.emit({ type: 'move', id: 1, clientX: 102, clientY: 101 });
    expect(led.orbitDrag).not.toHaveBeenCalled();
    expect(orbit.isDragging()).toBe(false);
    touch.emit({ type: 'move', id: 1, clientX: 104, clientY: 103 }); // 5px total
    expect(led.orbitDrag).toHaveBeenCalledTimes(1);
    expect(led.orbitDrag).toHaveBeenLastCalledWith(4, 3);
    expect(orbit.isDragging()).toBe(true);
    expect(orbit.draggedSincePress()).toBe(true);
    touch.emit({ type: 'move', id: 1, clientX: 110, clientY: 98 });
    expect(led.orbitDrag).toHaveBeenLastCalledWith(6, -5);
    touch.emit({ type: 'up', id: 1, clientX: 110, clientY: 98 });
    expect(orbit.isDragging()).toBe(false);
    expect(orbit.consumeDrag()).toBe(true);
    expect(orbit.consumeDrag()).toBe(false);
    touch.emit({ type: 'move', id: 1, clientX: 200, clientY: 200 });
    expect(led.orbitDrag).toHaveBeenCalledTimes(2);
  });

  it('ignores secondary pointers and non-move events without an active pointer', () => {
    const touch = fakeTouch();
    const led = fakeLed();
    bindOrbitDrag(touch, {}, led);
    touch.emit({ type: 'move', id: 1, clientX: 50, clientY: 50 });
    touch.emit({ type: 'down', id: 1, clientX: 10, clientY: 10 });
    touch.emit({ type: 'down', id: 2, clientX: 30, clientY: 30 });
    touch.emit({ type: 'move', id: 2, clientX: 80, clientY: 80 });
    expect(led.orbitDrag).not.toHaveBeenCalled();
    touch.emit({ type: 'move', id: 1, clientX: 30, clientY: 10 });
    expect(led.orbitDrag).toHaveBeenCalledTimes(1);
  });

  it('does not orbit in 2D mode and resets drag state on cancel', () => {
    const touch = fakeTouch();
    const led = fakeLed('2d');
    const orbit = bindOrbitDrag(touch, {}, led);
    touch.emit({ type: 'down', id: 1, clientX: 0, clientY: 0 });
    touch.emit({ type: 'move', id: 1, clientX: 40, clientY: 20 });
    expect(led.orbitDrag).not.toHaveBeenCalled();
    expect(orbit.consumeDrag()).toBe(false);
    led.setMode('pbr3d');
    touch.emit({ type: 'move', id: 1, clientX: 80, clientY: 20 });
    expect(led.orbitDrag).toHaveBeenCalledTimes(1);
    touch.emit({ type: 'cancel', id: 1, clientX: 80, clientY: 20 });
    expect(orbit.isDragging()).toBe(false);
    expect(orbit.draggedSincePress()).toBe(true);
    touch.emit({ type: 'down', id: 2, clientX: 0, clientY: 0 });
    expect(orbit.draggedSincePress()).toBe(false);
  });

  it('dispose unsubscribes from touch events', () => {
    const touch = fakeTouch();
    const orbit = bindOrbitDrag(touch, {}, fakeLed());
    expect(touch.count()).toBe(1);
    orbit.dispose();
    expect(touch.count()).toBe(0);
  });
});
