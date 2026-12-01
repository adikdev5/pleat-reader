// What can be read on a page: the block under the pointer, the next or previous block, and a
// block's text with a range on the page for each word.

export interface ReadingText {
  text: string;
  words: { start: number; end: number; range: Range }[];
  language: string;
}

/** Where a character of the collected text is on the page. */
interface Position {
  node: Text;
  offset: number;
}

export const EXCLUDED =
  'script,style,noscript,textarea,input,select,pre,code,svg,math,[hidden],[aria-hidden="true"],[contenteditable]:not([contenteditable="false"]),[data-pleat-ui]';

const PAGE_SECTION = 'main,article,section,nav,header,footer';
const HOLDS_BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,table,div';

const READING_BLOCK = 'p,h1,h2,h3,h4,h5,h6,[role="heading"],li,dt,dd';

/** Explicit pointing can select any visible text block. */
export function targetPath(target: EventTarget | null): HTMLElement[] {
  if (!(target instanceof Element) || target.closest(EXCLUDED)) return [];
  const node = target.closest<HTMLElement>('p,h1,h2,h3,h4,h5,h6,[role="heading"],li,dt,dd,blockquote,figcaption,td,th');
  if (node && readable(node)) return [node];
  const box = textBoxAround(target);
  if (box) return [box];
  return target instanceof HTMLElement &&
    !target.matches(`${PAGE_SECTION},body,html`) &&
    !target.querySelector(HOLDS_BLOCKS) &&
    readable(target)
    ? [target]
    : [];
}

function readable(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && Boolean(element.textContent?.trim());
}

/**
 * Text outside the usual blocks (a `div` or `span` of its own): the nearest element up from the target that shows
 * text, stopping at a page section or anything holding blocks.
 */
function textBoxAround(target: Element): HTMLElement | undefined {
  for (
    let candidate: HTMLElement | null = target instanceof HTMLElement ? target : target.parentElement;
    candidate && candidate !== document.body;
    candidate = candidate.parentElement
  ) {
    if (candidate.matches(PAGE_SECTION) || candidate.querySelector(HOLDS_BLOCKS)) return undefined;
    if (isTextBox(candidate)) return candidate;
  }
  return undefined;
}

/** Visible text in a box of its own: not inline, unless nothing but the body holds it. */
function isTextBox(candidate: HTMLElement) {
  if (!readable(candidate) || getComputedStyle(candidate).visibility === 'hidden') return false;
  return (
    getComputedStyle(candidate).display !== 'inline' ||
    !candidate.parentElement ||
    candidate.parentElement === document.body
  );
}

const stepTarget = (node: HTMLElement) =>
  !(node.matches('p') && node.closest('li')) &&
  !node.closest(`${EXCLUDED},nav,aside,footer`) &&
  readable(node) &&
  getComputedStyle(node).visibility !== 'hidden';
const readingBlocks = (scope: ParentNode) => [...scope.querySelectorAll<HTMLElement>(READING_BLOCK)];

