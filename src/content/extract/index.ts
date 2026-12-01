// Page extraction for Reader view: the article's headings, paragraphs, list items, tables and
// images, in reading order, without the page's navigation, promotions and other chrome.
import { Readability } from '@mozilla/readability';
import { sentenceChunks } from '../../shared/chunks';
import type { ReaderBlock } from '../reader-types';
import { collectText, EXCLUDED } from '../targets';
import { imageSource, restoreHydratedImages, stripPhotoCredit } from './images';
import { cellAlign, inlineParts, tableCaptions } from './tables';

const SEMANTIC = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,blockquote,figcaption,table,img';
const PROMOTIONAL =
  '[role="dialog"],form,[role="navigation"],button,[role="button"],a,[class*="testimonial"],[id*="testimonial"],[class*="newsletter"],[class*="subscribe"],[class*="paywall"],[class*="pricing"],[class*="cookie"],[class*="related-"],[class*="recommend"]';
const PAGE_HEADING = 'article h1,main h1,[role="main"] h1';
const HEADING = /^H[1-6]$/;

const hasProse = (blocks: ReaderBlock[]) => blocks.some(block => !block.heading);

export function extractBlocks(): ReaderBlock[] {
  return fromBrowserReadingMode() ?? fromReadability() ?? fromPageSections();
}

/**
 * Edge's reading mode exposes its already-extracted article under these markers. Reuse it directly
 * instead of ranking the reader UI as a web page.
 */
function fromBrowserReadingMode(): ReaderBlock[] | undefined {
  const article = document.querySelector<HTMLElement>(
    '.__reading__mode__extracted__article__body,.__reading__mode__mainbody',
  );
  if (!article) return undefined;
  const blocks = extractSourceBlocks(article);
  return hasProse(blocks) ? blocks : undefined;
}

/** The article as Mozilla Readability (Firefox Reader View) finds it, with the pictures it drops put back. */
function fromReadability(): ReaderBlock[] | undefined {
  const article = new Readability(cloneForReadability(), { keepClasses: true }).parse();
  if (!article?.content) return undefined;
  const blocks = extractSourceBlocks(articleBody(article.title, article.content), false);
  addPageHeading(blocks);
  const scope = articleScope(blocks);
  if (scope) {
    restoreArticleImages(blocks, scope);
    restoreHydratedImages(blocks, scope);
  }
  return hasProse(blocks) ? blocks : undefined;
}

/**
 * Readability intentionally rejects short pages. Keep a semantic fallback for documentation, forms,
 * and other useful pages that are not articles.
 */
function fromPageSections(): ReaderBlock[] {
  const sources = new Set([
    ...document.querySelectorAll<HTMLElement>('article'),
    ...document.querySelectorAll<HTMLElement>('main,[role="main"]'),
    document.body,
  ]);
  for (const source of sources) {
    const blocks = extractSourceBlocks(source);
    if (hasProse(blocks)) return blocks;
  }
  return [];
}

/**
 * A copy of the page for Readability, which deliberately changes its input while removing page chrome.
 * Images get the source the page shows, and table cells keep their alignment, which Readability drops.
 */
function cloneForReadability(): Document {
  const clone = document.cloneNode(true) as Document;
  clone.querySelectorAll('[data-pleat-ui]').forEach(element => element.remove());
  const originals = [...document.querySelectorAll('img')].filter(image => !image.closest('[data-pleat-ui]'));
  clone.querySelectorAll('img').forEach((image, index) => {
    const original = originals[index];
    // Preserve exclusions before Readability unwraps cards and drops their classes.
    if (original.closest(`${EXCLUDED},nav,footer,aside,[class*="related-"],[class*="recommend"]`)) {
      image.remove();
      return;
    }
    const candidate = imageSource(original);
    if (candidate) image.src = candidate;
  });
  clone.querySelectorAll<HTMLTableCellElement>('td,th').forEach(cell => {
    const align = cellAlign(cell);
    if (align) cell.dataset.pleatAlign = align;
  });
  return clone;
}

