// Whole paragraphs of the live page, each with its element, for the Contents map. Readability
// picks the article from a copy of the page, so every candidate element on the live page is
// marked first; the marks survive into Readability's output and lead back to the live elements.
import { Readability } from '@mozilla/readability';
import type { SourceBlock } from '../map';
import { collectText, EXCLUDED } from './targets';

export interface PageUnit {
  element: HTMLElement;
  block: SourceBlock;
}

/** @internal Exported for tests. */
export const UNIT_MARK = 'data-pleat-b';
const CANDIDATES = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,blockquote,figcaption,pre';
const SKIPPED = `${EXCLUDED},[data-pleat-ui],nav,footer,aside,[role="navigation"],[role="complementary"]`;

export function extractUnits(doc: Document = document): { title: string; units: PageUnit[] } {
  clearUnitMarks(doc);
  const live = [...doc.body.querySelectorAll<HTMLElement>(CANDIDATES)].filter(element => !element.closest(SKIPPED));
  live.forEach((element, index) => element.setAttribute(UNIT_MARK, String(index)));
  let title = '';
  let chosen: HTMLElement[] = [];
  try {
    const clone = doc.cloneNode(true) as Document;
    clone.querySelectorAll('[data-pleat-ui]').forEach(element => element.remove());
    const article = new Readability(clone, { keepClasses: true }).parse();
    title = article?.title?.trim() ?? '';
    if (article?.content) {
      const parsed = doc.implementation.createHTMLDocument('');
      parsed.body.innerHTML = article.content;
      // Readability's copy has no layout, so it keeps what the page's own styles hide, like the
      // search results YouTube keeps in the page after moving on. Only what shows is the article.
      chosen = [...parsed.body.querySelectorAll(`[${UNIT_MARK}]`)]
        .map(element => live[Number(element.getAttribute(UNIT_MARK))])
        .filter(element => element?.getClientRects().length);
    }
  } catch {
    /* Readability can throw on unusual pages; the semantic fallback below still works. */
  }
  // A leading page h1 that Readability dropped still names the article.
  const pageHeading = doc.querySelector<HTMLElement>('article h1,main h1,[role="main"] h1');
  if (
    pageHeading?.hasAttribute(UNIT_MARK) &&
    chosen.length &&
    !chosen.includes(pageHeading) &&
    // eslint-disable-next-line sonarjs/bitwise-operators -- compareDocumentPosition returns a bit mask
    pageHeading.compareDocumentPosition(chosen[0]) & Node.DOCUMENT_POSITION_FOLLOWING
  )
    chosen.unshift(pageHeading);
  let units = toUnits(leaves(chosen));
  if (textLength(units) < 200) {
    // Readability rejects short pages. Fall back to the main content area's own blocks.
    const scope =
      doc.querySelector<HTMLElement>('main,[role="main"]') ?? doc.querySelector<HTMLElement>('article') ?? doc.body;
    units = toUnits(leaves(live.filter(element => scope.contains(element) && element.getClientRects().length > 0)));
  }
  return { title: title || doc.title, units };
}

export function clearUnitMarks(doc: Document = document) {
  doc.querySelectorAll(`[${UNIT_MARK}]`).forEach(element => element.removeAttribute(UNIT_MARK));
}

/** Keeps the innermost blocks: the paragraphs inside a blockquote or list item, not both. */
function leaves(elements: HTMLElement[]) {
  const set = new Set(elements);
  return elements.filter(
    element => ![...element.querySelectorAll<HTMLElement>(`[${UNIT_MARK}]`)].some(inner => set.has(inner)),
  );
}

function toUnits(elements: HTMLElement[]): PageUnit[] {
  const units: PageUnit[] = [];
  for (const element of elements) {
    const { text, language } = collectText(element);
    if (!text.trim()) continue;
    const heading = /^H([1-6])$/.exec(element.tagName);
    const item = element.closest('li');
    const block: SourceBlock = heading
      ? { kind: 'heading', level: Number(heading[1]), text, language }
      : item
        ? { kind: 'list-item', ordered: item.parentElement?.tagName === 'OL', text, language }
        : { kind: 'paragraph', text, language };
    units.push({ element, block });
  }
  return units;
}

const textLength = (units: PageUnit[]) =>
  units.reduce((sum, unit) => sum + (unit.block.kind === 'heading' ? 0 : unit.block.text.length), 0);
