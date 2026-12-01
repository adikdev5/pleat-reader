// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractUnits, UNIT_MARK } from '../src/content/units';
import { captionLanguage, jsonAfter } from '../src/content/video-captions';
import { isVideoFeed, isVideoPage } from '../src/content/video-session';
import { CAPTIONS_MESSAGE, relayCaptions } from '../src/content/youtube-page';
import { buildRulesMap, checkCoverage } from '../src/map';
import { chapterRows, clock, parseJson3, sentenceTimes, transcriptBlocks, videoChapters } from '../src/map/captions';
import { ownRange, readingOrder, rowAt, rowNumbers } from '../src/map/rows';
import { tabKind } from '../src/panel/connection';
import { errorText, unavailableText } from '../src/panel/text';

const load = (file: string) => {
  document.documentElement.innerHTML = readFileSync(`tests/fixtures/pages/${file}`, 'utf8')
    .replace(/^[\s\S]*?<html[^>]*>/, '')
    .replace(/<\/html>\s*$/, '');
};

describe('page extraction', () => {
  // jsdom has no layout: everything shows except what a test puts in a `stashed` element.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
      return (this.closest('.stashed') ? [] : [{}]) as unknown as DOMRectList;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // @feature PANEL-02
  it('finds whole paragraphs on the live page through Readability, with heading levels and list items', () => {
    for (const file of readdirSync('tests/fixtures/pages').filter(name => name.endsWith('.html'))) {
      load(file);
      const { units } = extractUnits();
      // Marks survive Readability's copy, so each unit is a live element of this page.
      expect(units.length, file).toBeGreaterThan(5);
      for (const unit of units) expect(document.contains(unit.element)).toBe(true);
      const map = buildRulesMap(units.map(unit => unit.block));
      expect(checkCoverage(map.blocks, map.sentences.length)).toEqual([]);
    }
    load('wikipedia-spacing-effect.html');
    const { units } = extractUnits();
    expect(units.filter(unit => unit.block.kind === 'heading').map(unit => unit.block.level)).toContain(3);
    load('govuk-howto-steps.html');
    expect(extractUnits().units.some(unit => unit.block.kind === 'list-item' && unit.block.ordered)).toBe(true);
  });

  // @feature PANEL-03
  it('leaves out what the page hides, like search results YouTube keeps after moving on', () => {
    const paragraph = (words: string) => `<p>${Array.from({ length: 12 }, () => words).join(' ')}</p>`;
    document.body.innerHTML = `<main>
      <div class="stashed"><h3>Jet crash victims identified</h3>${paragraph('Investigators said the jet broke apart over the field.').repeat(8)}</div>
      <section><h2>Shown</h2>${paragraph('This part of the page is the one on screen.').repeat(2)}</section>
    </main>`;
    const { units } = extractUnits();
    expect(units.length).toBeGreaterThan(0);
    for (const unit of units) expect(unit.element.closest('.stashed')).toBeNull();
  });

  // @feature PANEL-05
  it('marks only while reading the page, and the marks can be cleared', async () => {
    load('news-headless-2.html');
    extractUnits();
    expect(document.querySelectorAll(`[${UNIT_MARK}]`).length).toBeGreaterThan(0);
    const { clearUnitMarks } = await import('../src/content/units');
    clearUnitMarks();
    expect(document.querySelectorAll(`[${UNIT_MARK}]`)).toHaveLength(0);
  });
});

describe('rows', () => {
  // @feature PANEL-02 PANEL-08
  it('numbers rows, steps through parts in reading order, and knows a section’s own text', () => {
    const map = buildRulesMap([
      { kind: 'heading', level: 2, text: 'A', language: 'en' },
      { kind: 'paragraph', text: 'Intro one. Intro two.', language: 'en' },
      { kind: 'heading', level: 3, text: 'A1', language: 'en' },
      { kind: 'paragraph', text: 'Part one.', language: 'en' },
      { kind: 'heading', level: 3, text: 'A2', language: 'en' },
      { kind: 'paragraph', text: 'Part two.', language: 'en' },
      { kind: 'heading', level: 2, text: 'B', language: 'en' },
      { kind: 'paragraph', text: 'Body.', language: 'en' },
    ]);
    expect([...rowNumbers(map.blocks).values()]).toEqual(['1', '1.1', '1.2', '2']);
    expect(readingOrder(map.blocks).map(block => block.title)).toEqual(['A1', 'A2', 'B']);
    expect(ownRange(map.blocks, map.blocks[0])).toEqual({ from: 0, to: 2 });
    expect(rowAt(map.blocks, 4)?.title).toBe('A1');
  });
});

