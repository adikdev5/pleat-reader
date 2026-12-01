// A PDF's text as blocks: text items joined into lines and paragraphs, with headings from
// bookmarks and text sizes.
import type { ReaderBlock } from '../content/reader-types';
import { sentenceChunks } from '../shared/chunks';

export interface PdfTextItem {
  str: string;
  hasEOL?: boolean;
  transform: number[];
  height: number;
  width?: number;
}

/** A block of the PDF reader, with what the side panel's Contents needs to know about it. */
export interface PdfBlock extends ReaderBlock {
  /** The page the block is on. */
  page?: number;
  /** A note from Pleat Reader (pages skipped), not the PDF's own text. */
  note?: boolean;
  /** A heading's level in Contents, 2 for the top. A heading without one is shown as a heading but isn't a row. */
  level?: number;
  /** Until `rankHeadings` turns them into a level: a bookmarked heading's depth, and every heading's text size. */
  depth?: number;
  size?: number;
}

/** A bookmark: the text it names, how deep it sits, and its page when the PDF says. */
export interface OutlineEntry {
  key: string;
  depth: number;
  page?: number;
}

interface OutlineNode {
  title: string;
  dest?: unknown;
  items?: unknown[];
}

interface Paragraph {
  text: string;
  /** The largest text size in it. */
  size: number;
}

/** Letters and digits only, so "1. Overview –" matches "1 Overview". */
const key = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Bookmarks in order, each with its depth and page. A single top bookmark holding all the rest names
 * the document, so its children are the top level.
 */
export async function outlineEntries(
  outline: OutlineNode[] | null | undefined,
  pageOf: (dest: unknown) => Promise<number | undefined> = async () => undefined,
): Promise<OutlineEntry[]> {
  const entries: OutlineEntry[] = [];
  const nodes = outline ?? [];
  const visit = async (list: OutlineNode[], depth: number) => {
    for (const node of list) {
      const found = key(node.title ?? '');
      if (found)
        entries.push({
          key: found,
          depth,
          page: node.dest ? await pageOf(node.dest).catch(() => undefined) : undefined,
        });
      if (node.items?.length) await visit(node.items as OutlineNode[], depth + 1);
    }
  };
  await visit(nodes.length === 1 && nodes[0].items?.length ? (nodes[0].items as OutlineNode[]) : nodes, 0);
  return entries;
}

/** The text height that covers the most characters: the body text size. */
export function bodyTextSize(items: PdfTextItem[]): number {
  const weight = new Map<number, number>();
  for (const item of items) {
    const size = Math.round(item.height * 2) / 2;
    if (size > 0 && item.str.trim()) weight.set(size, (weight.get(size) ?? 0) + item.str.trim().length);
  }
  let body = 0,
    most = 0;
  for (const [size, count] of weight)
    if (count > most) {
      body = size;
      most = count;
    }
  return body;
}

/**
 * Preserve PDF stream order and recover paragraph breaks from vertical gaps and text-size changes.
 * `outline`: the document's bookmarks; `used` is shared across pages, so each bookmark marks one heading.
 */
export function pdfBlocks(
  items: PdfTextItem[],
  requested = 'en',
  options: { bodySize?: number; outline?: OutlineEntry[]; used?: Set<OutlineEntry>; page?: number } = {},
): PdfBlock[] {
  const body = options.bodySize ?? bodyTextSize(items);
  const used = options.used ?? new Set<OutlineEntry>();
  const page = options.page;
  const bookmark = bookmarkFinder(options.outline ?? [], used, page);
  const paragraphs = new Paragraphs(text => Boolean(bookmark(text)));
  for (const item of items) paragraphs.add(item);
  paragraphs.endParagraph();
  const language = knownLanguage(requested);
  return paragraphs.list.flatMap(({ text, size }): PdfBlock[] => {
    const entry = bookmark(text);
    const rounded = Math.round(size * 2) / 2;
    if (entry) {
      used.add(entry);
      return [{ text, heading: true, language, page, depth: entry.depth, size: rounded }];
    }
    if (body > 0 && size >= body * 1.2 && text.length <= 150 && !/[.,;:]$/.test(text))
      return [{ text, heading: true, language, page, size: rounded }];
    return sentenceChunks(text, language).map(chunk => ({ text: chunk, heading: false, language, page }));
  });
}

/**
 * The bookmark a text is, among those not used yet: one for this page first, then one pointing at the page before,
 * then one with no page.
 */
function bookmarkFinder(outline: OutlineEntry[], used: Set<OutlineEntry>, page: number | undefined) {
  return (text: string): OutlineEntry | undefined => {
    const wanted = outline.length ? key(text) : '';
    if (!wanted) return undefined;
    const candidates = outline.filter(entry => entry.key === wanted && !used.has(entry));
    if (page === undefined) return candidates[0];
    return (
      candidates.find(entry => entry.page === page) ??
      candidates.find(entry => entry.page === page - 1) ??
      candidates.find(entry => entry.page === undefined)
    );
  };
}

/** The language, if `Intl` knows it; English if not. */
function knownLanguage(language: string) {
  try {
    new Intl.Segmenter(language);
    return language;
  } catch {
    return 'en';
  }
}

/** Joins text items into lines, and lines into paragraphs, from where the items sit on the page. */
class Paragraphs {
  readonly list: Paragraph[] = [];

  private paragraph = '';
  private paragraphSize = 0;
  private line = '';
  private lineSize = 0;
  private previousY: number | undefined;
  private previousHeight = 0;
  /** Where the previous item ends across the page, when the PDF says. */
  private previousEnd: number | undefined;

