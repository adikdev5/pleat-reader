// Reader view's keys: Escape closes what is on top, the arrow keys move between blocks, space plays
// a video, and Tab stays inside Reader view while it is open.
import type { Settings } from '../shared/settings';

/** What the keys need from Reader view. */
export interface KeyView {
  readonly root: ShadowRoot;
  /** On a video, space plays and pauses it. */
  readonly video: boolean;
  settings(): Settings;
  /** Closes what is open on top of the text (a peek card, Reading settings, Points); false if nothing was. */
  closeTop(from: Node): boolean;
  close(): void;
  toggleVideo(): void;
  /** Moves to another block and reads it. */
  go(to: -1 | 1 | 'first' | 'last'): void;
}

/** Where each key moves: a step back or forward, or the first or last block. */
const MOVES = new Map<string, -1 | 1 | 'first' | 'last'>([
  ['ArrowDown', 1],
  ['PageDown', 1],
  ['ArrowUp', -1],
  ['PageUp', -1],
  ['Home', 'first'],
  ['End', 'last'],
]);

const FOCUSABLE =
  'button:not(:disabled):not([hidden]):not([tabindex="-1"]),input:not(:disabled),select:not(:disabled),[tabindex="0"]';

const handled = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

const editing = (target: EventTarget | undefined) =>
  target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;

/** The keydown listener for Reader view's shadow root. */
export function readerKeys(view: KeyView) {
  return (event: KeyboardEvent) => {
    const target = event.composedPath()[0];
    if (event.key === 'Escape') {
      handled(event);
      if (!view.closeTop(target as Node)) view.close();
    } else if (event.key === 'Tab') keepFocusInside(view.root, event);
    else if (editing(target)) return;
    // On a video, space plays and pauses it, as on YouTube (buttons keep space for pressing).
    else if (view.video && event.key === ' ' && !(target instanceof HTMLButtonElement)) {
      handled(event);
      view.toggleVideo();
    } else {
      const move = MOVES.get(event.key);
      if (move === undefined || view.settings().readerLayout === 'scroll') return;
      handled(event);
      view.go(move);
    }
  };
}

/** Tab from the last control goes to the first, and Shift+Tab from the first to the last. */
function keepFocusInside(root: ShadowRoot, event: KeyboardEvent) {
  const controls = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(control => !control.closest('[hidden]'));
  const current = controls.indexOf(root.activeElement as HTMLElement);
  if (event.shiftKey && current <= 0) {
    event.preventDefault();
    controls.at(-1)?.focus();
  } else if (!event.shiftKey && current === controls.length - 1) {
    event.preventDefault();
    controls[0]?.focus();
  }
}