describe('video', () => {
  // @feature VIDEO-01
  it('reads creator captions and auto-captions from YouTube’s json3 format, with a time for every row', () => {
    const creator = parseJson3({
      events: [
        { tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: 'Welcome to the lecture.' }] },
        { tStartMs: 2000, dDurationMs: 2000, segs: [{ utf8: 'Today we cover memory.' }] },
        { tStartMs: 9000, dDurationMs: 2000, segs: [{ utf8: 'First, attention.' }] },
      ],
    });
    expect(creator.automatic).toBe(false);
    expect(creator.unpunctuated).toBe(false);
    expect(creator.cues.map(cue => cue.start)).toEqual([0, 2, 9]);
    const transcript = transcriptBlocks(creator.cues, 'en');
    expect(transcript.blocks).toHaveLength(2);
    const map = buildRulesMap(transcript.blocks);
    expect(sentenceTimes(map, transcript)).toEqual([0, 2, 9]);
    const auto = parseJson3({
      events: [
        {
          tStartMs: 0,
          segs: [
            { utf8: 'so', tOffsetMs: 0 },
            { utf8: ' today', tOffsetMs: 300 },
            { utf8: ' we', tOffsetMs: 600 },
          ],
        },
        { tStartMs: 1000, segs: [{ utf8: '\n' }] },
        {
          tStartMs: 4000,
          segs: [
            { utf8: 'next', tOffsetMs: 0 },
            { utf8: ' topic', tOffsetMs: 400 },
          ],
        },
      ],
    });
    expect(auto.automatic).toBe(true);
    expect(auto.cues.map(cue => cue.text)).toEqual(['so today we', 'next topic']);
    expect(transcriptBlocks(auto.cues, 'en', { separate: true }).blocks).toHaveLength(2);
    expect(clock(3725)).toBe('1:02:05');
    expect(clock(65)).toBe('1:05');
  });

  // @feature VIDEO-01
  it('uses the video’s own chapters: the player’s markers first, then timestamps in the description', () => {
    const chapter = (title: string, ms: number) => ({
      chapterRenderer: { title: { simpleText: title }, timeRangeStartMillis: ms },
    });
    const initialData = {
      playerOverlays: {
        playerOverlayRenderer: {
          decoratedPlayerBarRenderer: {
            decoratedPlayerBarRenderer: {
              playerBar: {
                multiMarkersPlayerBarRenderer: {
                  markersMap: [
                    { key: 'AUTO_CHAPTERS', value: { chapters: [chapter('Auto', 0), chapter('Auto two', 60000)] } },
                    {
                      key: 'DESCRIPTION_CHAPTERS',
                      value: {
                        chapters: [
                          chapter('开场', 0),
                          chapter('为什么要关注AI失业问题', 40000),
                          chapter('美国的现状', 255000),
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      },
    };
    expect(videoChapters(initialData, '0:00 Ignored\n1:00 Also ignored')).toEqual([
      { start: 0, title: '开场' },
      { start: 40, title: '为什么要关注AI失业问题' },
      { start: 255, title: '美国的现状' },
    ]);
    const description =
      'Links below.\n\n00:00 Intro\n4:15 – The data\n▶ 1:02:03 Q&A\nWhat we learned (1:10:00)\nFollow us at 9:30 every day';
    expect(videoChapters({}, description)).toEqual([
      { start: 0, title: 'Intro' },
      { start: 255, title: 'The data' },
      { start: 3723, title: 'Q&A' },
      { start: 4200, title: 'What we learned' },
    ]);
    // One timestamp, or none at 0:00, is not a chapter list.
    expect(videoChapters({}, 'Starts at 2:00\n5:00 More')).toEqual([]);
    expect(videoChapters({}, '0:00 Only one')).toEqual([]);

    // Each chapter starts at the first sentence spoken in it; the first reaches back to the start.
    const times = [0.5, 10, 39.6, 50, 120, 254, 300];
    const rows = chapterRows(
      [
        { start: 0, title: '开场' },
        { start: 40, title: '为什么' },
        { start: 55, title: 'Silent' },
        { start: 100, title: 'Spoken' },
        { start: 255, title: '美国' },
      ],
      times,
    );
    expect(rows.map(({ title, from, to, fromHeading }) => ({ title, from, to, fromHeading }))).toEqual([
      { title: '开场', from: 0, to: 1, fromHeading: true },
      { title: '为什么', from: 2, to: 3, fromHeading: true },
      { title: 'Spoken', from: 4, to: 4, fromHeading: true },
      { title: '美国', from: 5, to: 6, fromHeading: true },
    ]);
    expect(checkCoverage(rows, times.length)).toEqual([]);
  });

  // @feature VIDEO-01
  it('splits creator captions with no full stops at their lines, so the video’s chapters still find their places', () => {
    // Chinese creator captions are often bare lines, back to back, with no 。 anywhere.
    const lines = [
      '大家好我是小林',
      '今天想拍一个视频',
      '一年内会消失的工作',
      '首先是网络写手',
      '其次是在线秘书',
      '然后是网页设计师',
    ];
    const creator = parseJson3({
      events: Array.from({ length: 60 }, (_, i) => ({
        tStartMs: i * 3000,
        dDurationMs: 3000,
        segs: [{ utf8: `${lines[i % lines.length]}${i}` }],
      })),
    });
    expect(creator.automatic).toBe(false);
    expect(creator.unpunctuated).toBe(true);
    const transcript = transcriptBlocks(creator.cues, 'zh', { separate: creator.unpunctuated });
    const times = sentenceTimes(buildRulesMap(transcript.blocks, '', { transcript: true }), transcript);
    const rows = chapterRows(
      [
        { start: 0, title: '一年内会消失的工作' },
        { start: 74, title: '①网络写手' },
        { start: 124, title: '②在线秘书' },
      ],
      times,
    );
    expect(rows.map(row => [row.title, times[row.from]])).toEqual([
      ['一年内会消失的工作', 0],
      ['①网络写手', 75],
      ['②在线秘书', 123],
    ]);
    // Before: the same lines as one paragraph were one sentence, and no chapter after 0:00 had a place to start.
    const joined = transcriptBlocks(creator.cues, 'zh');
    expect(sentenceTimes(buildRulesMap(joined.blocks, '', { transcript: true }), joined)).toHaveLength(1);
  });

  // @feature VIDEO-01
  it('finds the player response in the watch page and recognizes watch pages', () => {
    const html = '<script>var ytInitialPlayerResponse = {"captions":{"a":"}{\\"q"},"n":1};var other = {};</script>';
    expect(jsonAfter(html, 'ytInitialPlayerResponse')).toEqual({ captions: { a: '}{"q' }, n: 1 });
    expect(jsonAfter('nothing here', 'ytInitialPlayerResponse')).toBeUndefined();
    // Minified, nested, and a string ending in an escaped backslash.
    expect(jsonAfter('ytInitialData={"a":{"b":"c\\\\"},"d":2};', 'ytInitialData')).toEqual({ a: { b: 'c\\' }, d: 2 });
    expect(jsonAfter('ytInitialData = {"a":{"b":1}', 'ytInitialData')).toBeUndefined();
    expect(jsonAfter('ytInitialData = [1]', 'ytInitialData')).toBeUndefined();
    expect(isVideoPage(new URL('https://www.youtube.com/watch?v=abc'))).toBe(true);
    expect(isVideoPage(new URL('https://www.youtube.com/'))).toBe(false);
    expect(isVideoPage(new URL('https://example.com/watch'))).toBe(false);
    expect(isVideoFeed(new URL('https://www.youtube.com/'))).toBe(true);
    expect(isVideoFeed(new URL('https://www.youtube.com/results?search_query=jet'))).toBe(true);
    expect(isVideoFeed(new URL('https://www.youtube.com/watch?v=abc'))).toBe(false);
    expect(isVideoFeed(new URL('https://example.com/'))).toBe(false);
  });
});

describe('captions YouTube protects', () => {
  // @feature VIDEO-03
  it('passes on the caption replies the player receives, and answers when asked later', async () => {
    const reply = JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'Hello.' }] }] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => new Response(input.includes('timedtext') ? reply : 'other')),
    );
    relayCaptions(window);
    const received: unknown[] = [];
    const listen = (event: MessageEvent) => {
      if (event.data?.type === 'captions') received.push(event.data);
    };
    window.addEventListener('message', listen);
    const settle = () => new Promise(done => setTimeout(done, 20));

    await window.fetch('/youtubei/v1/player');
    await window.fetch('/api/timedtext?v=abc&lang=en&fmt=json3&pot=token');
    await settle();
    expect(received).toEqual([
      {
        source: CAPTIONS_MESSAGE,
        type: 'captions',
        video: 'abc',
        url: '/api/timedtext?v=abc&lang=en&fmt=json3&pot=token',
        text: reply,
      },
    ]);

    // jsdom leaves event.source empty for postMessage; browsers set it to the window, which the relay checks.
    const ask = (video: string) =>
      window.dispatchEvent(
        new MessageEvent('message', { source: window, data: { source: CAPTIONS_MESSAGE, type: 'ask', video } }),
      );
    ask('abc');
    ask('other');
    await settle();
    expect(received).toHaveLength(2);
    window.removeEventListener('message', listen);
    vi.unstubAllGlobals();

    expect(captionLanguage('/api/timedtext?v=abc&lang=en&tlang=es')).toBe('es');
    expect(captionLanguage('/api/timedtext?v=abc&lang=fr')).toBe('fr');
    expect(captionLanguage('/api/timedtext?v=abc')).toBeUndefined();
  });
});

describe('panel messages', () => {
  // @feature SPLIT-04
  it('explains every reason Split with AI can’t run and every error, without blaming the page', () => {
    for (const reason of [
      'off',
      'no-key',
      'device-no-browser-support',
      'device-language',
      'device-unsupported',
      'device-downloadable',
      'device-downloading',
      'excluded-site',
      'empty',
      'auto-off',
      'not-rough',
      'short-sections',
    ] as const)
      expect(unavailableText(reason)).toMatch(/\w/);
    for (const code of [
      'bad-key',
      'rate-limit',
      'network',
      'timeout',
      'too-long',
      'bad-output',
      'unavailable',
      'failed',
      'cancelled',
    ] as const)
      expect(errorText(code)).toMatch(/\w/);
    expect(errorText('bad-key')).toContain('Reading settings');
    vi.restoreAllMocks();
  });
});

describe('feedback link', () => {
  // @feature PANEL-02
  it('starts an email to support with the version, browser and reading mode, and nothing else', async () => {
    const { browserName, feedbackUrl } = await import('../src/panel/feedback');
    expect(
      browserName({
        userAgent: '',
        userAgentData: {
          brands: [
            { brand: 'Not A Brand', version: '99' },
            { brand: 'Google Chrome', version: '131' },
          ],
        },
      }),
    ).toBe('chrome-131');
    expect(
      browserName({
        userAgent: '',
        userAgentData: {
          brands: [
            { brand: 'Chromium', version: '131' },
            { brand: 'Microsoft Edge', version: '131' },
          ],
        },
      }),
    ).toBe('edge-131');
    expect(browserName({ userAgent: 'Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0' })).toBe('edge-130');
    expect(browserName({ userAgent: 'Mozilla/5.0 Chrome/129.0.0.0 Safari/537.36' })).toBe('chrome-129');
    const href = feedbackUrl('0.3.0', 'chrome-131', 'On page');
    expect(href).not.toContain('+');
    const url = new URL(href);
    expect(url.protocol + url.pathname).toBe('mailto:support@pleatreader.com');
    expect([...url.searchParams]).toEqual([
      ['subject', 'Pleat Reader feedback'],
      ['body', '\n\n---\nPleat Reader 0.3.0 · chrome-131 · reading mode: On page'],
    ]);
  });
});

describe('tab addresses', () => {
  const reader = 'chrome-extension://pleat/pdf.html';
  // @feature PANEL-03
  it('tells pages it can connect to from stores, PDFs and browser pages', () => {
    expect(tabKind('https://example.com/article', reader)).toBe('page');
    expect(tabKind('https://chromewebstore.google.com/detail/pleat', reader)).toBe('restricted');
    expect(tabKind('https://chrome.google.com/webstore', reader)).toBe('restricted');
    expect(tabKind('https://example.com/paper.pdf?download=1', reader)).toBe('pdf');
    expect(tabKind('file:///C:/papers/paper.pdf', reader)).toBe('pdf');
    // Pleat Reader's own PDF reader answers like a page, whatever file it shows.
    expect(tabKind(`${reader}#url=https://example.com/paper.pdf`, reader)).toBe('page');
    expect(tabKind('chrome://settings/', reader)).toBe('unavailable');
    expect(tabKind('', reader)).toBe('unavailable');
  });
});
