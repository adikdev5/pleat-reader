// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { touchGestures } from '../src/content/touch';

let remove: (() => void) | undefined;
afterEach(() => {
  remove?.();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
function pointer(type: string, x: number, y: number, target: EventTarget = document, extra = {}) {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: x, clientY: y }, extra);
  target.dispatchEvent(event);
}

/** A button on the page that calls `click` when clicked. */
function clickableButton(click: () => void) {
  const button = document.createElement('button');
  document.body.append(button);
  button.onclick = click;
  return button;
}

// @feature TOUCH-01
it('preserves taps and keyboard clicks but suppresses a drag-generated click', () => {
  const move = vi.fn(),
    click = vi.fn();
  remove = touchGestures(document, { move });
  const button = clickableButton(click);
  pointer('pointerdown', 10, 10, button);
  pointer('pointerup', 13, 12, button);
  button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(move).not.toHaveBeenCalled();
  expect(click).toHaveBeenCalledOnce();
  pointer('pointerdown', 10, 10, button);
  pointer('pointermove', 10, 50, button);
  pointer('pointerup', 10, 80, button);
  button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(move).toHaveBeenCalledOnce();
  expect(click).toHaveBeenCalledOnce();
  button.click();
  expect(click).toHaveBeenCalledTimes(2);
});
// @feature TOUCH-01
it('ignores toolbar gestures, including a fresh tap after scrolling', () => {
  const move = vi.fn(),
    click = vi.fn();
  const toolbar = document.createElement('button');
  toolbar.dataset.pleatUi = '';
  document.body.append(toolbar);
  toolbar.onclick = click;
  remove = touchGestures(document, { move, ignore: e => (e.target as Element)?.hasAttribute?.('data-pleat-ui') });
  pointer('pointerdown', 0, 0);
  pointer('pointermove', 0, 30);
  pointer('pointerup', 0, 50);
  pointer('pointerdown', 0, 0, toolbar);
  pointer('pointerup', 0, 0, toolbar);
  toolbar.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(move).toHaveBeenCalledOnce();
  expect(click).toHaveBeenCalledOnce();
});
// @feature TOUCH-02
it('navigates only a deliberate horizontal swipe and cancels multitouch', () => {
  const swipe = vi.fn();
  remove = touchGestures(document, { move: vi.fn(), swipe });
  pointer('pointerdown', 100, 10);
  pointer('pointerup', 10, 15);
  expect(swipe).toHaveBeenCalledWith(1);
  pointer('pointerdown', 0, 0);
  pointer('pointerup', 0, 100);
  pointer('pointerdown', 100, 10);
  pointer('pointerdown', 120, 20, document, { pointerId: 2, isPrimary: false });
  pointer('pointerup', 0, 10);
  expect(swipe).toHaveBeenCalledOnce();
});
// @feature TOUCH-01
it('activates a short tap once, suppresses the duplicate browser click and leaves long presses alone', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const tap = vi.fn(() => true),
    click = vi.fn();
  remove = touchGestures(document, { move: vi.fn(), tap });
  const button = clickableButton(click);
  pointer('pointerdown', 10, 10, button);
  clock.mockReturnValue(80);
  pointer('pointerup', 10, 10, button);
  button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(tap).toHaveBeenCalledOnce();
  expect(click).not.toHaveBeenCalled();
  pointer('pointerdown', 10, 10, button);
  clock.mockReturnValue(900);
  pointer('pointerup', 10, 10, button);
  expect(tap).toHaveBeenCalledOnce();
});
