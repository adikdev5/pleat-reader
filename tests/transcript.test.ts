// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { buildPunctuateRequest, checkPunctuated, punctuate } from '../src/ai/punctuate';
import { AI_DEFAULTS } from '../src/ai/settings';
import type { AiProvider } from '../src/ai/types';
import { buildRulesMap } from '../src/map';
import {
  chapterRows,
  parseJson3,
  piecesFor,
  sentenceTimes,
  tidyCaption,
  transcriptBlocks,
  transcriptParagraphs,
} from '../src/map/captions';
import { openShadowRoots, stubReaderEnvironment } from './helpers/browser';
import { asAutoCaptions, parseVtt } from './helpers/captions';

const lecture = () => parseVtt(readFileSync('tests/fixtures/pages/video-lecture-captions.vtt', 'utf8')).cues;

describe('transcript cleanup', () => {
  // @feature VIDEO-04
  it('drops what isn’t speech: sound tags, music notes, speaker marks and repeated lines', () => {
    expect(tidyCaption('[Music] so today')).toBe('so today');
    expect(tidyCaption('>> Thanks for having me. (applause)')).toBe('Thanks for having me.');
    expect(tidyCaption('- Right. ♪♪')).toBe('Right.');
    expect(tidyCaption('［拍手］谢谢大家')).toBe('谢谢大家');
    // Parentheses that are speech stay.
    expect(tidyCaption('the hippocampus (a small part of the brain)')).toBe(
      'the hippocampus (a small part of the brain)',
    );
    const creator = parseJson3({
      events: [
        { tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: '[Music]' }] },
        { tStartMs: 2000, dDurationMs: 2000, segs: [{ utf8: 'Welcome back.' }] },
        { tStartMs: 3000, dDurationMs: 2000, segs: [{ utf8: 'Welcome back.' }] },
        { tStartMs: 4000, dDurationMs: 2000, segs: [{ utf8: 'Today: memory.' }] },
      ],
    });
    expect(creator.cues.map(cue => cue.text)).toEqual(['Welcome back.', 'Today: memory.']);
    const auto = parseJson3({
      events: [
        { tStartMs: 0, segs: [{ utf8: '[Music]', tOffsetMs: 0 }] },
        {
          tStartMs: 3000,
          segs: [
            { utf8: 'so', tOffsetMs: 0 },
            { utf8: ' today', tOffsetMs: 300 },
          ],
        },
      ],
    });
    expect(auto.cues.map(cue => cue.text)).toEqual(['so today']);
  });

  // @feature VIDEO-04
  it('joins Chinese without spaces between words, and English with them', () => {
    const chinese = parseJson3({
      events: [
        {
          tStartMs: 0,
          segs: [
            { utf8: '我', tOffsetMs: 0 },
            { utf8: '在', tOffsetMs: 200 },
            { utf8: '中小', tOffsetMs: 400 },
            { utf8: '企业', tOffsetMs: 600 },
            { utf8: '做', tOffsetMs: 800 },
            { utf8: 'IT', tOffsetMs: 900 },
            { utf8: '工程师', tOffsetMs: 1000 },
          ],
        },
        {
          tStartMs: 5000,
          segs: [
            { utf8: '已经', tOffsetMs: 0 },
            { utf8: '五年了', tOffsetMs: 300 },
          ],
        },
      ],
    });
    expect(chinese.cues.map(cue => cue.text)).toEqual(['我在中小企业做IT工程师', '已经五年了']);
    expect(transcriptBlocks(chinese.cues, 'ja').blocks[0].text).toBe('我在中小企业做IT工程师已经五年了');
    expect(tidyCaption('对 的 、 嗯 、 IT 的 话题')).toBe('对的、嗯、IT的话题');
    expect(tidyCaption('so  today we')).toBe('so today we');
    const transcript = transcriptBlocks(chinese.cues, 'ja', { separate: true });
    const map = buildRulesMap(transcript.blocks, '', { transcript: true });
    const text = transcriptParagraphs(map, map.blocks, true)
      .filter(p => !p.heading)
      .map(p => p.text)
      .join('');
    expect(text).not.toMatch(/\s/);
  });
});

