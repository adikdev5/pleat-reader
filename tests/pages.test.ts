// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRulesMap, checkCoverage, MAX_ROWS, type ParsedMap } from '../src/map';
import { asAutoCaptions, clock, parseVtt, sentenceTimes, transcriptBlocks } from './helpers/captions';
import { htmlBlocks } from './helpers/html-blocks';

// Real, freely licensed pages (see fixtures/pages/SOURCES.md). Pages you save to
// fixtures/pages-local/ (ignored by Git) get the invariant checks too.
interface Expectations {
  title: string;
  rough: boolean;
  roughReason?: string;
  rows: [number, number];
  topTitles?: string[];
  hasIntros?: boolean;
  firstRowIsLead?: boolean;
}

const folders = ['tests/fixtures/pages', 'tests/fixtures/pages-local'].filter(existsSync);
const pages = folders.flatMap(folder =>
  readdirSync(folder)
    .filter(file => /\.(html|vtt)$/.test(file))
    .map(file => ({ folder, file, name: file.replace(/\.\w+$/, '') })),
);

/** Pages are HTML; video caption tracks (WebVTT) become one transcript, with a time for every sentence. */
function load(folder: string, file: string) {
  const text = readFileSync(join(folder, file), 'utf8');
  if (file.endsWith('.html')) return { ...htmlBlocks(text), time: undefined };
  const { title, cues } = parseVtt(text);
  const transcript = transcriptBlocks(cues, 'en');
  return { title, language: 'en', blocks: transcript.blocks, time: (map: ParsedMap) => sentenceTimes(map, transcript) };
}
const squash = (text: string) => text.replace(/\s+/g, '');

function outline(map: ParsedMap, times?: number[]) {
  const lines = [
    `Title: ${map.title}`,
    `Language: ${map.language} · ${map.sentences.length} sentences · ${map.rough ? `rough (${map.roughReason})` : 'not rough'}`,
    '',
  ];
  for (const block of map.blocks) {
    const number = block.id.slice(1);
    const name = block.title.length > 90 ? `${block.title.slice(0, 89)}…` : block.title;
    const at = times ? ` ${clock(times[block.from])}` : '';
    lines.push(
      `${block.parentId ? '    ' : ''}${number.padEnd(5)}${at} [${block.from}–${block.to}] ${name}${block.fromHeading ? '' : '  (first sentence)'}`,
    );
  }
  return lines.join('\n') + '\n';
}

describe.each(pages)('$name', ({ folder, file, name }) => {
  const source = load(folder, file);
  const map = buildRulesMap(source.blocks, source.title);

  // @feature MAP-08 MAP-05
  it('reaches every sentence, loses no text, fits the panel and names rows only with source text', () => {
    expect(checkCoverage(map.blocks, map.sentences.length)).toEqual([]);
    expect(squash(map.sentences.map(s => s.text).join(''))).toBe(squash(source.blocks.map(b => b.text).join('')));
    const top = map.blocks.filter(b => !b.parentId);
    expect(map.blocks.length).toBeLessThanOrEqual(Math.max(MAX_ROWS, top.length));
    const names = new Set([
      ...source.blocks.filter(b => b.kind === 'heading').map(b => b.text),
      ...map.sentences.map(s => s.text),
    ]);
    for (const block of map.blocks) expect(names.has(block.title), block.title).toBe(true);
    for (const sentence of map.sentences) expect(sentence.language).toBe(source.blocks[sentence.source].language);
  });

  const expectationsFile = join(folder, `${name}.expect.json`);
  if (existsSync(expectationsFile)) {
    const expected: Expectations = JSON.parse(readFileSync(expectationsFile, 'utf8'));
    // @feature MAP-08 MAP-06
    it('matches what a person expects after reading the page', () => {
      const top = map.blocks.filter(b => !b.parentId);
      expect(map.title).toBe(expected.title);
      expect(map.rough).toBe(expected.rough);
      if (expected.roughReason) expect(map.roughReason).toBe(expected.roughReason);
      expect(map.blocks.length).toBeGreaterThanOrEqual(expected.rows[0]);
      expect(map.blocks.length).toBeLessThanOrEqual(expected.rows[1]);
      if (expected.topTitles) expect(top.map(b => b.title)).toEqual(expected.topTitles);
      if (expected.hasIntros !== undefined) {
        const intros = top.some(section => {
          const first = map.blocks.find(b => b.parentId === section.id);
          return first && first.from > section.from + 1;
        });
        expect(intros).toBe(expected.hasIntros);
      }
      if (expected.firstRowIsLead) expect(top[0].to - top[0].from + 1).toBeLessThanOrEqual(6);
    });
  }

  if (folder === 'tests/fixtures/pages') {
    // @feature MAP-08
    it('keeps a reviewed outline, so parser changes show as before/after lists', async () => {
      await expect(outline(map, source.time?.(map))).toMatchFileSnapshot(`fixtures/pages/__maps__/${name}.txt`);
    });
  }
});

describe('auto-generated captions', () => {
  // @feature MAP-06 MAP-08
  it('marks a transcript with no punctuation as rough, and still reaches every word', () => {
    const { cues } = parseVtt(readFileSync('tests/fixtures/pages/video-lecture-captions.vtt', 'utf8'));
    const { blocks } = transcriptBlocks(asAutoCaptions(cues), 'en');
    const map = buildRulesMap(blocks);
    expect(map).toMatchObject({ rough: true, roughReason: 'no-punctuation' });
    expect(checkCoverage(map.blocks, map.sentences.length)).toEqual([]);
    expect(squash(map.sentences.map(s => s.text).join(''))).toBe(squash(blocks.map(b => b.text).join('')));
  });
});
