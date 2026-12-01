// What Split with AI asks: the sentences, numbered and cut short, the headings to keep, and the
// shape the reply must have.
import type { ParsedMap } from '../map';
import type { RefineRequest } from './types';

const PROPOSAL_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: { parts: { type: 'array', items: part(true) } },
  required: ['parts'],
};

/** Parts with no children, for requests about one stretch under a heading. */
const FLAT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: { parts: { type: 'array', items: part(false) } },
  required: ['parts'],
};

const SYSTEM =
  'You split documents into parts for a table of contents. You never rewrite, summarize or add facts. Reply with JSON only.';

// Where topics change and what to call a part show in a sentence's opening words, so long sentences
// are cut short: on-device models read far less text at once than a long article holds.
const BRIEF = 160;

/** A chapter every few minutes, like the chapters creators add to their own videos. */
const MINUTES_PER_CHAPTER = 4;

const brief = (text: string) => (text.length > BRIEF ? `${text.slice(0, BRIEF).trimEnd()}…` : text);
// Captions mark a change of speaker with ">>"; it says nothing about the topic and gets copied into names.
const speech = (text: string) => text.replace(/(^|\s)>>\s*/g, '$1').trim();
const numbered = (map: ParsedMap, from: number, to: number) =>
  map.sentences.slice(from, to + 1).map(sentence => `[${sentence.order}] ${brief(speech(sentence.text))}`);

/**
 * One request for sentences `from..to` of the map (the whole document by default). With `times`
 * (each sentence's start, in seconds), the text is a video transcript and the parts are chapters.
 *
 * Only heading rows are listed: rows the rules made from paragraphs and pauses are what AI is
 * asked to replace, and a small model shown them copies them back with new names.
 */
export function buildRequest(map: ParsedMap, from = 0, to = map.sentences.length - 1, times?: number[]): RefineRequest {
  const fixed = map.blocks.filter(block => block.fromHeading && block.from >= from && block.from <= to);
  const rows = fixed.length
    ? [
        '',
        'Headings on the page:',
        ...fixed.map(row => `FIXED [${row.from}] ${row.parentId ? '  ' : ''}${JSON.stringify(row.title)}`),
      ]
    : [];
  const cover = `Split them into consecutive parts that cover every sentence exactly once, in order, from ${from} to ${to}.`;
  const name =
    '- Name each part in 2 to 6 words by what it is about. A name describes the part; it never adds facts, and it is never a sentence copied from the text.';
  if (times) {
    const minutes = Math.max(1, Math.round(((times[to] ?? 0) - (times[from] ?? 0)) / 60));
    const count = Math.min(8, Math.max(2, Math.round(minutes / MINUTES_PER_CHAPTER)));
    const lines = [
      `Document language: ${map.language}. Write every part name in that language.`,
      `Sentences [${from}] to [${to}] are the transcript of about ${minutes} minutes of a spoken video. ${cover}`,
      'Rules:',
      `- Use about ${count} parts, like the chapters of a video. Start a new part where the topic, place or activity changes, not at every pause or change of speaker.`,
      name,
      ...(fixed.length ? ['- A FIXED heading starts a part at exactly that sentence; copy its name unchanged.'] : []),
      ...rows,
      '',
      'Sentences:',
      ...numbered(map, from, to),
    ];
    return { system: SYSTEM, prompt: lines.join('\n'), schema: FLAT_SCHEMA, language: map.language };
  }
  const lines = [
    `Document language: ${map.language}. Write every part name in that language.`,
    `Sentences are numbered [${from}] to [${to}]. ${cover}`,
    'Rules:',
    ...(fixed.length ? ['- A FIXED heading starts a part at exactly that sentence; copy its name unchanged.'] : []),
    "- Use 3 to 8 top-level parts. A part may have 2 to 6 children when it has clear sub-topics. Children are consecutive, end where the part ends, and may leave the part's first sentences as its intro.",
    name,
    ...rows,
    '',
    'Sentences:',
    ...numbered(map, from, to),
  ];
  return { system: SYSTEM, prompt: lines.join('\n'), schema: PROPOSAL_SCHEMA, language: map.language };
}

/** The schema of one part: its sentence range and name, and for a section, its own parts. */
function part(children: boolean): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      from: { type: 'integer' },
      to: { type: 'integer' },
      title: { type: 'string' },
      ...(children ? { children: { type: 'array', items: part(false) } } : {}),
    },
    required: ['from', 'to', 'title'],
  };
}

/** One request for a single long stretch under one heading: where its topic changes, and names. */
export function buildSectionRequest(map: ParsedMap, from: number, to: number, heading?: string): RefineRequest {
  const lines = [
    `Document language: ${map.language}. Write every part name in that language.`,
    `Sentences [${from}] to [${to}] are one stretch of a longer document${heading ? `, under the heading ${JSON.stringify(heading)}` : ''}.`,
    `Split them into 2 to 6 consecutive parts where the topic changes. The first part starts at ${from}, the last ends at ${to}, and together they cover every sentence once, in order.`,
    'Name each part in 2 to 6 words by what it is about. A name describes the part; it never adds facts, and it is never a sentence copied from the text.',
    '',
    'Sentences:',
    ...numbered(map, from, to),
  ];
  return { system: SYSTEM, prompt: lines.join('\n'), schema: FLAT_SCHEMA, language: map.language };
}

/** Splits a long document at top-level row edges into `pieces` ranges of similar length. */
export function chunkRanges(map: ParsedMap, pieces: number): { from: number; to: number }[] {
  const n = map.sentences.length;
  if (pieces <= 1 || n < 2) return [{ from: 0, to: n - 1 }];
  const edges = map.blocks.filter(block => !block.parentId && block.from > 0).map(block => block.from);
  const ranges: { from: number; to: number }[] = [];
  let start = 0;
  for (let k = 1; k < pieces; k++) {
    const target = Math.round((n * k) / pieces);
    // Prefer a row edge near the target; otherwise cut between sentences.
    const near = edges
      .filter(edge => edge > start && Math.abs(edge - target) <= n / pieces / 2)
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
    const cut = near ?? Math.max(start + 1, target);
    if (cut >= n) break;
    ranges.push({ from: start, to: cut - 1 });
    start = cut;
  }
  ranges.push({ from: start, to: n - 1 });
  return ranges;
}
