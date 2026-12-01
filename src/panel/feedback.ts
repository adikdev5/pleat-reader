// The footer's Feedback link starts an email to support with three facts at its foot: the
// version, the browser and the reading mode. The reader sees them in the email before sending,
// and can delete them. The page address is never put in; the reader adds it if they want to.

export type ReadingModeLabel = 'Off' | 'On page' | 'Reader view';

interface Brand {
  brand: string;
  version: string;
}

const SUPPORT_EMAIL = 'support@pleatreader.com';

/** "chrome-131" or "edge-131", from the browser's brands, or its user agent as a fallback. */
export function browserName(nav: { userAgent: string; userAgentData?: { brands: Brand[] } }): string {
  const brands = nav.userAgentData?.brands ?? [];
  const edge = brands.find(b => b.brand === 'Microsoft Edge');
  if (edge) return `edge-${edge.version}`;
  const chrome = brands.find(b => b.brand === 'Google Chrome' || b.brand === 'Chromium');
  if (chrome) return `chrome-${chrome.version}`;
  // Edge's user agent names Chrome too, so look for Edge first.
  const edgeUa = nav.userAgent.match(/\bEdg\/(\d+)/);
  if (edgeUa) return `edge-${edgeUa[1]}`;
  const chromeUa = nav.userAgent.match(/\bChrome\/(\d+)/);
  return chromeUa ? `chrome-${chromeUa[1]}` : 'unknown';
}

export function feedbackUrl(version: string, browser: string, mode: ReadingModeLabel): string {
  const params = new URLSearchParams({
    subject: 'Pleat Reader feedback',
    body: `\n\n---\nPleat Reader ${version} · ${browser} · reading mode: ${mode}`,
  });
  // mailto: wants %20 for spaces, not URLSearchParams' +.
  return `mailto:${SUPPORT_EMAIL}?${params.toString().replaceAll('+', '%20')}`;
}
