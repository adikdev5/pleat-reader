// Caption tracks to parser input. A track is one continuous stream, so cues are joined into
// paragraphs only at long pauses. Every character remembers the time its cue starts, so each
// sentence, and so each row, gets a timestamp.
import { ownRange } from './rows';
import type { MapBlock, ParsedMap, Sentence, SourceBlock } from './types';

/** `words`: auto-captions only, where each word starts in `text` and when it is said. */
export interface Cue {
  start: number;
  end: number;
  text: string;
  words?: Mark[];
}

interface Mark {
  offset: number;
  time: number;
}

/** `marks`: per block, where each cue (or, for auto-captions, each word) starts and when. */
export interface Transcript {
  blocks: SourceBlock[];
  marks: Mark[][];
  timeAt: (block: number, offset: number) => number;
}

interface Json3 {
  events?: { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string; tOffsetMs?: number }[] }[];
}

/** A stretch of a paragraph and when it is said: a word of auto-captions, or a line of creator captions. */
export interface Piece {
  text: string;
  time: number;
}

export interface Chapter {
  start: number;
  title: string;
}

interface ChapterRenderer {
  title?: { simpleText?: string };
  timeRangeStartMillis?: number;
}

/** A paragraph of a transcript in Reader view: a row's title, or some of its sentences. */
export interface TranscriptParagraph {
  text: string;
  heading: boolean;
  row: string;
  from: number;
  pieces?: Piece[];
}

const SOUNDS =
  'music|applause|laughter|laughs?|laughing|cheering|cheers|inaudible|silence|crosstalk|noise|chuckles?|sighs?|音楽|拍手|笑い|笑';

/** Scripts written without spaces between words (Japanese, Chinese, Thai…), and their punctuation. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\u3000-\u303Fー\uFF00-\uFFEF]/u;

/** Letters before a paragraph may end where the speaker paused; past the second, it ends at the next sentence. */
const PARAGRAPH = 320,
  LONG_PARAGRAPH = 900;

/**
 * Caption text without what isn't speech: sound tags ("[Music]", "(applause)", "［拍手］"), music
 * notes, and the marks for a new speaker (">>", a leading "- ").
 * @internal Exported for tests.
 */
export function tidyCaption(text: string) {
  return text
    .replace(/\[[^[\]]*\]|［[^［］]*］|【(?:音楽|拍手|笑い?)】/gu, ' ')
    .replace(new RegExp(String.raw`[(（]\s*(?:${SOUNDS})[^)）]*[)）]`, 'giu'), ' ')
    .replace(/[♪♫♬]+/gu, ' ')
    .replace(/(?:&gt;){2,}|>{2,}/g, ' ')
    .replace(/^\s*-\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(\S) (?=(\S))/gu, (gap, before: string, after: string) => (spaced(before, after) ? gap : before));
}

/** Whether two pieces of speech joined here need a space: not when either side is in a script without them. */
const spaced = (before = '', after = '') => !UNSPACED.test(before) && !UNSPACED.test(after);

/** Pieces of speech joined as written: "so today", but "今日は記憶". */
const joinSpoken = (parts: string[]) =>
  parts.reduce(
    (text, part) => (text && part ? `${text}${spaced(text.at(-1), part[0]) ? ' ' : ''}${part}` : text || part),
    '',
  );

/**
 * "1:02:03.5" (or "02:03,5") as seconds.
 * @internal Exported for tests.
 */
export function clockSeconds(stamp: string) {
  return stamp
    .replace(',', '.')
    .split(':')
    .map(Number)
    .reduce((total, part) => total * 60 + part, 0);
}

/**
 * YouTube's json3 caption format. Creator captions arrive as whole lines; auto-generated ones as
 * timed words with no punctuation, which become pause-separated phrases instead of cues.
 * `unpunctuated`: next to no sentence ends anywhere. Always so for auto-captions, and common for
 * creator captions in Japanese, written as bare lines with no 。.
 */
