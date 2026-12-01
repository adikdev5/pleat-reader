/** Observe touch/pen gestures without preventing native scrolling or zooming. */
export function touchGestures(
  surface: Document | HTMLElement,
  options: {
    ignore?: (event: PointerEvent) => boolean;
    move: () => void;
    swipe?: (direction: number) => void;
    tap?: (event: PointerEvent) => boolean;
  },
) {
  let start: { id: number; x: number; y: number; time: number; moved: boolean } | undefined;
  let suppressUntil = 0;
  const down = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' || !event.pointerType) return;
    if (!event.isPrimary) {
      if (start) options.move();
      start = undefined;
      suppressUntil = performance.now() + 800;
      return;
    }
    suppressUntil = 0;
    if (options.ignore?.(event)) return;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now(), moved: false };
  };
  const move = (event: PointerEvent) => {
    if (!start || start.id !== event.pointerId) return;
    if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) {
      start.moved = true;
      options.move();
    }
  };
  const up = (event: PointerEvent) => {
    if (!start || start.id !== event.pointerId) return;
    move(event);
    const dx = event.clientX - start.x,
      dy = event.clientY - start.y;
    if (start.moved) suppressUntil = performance.now() + 800;
    if (start.moved && Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && performance.now() - start.time < 700)
      options.swipe?.(dx < 0 ? 1 : -1);
    // Activate short taps directly; mobile browsers may omit the compatibility
    // click after a swipe. Suppress any later native click to avoid double toggles.
    if (!start.moved && performance.now() - start.time < 500 && options.tap?.(event))
      suppressUntil = performance.now() + 800;
    start = undefined;
  };
  const cancel = () => {
    if (start) {
      options.move();
      suppressUntil = performance.now() + 800;
    }
    start = undefined;
  };
  const click = (event: Event) => {
    if ((event as MouseEvent).detail && performance.now() < suppressUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  const listeners = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel };
  for (const [type, listener] of Object.entries(listeners))
    surface.addEventListener(type, listener as EventListener, { capture: true, passive: true });
  surface.addEventListener('click', click, true);
  return () => {
    for (const [type, listener] of Object.entries(listeners))
      surface.removeEventListener(type, listener as EventListener, true);
    surface.removeEventListener('click', click, true);
  };
}
