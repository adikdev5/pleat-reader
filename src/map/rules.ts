// Contents from rules, with no AI: rows from headings, or from paragraphs and changes of
// vocabulary where a page has none.
import { checkCoverage } from './coverage';
import { segmentSentences } from './segment';
import type { MapBlock, ParsedMap, RoughReason, Sentence, SourceBlock } from './types';
import { contentWords } from './words';

interface Range {
  from: number;
  to: number;
}

interface Item {
  block: SourceBlock;
  index: number;
  range: Range;
}

interface Part {
  head?: Item;
  from: number;
  to: number;
}

interface Section extends Part {
  parts: Part[];
}

/** What the rows are built from. */
interface Page {
  sentences: Sentence[];
  blocks: SourceBlock[];
  /** The blocks that repeat the document's name. */
  titleSources: Set<number>;
}

interface Outline {
  heads: Item[];
  levelOf: (item: Item) => number;
}

interface Rows {
  rows: MapBlock[];
  roughReason?: RoughReason;
}

interface Split {
  atoms: Range[];
  /** The sentences each group would have if all were the same size. */
  ideal: number;
  similarity: (after: number) => number;
}

/** Rows that fit a 320px side panel with both levels expanded. */
export const MAX_ROWS = 25;
/** Without headings, up to this many paragraphs get one row each. */
const MAX_FLAT = 8;
/** A row with more sentences than this and no heading inside reads as a wall. */
export const LONG = 15;
/** A paragraph longer than this is split between sentences. */
const ATOM_MAX = 12;
const PER_PART = 7;

/**
 * Contents from rules alone: headings first, then paragraphs and vocabulary shifts. Never generates words.
 * `transcript`: the blocks are speech, so a short line before a long one is a pause, not a subhead.
 * `maxRows`: sections lose their parts past this many rows. A long PDF's bookmarks keep theirs: the panel folds them.
 */
export function buildRulesMap(
  blocks: SourceBlock[],
  documentTitle = '',
  options: { transcript?: boolean; maxRows?: number } = {},
): ParsedMap {
  const sentences = segmentSentences(blocks);
  const language = majorityLanguage(sentences) ?? blocks[0]?.language ?? 'en';
  if (!sentences.length) return { title: documentTitle, sentences, blocks: [], rough: false, language };

  const items = itemsOf(blocks, sentences);
  const { title, titleSources } = documentName(items, documentTitle);
  const page: Page = { sentences, blocks, titleSources };
  const outline = headingsOf(items, titleSources, Boolean(options.transcript));
  const built = outline
    ? rowsFromHeadings(page, items, outline, options.maxRows ?? MAX_ROWS)
    : rowsFromParagraphs(page, items);
  const roughReason = missingPunctuation(page) ? 'no-punctuation' : built.roughReason;
  const problems = checkCoverage(built.rows, sentences.length);
  if (problems.length) throw new Error(`Rules map left sentences unreachable: ${JSON.stringify(problems)}`);
  return { title, sentences, blocks: built.rows, rough: Boolean(roughReason), roughReason, language };
}

/** The blocks that have sentences, each with the range of its sentences. */
function itemsOf(blocks: SourceBlock[], sentences: Sentence[]): Item[] {
  const ranges: (Range | undefined)[] = [];
  for (const sentence of sentences) {
    const range = ranges[sentence.source];
    if (range) range.to = sentence.order;
    else ranges[sentence.source] = { from: sentence.order, to: sentence.order };
  }
  const items: Item[] = [];
  blocks.forEach((block, index) => {
    const range = ranges[index];
    if (range) items.push({ block, index, range });
  });
  return items;
}

const isTopHeading = (item: Item) => item.block.kind === 'heading' && item.block.level === 1;

/**
 * An h1 near the top names the document (pages often put a date or breadcrumb before it). It stays in the text, so
 * its sentence belongs to whichever row holds it, but it never starts a row. Sites often repeat the title (a logo
 * heading, then the article heading): every copy is the title.
 */
function documentName(items: Item[], documentTitle: string): { title: string; titleSources: Set<number> } {
  const h1 = items.slice(0, 4).find(isTopHeading);
  if (!h1) return { title: documentTitle, titleSources: new Set() };
  const title = h1.block.text.trim();
  const same = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  const copies = items.filter(item => isTopHeading(item) && same(item.block.text) === same(title));
  return { title, titleSources: new Set(copies.map(item => item.index)) };
}

