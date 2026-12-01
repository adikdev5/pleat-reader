// Tables as the page shows them: inline formatting in cells, column alignment, and captions
// that papers put outside the table.
import type { InlinePart } from '../reader-types';
import { collectText, EXCLUDED } from '../targets';

/** The formatting each element gives its text; the innermost wins. */
const FORMATS: [selector: string, tag: InlinePart['tag']][] = [
  ['sup', 'sup'],
  ['sub', 'sub'],
  ['b,strong', 'b'],
  ['i,em', 'i'],
];

/** A cell's text with superscripts, subscripts, bold, italics and line breaks kept, as the page shows it. */
export function inlineParts(cell: HTMLElement): InlinePart[] {
  const parts: InlinePart[] = [];
  for (const child of cell.childNodes) addParts(parts, child);
  // One space between runs, none at the cell's edges.
  for (let i = 1; i < parts.length; i++)
    if (parts[i - 1].text.endsWith(' ') && parts[i].text.startsWith(' ')) parts[i].text = parts[i].text.slice(1);
  if (parts[0] && parts[0].tag !== 'br') parts[0].text = parts[0].text.trimStart();
  const last = parts.at(-1);
  if (last && last.tag !== 'br') last.text = last.text.trimEnd();
  return parts.filter(part => part.text);
}

/** Adds a node's text to `parts`, joining it to the last part when the formatting is the same. */
function addParts(parts: InlinePart[], node: Node, tag?: InlinePart['tag']) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node as Text).data.replace(/\s+/g, ' ');
    const last = parts.at(-1);
    if (last && last.tag === tag && tag !== 'br') last.text += text;
    else parts.push(tag ? { text, tag } : { text });
    return;
  }
  if (!(node instanceof Element) || node.matches(EXCLUDED)) return;
  if (node.matches('br')) {
    parts.push({ text: ' ', tag: 'br' });
    return;
  }
  const own = FORMATS.find(([selector]) => node.matches(selector))?.[1];
  for (const child of node.childNodes) addParts(parts, child, own ?? tag);
}

/**
 * Papers title a table outside it ("Table 1." and a caption) inside a small wrapper holding only
 * that table. That text is the table's caption, not a heading or paragraph of its own.
 */
export function tableCaptions(source: HTMLElement) {
  const captions = new Map<HTMLTableElement, string>();
  const captionParts: HTMLElement[] = [];
  for (const table of source.querySelectorAll('table')) {
    const wrapper = table.caption ? undefined : captionWrapper(table, source);
    if (!wrapper) continue;
    const leaves = textBefore(wrapper, table);
    const text = leaves
      .map(element => collectText(element).text)
      .filter(Boolean)
      .join(' ');
    if (!text) continue;
    captions.set(table, text);
    captionParts.push(...leaves);
  }
  return { captions, captionParts };
}

/** The largest element round the table that holds only it and a few hundred characters more. */
function captionWrapper(table: HTMLTableElement, source: HTMLElement): HTMLElement | undefined {
  let wrapper: HTMLElement | undefined;
  for (
    let node = table.parentElement;
    node && node !== source && !node.matches('article,main,body,[role="main"]');
    node = node.parentElement
  ) {
    if (node.querySelectorAll('table').length !== 1) break;
    if ((node.textContent ?? '').length - (table.textContent ?? '').length > 600) break;
    wrapper = node;
  }
  return wrapper;
}

/** The innermost elements in the wrapper with text before the table. */
function textBefore(wrapper: HTMLElement, table: HTMLTableElement): HTMLElement[] {
  const before = [...wrapper.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6,p,figcaption,div,span')].filter(
    element =>
      !element.contains(table) &&
      Boolean(element.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      element.textContent?.trim(),
  );
  return before.filter(element => !before.some(other => other !== element && element.contains(other)));
}

export function cellAlign(cell: HTMLTableCellElement): 'left' | 'center' | 'right' | undefined {
  const value = (cell.dataset.pleatAlign || cell.getAttribute('align') || cell.style.textAlign || '').toLowerCase();
  return value === 'center' || value === 'right' || value === 'left' ? value : undefined;
}
