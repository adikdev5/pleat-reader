// Article images: the real source behind lazy loading, photos only a page's hydration data knows,
// and agency credits removed from captions.
import { trimTrailing } from '../../shared/trim';
import { objectAt } from '../inline-json';
import type { ReaderBlock } from '../reader-types';

// Photo agency credits ("Getty Images", "Chip Somodevilla/Getty Images",
// "Photo: AP Photo") are attribution, not article text.
const AGENCY = String.raw`(?:Getty Images|AFP|AP Photo|Associated Press|Reuters|Shutterstock|Alamy|EPA(?:-EFE)?|iStock|Anadolu(?: Agency)?)`;
const CREDIT = String.raw`(?:(?:photo|image|credit|source)s?\s*:\s*)?©?\s*(?:(?:(?:[A-Z]\.|[\w'’-]+)\s+){0,3}[\w'’-]+\s*/\s*)?${AGENCY}(?:\s*(?:/|via)\s*${AGENCY})*`;
const CREDIT_ONLY = new RegExp(String.raw`^\(?${CREDIT}\)?\.?$`, 'i');
const CREDIT_EDGES = new RegExp(String.raw`^\(?${CREDIT}\)?\s+|\s+\(?${CREDIT}\)?\.?$`, 'gi');

/** The image's real address (lazy-loading attributes, srcset, picture sources), if it is a web or data URL. */
export function imageSource(image: HTMLImageElement): string | undefined {
  const lazy =
    image.getAttribute('data-src') || image.getAttribute('data-original') || image.getAttribute('data-lazy-src');
  const srcset =
    image.getAttribute('data-srcset') ||
    image.getAttribute('srcset') ||
    image.closest('picture')?.querySelector('source')?.getAttribute('srcset');
  // Commas can be part of a CDN URL. A srcset URL ends at whitespace,
  // not at its first comma; prefer the resolved/plain source when available.
  const candidate =
    lazy ||
    image.currentSrc ||
    image.getAttribute('src') ||
    (srcset && trimTrailing(srcset.trim().split(/\s+/)[0], /,/));
  if (!candidate) return;
  try {
    const url = new URL(candidate, document.baseURI);
    if (['http:', 'https:', 'data:', 'blob:'].includes(url.protocol)) return url.href;
  } catch {
    /* Invalid image URL. */
  }
}

/** Reads the JSON object assigned after `marker` in an inline script, e.g. `window.__s_data={...};`. */
function inlineScriptJson(marker: string): unknown {
  for (const script of document.querySelectorAll<HTMLScriptElement>('script:not([src])')) {
    const text = script.textContent || '';
    const assignment = text.indexOf(`${marker}=`);
    const start = assignment < 0 ? -1 : text.indexOf('{', assignment);
    const value = start < 0 ? undefined : objectAt(text, start);
    if (value !== undefined) return value;
  }
  return undefined;
}

const normalize = (text: string | null | undefined) => (text || '').replace(/\s+/g, ' ').trim();
const withoutQuery = (url: string) => url.split(/[?#]/, 1)[0];

/**
 * CNBC renders scroll-loaded photos as empty placeholders and keeps their URLs
 * in page hydration data (`window.__s_data`). The content script cannot read
 * page variables, so parse the inline script and place each photo at the
 * on-page caption that matches it.
 */
export function restoreHydratedImages(blocks: ReaderBlock[], scope: HTMLElement) {
  const data = inlineScriptJson('__s_data');
  if (!data) return;
  const sources = new Set(
    blocks.flatMap(block => (typeof block.image?.source === 'string' ? [withoutQuery(block.image.source)] : [])),
  );
  const captions = [...scope.querySelectorAll<HTMLElement>('*')].filter(element => !element.children.length);
  for (const photo of hydratedPhotos(data)) {
    const source = webAddress(photo.url);
    if (!source || !photo.caption || sources.has(withoutQuery(source))) continue;
    const caption = captions.find(element => normalize(element.textContent) === photo.caption);
    const position = caption ? firstBlockAfter(blocks, scope, caption) : -1;
    if (!caption || position < 0) continue;
    const alt = stripPhotoCredit(photo.caption, true);
    blocks.splice(position, 0, {
      text: alt || 'Image',
      heading: false,
      imageOnly: true,
      language: caption.closest('[lang]')?.getAttribute('lang') || navigator.language,
      image: { source, alt: alt || 'Image from the article' },
    });
    sources.add(withoutQuery(source));
  }
}

/** Every `{ tagName: 'image', data: { url, caption } }` anywhere in the hydration data. */
function hydratedPhotos(data: unknown): { url: string; caption: string }[] {
  const photos: { url: string; caption: string }[] = [];
  const pending: unknown[] = [data];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== 'object') continue;
    const node = value as { tagName?: unknown; data?: { url?: unknown; caption?: unknown } };
    if (node.tagName === 'image' && typeof node.data?.url === 'string' && typeof node.data.caption === 'string')
      photos.push({ url: node.data.url, caption: normalize(node.data.caption) });
    pending.push(...Object.values(value));
  }
  return photos;
}

/** The address resolved against the page, if it is a web address. */
function webAddress(url: string): string | undefined {
  try {
    const source = new URL(url, document.baseURI);
    return ['http:', 'https:'].includes(source.protocol) ? source.href : undefined;
  } catch {
    return undefined;
  }
}

/** The first text block whose text comes after the caption on the page, and not before it: where the photo goes. */
function firstBlockAfter(blocks: ReaderBlock[], scope: HTMLElement, caption: HTMLElement) {
  const before = document.createRange();
  const after = document.createRange();
  before.setStart(scope, 0);
  before.setEndBefore(caption);
  after.setStartAfter(caption);
  after.setEnd(scope, scope.childNodes.length);
  const earlier = before.toString();
  const later = after.toString();
  return blocks.findIndex(block => !block.image && later.includes(block.text) && !earlier.includes(block.text));
}

export function stripPhotoCredit(text: string, caption: boolean) {
  if (CREDIT_ONLY.test(text.trim())) return '';
  return caption ? text.replace(CREDIT_EDGES, '').trim() : text;
}