export function nextReadingBlock(current: HTMLElement): HTMLElement | undefined {
  const scope = current.closest('main,[role="main"]') ?? current.closest('article') ?? document.body;
  return readingBlocks(scope).find(
    node =>
      Boolean(current.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      !current.contains(node) &&
      stepTarget(node),
  );
}

/** The block before `current`, the way nextReadingBlock would reach it: a nested list item gives way to the item holding it. */
export function previousReadingBlock(current: HTMLElement): HTMLElement | undefined {
  const scope = current.closest('main,[role="main"]') ?? current.closest('article') ?? document.body;
  let found = readingBlocks(scope)
    .reverse()
    .find(
      node =>
        Boolean(current.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING) &&
        !node.contains(current) &&
        stepTarget(node),
    );
  for (
    let outer = found?.parentElement?.closest<HTMLElement>(READING_BLOCK);
    found && outer && scope.contains(outer) && !outer.contains(current);
    outer = outer.parentElement?.closest<HTMLElement>(READING_BLOCK)
  ) {
    if (stepTarget(outer)) found = outer;
  }
  return found;
}

/** With nothing outlined, stepping starts from the first block on screen (or the last, going up). */
export function visibleReadingBlock(last = false): HTMLElement | undefined {
  const scope =
    document.querySelector<HTMLElement>('main,[role="main"]') ?? document.querySelector('article') ?? document.body;
  const blocks = readingBlocks(scope).filter(node => {
    const rect = node.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < innerHeight && stepTarget(node);
  });
  return last ? blocks.at(-1) : blocks[0];
}

/** The text an element shows (or the part of it `selection` covers), with a range on the page for each word. */
export function collectText(element: HTMLElement, selection?: Range): ReadingText {
  const language = readingLanguage(element);
  const collector = new TextCollector(element, selection);
  collector.visit(element);
  return { text: collector.text.trimEnd(), words: collector.words(language), language };
}

/** The element's `lang`, or the browser's language when it has none Intl knows. */
function readingLanguage(element: HTMLElement) {
  const language = element.closest('[lang]')?.getAttribute('lang') || navigator.language;
  try {
    return Intl.getCanonicalLocales(language)[0];
  } catch {
    return navigator.language;
  }
}

/**
 * Walks an element's shown text, with runs of white space as one space and a space between blocks. Each character
 * keeps its place on the page, so each word can get a range.
 */
class TextCollector {
  text = '';

  /** One for each character of `text`; a space added between blocks has none. */
  private readonly positions: (Position | undefined)[] = [];

  constructor(
    private readonly element: HTMLElement,
    private readonly selection?: Range,
  ) {}

  visit(node: Node) {
    if (this.selection && !this.selection.intersectsNode(node)) return;
    if (node instanceof Element) this.visitElement(node);
    else if (node instanceof Text) this.visitText(node);
  }

  /** A range for each word, from its first character on the page to its last. */
  words(language: string): ReadingText['words'] {
    const words: ReadingText['words'] = [];
    for (const segment of new Intl.Segmenter(language, { granularity: 'word' }).segment(this.text)) {
      if (!segment.isWordLike) continue;
      const start = segment.index;
      const end = start + segment.segment.length;
      const first = this.positions[start];
      const last = this.positions[end - 1];
      if (!first || !last) continue;
      const range = document.createRange();
      range.setStart(first.node, first.offset);
      range.setEnd(last.node, last.offset + 1);
      words.push({ start, end, range });
    }
    return words;
  }

  private visitElement(node: Element) {
    if (this.skips(node)) return;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const block = node.matches('br') || /block|flex|grid|list-item|table/.test(style.display);
    if (block) this.separate();
    for (const child of node.childNodes) this.visit(child);
    if (block) this.separate();
  }

  /** Never read, or a list nested in the list item being read: its items are read on their own. */
  private skips(node: Element) {
    return node.matches(EXCLUDED) || (this.element.matches('li') && node !== this.element && node.matches('ul,ol'));
  }

  private visitText(node: Text) {
    for (let offset = 0; offset < node.length; offset++) {
      if (!this.selected(node, offset)) continue;
      const char = node.data[offset];
      if (/\s/.test(char)) {
        if (!this.text || this.text.endsWith(' ')) continue;
        this.text += ' ';
      } else this.text += char;
      this.positions.push({ node, offset });
    }
  }

  /** The character at `offset` is inside the selection, if there is one. */
  private selected(node: Text, offset: number) {
    if (!this.selection) return true;
    return this.selection.comparePoint(node, offset) >= 0 && this.selection.comparePoint(node, offset + 1) <= 0;
  }

  private separate() {
    if (this.text && !this.text.endsWith(' ')) {
      this.text += ' ';
      this.positions.push(undefined);
    }
  }
}

/** The word the voice is saying at a character index of the text. */
export function wordAt(reading: ReadingText, index: number): Range | undefined {
  return reading.words.find(word => index >= word.start && index < word.end)?.range;
}

/** One range from the sentence's first word to its last, so it is marked as one band, spaces and all. */
export function sentenceRange(reading: ReadingText, start: number, end: number): Range | undefined {
  const words = reading.words.filter(word => word.start >= start && word.start < end);
  if (!words.length) return undefined;
  const range = words[0].range.cloneRange();
  const last = words[words.length - 1].range;
  range.setEnd(last.endContainer, last.endOffset);
  return range;
}
