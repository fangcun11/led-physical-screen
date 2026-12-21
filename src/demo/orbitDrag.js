/**
 * 3D orbit drag binder for demos.
 * Listens to raw TouchPanel `touch` events and forwards CSS-pixel drags to
 * `led.orbitDrag(dx, dy)` once movement passes a small threshold (default 5 px).
 * Only active while cover mode is `pbr3d`; taps/long-press keep working otherwise.
 */
export function bindOrbitDrag(touch, canvas, led, options = {}) {
  const startPx = Number.isFinite(Number(options.startPx)) ? Math.max(0, Number(options.startPx)) : 5;
  let activeId = null;
  let lastX = 0;
  let lastY = 0;
  let accX = 0;
  let accY = 0;
  let dragging = false;
  let draggedSinceDown = false;

  const is3D = () => typeof led.getCoverMode === 'function' && led.getCoverMode() === 'pbr3d';

  const off = touch.on('touch', (e) => {
    if (!e) return;
    if (e.type === 'down') {
      if (activeId !== null) return;
      activeId = e.id;
      lastX = Number.isFinite(e.clientX) ? e.clientX : 0;
      lastY = Number.isFinite(e.clientY) ? e.clientY : 0;
      accX = 0;
      accY = 0;
      dragging = false;
      draggedSinceDown = false;
      return;
    }
    if (activeId === null || e.id !== activeId) return;
    if (e.type === 'move') {
      const x = Number.isFinite(e.clientX) ? e.clientX : lastX;
      const y = Number.isFinite(e.clientY) ? e.clientY : lastY;
      const dx = x - lastX;
      const dy = y - lastY;
      lastX = x;
      lastY = y;
      if (!is3D()) return;
      if (!dragging) {
        accX += dx;
        accY += dy;
        if (Math.hypot(accX, accY) >= startPx) {
          dragging = true;
          draggedSinceDown = true;
          led.orbitDrag(accX, accY);
          accX = 0;
          accY = 0;
        }
      } else {
        draggedSinceDown = true;
        led.orbitDrag(dx, dy);
      }
    } else if (e.type === 'up' || e.type === 'cancel') {
      activeId = null;
      dragging = false;
    }
  });

  return {
    isDragging: () => dragging,
    draggedSincePress: () => draggedSinceDown,
    consumeDrag() {
      const v = draggedSinceDown;
      draggedSinceDown = false;
      return v;
    },
    dispose() {
      off();
    },
  };
}