/** Readability's article as a document body, starting with its title as a heading. */
function articleBody(title: string | null | undefined, content: string): HTMLElement {
  const detectedTitle = title?.trim() || document.querySelector<HTMLElement>(PAGE_HEADING)?.textContent?.trim() || '';
  const parsed = document.implementation.createHTMLDocument(detectedTitle);
  parsed.body.innerHTML = content;
  const hasTitle = [...parsed.body.querySelectorAll('h1,h2,h3,h4,h5,h6')].some(
    heading => heading.textContent?.trim() === detectedTitle,
  );
  if (detectedTitle && !hasTitle) {
    const heading = parsed.createElement('h1');
    heading.textContent = detectedTitle;
    parsed.body.prepend(heading);
  }
  return parsed.body;
}

/** Puts the page's own article heading first, if the blocks come from that article and don't have it. */
function addPageHeading(blocks: ReaderBlock[]) {
  const pageHeading = document.querySelector<HTMLElement>(PAGE_HEADING);
  if (!pageHeading) return;
  const heading = collectText(pageHeading);
  const headingScope = pageHeading.closest<HTMLElement>('article,main,[role="main"]');
  const belongsToArticle = blocks.some(
    block => !block.heading && Boolean(headingScope?.textContent?.includes(block.text)),
  );
  if (belongsToArticle && heading.text && !blocks.some(block => block.heading && block.text === heading.text))
    blocks.unshift({
      text: heading.text,
      heading: true,
      language: heading.language,
    });
}

function articleScope(blocks: ReaderBlock[]) {
  return [...document.querySelectorAll<HTMLElement>('article,main,[role="main"]')].find(element =>
    blocks.some(
      block => !block.heading && !block.image && block.text.length >= 60 && element.textContent?.includes(block.text),
    ),
  );
}

/** Readability can discard a lead picture outside the scored prose container. */
function restoreArticleImages(blocks: ReaderBlock[], scope: HTMLElement) {
  const original = extractSourceBlocks(scope);
  const sources = new Set(blocks.filter(block => block.image).map(block => block.image!.source));
  for (let index = 0; index < original.length; index++) {
    const block = original[index];
    if (!block.image || sources.has(block.image.source)) continue;
    const following = original
      .slice(index + 1)
      .find(candidate => !candidate.image && blocks.some(existing => existing.text === candidate.text));
    const preceding = original
      .slice(0, index)
      .reverse()
      .find(candidate => blocks.some(existing => existing.text === candidate.text));
    const position = following
      ? blocks.findIndex(existing => existing.text === following.text)
      : preceding
        ? blocks.findIndex(existing => existing.text === preceding.text) + 1
        : -1;
    if (position < 0) continue;
    blocks.splice(position, 0, block);
    sources.add(block.image.source);
  }
}

/** The blocks inside `source`, in reading order. Pass `requireVisible = false` for a detached document. */
function extractSourceBlocks(source: HTMLElement, requireVisible = true): ReaderBlock[] {
  const blocks: ReaderBlock[] = [];
  const { captions, captionParts } = tableCaptions(source);
  for (const element of source.querySelectorAll<HTMLElement>(SEMANTIC + ',div,span')) {
    if (captionParts.some(part => part.contains(element))) continue;
    if (!isOwnBlock(element) || (requireVisible && !isShown(element))) continue;
    if (element instanceof HTMLImageElement) blocks.push(...imageBlock(element));
    else if (element instanceof HTMLTableElement) blocks.push(...tableBlock(element, captions));
    else blocks.push(...textBlocks(element));
  }
  return blocks;
}

/** Whether `element` is read as a block of its own: not page chrome, and not part of another block. */
function isOwnBlock(element: HTMLElement): boolean {
  return !inPageChrome(element) && !insideOtherBlock(element) && !(element.matches('div,span') && isWrapper(element));
}

/** Navigation, promotions, forms and the like. Images inside links still count. */
function inPageChrome(element: HTMLElement): boolean {
  const promotional = element.matches('img') ? PROMOTIONAL.replace(',a,', ',') : PROMOTIONAL;
  return Boolean(element.closest(`${EXCLUDED},nav,footer,aside,${promotional}`));
}

/** Text inside a table or a list item, or around paragraphs, is read with them. */
function insideOtherBlock(element: HTMLElement): boolean {
  if (element.matches('table,img')) return false;
  if (element.closest('table')) return true;
  return !element.matches('li') && Boolean(element.closest('li') || element.querySelector('p,li,blockquote'));
}

