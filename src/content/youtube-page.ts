// Runs inside YouTube's own page (not Pleat Reader's isolated world) from the first moment, so it
// sees the caption replies the player receives. YouTube answers caption requests only when they
// carry a token that its player makes, so asking YouTube directly returns nothing; reading the
// player's own reply is the reliable way. Nothing is changed: the player gets every reply as before,
// and a copy goes to Pleat Reader's content script as a window message.

export interface CaptionsMessage {
  source: typeof CAPTIONS_MESSAGE;
  type: 'captions';
  video: string;
  url: string;
  text: string;
}

export interface AskMessage {
  source: typeof CAPTIONS_MESSAGE;
  type: 'ask';
  video: string;
}

/** Marks a window message as one between this script and Pleat Reader's content script. */
export const CAPTIONS_MESSAGE = 'pleat-captions';

export function relayCaptions(win: Window & typeof globalThis = window) {
  const latest = new Map<string, { url: string; text: string }>();
  const post = (video: string, found: { url: string; text: string }) =>
    win.postMessage(
      { source: CAPTIONS_MESSAGE, type: 'captions', video, ...found } satisfies CaptionsMessage,
      win.location.origin,
    );
  const share = (url: string, text: string) => {
    if (!text.trim()) return;
    let video: string | null = null;
    try {
      video = new URL(url, win.location.href).searchParams.get('v');
    } catch {
      /* Not a caption address. */
    }
    if (!video) return;
    // Keep the last few videos only: YouTube navigates between videos without reloading.
    latest.delete(video);
    latest.set(video, { url, text });
    if (latest.size > 5) latest.delete(latest.keys().next().value!);
    post(video, { url, text });
  };
  const isCaptions = (url: string) => url.includes('/api/timedtext');

  const addresses = new WeakMap<XMLHttpRequest, string>();
  const { open, send } = win.XMLHttpRequest.prototype;
  win.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
    addresses.set(this, String(args[1]));
    return (open as (...rest: unknown[]) => void).apply(this, args);
  };
  win.XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, ...args: unknown[]) {
    const url = addresses.get(this);
    if (url && isCaptions(url))
      this.addEventListener('load', () => {
        try {
          if (this.responseType === '' || this.responseType === 'text') share(url, this.responseText);
        } catch {
          /* Unreadable reply. */
        }
      });
    return (send as (...rest: unknown[]) => void).apply(this, args);
  };

  const fetch = win.fetch;
  win.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
    const reply = fetch.apply(this, args);
    const [input] = args;
    const url = typeof input === 'object' && 'url' in input ? input.url : String(input);
    if (isCaptions(url))
      void reply
        .then(response => response.clone().text())
        .then(text => share(url, text))
        .catch(() => {});
    return reply;
  };

  // Pleat Reader's content script asks when the side panel opens after the player has loaded captions.
  win.addEventListener('message', event => {
    const data = event.data as Partial<AskMessage> | undefined;
    if (event.source !== win || data?.source !== CAPTIONS_MESSAGE || data.type !== 'ask' || !data.video) return;
    const found = latest.get(data.video);
    if (found) post(data.video, found);
  });
}
