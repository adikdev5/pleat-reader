/** What the side panel shows for the active tab: Contents when ready, otherwise why not. */
export type Connection =
  | 'checking'
  | 'loading'
  | 'ready'
  | 'stale'
  | 'unavailable'
  | 'restricted'
  | 'pdf'
  | 'no-pdf'
  | 'no-text'
  | 'no-captions'
  | 'not-ready'
  | 'video-feed';

/** Browser stores, where extensions can't run. */
const STORES = ['chrome.google.com', 'chromewebstore.google.com'];

/**
 * What a tab's address allows before connecting: a store page can't be read, a PDF opens in the PDF
 * reader, and only web pages and Pleat Reader's own PDF reader (`readerPage`) have a page to connect to.
 */
export function tabKind(url: string, readerPage: string): 'restricted' | 'pdf' | 'unavailable' | 'page' {
  const web = /^https?:/.test(url);
  if (web && STORES.includes(new URL(url).hostname)) return 'restricted';
  // Pleat Reader's own PDF tab answers the panel itself, as a page's content script does.
  const pdfReader = url.split(/[?#]/)[0] === readerPage;
  if (!pdfReader && /\.pdf(?:[?#]|$)/i.test(url)) return 'pdf';
  return web || pdfReader ? 'page' : 'unavailable';
}