/**
 * A div or span that isn't read on its own: it is inside a block, holds blocks, or sits in a div that
 * holds no blocks, which is read whole.
 */
function isWrapper(element: HTMLElement): boolean {
  const parent = element.parentElement;
  return Boolean(
    element.closest('p,li,dt,dd,blockquote,figcaption,table,h1,h2,h3,h4,h5,h6') ||
    element.querySelector(SEMANTIC + ',div') ||
    (parent?.matches('div,span') && !parent.querySelector(SEMANTIC + ',div')),
  );
}

/** Laid out on the page, and not in a site header outside the article. */
function isShown(element: HTMLElement): boolean {
  const header = element.closest('header');
  if (header && !header.closest('main,article,[role="main"]')) return false;
  return element.getClientRects().length > 0;
}

function imageBlock(image: HTMLImageElement): ReaderBlock[] {
  const source = imageUrl(image);
  if (!source) return [];
  const alt = stripPhotoCredit(image.alt.trim(), true);
  return [
    {
      text: alt || 'Image',
      heading: false,
      imageOnly: true,
      language: image.closest('[lang]')?.getAttribute('lang') || navigator.language,
      image: { source: source.href, alt: alt || 'Image from the article' },
    },
  ];
}

/** The address the image shows, if Reader view can load it. */
function imageUrl(image: HTMLImageElement): URL | undefined {
  const raw = imageSource(image);
  if (!raw) return undefined;
  try {
    const url = new URL(raw, document.baseURI);
    return ['http:', 'https:', 'data:', 'blob:'].includes(url.protocol) ? url : undefined;
  } catch {
    return undefined;
  }
}

/** The table as the page shows it: header rows, spans, alignment and inline formatting. */
function tableBlock(table: HTMLTableElement, captions: Map<HTMLTableElement, string>): ReaderBlock[] {
  const rows = [...table.rows].map(row =>
    [...row.cells].map(cell => {
      const parts = inlineParts(cell);
      return {
        text: parts.map(part => part.text).join(''),
        header: cell.tagName === 'TH',
        colspan: cell.colSpan,
        rowspan: cell.rowSpan,
        align: cellAlign(cell),
        parts,
      };
    }),
  );
  const caption = table.caption ? collectText(table.caption).text : (captions.get(table) ?? '');
  const text = [caption, ...rows.flat().map(cell => cell.text)].filter(Boolean).join(' ');
  if (!text.trim()) return [];
  return [
    {
      text,
      heading: false,
      language: collectText(table).language,
      rows,
      headRows: table.tHead?.rows.length ?? 0,
      ...(caption ? { caption } : {}),
    },
  ];
}

/** A heading, paragraph or list item, split at sentences if it is very long. */
function textBlocks(element: HTMLElement): ReaderBlock[] {
  const reading = collectText(element);
  reading.text = stripPhotoCredit(reading.text, Boolean(element.closest('figure,figcaption')));
  if (!reading.text.trim()) return [];
  if (element.matches('div,span') && reading.text.length < 60) return [];
  if (/^H[2-6]$/.test(element.tagName) && !hasProseAfter(element)) return [];
  const marker = listMarker(element);
  const heading = HEADING.test(element.tagName);
  return sentenceChunks(reading.text, reading.language).map(text => ({
    text,
    marker,
    heading,
    language: reading.language,
  }));
}

/** Whether prose follows a heading before the next one. A heading without it is usually a card label or credit. */
function hasProseAfter(heading: Element): boolean {
  for (let next = heading.nextElementSibling; next && !HEADING.test(next.tagName); next = next.nextElementSibling) {
    if (next.matches('p,ul,ol,dl,table,blockquote') || (next.textContent?.trim().length ?? 0) >= 60) return true;
  }
  return false;
}

/** The bullet or number of the list item `element` is in. */
function listMarker(element: HTMLElement): string | undefined {
  const item = element.closest('li');
  if (!item) return undefined;
  const list = item.parentElement;
  if (list?.tagName !== 'OL') return '•';
  return `${Number(list.getAttribute('start') || 1) + [...list.children].indexOf(item)}.`;
}