describe('what is being said', () => {
  // @feature VIDEO-04
  it('times every word of auto-captions and every line of creator captions in a paragraph', () => {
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
        {
          tStartMs: 3000,
          segs: [
            { utf8: 'look', tOffsetMs: 0 },
            { utf8: ' at', tOffsetMs: 250 },
            { utf8: ' memory', tOffsetMs: 500 },
          ],
        },
      ],
    });
    const transcript = transcriptBlocks(auto.cues, 'en', { separate: true });
    const map = buildRulesMap(transcript.blocks, '', { transcript: true });
    const [paragraph] = transcriptParagraphs(map, map.blocks, true, transcript).filter(p => !p.heading);
    expect(paragraph.pieces!.map(piece => piece.text).join('')).toBe(paragraph.text);
    expect(paragraph.pieces!.map(piece => [piece.text.trim(), piece.time])).toEqual([
      ['so', 0],
      ['today', 0.3],
      ['we', 0.6],
      ['look', 3],
      ['at', 3.25],
      ['memory', 3.5],
    ]);
    // The AI's punctuation keeps each word's time; punctuation goes with the word before it.
    expect(
      piecesFor(paragraph.pieces!, 'So today, we look at memory.')!.map(piece => [piece.text, piece.time]),
    ).toEqual([
      ['So ', 0],
      ['today, ', 0.3],
      ['we ', 0.6],
      ['look ', 3],
      ['at ', 3.25],
      ['memory.', 3.5],
    ]);
    expect(piecesFor(paragraph.pieces!, 'So today we look at memories.')).toBeUndefined();
    const chinese = [
      { text: '我', time: 0 },
      { text: '在', time: 0.2 },
      { text: '中小企业', time: 0.4 },
    ];
    expect(piecesFor(chinese, '我在，中小企业。')!.map(piece => piece.text)).toEqual(['我', '在，', '中小企业。']);

    const creator = transcriptBlocks(lecture().slice(0, 6), 'en');
    const lines = buildRulesMap(creator.blocks, '', { transcript: true });
    for (const p of transcriptParagraphs(lines, lines.blocks, false, creator).filter(p => !p.heading)) {
      expect(p.pieces!.map(piece => piece.text).join('')).toBe(p.text);
      const times = p.pieces!.map(piece => piece.time);
      expect(times).toEqual([...times].sort((a, b) => a - b));
    }
  });
});

