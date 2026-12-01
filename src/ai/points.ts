// Points: one paragraph laid out as bullets, one per term or point, so the reader can see what each
// part of it is about. It is a rephrase, not a summary or a rewrite: the model keeps the paragraph's
// own words and only regroups them. The page's text is never changed; points are shown beside it,
// marked as AI, and each one says which sentences it came from.
import { trimTrailing } from '../shared/trim';
import { asker, chooseProvider } from './refine';
import { parseReply } from './reply';
import type { Unavailable } from './route';
import type { AiSettings } from './settings';
import { paragraphSentences, size, tooShortForPoints } from './short';
import { AiError, type AiErrorCode, type AiProvider, type ProviderId, type RefineRequest } from './types';

export interface Point {
  /** What the bullet is about: a term or a short label. Empty when the model gave none. */
  term: string;
  text: string;
  /** The paragraph's sentences (0-based) the bullet comes from. */
  sentences: number[];
}

type PointsError = AiErrorCode | 'cancelled' | 'timeout' | 'too-short' | 'one-point';

export type PointsResult =
  | { points: Point[]; provider: ProviderId; where: 'device' | 'cloud' }
  | { unavailable: Unavailable }
  /** `detail`: why the AI's answer was not used, in words, for the card and the console. */
  | { error: PointsError; detail?: string };

export interface PointsContext {
  settings: AiSettings;
  /** Injected in tests; built from settings otherwise. */
  providers?: Partial<Record<ProviderId, AiProvider>>;
  onDownloadProgress?: (fraction: number) => void;
  onTrace?: Parameters<typeof asker>[1]['onTrace'];
  timeoutMs?: number;
}

/** Longer than this, it isn't one paragraph: a whole article in one block. */
const LONGEST = 6000;
const MAX_POINTS = 8;

const SYSTEM =
  "You lay out one paragraph as bullet points so a reader can tell which term or point each part is about. You rephrase only as much as a bullet needs: you keep the paragraph's own words, facts, numbers, names, conditions and negations. You never summarize, drop or add facts. Reply with JSON only.";

const POINTS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    points: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          text: { type: 'string' },
          sentences: { type: 'array', items: { type: 'integer' } },
        },
        required: ['term', 'text', 'sentences'],
      },
    },
  },
  required: ['points'],
};

/** "see", "e.g." or "cf." before a reference. */
const LEAD_IN = /^(?:see|e\.g\.|cf\.)\s*(?:,\s*)?/;
/** A year from 1500 to 2099, maybe with a letter: "2004", "2004a". */
const YEAR = String.raw`(?:1[5-9]|20)\d{2}[a-z]?`;
/** A page or pages after the year: ", 12", ", p. 12", ", pp. 3–9". */
const PAGES = String.raw`\s*,\s*(?:pp?\.\s*)?\d+(?:[–-]\d+)?`;
/** Authors, a year, and maybe a page: "Bishop & Snowling, 2004", "Casalis et al., 2004a", "Vender, 2017, p. 12". */
const CITATION = new RegExp(String.raw`^\p{Lu}[^;]*?${YEAR}(?:${PAGES})?$`, 'u');

/** @internal Exported for tests. */
export function buildPointsRequest(sentences: string[], language: string): RefineRequest {
  const last = sentences.length - 1;
  const lines = [
    `Paragraph language: ${language}. Write every bullet in that language.`,
    `The paragraph's sentences are numbered [0] to [${last}].`,
    `Lay it out as 2 to ${MAX_POINTS} bullets, in the paragraph's order, one idea per bullet. Split a long sentence into several bullets where it lists or contrasts things.`,
    '- term: only when the bullet is about a named term, concept or thing a reader would look for ("Transparent orthographies", "Phonological awareness"): 1 to 4 words from the paragraph. Otherwise "": most bullets that state a finding, a cause or a step need no term.',
    '- text: what the paragraph says, in the paragraph\'s own words. Leave out linking words at the start ("However", "Nevertheless", "In particular", "then", "also"). Keep every fact, number, name, condition and "not" exactly as written.',
    '- sentences: the numbers of the sentences the bullet comes from.',
    'Every sentence belongs to at least one bullet. Add nothing the paragraph does not say.',
    'Citations such as "(Bishop & Snowling, 2004; Ramus et al., 2008)" or "[12]" are references, not points: leave them out. Keep every other number.',
    '',
    'Sentences:',
    ...sentences.map((sentence, i) => `[${i}] ${sentence}`),
  ];
  return { system: SYSTEM, prompt: lines.join('\n'), schema: POINTS_SCHEMA, language };
}

