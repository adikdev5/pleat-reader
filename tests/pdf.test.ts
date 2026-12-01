import { expect, it } from 'vitest';
import {
  bodyTextSize,
  outlineEntries,
  type OutlineEntry,
  type PdfBlock,
  pdfBlocks,
  rankHeadings,
  upgradeSavedBlocks,
} from '../src/pdf/blocks';
import { pdfContents } from '../src/pdf/contents';
import { documentBlocks, type PdfPage } from '../src/pdf/document';
import { pdfSource } from '../src/shared/pdf-source';

const item = (str: string, y: number, hasEOL = true) => ({ str, transform: [1, 0, 0, 1, 0, y], height: 12, hasEOL });
const page = (number: number, extra: Partial<PdfPage> = {}): PdfPage => ({
  number,
  items: [],
  language: 'en',
  pictures: [],
  previewFailed: false,
  ...extra,
});
// @feature PDF-03
it('joins wrapped lines but separates paragraphs at a larger gap', () => {
  expect(
    pdfBlocks([item('One line', 700), item('continues here.', 686), item('Next paragraph.', 650)]).map(b => b.text),
  ).toEqual(['One line continues here.', 'Next paragraph.']);
});
// @feature PDF-03
it('preserves punctuation and rejects empty pages', () => {
  expect(pdfBlocks([item('Hello', 700, false), item(',', 700, false), item('world.', 700)])[0].text).toBe(
    'Hello, world.',
  );
  expect(pdfBlocks([item(' ', 700)])).toEqual([]);
});
// @feature PDF-03
it('splits long prose at sentence boundaries and tolerates invalid language tags', () => {
  const text = 'A sentence to read. '.repeat(80);
  const blocks = pdfBlocks([item(text, 700)], 'invalid_tag');
  expect(blocks.length).toBeGreaterThan(1);
  expect(blocks.map(b => b.text).join(' ')).toBe(text.trim());
  expect(blocks[0].language).toBe('en');
});
// @feature PDF-03
it('does not insert spaces inside words split across PDF text items', () => {
  expect(
    pdfBlocks([
      { ...item('Read', 700, false), width: 24 },
      { ...item('ing', 700), transform: [1, 0, 0, 1, 24, 700], width: 18 },
    ])[0].text,
  ).toBe('Reading');
});
// @feature PDF-02
it('limits PDF access to the chosen origin and rejects executable or credential-bearing URLs', () => {
  expect(pdfSource('https://example.com/private/a.pdf?token=abc').permission.origins).toEqual([
    'https://example.com/*',
  ]);
  expect(pdfSource('file:///C:/docs/a.pdf').permission.origins).toEqual(['file:///*']);
  for (const value of [
    'javascript:alert(1)',
    'data:application/pdf,test',
    'https://user:secret@example.com/a.pdf',
    'chrome://settings',
  ])
    expect(() => pdfSource(value)).toThrow();
});
const sized = (str: string, y: number, height: number) => ({
  str,
  transform: [1, 0, 0, 1, 0, y],
  height,
  hasEOL: true,
});
// @feature PDF-03
it('marks larger short lines as headings, even when set close to the text', () => {
  const blocks = pdfBlocks([
    sized('Chapter One', 720, 20),
    sized('The story begins on a quiet morning.', 700, 12),
    sized('It goes on for a while.', 686, 12),
  ]);
  expect(blocks.map(b => [b.text, b.heading])).toEqual([
    ['Chapter One', true],
    ['The story begins on a quiet morning. It goes on for a while.', false],
  ]);
});
// @feature PDF-03
it('does not mark large text that reads like a sentence as a heading', () => {
  expect(
    pdfBlocks([
      sized('A big pull quote.', 720, 20),
      sized('Body text here and more.', 680, 12),
      sized('More body text.', 666, 12),
    ])[0].heading,
  ).toBe(false);
});
// @feature PDF-03
it('marks body-size headings that match a bookmark, even set close to their text', async () => {
  const outline = await outlineEntries([{ title: 'Part 1', items: [{ title: '  Methods ' }] }, { title: 'Part 2' }]);
  expect(outline).toEqual([
    { key: 'part1', depth: 0 },
    { key: 'methods', depth: 1 },
    { key: 'part2', depth: 0 },
  ]);
  const blocks = pdfBlocks([item('Methods', 700), item('We measured things.', 686)], 'en', { outline });
  expect(blocks.map(b => [b.text, b.heading, b.depth])).toEqual([
    ['Methods', true, 1],
    ['We measured things.', false, undefined],
  ]);
  expect(await outlineEntries(null)).toEqual([]);
});
// @feature PDF-03
it('leaves out a lone top bookmark naming the document, and finds each bookmark on its own page', async () => {
  const outline = await outlineEntries(
    [
      {
        title: 'Handbook',
        items: [
          { title: 'Domain One', dest: 'one', items: [{ title: 'Overview', dest: 'a' }] },
          { title: 'Domain Two', dest: 'two', items: [{ title: 'Overview', dest: 'b' }] },
        ],
      },
    ],
    async dest => (({ one: 2, a: 3, two: 5, b: 6 }) as Record<string, number>)[dest as string],
  );
  expect(outline.map(entry => [entry.key, entry.depth, entry.page])).toEqual([
    ['domainone', 0, 2],
    ['overview', 1, 3],
    ['domaintwo', 0, 5],
    ['overview', 1, 6],
  ]);
  // "Overview" repeats: each one takes the bookmark of its own page.
  const used = new Set<OutlineEntry>();
  const second = pdfBlocks([item('Overview', 700), item('Text.', 660)], 'en', { outline, used, page: 6 });
  const first = pdfBlocks([item('Overview', 700), item('Text.', 660)], 'en', { outline, used, page: 3 });
  expect([first[0].page, second[0].page]).toEqual([3, 6]);
  expect([...used].map(entry => entry.page)).toEqual([6, 3]);
  // Not on its page, nor the page after it: just text.
  expect(
    pdfBlocks([item('Domain One', 700), item('Text.', 660)], 'en', { outline, used: new Set(), page: 9 })[0].heading,
  ).toBe(false);
});
// @feature PDF-03
it('ranks headings across the document: bookmarks decide, and found-by-size headings stay display only', () => {
  const blocks: PdfBlock[] = [
    { text: 'Cover title', heading: true, language: 'en', page: 1, size: 30 },
    { text: 'Chapter', heading: true, language: 'en', page: 2, size: 20, depth: 0 },
    { text: 'Section', heading: true, language: 'en', page: 2, size: 14, depth: 1 },
  ];
  rankHeadings(blocks);
  expect(blocks.map(b => [b.heading, b.level, b.size, b.depth])).toEqual([
    [true, undefined, undefined, undefined],
    [true, 2, undefined, undefined],
    [true, 3, undefined, undefined],
  ]);
});
// @feature PDF-03
it('ranks headings by size without bookmarks; a one-off cover size joins the next level, and running headers are text', () => {
  const heading = (text: string, page: number, size: number): PdfBlock => ({
    text,
    heading: true,
    language: 'en',
    page,
    size,
  });
  const blocks = [
    heading('The Big Title', 1, 30),
    heading('Chapter 1', 2, 20),
    heading('Part A', 2, 14),
    heading('Part B', 3, 14),
    heading('Chapter 2', 3, 20),
    heading('A one-off', 4, 16),
    heading('Report 2024', 2, 16),
    heading('Report 2024', 3, 16),
    heading('Report 2024', 4, 16),
  ];
  rankHeadings(blocks);
  expect(blocks.map(b => [b.text, b.heading, b.level])).toEqual([
    ['The Big Title', true, 2],
    ['Chapter 1', true, 2],
    ['Part A', true, 3],
    ['Part B', true, 3],
    ['Chapter 2', true, 2],
    ['A one-off', true, 3],
    ['Report 2024', false, undefined],
    ['Report 2024', false, undefined],
    ['Report 2024', false, undefined],
  ]);
});
// @feature PDF-08
it('builds Contents from the reader blocks: images and notes are no rows, and rows know their page', () => {
  const blocks: PdfBlock[] = [
    { text: '1 pages had no readable text and were skipped.', heading: false, note: true, language: 'en' },
    { text: 'Big cover text', heading: true, page: 1, language: 'en' },
    { text: 'Overview', heading: true, level: 2, page: 1, language: 'en' },
    { text: 'The first part. It has two sentences.', heading: false, page: 1, language: 'en' },
    { text: 'Image 1 on page 1', heading: false, imageOnly: true, page: 1, language: 'en' },
    { text: 'Overview', heading: true, level: 2, page: 2, language: 'en' },
    { text: 'The second part.', heading: false, page: 2, language: 'en' },
  ];
  const { map, sentenceOf, readerOf } = pdfContents(blocks, 'Handbook.pdf');
  expect(map.title).toBe('Handbook');
  expect(map.blocks.map(row => [row.title, row.page, row.fromHeading])).toEqual([
    ['Overview', 1, true],
    ['Overview', 2, true],
  ]);
  // The cover text is shown as a heading but has no level, so it is text in the map.
  expect(map.sentences.map(sentence => sentence.text)[0]).toBe('Big cover text');
  expect(readerOf).toEqual([1, 2, 3, 5, 6]);
  // The note joins the text after it only when nothing comes before; an image goes with the text before.
  const row = (index: number) =>
    map.blocks.find(block => block.from <= sentenceOf[index] && sentenceOf[index] <= block.to)?.page;
  expect([0, 4, 5].map(row)).toEqual([1, 1, 2]);
});
// @feature PDF-07
it('upgrades PDFs saved by 0.3: "Page N" headings go, giving their blocks a page, and other headings are top level', () => {
  const picture = { source: 'data:,', alt: 'Original PDF page 4' };
  const blocks = upgradeSavedBlocks([
    { text: '2 pages had no readable text and were skipped.', heading: false, language: 'en' },
    { text: 'Page 3', heading: true, language: 'en' },
    { text: 'Methods', heading: true, language: 'en' },
    { text: 'We measured.', heading: false, language: 'en' },
    { text: 'Page 4', heading: true, language: 'en', image: picture },
    { text: 'Results', heading: true, language: 'en' },
    { text: 'It worked.', heading: false, language: 'en' },
  ]);
  expect(blocks.map(b => [b.text, b.heading, b.page, b.level, b.note, b.imageOnly])).toEqual([
    ['2 pages had no readable text and were skipped.', false, undefined, undefined, true, undefined],
    ['Methods', true, 3, 2, undefined, undefined],
    ['We measured.', false, 3, undefined, undefined, undefined],
    ['Original PDF page 4', false, 4, undefined, undefined, true],
    ['Results', true, 4, 2, undefined, undefined],
    ['It worked.', false, 4, undefined, undefined, undefined],
  ]);
  expect(pdfContents(blocks, 'old.pdf').map.blocks.map(row => [row.title, row.page])).toEqual([
    ['Methods', 3],
    ['Results', 4],
  ]);
  // Saved since: left as they are.
  const current: PdfBlock[] = [{ text: 'Page 9', heading: true, level: 2, page: 9, language: 'en' }];
  expect(upgradeSavedBlocks(current)).toBe(current);
});
// @feature PDF-03
it('finds the body size from the text that covers the most characters', () => {
  expect(bodyTextSize([sized('Title', 0, 24), sized('a long line of body text', 0, 11.2)])).toBe(11);
});
// @feature PDF-08
it('keeps every bookmarked part of a long PDF, past the 25 rows a web page gets', () => {
  const blocks: PdfBlock[] = [{ text: 'Domain One', heading: true, level: 2, page: 1, language: 'en' }];
  for (let i = 1; i <= 30; i++)
    blocks.push(
      { text: `Part ${i}`, heading: true, level: 3, page: i, language: 'en' },
      { text: `Text of part ${i}.`, heading: false, page: i, language: 'en' },
    );
  expect(pdfContents(blocks, 'long.pdf').map.blocks).toHaveLength(31);
});
// @feature PDF-04
it("puts a page's preview before its text and its embedded images after, and says when pages have no text", () => {
  const preview = new Blob(['scan']);
  const picture = new Blob(['photo']);
  const { blocks, notice } = documentBlocks(
    [
      page(1, { items: [item('Text on page one.', 700)] }),
      page(2, { items: [item('A chart, drawn.', 700)], preview }),
      page(3, { pictures: [picture] }),
    ],
    [],
  );
  expect(blocks.map(block => [block.text, block.page, block.image?.source])).toEqual([
    ['Text on page one.', 1, undefined],
    ['Original PDF page 2', 2, preview],
    ['A chart, drawn.', 2, undefined],
    ['Image 1 on page 3', 3, picture],
  ]);
  expect(blocks[3].image?.alt).toBe('Embedded image 1 on PDF page 3');
  expect(blocks.filter(block => block.imageOnly)).toHaveLength(2);
  expect(notice).toMatch(/^1 page\(s\) contain images without selectable text\./);
  // A preview that could not be drawn is reported, and the page is read as text.
  const failed = documentBlocks([page(1, { items: [item('Text.', 700)], previewFailed: true })], []);
  expect(failed.notice).toBe(
    'PDF ready. Choose another document to read next. Pictures on 1 page(s) could not be displayed.',
  );
});
// @feature PDF-06
it('skips blank pages with a note, and rejects a PDF with nothing to show', () => {
  const { blocks, notice } = documentBlocks([page(1), page(2, { items: [item('The only text.', 700)] }), page(3)], []);
  expect(blocks.map(block => [block.text, Boolean(block.note)])).toEqual([
    ['2 pages had no readable text and were skipped.', true],
    ['The only text.', false],
  ]);
  expect(notice).toBe('2 blank page(s) were skipped.');
  expect(() => documentBlocks([page(1), page(2)], [])).toThrow(/^No readable text or images found in this PDF\./);
});
