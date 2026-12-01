import { describe, expect, it } from 'vitest';
import { buildRulesMap, checkCoverage, type MapBlock, MAX_ROWS, segmentSentences, type SourceBlock } from '../src/map';
import { contentWords } from '../src/map/words';

const h = (level: number, text: string, language = 'en'): SourceBlock => ({ kind: 'heading', level, text, language });
const p = (text: string, language = 'en', page?: number): SourceBlock => ({ kind: 'paragraph', text, language, page });
const li = (text: string, ordered = false): SourceBlock => ({ kind: 'list-item', text, ordered, language: 'en' });
const row = (id: string, from: number, to: number, parentId?: string): MapBlock => ({
  id,
  from,
  to,
  parentId,
  title: id,
  titleIsGenerated: false,
  fromHeading: false,
  by: 'rules',
});
const top = (blocks: MapBlock[]) => blocks.filter(block => !block.parentId);
const vocab: Record<string, string[]> = {
  glacier: ['ice', 'melt', 'cold', 'snow', 'frozen', 'polar', 'crevasse'],
  volcano: ['lava', 'ash', 'magma', 'crater', 'eruption', 'smoke', 'basalt'],
  desert: ['sand', 'dune', 'cactus', 'heat', 'camel', 'oasis', 'drought'],
};
const topicText = (topic: string, count: number) =>
  Array.from(
    { length: count },
    (_, i) => `The ${vocab[topic][i % 7]} and the ${vocab[topic][(i + 3) % 7]} near the ${topic}.`,
  ).join(' ');
const sentencesOf = (topic: string, count: number) =>
  Array.from(
    { length: count },
    (_, i) =>
      `The ${topic} ${['grew', 'changed', 'moved', 'shifted', 'rose', 'fell'][i % 6]} in step ${i + 1} of the ${topic} story.`,
  ).join(' ');