/** The page's headings, or else subheads written as short paragraphs (not in a transcript). Undefined if neither. */
function headingsOf(items: Item[], titleSources: Set<number>, transcript: boolean): Outline | undefined {
  const heads = items.filter(item => item.block.kind === 'heading' && !titleSources.has(item.index));
  if (heads.length) return { heads, levelOf: item => item.block.level ?? 2 };
  if (transcript) return undefined;
  const hidden = hiddenHeadings(items.filter(item => !titleSources.has(item.index)));
  return hidden.length >= 2 ? { heads: hidden, levelOf: () => 2 } : undefined;
}

/** A row for each section, and one for each part inside it, until the list reaches `maxRows`. */
function rowsFromHeadings(page: Page, items: Item[], outline: Outline, maxRows: number): Rows {
  const sections = sectionsFromHeadings(items, new Set(outline.heads), outline.levelOf);
  sections[0].from = 0;
  const splitPreamble = settlePreamble(page, items, sections);
  dropPartsToFit(sections, maxRows);
  const rows = sections.flatMap((section, i) => {
    const id = `s${i + 1}`;
    return [row(page, section, id), ...section.parts.map((part, j) => row(page, part, `${id}.${j + 1}`, id))];
  });
  const long = page.sentences.length >= 8 && (splitPreamble || sections.some(section => hasLongStretch(section)));
  return { rows, roughReason: long ? 'long-sections' : undefined };
}

/** Paragraph rows, for a page with no headings. */
function rowsFromParagraphs(page: Page, items: Item[]): Rows {
  const groups = items.length ? groupParagraphs(page.sentences, items) : [{ from: 0, to: page.sentences.length - 1 }];
  groups[0].from = 0;
  const rows = groups.map((group, i) => row(page, group, `s${i + 1}`));
  return { rows, roughReason: page.sentences.length >= 8 ? 'no-headings' : undefined };
}

/** A row named by its heading, or else by its first real sentence. */
function row(page: Page, part: Part, id: string, parentId?: string): MapBlock {
  return {
    id,
    ...(parentId ? { parentId } : {}),
    title: part.head ? part.head.block.text.trim() : firstContentSentence(page, part),
    titleIsGenerated: false,
    fromHeading: Boolean(part.head),
    from: part.from,
    to: part.to,
    by: 'rules',
    page: page.blocks[page.sentences[part.from].source].page,
  };
}

/**
 * The text before the first heading. A line or two (a byline, a date) joins the first real section. A long stretch
 * (common on news with late subheads) gets paragraph rows; then the result is true.
 */
function settlePreamble(page: Page, items: Item[], sections: Section[]): boolean {
  const preamble = sections[0];
  if (preamble.head || preamble.parts.length) return false;
  const size = countContent(page, preamble);
  if (sections.length > 1 && size < 2) {
    sections[1].from = 0;
    sections.shift();
    return false;
  }
  if (size <= LONG) return false;
  const groups = groupParagraphs(
    page.sentences,
    items.filter(item => item.range.to <= preamble.to),
  );
  groups[0].from = 0;
  sections.splice(0, 1, ...groups.map(group => ({ ...group, parts: [] })));
  return true;
}

/** Past `maxRows`, the section with the most parts loses them, until the list fits. */
function dropPartsToFit(sections: Section[], maxRows: number) {
  while (sections.reduce((sum, section) => sum + 1 + section.parts.length, 0) > maxRows) {
    const widest = sections.reduce((best, section) => (section.parts.length > best.parts.length ? section : best));
    if (!widest.parts.length) return;
    widest.parts = [];
  }
}

/** Thousands of characters in a handful of "sentences" means the punctuation is missing (auto-captions). */
function missingPunctuation({ sentences, blocks }: Page) {
  const prose = sentences.filter(sentence => blocks[sentence.source].kind !== 'heading');
  const characters = prose.reduce((sum, sentence) => sum + sentence.text.length, 0);
  return characters >= 1500 && characters / Math.max(1, prose.length) > 400;
}

function sectionsFromHeadings(body: Item[], heads: Set<Item>, levelOf: (item: Item) => number): Section[] {
  const levels = [...new Set([...heads].map(levelOf))].sort((a, b) => a - b);
  const [top, sub] = levels;
  const sections: Section[] = [];
  let current: Section | undefined;
  for (const item of body) {
    const level = heads.has(item) ? levelOf(item) : undefined;
    if (level === top) {
      current = { head: item, from: item.range.from, to: item.range.to, parts: [] };
      sections.push(current);
      continue;
    }
    if (!current) {
      current = { from: item.range.from, to: item.range.to, parts: [] };
      sections.push(current);
    }
    current.to = item.range.to;
    if (level !== undefined && level === sub) {
      current.parts.push({ head: item, from: item.range.from, to: item.range.to });
      continue;
    }
    const part = current.parts.at(-1);
    if (part) part.to = item.range.to;
  }
  return sections;
}