describe('transcript paragraphs', () => {
  // @feature VIDEO-04
  it('lays out every sentence once, under its row’s title, in paragraphs', () => {
    for (const automatic of [false, true]) {
      const cues = automatic ? asAutoCaptions(lecture()) : lecture();
      const transcript = transcriptBlocks(cues, 'en', { separate: automatic });
      const map = buildRulesMap(transcript.blocks, 'Lecture', { transcript: true });
      const rows = chapterRows(
        [
          { start: 0, title: 'Opening' },
          { start: 60, title: 'Middle' },
          { start: 120, title: 'End' },
        ],
        sentenceTimes(map, transcript),
      );
      const blocks = rows.length >= 2 ? rows : map.blocks;
      const paragraphs = transcriptParagraphs(map, blocks, automatic);
      expect(paragraphs.filter(p => p.heading).map(p => p.text)).toEqual(blocks.map(block => block.title));
      // Nothing left out or repeated.
      const text = paragraphs
        .filter(p => !p.heading)
        .map(p => p.text)
        .join(' ');
      expect(text).toBe(map.sentences.map(sentence => sentence.text).join(' '));
      // Each paragraph sits under its own row.
      for (const p of paragraphs) {
        const row = blocks.find(block => block.id === p.row)!;
        expect(p.from).toBeGreaterThanOrEqual(row.from);
        expect(p.from).toBeLessThanOrEqual(row.to);
      }
      // Auto-captions arrive as short phrases; they are gathered into readable paragraphs.
      const body = paragraphs.filter(p => !p.heading);
      if (automatic) expect(body.length).toBeLessThan(map.sentences.length / 2);
      expect(Math.max(...body.map(p => p.text.length))).toBeLessThan(1400);
    }
  });

  // @feature VIDEO-04
  it('keeps the AI’s punctuation only when every word is unchanged', () => {
    const said = 'so today we look at memory and um why we forget';
    expect(checkPunctuated({ text: 'So today, we look at memory and, um, why we forget.' }, said)).toEqual({
      text: 'So today, we look at memory and, um, why we forget.',
    });
    expect(checkPunctuated('{"text":"So today we look at memory. And um, why we forget?"}', said)).toHaveProperty(
      'text',
    );
    // A filler dropped, a word fixed, a word added: not used.
    expect(checkPunctuated({ text: 'So today, we look at memory and why we forget.' }, said)).toHaveProperty('problem');
    expect(checkPunctuated({ text: 'So today, we look at memories and, um, why we forget.' }, said)).toHaveProperty(
      'problem',
    );
    expect(checkPunctuated({ text: 'So today, we will look at memory and, um, why we forget.' }, said)).toHaveProperty(
      'problem',
    );
    expect(checkPunctuated({ text: '' }, said)).toHaveProperty('problem');
    expect(checkPunctuated('not json', said)).toHaveProperty('problem');
    // Languages without spaces: only the characters count.
    expect(checkPunctuated({ text: '那么，我们开始吧。今天讲记忆。' }, '那么我们开始吧 今天讲记忆')).toHaveProperty(
      'text',
    );
    expect(buildPunctuateRequest(said, 'en').prompt).toContain(said);
  });

  // @feature VIDEO-04
  it('asks once more when the words changed, then leaves the captions as they are', async () => {
    const said = 'so today we look at memory';
    const answers = [{ text: 'Today we look at memory.' }, { text: 'So today, we look at memory.' }];
    const gemini: AiProvider = {
      id: 'gemini',
      where: 'cloud',
      availability: async () => 'available',
      refine: async () => answers.shift(),
    };
    const settings = { ...AI_DEFAULTS, provider: 'gemini' as const, geminiKey: 'key' };
    expect(await punctuate(said, 'en', { settings, providers: { gemini } })).toEqual({
      text: 'So today, we look at memory.',
      provider: 'gemini',
      where: 'cloud',
    });
    const stubborn: AiProvider = { ...gemini, refine: async () => ({ text: 'Today we look at memory.' }) };
    expect(await punctuate(said, 'en', { settings, providers: { gemini: stubborn } })).toMatchObject({
      error: 'changed-words',
    });
    // The on-device model is never downloaded just to punctuate.
    const device: AiProvider = {
      id: 'device',
      where: 'device',
      availability: async () => 'downloadable',
      refine: async () => {
        throw new Error('not asked');
      },
    };
    expect(
      await punctuate(said, 'en', { settings: { ...AI_DEFAULTS, provider: 'device' }, providers: { device } }),
    ).toEqual({ unavailable: 'device-downloadable' });
    expect(await punctuate(said, 'en', { settings: { ...AI_DEFAULTS, provider: 'off' } })).toEqual({
      unavailable: 'off',
    });
  });
});

describe('read along', () => {
  // @feature VIDEO-04
  it('sits under the player, marks the paragraph and word being said, and plays from a paragraph’s time', async () => {
    vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    Element.prototype.scrollTo = function () {};
    vi.stubGlobal(
      'FontFace',
      class {
        loaded = Promise.resolve();
        load() {
          return Promise.resolve(this);
        }
      },
    );
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add() {}, delete() {} } });
    document.body.innerHTML = '<ytd-watch-flexy><div id="below"><h1>Video title</h1></div></ytd-watch-flexy>';
    const { ReadAlong } = await import('../src/content/read-along');
    const { DEFAULTS: defaults } = await import('../src/shared/settings');
    const seek = vi.fn();
    const player = document.createElement('div');
    const along = new ReadAlong(defaults, seek, () => player);
    expect(along.place()).toBe(true);
    expect(document.querySelector('#below')!.firstElementChild).toBe(along.host);
    along.show({
      number: '2',
      title: 'Memory',
      paragraphs: [
        [
          { text: 'so ', time: 61 },
          { text: 'first ', time: 62 },
          { text: 'attention', time: 63 },
        ],
        [
          { text: 'then ', time: 75 },
          { text: 'memory', time: 76 },
        ],
      ],
      next: { title: '3 Sleep', time: 120 },
    });
    expect(along.setTime(76.2)).toBe(1);
    // The shadow root is closed; reach the rendered parts through the host's internals for the test.
    const root = (along as unknown as { root: ShadowRoot }).root;
    const paragraphs = [...root.querySelectorAll('p')];
    expect(paragraphs.map(p => p.classList.contains('now'))).toEqual([false, true]);
    expect([...root.querySelectorAll('.said')].map(word => word.textContent)).toEqual(['memory']);
    along.setTime(62.5);
    expect([...root.querySelectorAll('.said')].map(word => word.textContent)).toEqual(['first ']);
    expect(root.querySelector('.stamp')!.textContent).toBe('1:01');
    (root.querySelector('.stamp') as HTMLButtonElement).click();
    expect(seek).toHaveBeenCalledWith(61);
    (root.querySelector('.next') as HTMLButtonElement).click();
    expect(seek).toHaveBeenLastCalledWith(120);
    along.setPieces(0, [
      { text: 'So, ', time: 61 },
      { text: 'first, ', time: 62 },
      { text: 'attention.', time: 63 },
    ]);
    expect(paragraphs[0].textContent).toBe('1:01So, first, attention.');
    // Other paragraphs fade only when chosen in Reading settings.
    along.update(defaults);
    expect(along.host.style.getPropertyValue('--fade')).toBe('1');
    along.update({ ...defaults, fadeOthers: true });
    expect(Number(along.host.style.getPropertyValue('--fade'))).toBeLessThan(1);
    along.destroy();
    expect(along.host.isConnected).toBe(false);
    expect(document.querySelectorAll('[data-pleat-ui]')).toHaveLength(0);
    vi.unstubAllGlobals();
  });
});