describe('sentences', () => {
  // @feature MAP-01
  it('numbers every sentence up front, keeps headings whole, and tolerates invalid language tags', () => {
    const sentences = segmentSentences([
      h(2, 'A heading. With a period'),
      p('One. Two! Three?'),
      p('Hello. Again.', 'not_a_locale'),
      p('   '),
    ]);
    expect(sentences.map(s => s.text)).toEqual([
      'A heading. With a period',
      'One.',
      'Two!',
      'Three?',
      'Hello.',
      'Again.',
    ]);
    expect(sentences.map(s => s.order)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(sentences.map(s => s.source)).toEqual([0, 1, 1, 1, 2, 2]);
  });
});

describe('sections from headings', () => {
  // @feature MAP-02
  it('makes h2 sections with intros and h3 parts, and uses a leading h1 as the title', () => {
    const map = buildRulesMap([
      h(1, 'How memory works'),
      h(2, 'Getting information in'),
      p('Encoding comes first. It matters.'),
      h(3, 'Attention'),
      p('Attention gates storage. Phones split it.'),
      h(3, 'Depth'),
      p('Deep processing helps. Meaning sticks.'),
      h(2, 'Why we forget'),
      p('Forgetting is normal. It levels off.'),
    ]);
    expect(map.title).toBe('How memory works');
    expect(top(map.blocks).map(b => b.title)).toEqual(['Getting information in', 'Why we forget']);
    expect(map.blocks.filter(b => b.parentId === 's1').map(b => b.title)).toEqual(['Attention', 'Depth']);
    const [section, firstPart] = map.blocks;
    expect(section.from).toBe(0);
    expect(firstPart.from).toBeGreaterThan(section.from + 1); // the intro sits between the heading and the first part
    expect(map.blocks.every(b => b.fromHeading && !b.titleIsGenerated)).toBe(true);
    expect(map.rough).toBe(false);
    expect(checkCoverage(map.blocks, map.sentences.length)).toEqual([]);
  });

  // @feature MAP-02
  it('folds a one-line preamble into the first section and keeps lists whole', () => {
    const map = buildRulesMap([
      p('By Staff Reporter'),
      h(2, 'Steps'),
      li('Open it.', true),
      li('Read it.', true),
      h(2, 'After'),
      p('Done. Really.'),
    ]);
    expect(top(map.blocks).map(b => b.title)).toEqual(['Steps', 'After']);
    expect(map.blocks[0]).toMatchObject({ from: 0, to: 3 });
  });

  // @feature MAP-02
  it('treats short bold-style lines before longer paragraphs as headings when there are at least two', () => {
    const long =
      'This paragraph is long enough to read as body text rather than a heading, with several clauses and a full stop at the end.';
    const map = buildRulesMap([
      p('The opening paragraph sets the scene. It has two sentences.'),
      p('What happened'),
      p(long),
      p('What comes next'),
      p(long),
    ]);
    expect(top(map.blocks).map(b => b.title)).toEqual([
      'The opening paragraph sets the scene.',
      'What happened',
      'What comes next',
    ]);
    expect(map.rough).toBe(false);
  });

  // @feature VIDEO-01
  it('never takes a transcript’s short spoken lines for headings', () => {
    const long =
      '所以在悬崖上开着的车砰地一下撞上了路障，那个声音响彻四周，车越过路障，就那样扑通一声掉进了大海里。'.repeat(3);
    const blocks = [
      p(long, 'zh'),
      p('连车一起', 'zh'),
      p(long, 'zh'),
      p('就这样，这个人承受不了那份罪过', 'zh'),
      p(long, 'zh'),
    ];
    expect(buildRulesMap(blocks).blocks.some(block => block.fromHeading)).toBe(true);
    const map = buildRulesMap(blocks, '', { transcript: true });
    expect(map.blocks.some(block => block.fromHeading)).toBe(false);
  });
});

describe('long transcripts', () => {
  // @feature VIDEO-01
  it('builds the rows of a 77-minute talk without stalling the page', () => {
    const words = ['film', 'father', 'boxing', 'writing', 'money', 'family', 'acting', 'body', 'fame', 'regret'];
    // One caption paragraph with no long pauses, the slowest case: 300 sentences split between sentences.
    const talk = Array.from(
      { length: 300 },
      (_, i) =>
        `So I think the ${words[i % 10]} and the ${words[(i * 3) % 10]} were what I kept saying no about in ${i} ways.`,
    ).join(' ');
    const started = performance.now();
    const map = buildRulesMap([p(talk)], '', { transcript: true });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(map.sentences.length).toBeGreaterThan(250);
    expect(checkCoverage(map.blocks, map.sentences.length)).toEqual([]);
  });
});

describe('pages with no headings', () => {
  // @feature MAP-03
  it('gives each of up to 8 paragraphs its own row, named by its first sentence', () => {
    const paragraphs = Array.from({ length: 6 }, (_, i) =>
      p(`Paragraph ${i + 1} opens here. It continues for a while. Then it ends.`),
    );
    const map = buildRulesMap(paragraphs);
    expect(map.blocks).toHaveLength(6);
    expect(map.blocks[2].title).toBe('Paragraph 3 opens here.');
    expect(map.blocks.every(b => !b.titleIsGenerated && !b.fromHeading)).toBe(true);
    expect(map).toMatchObject({ rough: true, roughReason: 'no-headings' });
  });

  // @feature MAP-03
  it('groups many short news paragraphs: the lead first, then splits at paragraph edges near topic changes', () => {
    const topics = [
      'council vote park',
      'housing opponents cost',
      'survey supporters garden',
      'construction spring soil',
    ];
    const blocks = [p('The council voted on Tuesday to build a park. The vote was 7 to 2.')];
    for (const topic of topics) for (let k = 0; k < 4; k++) blocks.push(p(sentencesOf(topic.split(' ')[k % 3], 2)));
    const map = buildRulesMap(blocks);
    const rows = top(map.blocks);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.length).toBeLessThanOrEqual(8);
    expect(rows[0]).toMatchObject({ from: 0, to: 1 });
    const paragraphStarts = new Set(
      map.sentences.filter((s, i) => i === 0 || map.sentences[i - 1].source !== s.source).map(s => s.order),
    );
    expect(rows.every(r => paragraphStarts.has(r.from))).toBe(true);
    expect(map.rough).toBe(true);
    expect(checkCoverage(map.blocks, map.sentences.length)).toEqual([]);
  });

  // @feature MAP-03
  it('splits one wall of a paragraph between sentences where the vocabulary changes', () => {
    const wall = [topicText('glacier', 7), topicText('volcano', 7), topicText('desert', 7)].join(' ');
    const map = buildRulesMap([p(wall)]);
    expect(map.blocks.map(b => b.from)).toEqual([0, 7, 14]);
  });

  // @feature MAP-03
  it('keeps a very short page whole-paragraph and not rough, and handles a title-only page', () => {
    const map = buildRulesMap([p('Short. Page.'), p('Two paragraphs.')]);
    expect(map.blocks).toHaveLength(2);
    expect(map.rough).toBe(false);
    expect(buildRulesMap([h(1, 'Only a title')]).blocks).toMatchObject([{ from: 0, to: 0 }]);
    expect(buildRulesMap([]).blocks).toEqual([]);
  });
});

describe('size budget', () => {
  // @feature MAP-04
  it("drops the widest section's parts until the list fits the panel", () => {
    const blocks: SourceBlock[] = [];
    for (let i = 0; i < 6; i++) {
      blocks.push(h(2, `Section ${i}`), p('Intro text here.'));
      for (let j = 0; j < 6; j++) blocks.push(h(3, `Part ${i}.${j}`), p('Body text. More body.'));
    }
    const map = buildRulesMap(blocks);
    expect(map.blocks.length).toBeLessThanOrEqual(MAX_ROWS);
    expect(top(map.blocks)).toHaveLength(6);
    expect(checkCoverage(map.blocks, map.sentences.length)).toEqual([]);
  });
});