/**
 * Turns a reply into points, or null when they can't be trusted to say what the paragraph says:
 * a sentence no bullet comes from, a number lost or made up, or so much shorter that it has become a
 * summary (or so much longer that something was added). `one-point`: the model found one point only,
 * so bullets would add nothing.
 * @internal Exported for tests.
 */
export function validatePoints(reply: unknown, sentences: string[]): Point[] | 'one-point' | null {
  const checked = checkPoints(reply, sentences);
  return 'points' in checked ? checked.points : checked.problem === 'one-point' ? 'one-point' : null;
}

/** The checks behind validatePoints, saying which one failed. */
function checkPoints(reply: unknown, sentences: string[]): { points: Point[] } | { problem: string } {
  let value: unknown;
  try {
    value = parseReply(reply);
  } catch {
    return { problem: 'the answer wasn’t JSON' };
  }
  const raw = (value as { points?: unknown })?.points;
  if (!Array.isArray(raw)) return { problem: 'the answer had no list of points' };
  const points = raw.flatMap(item => readPoint(item, sentences.length));
  const problem =
    countProblem(points) ??
    coverageProblem(points, sentences) ??
    numberProblem(points, sentences) ??
    lengthProblem(points, sentences);
  return problem ? { problem } : { points };
}

/** One bullet from the reply, cleaned up, with only the sentence numbers that exist. None if it has no text. */
function readPoint(item: unknown, sentenceCount: number): Point[] {
  const p = item as Record<string, unknown> | null;
  const text = clean(typeof p?.text === 'string' ? p.text : '');
  if (!text) return [];
  // "However, it:" or "Term,:" reads badly; the colon is added when the bullet is shown.
  let term = trimTrailing(clean(typeof p?.term === 'string' ? p.term : ''), /[\s,、;；:：.。]/u);
  if (term.length > 60) term = '';
  const own = Array.isArray(p?.sentences)
    ? p.sentences.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < sentenceCount)
    : [];
  return [{ term, text: dropRepeatedTerm(term, text), sentences: [...new Set(own)].sort((a, b) => a - b) }];
}

function countProblem(points: Point[]) {
  if (points.length === 1) return 'one-point';
  if (!points.length) return 'the answer had no bullets with text';
  if (points.length > MAX_POINTS * 2) return `${points.length} bullets is too many`;
  return undefined;
}

/** Every sentence must be in some bullet. */
function coverageProblem(points: Point[], sentences: string[]) {
  const covered = new Set(points.flatMap(point => point.sentences));
  const uncovered = sentences.flatMap((_, i) => (covered.has(i) ? [] : [i + 1]));
  if (!uncovered.length) return undefined;
  return `no bullet came from sentence${uncovered.length > 1 ? 's' : ''} ${uncovered.join(', ')}`;
}

/** The bullets state the paragraph's numbers, all of them and no others. */
function numberProblem(points: Point[], sentences: string[]) {
  const before = numbers(sentences.join(' '));
  const after = numbers(points.map(point => `${point.term} ${point.text}`).join(' '));
  const lost = [...before].filter(n => !after.has(n));
  if (lost.length) return `it left out ${lost.join(', ')}`;
  const added = [...after].filter(n => !before.has(n));
  if (added.length) return `it added ${added.join(', ')}`;
  return undefined;
}