describe('video reader view', () => {
  // @feature VIDEO-04
  it('is the Reader with the video at its top: it follows playback and moves the video', async () => {
    stubReaderEnvironment();
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    const open = openShadowRoots();
    document.body.innerHTML = '<div id="movie_player"></div>';
    const { ReaderView } = await import('../src/content/reader');
    const { DEFAULTS: defaults } = await import('../src/shared/settings');
    const seek = vi.fn(),
      toggle = vi.fn(),
      setSmall = vi.fn();
    const rows = new Map([
      ['1 Intro', { id: 'a', section: 'a', label: '1 Intro', sectionLabel: '1 Intro' }],
      ['Hello there. ', { id: 'a', section: 'a', label: '1 Intro', sectionLabel: '1 Intro' }],
      ['2 Stages', { id: 'b', section: 'b', label: '2 Stages', sectionLabel: '2 Stages' }],
      ['First stage. Second stage.', { id: 'b', section: 'b', label: '2 Stages', sectionLabel: '2 Stages' }],
    ]);
    const reader = new ReaderView(
      { ...defaults, ttsEnabled: true },
      vi.fn(),
      vi.fn(),
      {
        blocks: [
          { text: '1 Intro', heading: true, language: 'en' },
          { text: 'Hello there. ', heading: false, language: 'en', stamp: '0:00' },
          { text: '2 Stages', heading: true, language: 'en' },
          { text: 'First stage. Second stage.', heading: false, language: 'en', stamp: '1:06' },
        ],
        video: {
          times: [0, 0, 66, 66],
          marks: [
            [],
            [{ offset: 0, time: 0 }],
            [],
            [
              { offset: 0, time: 66 },
              { offset: 13, time: 69 },
            ],
          ],
          player: () => document.querySelector('#movie_player'),
          seek,
          toggle,
          duration: () => 1253,
          small: false,
          setSmall,
          setCorner: vi.fn(),
        },
      },
      () => {},
      text => rows.get(text),
    );
    const root = reader.host.shadowRoot!;
    const blocks = [...root.querySelectorAll<HTMLElement>('.block')];
    // The Reader's own header and View menu (Points isn't offered on a video), and each paragraph's time.
    expect(root.querySelector('.title .brand svg')).not.toBeNull();
    expect(root.querySelector('.view-button')).not.toBeNull();
    // A transcript has no images, so the View menu offers only the layouts.
    expect(root.querySelector<HTMLElement>('.settings .images')!.hidden).toBe(true);
    expect(root.querySelector('.points-tab')).toBeNull();
    // The video can be made small for more text, and back.
    const size = root.querySelector<HTMLButtonElement>('.video-size')!;
    expect(size.textContent).toBe('Smaller video');
    size.click();
    expect(setSmall).toHaveBeenLastCalledWith(true);
    expect(size.textContent).toBe('Larger video');
    size.click();
    expect(setSmall).toHaveBeenLastCalledWith(false);
    expect(blocks[3].querySelector('.stamp')!.textContent).toBe('1:06');
    // The page stays live: the player is clicked through the Reader's clear space.
    expect(document.body.querySelector<HTMLElement>('#movie_player')!.inert).not.toBe(true);
    // Playback moves the Reader, and marks the line being said, without moving the video.
    reader.setVideoTime(70, false);
    expect(reader.selected).toBe(3);
    expect(seek).not.toHaveBeenCalled();
    expect([...blocks[3].querySelectorAll('.spoken')].map(word => word.textContent)).toEqual(['Second', 'stage']);
    const play = root.querySelector<HTMLButtonElement>('.play')!;
    expect(play.hidden).toBe(false);
    expect(play.textContent).toBe('Pause');
    // The play bar says where the video is, as YouTube does.
    expect(root.querySelector('.status')!.textContent).toBe('1:10 / 20:53 · Playing');
    // The play bar drives the video; moving to a paragraph plays it from there.
    expect(play.title).toBe('Pause the video (space)');
    expect(root.querySelector<HTMLButtonElement>('.next')!.title).toBe('Next paragraph: play from there (↓)');
    play.click();
    expect(toggle).toHaveBeenCalledTimes(1);
    blocks[3].dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true }));
    expect(toggle).toHaveBeenCalledTimes(2);
    // Scrolling reads ahead: it moves neither the video nor the paragraph being said.
    const seeks = seek.mock.calls.length;
    root
      .querySelector('.stage')!
      .dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    expect(seek).toHaveBeenCalledTimes(seeks);
    expect(reader.selected).toBe(3);
    // The text is text: clicking it moves nothing; its ▶ time plays from there.
    blocks[1].click();
    expect(seek).toHaveBeenCalledTimes(seeks);
    blocks[1].querySelector<HTMLButtonElement>('button.stamp')!.click();
    expect(seek).toHaveBeenLastCalledWith(0, true);
    // A paragraph's time is a play button, even on the paragraph being said.
    reader.setVideoTime(70, false);
    const stamp = blocks[3].querySelector<HTMLButtonElement>('button.stamp')!;
    expect(stamp.getAttribute('aria-label')).toBe('Play from 1:06');
    expect(stamp.querySelector('svg')).not.toBeNull();
    stamp.click();
    expect(seek).toHaveBeenLastCalledWith(66, true);
    expect(reader.selected).toBe(3);
    reader.destroy();
    expect(document.documentElement.style.getPropertyValue('--pleat-reader-top')).toBe('');
    open.mockRestore();
    vi.unstubAllGlobals();
  });

  // @feature VIDEO-04
  it('leaves only the player on the page under it, centered', async () => {
    document.head.innerHTML = '';
    const resized = vi.fn();
    addEventListener('resize', resized);
    const { stripYouTube } = await import('../src/content/youtube-strip');
    const strip = stripYouTube();
    const style = document.head.querySelector('style[data-pleat-ui]')!;
    for (const rule of [
      '#masthead-container',
      'ytd-watch-flexy #below, ytd-watch-flexy #secondary { display: none',
      'justify-content: center',
      'var(--pleat-reader-top, 72px)',
      'var(--ytd-watch-flexy-width-ratio, 16)',
      'html { overflow: hidden',
      '#cinematics-container',
    ])
      expect(style.textContent).toContain(rule);
    expect(resized).toHaveBeenCalledTimes(1);
    strip.setSmall(true);
    expect(document.documentElement.style.getPropertyValue('--pleat-video-height')).toBe('17vh');
    expect(style.textContent).toContain('var(--pleat-video-height, 38vh)');
    strip.setCorner(true, 300);
    expect(document.documentElement.dataset.pleatVideo).toBe('corner');
    expect(document.documentElement.style.getPropertyValue('--pleat-video-height')).toBe('300px');
    expect(style.textContent).toContain(
      "html[data-pleat-video='corner'] ytd-watch-flexy #columns { justify-content: flex-end",
    );
    strip.setBackground('#16171a');
    expect(style.textContent).toContain('background: #16171a !important');
    strip.remove();
    expect(document.head.querySelector('style[data-pleat-ui]')).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--pleat-video-height')).toBe('');
    expect(document.documentElement.dataset.pleatVideo).toBeUndefined();
    expect(resized).toHaveBeenCalledTimes(4);
    removeEventListener('resize', resized);
  });
});
