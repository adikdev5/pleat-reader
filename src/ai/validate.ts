// Checks an AI reply against the page before it becomes Contents rows: every sentence stays
// reachable, and every heading keeps its row and its name.
import { checkCoverage, type MapBlock, MAX_ROWS, type ParsedMap } from '../map';
import { parseReply } from './reply';

/** One part of an AI reply: where it starts and ends, its name, and for a section, its parts. */
export interface AiPart {
  from: number;
  to: number;
  title: string;
  children?: AiPart[];
}

interface Context {
  current: ParsedMap;
  /** The rows the rules started at a heading. */
  headingRows: MapBlock[];
  /** Heading names, by the sentence they start at. */
  headings: Map<number, string>;
  /** The ranges of the rows before, as `from-to`. */
  before: Set<string>;
}

interface Start {
  title: string;
  children?: AiPart[];
}

type Range = Start & { from: number; to: number };

/**
 * Turns an AI reply into Contents rows, or null if it can't be used. Only where each part starts and
 * its name are taken from the reply: each part ends where the next begins, so every sentence stays
 * reachable even when a small model's ranges leave gaps or overlap. Every heading still starts a row
 * under its own name (taken from the page, never from the model), and the list must fit the panel.
 */
export function validateProposal(reply: unknown, current: ParsedMap): MapBlock[] | null {
  const parts = readParts(reply);
  if (!parts) return null;
  const last = current.sentences.length - 1;
  if (last < 0) return null;
  const headingRows = current.blocks.filter(block => block.fromHeading);
  const top = sectionStarts(parts, headingRows, last);
  if (!top) return null;
  const sections = ranges(top, last);
  if (current.sentences.length >= 8 && sections.length < 2) return null;

  const context: Context = {
    current,
    headingRows,
    headings: new Map(headingRows.map(block => [block.from, block.title])),
    before: new Set(current.blocks.map(block => `${block.from}-${block.to}`)),
  };
  const blocks = sections.flatMap((section, i) => sectionRows(context, section, `s${i + 1}`));
  if (checkCoverage(blocks, current.sentences.length).length) return null;
  return fitPanel(blocks, current.sentences.length);
}

/**
 * Where sections start: the model's starts, plus every heading that started a section. The first section reaches
 * back to the top of the page. Null if there are none.
 */
function sectionStarts(parts: AiPart[], headingRows: MapBlock[], last: number) {
  const top = startsWithin(parts, 0, last);
  addHeadings(
    top,
    headingRows.filter(row => !row.parentId),
  );
  if (!top.size) return null;
  if (!top.has(0)) {
    const first = Math.min(...top.keys());
    top.set(0, top.get(first)!);
    top.delete(first);
  }
  return top;
}

/** A section's row, then its parts: the model's starts inside it, plus every heading that started a part there. */
function sectionRows(context: Context, section: Range, id: string): MapBlock[] {
  const row = aiRow(context, section, id);
  const inner = startsWithin(section.children ?? [], section.from, section.to);
  addHeadings(
    inner,
    context.headingRows.filter(
      heading => heading.parentId && heading.from > section.from && heading.from <= section.to,
    ),
  );
  const children = ranges(inner, section.to);
  // A single part covering the whole section adds nothing.
  if (children.length === 1 && children[0].from === section.from) return [row];
  return [row, ...children.map((child, j) => aiRow(context, child, `${id}.${j + 1}`, id))];
}

/** Headings keep their own start, under their own name, where the model gave none. */
function addHeadings(starts: Map<number, Start>, headingRows: MapBlock[]) {
  for (const row of headingRows) if (!starts.has(row.from)) starts.set(row.from, { title: row.title });
}

/**
 * A row as the model proposed it. A heading's row keeps the heading's name. A name the model copied from the part's
 * opening line isn't its own: the row is named from that line, as the rules name rows.
 */
function aiRow({ current, headings, before }: Context, range: Range, id: string, parentId?: string): MapBlock {
  const { from, to } = range;
  const heading = headings.get(from);
  const first = current.sentences[from].text;
  const own = isQuote(range.title, first) ? '' : cleanTitle(range.title);
  const name = heading ?? (own || cleanTitle(first));
  return {
    id,
    parentId,
    title: name,
    titleIsGenerated:
      heading === undefined &&
      Boolean(own) &&
      !current.blocks.some(block => block.from === from && block.title === name),
    fromHeading: heading !== undefined,
    from,
    to,
    by: 'ai',
    page: current.blocks.find(block => block.from <= from && block.to >= from)?.page,
    isNew: !before.has(`${from}-${to}`),
  };
}

/**
 * Over budget, drops the children of the widest rows until the list fits the panel, keeping any child that starts at
 * a heading. Null if the children left no longer end where their parent ends.
 */
function fitPanel(blocks: MapBlock[], sentenceCount: number): MapBlock[] | null {
  let rows = blocks;
  while (rows.length > MAX_ROWS) {
    const widest = widestParent(rows);
    if (!widest) break;
    rows = rows.filter(row => row.parentId !== widest || row.fromHeading);
    if (checkCoverage(rows, sentenceCount).length) return null;
  }
  return rows;
}

/** The row with the most children that a heading didn't start; the first such row on a tie. */
function widestParent(rows: MapBlock[]): string | undefined {
  const counts = new Map<string, number>();
  for (const row of rows)
    if (row.parentId && !row.fromHeading) counts.set(row.parentId, (counts.get(row.parentId) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The parts that start inside `from..to`, by start; the first part named for a start wins. */
function startsWithin(parts: AiPart[], from: number, to: number) {
  const starts = new Map<number, Start>();
  for (const part of parts)
    if (part.from >= from && part.from <= to && !starts.has(part.from))
      starts.set(part.from, { title: part.title, children: part.children });
  return starts;
}

/** Each start runs until the next one begins; the last runs to `end`. */
function ranges(starts: Map<number, Start>, end: number) {
  const sorted = [...starts].sort((a, b) => a[0] - b[0]);
  return sorted.map(([from, start], i) => ({ from, to: i + 1 < sorted.length ? sorted[i + 1][0] - 1 : end, ...start }));
}

function readParts(reply: unknown): AiPart[] | null {
  let value: unknown;
  try {
    value = parseReply(reply);
  } catch {
    return null;
  }
  const parts = (value as { parts?: unknown })?.parts;
  if (!Array.isArray(parts) || !parts.length) return null;
  // Small models slip: a number written as text, a missing name, a part with no start. Keep the parts
  // that say where they start; one bad part doesn't throw the rest away.
  const read = (part: unknown, depth: number): AiPart | null => {
    const p = part as Record<string, unknown> | null;
    const from = Number(p?.from);
    if (!p || !Number.isInteger(from)) return null;
    const to = Number(p.to);
    const children =
      depth === 0 && Array.isArray(p.children)
        ? p.children.map(child => read(child, 1)).filter(child => child !== null)
        : undefined;
    return {
      from,
      to: Number.isInteger(to) ? to : from,
      title: typeof p.title === 'string' ? p.title : '',
      ...(children?.length ? { children } : {}),
    };
  };
  const usable = parts.map(part => read(part, 0)).filter(part => part !== null);
  return usable.length ? usable : null;
}

function cleanTitle(title: string) {
  const text = title
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^>>\s*/, '')
    .replace(/^["“「]|["”」]$/g, '');
  return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text;
}

const words = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The name is the sentence itself, or three or more of its words in a row. */
function isQuote(title: string, sentence: string) {
  const name = words(title),
    text = words(sentence);
  if (!name) return false;
  return name === text || (name.split(' ').length >= 3 && ` ${text} `.includes(` ${name} `));
}
