// What the AI is called on screen. In Google Chrome both choices are Gemini (on-device is Gemini
// Nano, the key is Gemini), so the panel and page say Gemini. Other Chromium browsers (Edge, Brave,
// Opera, Vivaldi) run other on-device models, so there it stays "AI".

type Brands = { brands?: { brand: string }[] };

/** "Gemini" in Google Chrome, "AI" elsewhere. */
export const aiName = isGoogleChrome() ? 'Gemini' : 'AI';

/** The name mid-sentence: "Gemini", or "the AI". */
export const theAi = aiName === 'Gemini' ? 'Gemini' : 'the AI';

/** The name starting a sentence: "Gemini", or "The AI". */
export const TheAi = aiName === 'Gemini' ? 'Gemini' : 'The AI';

/** In Chrome, small spots (tags, compact buttons) show the Gemini sparkle instead of the word. */
export const showLogo = aiName === 'Gemini';

let logos = 0;

/** The Gemini sparkle as inline SVG. Each copy gets its own gradient id, since a hidden copy's gradient can't be shared. */
export function geminiLogo(size: number): string {
  const id = `gemini-logo-${++logos}`;
  return `<svg class="gemini-logo" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24"><defs><linearGradient id="${id}" x1="0" y1="24" x2="24" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#4796E3"/><stop offset=".55" stop-color="#9177C7"/><stop offset="1" stop-color="#CA6673"/></linearGradient></defs><path fill="url(#${id})" d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81"/></svg>`;
}

function isGoogleChrome(): boolean {
  const data = (navigator as Navigator & { userAgentData?: Brands }).userAgentData;
  // Only Google Chrome lists the "Google Chrome" brand; others list Chromium plus their own.
  if (data?.brands) return data.brands.some(entry => entry.brand === 'Google Chrome');
  // No client hints on insecure pages: fall back to the user-agent string, which other browsers mark.
  const agent = navigator.userAgent;
  return (
    / Chrome\//.test(agent) && !/ (Edg|OPR|YaBrowser|Vivaldi|SamsungBrowser)\//.test(agent) && !('brave' in navigator)
  );
}