/** Long stretches of text with no heading inside: a section's intro, a part, or a section with no parts. */
function hasLongStretch(section: Section) {
  const lead = section.head ? 1 : 0;
  if (!section.parts.length) return section.to - section.from + 1 - lead > LONG;
  if (section.parts[0].from - section.from - lead > LONG) return true;
  return section.parts.some(part => part.to - part.from + 1 - (part.head ? 1 : 0) > LONG);
}

/**
 * Short lines with no ending punctuation, followed by longer paragraphs: bold subheads on sites that skip heading tags.
 * A trailing colon is allowed on very short lines ("Post Office:"), not on longer ones ("The minister said:").
 */
function hiddenHeadings(body: Item[]): Item[] {
  // Lines before the first real paragraph are datelines or bylines, not subheads.
  const firstProse = body.findIndex(item => item.block.kind === 'paragraph' && item.block.text.trim().length >= 40);
  return body.filter((item, i) => {
    const text = item.block.text.trim();
    const next = body[i + 1];
    const longNext =
      next?.block.kind === 'paragraph' && next.block.text.trim().length >= Math.max(120, text.length * 2);
    // "Post Office:" before a paragraph is a subhead; "Today's announcements include:" before a list is a lead-in.
    const colon = /[:：]$/.test(text) && text.split(/\s+/).length <= 4 && longNext;
    const plain = !/[.!?。！？:：;,…"”’)\]]$/.test(text) && (longNext || next?.block.kind === 'list-item');
    return (
      item.block.kind === 'paragraph' &&
      i > firstProse &&
      firstProse >= 0 &&
      text.length > 0 &&
      text.length <= 80 &&
      (colon || plain)
    );
  });
}

/** Paragraph rows for a page with no headings. Lists stay whole; a wall of a paragraph is split between sentences. */
function groupParagraphs(sentences: Sentence[], body: Item[]): Range[] {
  const units: Range[] = [];
  // The title and one-line openers (a dateline, a greeting) at the top join the first real paragraph.
  let carry: number | undefined;
  body.forEach((item, i) => {
    const previous = body[i - 1];
    const opener =
      !units.length &&
      (item.block.kind === 'heading' || (item.range.from === item.range.to && isShortLine(sentences[item.range.from])));
    if (opener && i < body.length - 1) {
      carry ??= item.range.from;
      return;
    }
    if (item.block.kind === 'list-item' && previous?.block.kind === 'list-item' && units.length)
      units[units.length - 1].to = item.range.to;
    else units.push({ from: carry ?? item.range.from, to: item.range.to });
    carry = undefined;
  });
  const similarity = gapSimilarity(sentences);
  const atoms: Range[] = [];
  for (const unit of units) {
    const size = unit.to - unit.from + 1;
    if (size <= ATOM_MAX) {
      atoms.push(unit);
      continue;
    }
    const each = Array.from({ length: size }, (_, k) => ({ from: unit.from + k, to: unit.from + k }));
    atoms.push(...splitInto(each, Math.ceil(size / PER_PART), similarity));
  }
  if (atoms.length <= MAX_FLAT) return atoms;
  // News puts the key facts first: the opening paragraph (two if the first is a single sentence) is its own row.
  const leadCount = atoms[0].to === atoms[0].from ? 2 : 1;
  const lead = { from: atoms[0].from, to: atoms[leadCount - 1].to };
  const rest = atoms.slice(leadCount);
  const restSize = rest.at(-1)!.to - rest[0].from + 1;
  const parts = Math.min(rest.length, MAX_FLAT - 1, Math.max(2, Math.round(restSize / PER_PART)));
  return [lead, ...splitInto(rest, parts, similarity)];
}

/**
 * Splits atoms into `count` contiguous groups, preferring edges where vocabulary
 * changes most and groups of similar size (dynamic programming, deterministic).
 */
function splitInto(atoms: Range[], count: number, similarity: (after: number) => number): Range[] {
  if (count >= atoms.length) return atoms.map(atom => ({ ...atom }));
  if (count <= 1) return [{ from: atoms[0].from, to: atoms.at(-1)!.to }];
  const n = atoms.length;
  const split: Split = { atoms, ideal: span(atoms, 0, n) / count, similarity };
  // best[k][j]: the cost of the cheapest split of the first j atoms into k groups; start[k][j]: where its last begins.
  const best: number[][] = Array.from({ length: count + 1 }, () => new Array(n + 1).fill(Infinity));
  const start: number[][] = Array.from({ length: count + 1 }, () => new Array(n + 1).fill(-1));
  best[0][0] = 0;
  for (let k = 1; k <= count; k++)
    for (let j = k; j <= n - (count - k); j++) {
      const last = cheapestLastGroup(split, best[k - 1], k - 1, j);
      best[k][j] = last.cost;
      start[k][j] = last.start;
    }
  const groups: Range[] = [];
  for (let k = count, j = n; k > 0; k--) {
    const i = start[k][j];
    groups.unshift({ from: atoms[i].from, to: atoms[j - 1].to });
    j = i;
  }
  return groups;
}

/** Sentences in atoms `i` up to (not including) `j`. */
const span = (atoms: Range[], i: number, j: number) => atoms[j - 1].to - atoms[i].from + 1;

/**
 * The cheapest way to end a split of the first `j` atoms: a last group from atom `i` to `j`, after the cheapest split
 * of the first `i` (`before[i]`). Groups far from the ideal size cost more, and so do edges between similar text.
 */
function cheapestLastGroup({ atoms, ideal, similarity }: Split, before: number[], earliest: number, j: number) {
  let cost = Infinity;
  let start = -1;
  // Groups over three times the ideal size never win, and skipping them keeps long transcripts fast.
  for (let i = j - 1; i >= earliest && (i === j - 1 || span(atoms, i, j) <= ideal * 3); i--) {
    if (before[i] === Infinity) continue;
    const size = span(atoms, i, j);
    const sizeCost = 0.6 * ((size - ideal) / ideal) ** 2 + (size < 2 ? 5 : 0);
    const total = before[i] + sizeCost + (i > 0 ? similarity(atoms[i - 1].to) : 0);
    if (total < cost) {
      cost = total;
      start = i;
    }
  }
  return { cost, start };
}

/** Cosine similarity of the words on either side of each sentence gap (TextTiling-style). Words in most sentences are ignored. */
function gapSimilarity(sentences: Sentence[]): (after: number) => number {
  const words = sentences.map(sentence => contentWords(sentence.text, sentence.language));
  const documents = new Map<string, number>();
  for (const list of words) for (const word of new Set(list)) documents.set(word, (documents.get(word) ?? 0) + 1);
  const common = (word: string) => sentences.length >= 6 && documents.get(word)! > sentences.length / 2;
  const vector = (from: number, to: number) => {
    const counts = new Map<string, number>();
    for (let i = Math.max(0, from); i <= Math.min(sentences.length - 1, to); i++)
      for (const word of words[i]) if (!common(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
    return counts;
  };
  // splitInto asks about the same gaps millions of times on a long transcript: work each one out once.
  const known = new Map<number, number>();
  return (after: number) => {
    let value = known.get(after);
    if (value === undefined) {
      value = cosine(vector(after - 2, after), vector(after + 1, after + 3));
      known.set(after, value);
    }
    return value;
  };
}

function cosine(a: Map<string, number>, b: Map<string, number>) {
  let dot = 0,
    normA = 0,
    normB = 0;
  for (const [word, count] of a) {
    normA += count * count;
    dot += count * (b.get(word) ?? 0);
  }
  for (const count of b.values()) normB += count * count;
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

/** A whole paragraph that is one short line with no sentence ending, like a dateline ("Thursday, April 25, 2024", "【2023年3月27日】"). */
function isShortLine(sentence: Sentence, sentences?: Sentence[]) {
  const alone =
    !sentences ||
    (sentences[sentence.order - 1]?.source !== sentence.source &&
      sentences[sentence.order + 1]?.source !== sentence.source);
  if (/^https?:\/\/\S+$/.test(sentence.text)) return true;
  return alone && sentence.text.length < 40 && !/[.!?。！？]["”’」』)]?$/.test(sentence.text);
}

/** A row's name: its first real sentence, passing over the title, headings and datelines when there is something better. */
function firstContentSentence({ sentences, blocks, titleSources }: Page, range: Range) {
  let fallback: string | undefined;
  for (let i = range.from; i <= range.to; i++) {
    const sentence = sentences[i];
    if (titleSources.has(sentence.source) || blocks[sentence.source].kind === 'heading') continue;
    if (!isShortLine(sentence, sentences)) return sentence.text;
    fallback ??= sentence.text;
  }
  return fallback ?? sentences[range.from].text;
}

/** Sentences in the range that aren't headings or the title. */
function countContent({ sentences, blocks, titleSources }: Page, range: Range) {
  let count = 0;
  for (let i = range.from; i <= range.to; i++)
    if (!titleSources.has(sentences[i].source) && blocks[sentences[i].source].kind !== 'heading') count++;
  return count;
}

function majorityLanguage(sentences: Sentence[]) {
  const counts = new Map<string, number>();
  for (const sentence of sentences) counts.set(sentence.language, (counts.get(sentence.language) ?? 0) + 1);
  let best: string | undefined,
    most = 0;
  for (const [language, count] of counts)
    if (count > most) {
      best = language;
      most = count;
    }
  return best;
}