describe('coverage', () => {
  // @feature MAP-05
  it('accepts a tiling with section intros and reports every kind of problem with its range', () => {
    expect(checkCoverage([row('a', 0, 4), row('a1', 2, 3, 'a'), row('a2', 4, 4, 'a'), row('b', 5, 9)], 10)).toEqual([]);
    expect(checkCoverage([row('a', 0, 3), row('b', 6, 9)], 10)).toEqual([{ kind: 'gap', from: 4, to: 5 }]);
    expect(checkCoverage([row('a', 0, 5), row('b', 4, 9)], 10)).toEqual([
      { kind: 'overlap', from: 4, to: 5, blockId: 'b' },
    ]);
    expect(checkCoverage([row('a', 0, 12)], 10)).toContainEqual({
      kind: 'out-of-range',
      from: 0,
      to: 12,
      blockId: 'a',
    });
    expect(checkCoverage([row('a', 5, 2), row('b', 0, 9)], 10)).toContainEqual({
      kind: 'inverted',
      from: 5,
      to: 2,
      blockId: 'a',
    });
    expect(checkCoverage([row('a', 0, 9), row('c', 0, 1, 'missing')], 10)).toContainEqual({
      kind: 'bad-parent',
      from: 0,
      to: 1,
      blockId: 'c',
    });
    expect(checkCoverage([row('a', 0, 9), row('a1', 0, 9, 'a'), row('a1x', 0, 9, 'a1')], 10)).toContainEqual({
      kind: 'bad-parent',
      from: 0,
      to: 9,
      blockId: 'a1x',
    });
    expect(checkCoverage([row('a', 0, 9), row('a1', 2, 7, 'a')], 10)).toEqual([{ kind: 'gap', from: 8, to: 9 }]);
    expect(checkCoverage([], 3)).toEqual([{ kind: 'empty', from: 0, to: 2 }]);
  });

  // @feature MAP-05
  it('always covers every sentence of generated mixed documents', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let doc = 0; doc < 60; doc++) {
      const blocks: SourceBlock[] = random() < 0.5 ? [h(1, 'Title')] : [];
      const count = 1 + Math.floor(random() * 40);
      for (let i = 0; i < count; i++) {
        const r = random();
        if (r < 0.15) blocks.push(h(2 + Math.floor(random() * 3), `Heading ${i}`));
        else if (r < 0.3) blocks.push(li(`Item ${i}.`, random() < 0.5));
        else
          blocks.push(
            p(sentencesOf(['sea', 'rock', 'tree', 'city'][Math.floor(random() * 4)], 1 + Math.floor(random() * 20))),
          );
      }
      const map = buildRulesMap(blocks);
      expect(checkCoverage(map.blocks, map.sentences.length)).toEqual([]);
      expect(map.blocks.length).toBeLessThanOrEqual(Math.max(MAX_ROWS, top(map.blocks).length));
    }
  });
});

describe('rough signal', () => {
  // @feature MAP-06
  it('flags long sections under a heading, and pages with no headings', () => {
    const map = buildRulesMap([h(2, 'Only heading'), p(sentencesOf('river', 40))]);
    expect(map).toMatchObject({ rough: true, roughReason: 'long-sections' });
    expect(buildRulesMap([h(2, 'A'), p('One. Two.'), h(2, 'B'), p('Three. Four.')]).rough).toBe(false);
  });
});

describe('non-English pages', () => {
  // @feature MAP-07
  it('splits Chinese with no spaces into sentences and words, and finds topic changes', () => {
    const topic = (word: string, n: number) =>
      Array.from({ length: n }, (_, i) => `${word}今天也变了，这是第${i + 1}次。`).join('');
    const map = buildRulesMap([p(topic('万里长城', 8) + topic('大熊猫', 8) + topic('猪肉饺子', 8), 'zh')]);
    expect(map.language).toBe('zh');
    expect(map.sentences).toHaveLength(24);
    expect(map.sentences[0].text).toBe('万里长城今天也变了，这是第1次。');
    expect(map.blocks.map(b => b.from)).toEqual(expect.arrayContaining([8, 16]));
    expect(contentWords('ＡＢＣ去北京', 'zh')).toContain('abc');
  });

  // @feature MAP-07
  it('keeps per-block languages on mixed pages and names rows in their own language', () => {
    const map = buildRulesMap([
      h(2, '概述', 'zh'),
      p('这是中文。第二句。', 'zh'),
      h(2, 'Summary'),
      p('This is English. Second one.'),
    ]);
    expect(map.sentences.map(s => s.language)).toEqual(['zh', 'zh', 'zh', 'en', 'en', 'en']);
    expect(top(map.blocks).map(b => b.title)).toEqual(['概述', 'Summary']);
  });

  // @feature MAP-03
  it('carries PDF page numbers onto rows', () => {
    const map = buildRulesMap([p('First page text. More.', 'en', 1), p('Second page text. More.', 'en', 2)]);
    expect(map.blocks.map(b => b.page)).toEqual([1, 2]);
  });
});
