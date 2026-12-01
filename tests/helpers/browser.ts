import { vi } from 'vitest';

/**
 * What Reader view and On page need from the browser and the extension under jsdom: chrome.runtime.getURL
 * (plus any other `extension` APIs a test needs), fonts that never finish loading, and a speech synthesizer
 * (`speech`, by default one that can only cancel).
 */
export function stubReaderEnvironment(
  speech: Partial<SpeechSynthesis> = { cancel: vi.fn() },
  extension: Record<string, unknown> = {},
) {
  vi.stubGlobal('speechSynthesis', speech);
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path }, ...extension });
  vi.stubGlobal(
    'FontFace',
    class {
      load() {
        return new Promise(() => {});
      }
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { add: vi.fn(), delete: vi.fn() } });
}

/** Opens every shadow root the code attaches, so a test can look inside the closed ones the views use. */
export function openShadowRoots() {
  const attach = HTMLElement.prototype.attachShadow;
  return vi.spyOn(HTMLElement.prototype, 'attachShadow').mockImplementation(function (this: HTMLElement, init) {
    return attach.call(this, { ...init, mode: 'open' });
  });
}

/** Speech utterances that only keep their text: the tests give the speech engine their own synthesizer. */
export function stubUtterances() {
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      constructor(public text: string) {}
    },
  );
}