  /** `isBookmark`: whether a line is a bookmark's text, so a heading of its own. */
  constructor(private readonly isBookmark: (text: string) => boolean) {}

  add(item: PdfTextItem) {
    const y = item.transform[5];
    const gap = this.previousY === undefined ? 0 : Math.abs(y - this.previousY);
    if (gap > Math.max(1, this.previousHeight, item.height) * 1.8) this.endParagraph();
    else if (gap > Math.max(1, item.height) * 0.5) this.endLine();
    if (this.needsSpace(item)) this.line += ' ';
    this.line += item.str;
    if (item.str.trim()) this.lineSize = Math.max(this.lineSize, item.height);
    this.previousY = y;
    this.previousHeight = item.height;
    this.previousEnd = item.width === undefined ? undefined : item.transform[4] + item.width;
    if (item.hasEOL) this.endLine();
  }

  endParagraph() {
    if (this.line) this.endLine();
    if (this.paragraph) this.closeParagraph();
  }

  /** A space between this item and the line so far, unless there is one, or the item is punctuation or touches it. */
  private needsSpace(item: PdfTextItem) {
    if (!this.line || /\s$/.test(this.line) || !item.str || /^\s|^[,.;:!?)]/.test(item.str)) return false;
    return (
      this.previousEnd === undefined || Math.abs(item.transform[4] - this.previousEnd) > Math.max(1, item.height * 0.12)
    );
  }

  private endLine() {
    const { line, lineSize } = this;
    this.line = '';
    this.lineSize = 0;
    if (!line.trim()) return;
    // A bookmarked line is a heading of its own, even in body type set close to its text.
    const alone = this.isBookmark(line);
    // A line in a clearly different size starts a new block, so a heading set close to its text stays separate.
    const resized = lineSize > this.paragraphSize * 1.15 || this.paragraphSize > lineSize * 1.15;
    if (this.paragraph && (alone || resized)) this.closeParagraph();
    this.paragraph += (this.paragraph ? ' ' : '') + line.trim();
    this.paragraphSize = Math.max(this.paragraphSize, lineSize);
    if (alone) this.closeParagraph();
  }

  private closeParagraph() {
    this.list.push({ text: this.paragraph, size: this.paragraphSize });
    this.paragraph = '';
    this.paragraphSize = 0;
  }
}

/**
 * Contents levels for the whole document's headings, once every page is read. With bookmarks (two or
 * more found in the text), they decide: a bookmarked heading's depth is its level, and headings found
 * only by their size are shown as headings but aren't rows. Without, text sizes rank the levels; a size
 * used once (a cover's title) takes the level of the next smaller size used more. A "heading" repeated
 * on most pages is a running header, and is text.
 */
export function rankHeadings(blocks: PdfBlock[]) {
  dropRunningHeaders(blocks);
  const bookmarked = blocks.filter(block => block.heading && block.depth !== undefined).length >= 2;
  const levelOf = sizeLevels(blocks);
  for (const block of blocks) {
    if (block.heading && bookmarked && block.depth !== undefined) block.level = Math.min(6, 2 + block.depth);
    else if (block.heading && !bookmarked && block.size !== undefined) block.level = levelOf(block.size);
    delete block.depth;
    delete block.size;
  }
}

/** Headings found by size whose text is on more than half the pages (three or more): running headers. */
function dropRunningHeaders(blocks: PdfBlock[]) {
  const pages = new Set(blocks.flatMap(block => (block.page === undefined ? [] : [block.page]))).size;
  if (pages < 3) return;
  const found = blocks.filter(block => block.heading && block.size !== undefined && block.depth === undefined);
  const pagesOf = new Map<string, Set<number | undefined>>();
  for (const block of found) pagesOf.set(key(block.text), (pagesOf.get(key(block.text)) ?? new Set()).add(block.page));
  for (const block of found) if (pagesOf.get(key(block.text))!.size > pages / 2) block.heading = false;
}

/** Levels by text size, from 2 for the largest size headings use more than once. */
function sizeLevels(blocks: PdfBlock[]) {
  const counts = new Map<number, number>();
  for (const block of blocks)
    if (block.heading && block.size !== undefined) counts.set(block.size, (counts.get(block.size) ?? 0) + 1);
  const common = [...counts].flatMap(([size, count]) => (count >= 2 ? [size] : [])).sort((a, b) => b - a);
  return (size: number) => {
    const rank = common.findIndex(each => each <= size);
    return Math.min(6, 2 + (rank < 0 ? Math.max(0, common.length - 1) : rank));
  };
}

/**
 * PDFs saved by Pleat Reader 0.3 and before started each page with a "Page N" heading, and had no pages
 * or levels on their blocks. The page lines go (a page picture they held stays, as an image), each block
 * gets its page, every other heading is a top level, and the skipped-pages notice is a note.
 */
export function upgradeSavedBlocks(blocks: PdfBlock[]): PdfBlock[] {
  if (blocks.some(block => block.page !== undefined)) return blocks;
  let page: number | undefined;
  return blocks.flatMap((block): PdfBlock[] => {
    const label = block.heading ? /^Page (\d+)$/.exec(block.text) : null;
    if (!label)
      return [
        {
          ...block,
          page,
          level: block.heading ? 2 : undefined,
          note: /^\d+ pages had no readable text and were skipped\.$/.test(block.text) || undefined,
        },
      ];
    page = Number(label[1]);
    return block.image ? [{ ...block, text: block.image.alt, heading: false, imageOnly: true, page }] : [];
  });
}