export function parseJson3(data: unknown): { cues: Cue[]; automatic: boolean; unpunctuated: boolean } {
  const events = ((data as Json3)?.events ?? []).filter(event => event.segs?.length);
  const words: { time: number; text: string }[] = [];
  const cues: Cue[] = [];
  let timedWords = 0;
  for (const event of events) {
    const start = (event.tStartMs ?? 0) / 1000;
    const segs = event.segs!.filter(seg => seg.utf8 && seg.utf8 !== '\n');
    if (segs.some(seg => seg.tOffsetMs !== undefined)) timedWords++;
    const text = tidyCaption(segs.map(seg => seg.utf8).join(''));
    if (!text) continue;
    // Rolling captions repeat a line as the next one comes in.
    if (text !== cues.at(-1)?.text) cues.push({ start, end: start + (event.dDurationMs ?? 0) / 1000, text });
    for (const seg of segs) {
      const word = tidyCaption(seg.utf8!);
      if (word) words.push({ time: start + (seg.tOffsetMs ?? 0) / 1000, text: word });
    }
  }
  const punctuated = cues.filter(cue => /[.!?。！？]["”’)]?$/.test(cue.text)).length;
  const automatic = timedWords > events.length / 2 && punctuated < cues.length / 10;
  // Counted anywhere in a line, since creator lines often break mid-sentence; "3.5" is no sentence end.
  const ends = cues.reduce(
    (count, cue) => count + (cue.text.match(/[!?。！？]|\.(?=["”’)]?(?:\s|$))/gu)?.length ?? 0),
    0,
  );
  const unpunctuated = automatic || ends < cues.length / 10;
  return automatic ? { cues: phrases(words), automatic, unpunctuated } : { cues, automatic, unpunctuated };
}

/** Auto-captions: split the word stream at pauses, so each phrase can become a row edge. */
function phrases(words: { time: number; text: string }[]): Cue[] {
  const cues: Cue[] = [];
  let current: { time: number; text: string }[] = [];
  const flush = (end: number) => {
    if (!current.length) return;
    let text = '';
    const marks: Mark[] = [];
    for (const word of current) {
      if (text && spaced(text.at(-1), word.text[0])) text += ' ';
      marks.push({ offset: text.length, time: word.time });
      text += word.text;
    }
    cues.push({ start: current[0].time, end, text, words: marks });
    current = [];
  };
  words.forEach((word, i) => {
    const previous = words[i - 1];
    if (previous && (word.time - previous.time > 1.2 || current.length >= 30)) flush(word.time);
    current.push(word);
  });
  flush(words.at(-1)?.time ?? 0);
  return cues;
}

/**
 * Creator captions: one paragraph per stretch between long pauses.
 * Auto-captions (`separate`): each phrase is its own paragraph, since there is no punctuation to split on.
 */
export function transcriptBlocks(
  cues: Cue[],
  language: string,
  options: { pause?: number; separate?: boolean } = {},
): Transcript {
  const pause = options.pause ?? 2;
  const blocks: SourceBlock[] = [];
  const starts: { offset: number; time: number }[][] = [];
  cues.forEach((cue, i) => {
    if (!i || options.separate || cue.start - cues[i - 1].end > pause) {
      blocks.push({ kind: 'paragraph', text: '', language });
      starts.push([]);
    }
    const block = blocks[blocks.length - 1];
    if (block.text && spaced(block.text.at(-1), cue.text[0])) block.text += ' ';
    const base = block.text.length;
    if (cue.words?.length)
      starts[starts.length - 1].push(...cue.words.map(word => ({ offset: base + word.offset, time: word.time })));
    else starts[starts.length - 1].push({ offset: base, time: cue.start });
    block.text += cue.text;
  });
  const timeAt = (block: number, offset: number) => {
    let time = starts[block]?.[0]?.time ?? 0;
    for (const start of starts[block] ?? []) if (start.offset <= offset) time = start.time;
    return time;
  };
  return { blocks, marks: starts, timeAt };
}

/** The start time of every sentence in a map built from a transcript. */
export function sentenceTimes(map: ParsedMap, transcript: Transcript): number[] {
  return sentenceOffsets(map, transcript).map((at, order) =>
    transcript.timeAt(map.sentences[order].source, Math.max(0, at)),
  );
}

/** Where each sentence starts in its transcript block; -1 when it can't be found there. */
function sentenceOffsets(map: ParsedMap, transcript: Transcript): number[] {
  const cursor = transcript.blocks.map(() => 0);
  return map.sentences.map(sentence => {
    const at = (transcript.blocks[sentence.source]?.text ?? '').indexOf(sentence.text, cursor[sentence.source]);
    if (at >= 0) cursor[sentence.source] = at;
    return at;
  });
}

/** A sentence cut where its words (or lines) start being said. */
function sentencePieces(transcript: Transcript, source: number, text: string, at: number): Piece[] {
  if (at < 0) return [{ text, time: transcript.timeAt(source, 0) }];
  const cuts = (transcript.marks[source] ?? []).filter(mark => mark.offset > at && mark.offset < at + text.length);
  const pieces: Piece[] = [];
  let from = at;
  for (const cut of [...cuts, { offset: at + text.length, time: 0 }]) {
    pieces.push({ text: text.slice(from - at, cut.offset - at), time: transcript.timeAt(source, from) });
    from = cut.offset;
  }
  return pieces.filter(piece => piece.text);
}

/**
 * The same pieces over a text with the same letters in the same order (the AI added punctuation):
 * each piece starts at its first letter. Undefined when the letters differ.
 */
export function piecesFor(pieces: Piece[], text: string): Piece[] | undefined {
  const letter = /[\p{L}\p{N}]/u;
  const count = (value: string) => [...value].filter(char => letter.test(char)).length;
  const starts = pieces.map((_, i) =>
    count(
      pieces
        .slice(0, i)
        .map(piece => piece.text)
        .join(''),
    ),
  );
  if (count(text) !== count(pieces.map(piece => piece.text).join(''))) return undefined;
  const result: Piece[] = [];
  let letters = 0,
    next = 0;
  for (const char of text) {
    // A piece starts at its first letter; punctuation before it stays with the piece before.
    while (letter.test(char) && next < pieces.length && starts[next] === letters) {
      if (pieces[next].text.length && count(pieces[next].text)) result.push({ text: '', time: pieces[next].time });
      next++;
    }
    if (!result.length) result.push({ text: '', time: pieces[0]?.time ?? 0 });
    result[result.length - 1].text += char;
    if (letter.test(char)) letters++;
  }
  return result.filter(piece => piece.text);
}

/**
 * The video's own chapters: the markers YouTube draws on the player (the creator's, or ones YouTube
 * made), otherwise timestamps in the description. Fewer than two, or none at 0:00, is no chapters.
 */
export function videoChapters(initialData: unknown, description = ''): Chapter[] {
  const fromPlayer = playerChapters(initialData);
  return fromPlayer.length ? fromPlayer : descriptionChapters(description);
}

function playerChapters(initialData: unknown): Chapter[] {
  // markersMap holds DESCRIPTION_CHAPTERS and/or AUTO_CHAPTERS; the creator's come first when both are there.
  const lists: { key: string; chapters: Chapter[] }[] = [];
  const walk = (value: unknown, depth: number) => {
    if (!value || typeof value !== 'object' || depth > 40) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.markersMap)) {
      for (const entry of record.markersMap as {
        key?: string;
        value?: { chapters?: { chapterRenderer?: ChapterRenderer }[] };
      }[]) {
        const chapters = (entry.value?.chapters ?? []).flatMap(({ chapterRenderer: chapter }) =>
          chapter?.title?.simpleText?.trim() && Number.isFinite(chapter.timeRangeStartMillis)
            ? [{ start: chapter.timeRangeStartMillis! / 1000, title: chapter.title.simpleText.trim() }]
            : [],
        );
        if (chapters.length) lists.push({ key: entry.key ?? '', chapters });
      }
      return;
    }
    for (const child of Object.values(record)) walk(child, depth + 1);
  };
  walk(initialData, 0);
  lists.sort((a, b) => Number(b.key === 'DESCRIPTION_CHAPTERS') - Number(a.key === 'DESCRIPTION_CHAPTERS'));
  return usable(lists[0]?.chapters ?? []);
}

/** "0:00 Intro", "12:34 – Results" or "Results (1:02:03)": one chapter per line, as YouTube reads them. */
function descriptionChapters(description: string): Chapter[] {
  const stamp = String.raw`((?:\d{1,2}:)?\d{1,2}:\d{2})`;
  const before = new RegExp(String.raw`^[\s\-–—•・*▶►]*[(\[]?${stamp}[)\]]?\s*[-–—:|：]?\s*(.+)$`, 'u');
  const after = new RegExp(String.raw`^[\s\-–—•・*▶►]*(.+?)\s*[-–—:|：]?\s*[(\[]?${stamp}[)\]]?\s*$`, 'u');
  const chapters: Chapter[] = [];
  for (const line of description.split('\n')) {
    const first = before.exec(line.trim());
    const last = first ? undefined : after.exec(line.trim());
    const [time, title] = first ? [first[1], first[2]] : last ? [last[2], last[1]] : [];
    if (time && title?.trim()) chapters.push({ start: clockSeconds(time), title: title.trim() });
  }
  return usable(chapters);
}

function usable(chapters: Chapter[]): Chapter[] {
  const ordered = chapters.filter((chapter, i) => !i || chapter.start > chapters[i - 1].start);
  return ordered.length >= 2 && ordered[0].start < 1 ? ordered : [];
}

/** Contents rows from chapters: each starts at the first sentence spoken in it, under the chapter's own name. */
export function chapterRows(chapters: Chapter[], times: number[]): MapBlock[] {
  const starts: { from: number; title: string }[] = [];
  for (const chapter of chapters) {
    // Captions often start a moment before the chapter marker.
    const from = times.findIndex(time => time >= chapter.start - 1);
    if (from < 0) continue;
    // A chapter with no speech before the next one: the next chapter is where that sentence belongs.
    if (starts.at(-1)?.from === from) starts.pop();
    starts.push({ from, title: chapter.title });
  }
  if (!starts.length) return [];
  starts[0].from = 0;
  return starts.map((start, i) => ({
    id: `s${i + 1}`,
    title: start.title,
    titleIsGenerated: false,
    fromHeading: true,
    from: start.from,
    to: i + 1 < starts.length ? starts[i + 1].from - 1 : times.length - 1,
    by: 'rules',
  }));
}

/**
 * A transcript laid out for reading: each row's title, then its sentences in paragraphs. Creator
 * captions break where the speaker paused; auto-captions, where every phrase is its own block,
 * gather phrases until a paragraph is long enough. No sentence is left out or repeated.
 */
export function transcriptParagraphs(
  map: ParsedMap,
  rows: MapBlock[],
  automatic: boolean,
  transcript?: Transcript,
): TranscriptParagraph[] {
  const paragraphs: TranscriptParagraph[] = [];
  const offsets = transcript ? sentenceOffsets(map, transcript) : [];
  for (const row of rows) {
    const { from, to } = ownRange(rows, row);
    paragraphs.push({ text: row.title, heading: true, row: row.id, from: row.from });
    let current: Sentence[] = [];
    let length = 0;
    const flush = () => {
      if (current.length) {
        const text = joinSpoken(current.map(sentence => sentence.text));
        const pieces =
          transcript &&
          current.flatMap((sentence, i) => {
            const own = sentencePieces(transcript, sentence.source, sentence.text, offsets[sentence.order]);
            // The space joinSpoken put between sentences goes with the sentence before.
            const after = current[i + 1];
            if (after && spaced(sentence.text.at(-1), after.text[0]) && own.length)
              own[own.length - 1] = { ...own[own.length - 1], text: `${own[own.length - 1].text} ` };
            return own;
          });
        paragraphs.push({ text, heading: false, row: row.id, from: current[0].order, ...(pieces ? { pieces } : {}) });
      }
      current = [];
      length = 0;
    };
    for (let order = from; order <= to; order++) {
      const sentence = map.sentences[order];
      if (!sentence) continue;
      const pause = current.length > 0 && current.at(-1)!.source !== sentence.source;
      if ((pause && (!automatic || length >= PARAGRAPH)) || length >= LONG_PARAGRAPH) flush();
      current.push(sentence);
      length += sentence.text.length + 1;
    }
    flush();
  }
  return paragraphs;
}

export const clock = (time: number) => {
  const total = Math.max(0, Math.floor(time));
  const hours = Math.floor(total / 3600),
    minutes = Math.floor((total % 3600) / 60),
    seconds = total % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${minutes}:${String(seconds).padStart(2, '0')}`;
};