/** Much shorter is a summary; much longer has something added. References don't count. */
function lengthProblem(points: Point[], sentences: string[]) {
  const source = sentences.join(' ');
  const ratio =
    size(withoutCitations(points.map(point => point.text).join(' '))) / Math.max(1, size(withoutCitations(source)));
  if (ratio < 0.5) return `it kept only ${Math.round(ratio * 100)}% of the text, like a summary`;
  if (ratio > 1.8) return `it wrote ${Math.round(ratio * 100)}% of the text, so something was added`;
  return undefined;
}

/** One author–year reference, maybe after "see". The text is trimmed first, so no part of the pattern has to skip spaces at its ends. */
const isCitation = (item: string) => CITATION.test(item.trim().replace(LEAD_IN, ''));

/**
 * The text without its references: parentheses holding only author–year citations, and numbered
 * citations ("[12]", "[3–5]"). They say where a claim comes from, not what the paragraph says, so
 * the points may leave them out; they stay in the original. A year in the running text
 * ("Bishop (2004) showed") is kept, like every other number.
 * @internal Exported for tests.
 */
export function withoutCitations(text: string) {
  return text
    .replace(/\(([^()]*)\)/g, (whole, inner: string) => (inner.split(';').every(isCitation) ? '' : whole))
    .replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '');
}

/**
 * Numbers as written, with thousands separators dropped: "1,200" and "1200" are the same number.
 * A footnote mark after a sentence or citation (".1", ")2") is a reference, not a number the text states.
 */
function numbers(text: string) {
  return new Set(
    (
      withoutCitations(text)
        .normalize('NFKC')
        .replace(/(?<=[.)\]])\d{1,2}(?=\s|$)/g, '')
        .match(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu) ?? []
    ).map(number => number.replace(/,(?=\d{3}(?!\d))/g, '')),
  );
}

function clean(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:[-*•・]\s*)+/, '')
    .replace(/\*\*/g, '');
}

/** A model that writes "Term: what it is" in the text has already said the term. */
function dropRepeatedTerm(term: string, text: string) {
  if (!term || !text.toLowerCase().startsWith(term.toLowerCase())) return text;
  const rest = text.slice(term.length).replace(/^\s*[:：\-–—]\s*/, '');
  return rest && rest !== text.slice(term.length) ? rest : text;
}

/**
 * Asks the chosen AI for points for one paragraph. Asks once more when the first answer fails the
 * checks, since small models vary between answers; after that the paragraph stays as it is.
 */
export async function makePoints(
  text: string,
  language: string,
  context: PointsContext,
  signal?: AbortSignal,
): Promise<PointsResult> {
  const sentences = paragraphSentences(text, language);
  if (tooShortForPoints(text, language, sentences)) return { error: 'too-short' };
  if (text.length > LONGEST) return { error: 'too-long' };
  const chosen = await chooseProvider(context, language, { trigger: 'user', rough: true });
  if ('unavailable' in chosen) return chosen;
  const { provider } = chosen;
  const { ask, timedOut } = asker(provider, context, signal);
  try {
    return await askTwice(ask, provider, sentences, buildPointsRequest(sentences, language));
  } catch (error) {
    if (signal?.aborted) return { error: 'cancelled' };
    if (timedOut()) return { error: 'timeout' };
    console.warn('Pleat Reader could not make points for this paragraph', error);
    return { error: error instanceof AiError ? error.code : 'failed' };
  } finally {
    provider.dispose?.();
  }
}

/** Asks for points, and once more if the answer fails the checks. */
async function askTwice(
  ask: ReturnType<typeof asker>['ask'],
  provider: AiProvider,
  sentences: string[],
  request: RefineRequest,
): Promise<PointsResult> {
  let detail = '';
  for (const label of ['points', 'points, second try']) {
    const checked = checkPoints(await ask(request, label), sentences);
    if ('points' in checked) return { points: checked.points, provider: provider.id, where: provider.where };
    if (checked.problem === 'one-point') return { error: 'one-point' };
    detail = checked.problem;
    // Beside the request's own log entry (prompt and raw answer) in the side panel's console.
    console.warn(`Pleat Reader AI · ${label} · not used: ${detail}`);
  }
  return { error: 'bad-output', detail };
}
