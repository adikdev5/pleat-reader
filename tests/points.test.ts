// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_DEFAULTS, type AiSettings, makePoints } from '../src/ai';
import { buildPointsRequest, type Point, validatePoints, withoutCitations } from '../src/ai/points';
import { paragraphSentences } from '../src/ai/short';
import type { AiProvider } from '../src/ai/types';
import type { AskPoints } from '../src/content/points-ui';
import { pointsReply } from '../src/panel/text';
import type { PointsReply } from '../src/shared/messages';
import { DEFAULTS } from '../src/shared/settings';
import { openShadowRoots, stubReaderEnvironment } from './helpers/browser';

const paragraph =
  'Spaced practice means studying in several short sessions instead of one long one. It beats cramming for long-term memory, though it feels slower at first. In one study, 1,200 students remembered 30% more after a week.';
const sentences = paragraphSentences(paragraph, 'en');
const good = {
  points: [
    { term: 'Spaced practice', text: 'studying in several short sessions instead of one long one', sentences: [0] },
    {
      term: 'Versus cramming',
      text: 'beats cramming for long-term memory, though it feels slower at first',
      sentences: [1],
    },
    { term: 'Evidence', text: 'in one study, 1200 students remembered 30% more after a week', sentences: [2] },
  ],
};
const settings = (patch: Partial<AiSettings> = {}): AiSettings => ({ ...AI_DEFAULTS, ...patch });
const fake = (...replies: unknown[]): AiProvider & { prompts: string[] } => {
  const prompts: string[] = [];
  return {
    id: 'device',
    where: 'device',
    prompts,
    availability: async () => 'available',
    refine: async request => {
      prompts.push(request.prompt);
      return replies.length > 1 ? replies.shift() : replies[0];
    },
  };
};

describe('points requests', () => {
  // @feature POINTS-02
  it("numbers the paragraph's sentences and asks for one bullet per term or point, in its own words", () => {
    expect(sentences).toHaveLength(3);
    const request = buildPointsRequest(sentences, 'es');
    expect(request.prompt).toContain('[0] Spaced practice means');
    expect(request.prompt).toContain('[2] In one study');
    expect(request.prompt).toContain('Write every bullet in that language');
    expect(request.prompt).toMatch(/own words/);
    expect(request.prompt).toMatch(/one idea per bullet/);
    expect(request.prompt).toMatch(/term: only when the bullet is about a named term/);
    expect(request.system).toMatch(/never summarize, drop or add facts/);
    expect(request.language).toBe('es');
  });
});

describe('points checks', () => {
  // @feature POINTS-02
  it('keeps points that cover every sentence and every number, tidying what small models add', () => {
    expect(validatePoints(good, sentences)).toEqual(good.points);
    const messy = {
      points: [
        {
          term: 'Spaced practice:',
          text: '- **Spaced practice:** studying in several short sessions instead of one long one',
          sentences: [0, 9],
        },
        {
          term: 'Versus cramming, ',
          text: 'beats cramming for long-term memory, though it feels slower at first',
          sentences: ['1'],
        },
        { term: '', text: 'In one study, 1,200 students remembered 30% more after a week.', sentences: [2] },
      ],
    };
    const points = validatePoints(JSON.stringify(messy), sentences) as Point[];
    expect(points[0]).toEqual({
      term: 'Spaced practice',
      text: 'studying in several short sessions instead of one long one',
      sentences: [0],
    });
    expect(points[1]).toMatchObject({ term: 'Versus cramming', sentences: [1] });
    expect(points[2].term).toBe('');
    // Only punctuation is trimmed from a term, never its last letter.
    const terms = validatePoints(
      {
        points: good.points.map((point, i) => ({ ...point, term: ['Statistical analysis', 'Results.', 'Tasks:'][i] })),
      },
      sentences,
    ) as Point[];
    expect(terms.map(point => point.term)).toEqual(['Statistical analysis', 'Results', 'Tasks']);
    // A footnote mark after a sentence is a reference, not a number the points must keep.
    const noted = paragraphSentences(`${paragraph}.1`.replace('..1', '.1'), 'en');
    expect(validatePoints(good, noted)).toEqual(good.points);
  });

  // @feature POINTS-02
  it('rejects points that drop a sentence or a number, invent a number, summarize, or are one bullet', () => {
    const with_ = (change: (points: Point[]) => void) => {
      const copy = structuredClone(good.points);
      change(copy);
      return { points: copy };
    };
    expect(
      validatePoints(
        with_(points => {
          points[2].sentences = [1];
        }),
        sentences,
      ),
    ).toBeNull();
    expect(
      validatePoints(
        with_(points => {
          points[2].text = 'in one study, students remembered more after a week';
        }),
        sentences,
      ),
    ).toBeNull();
    expect(
      validatePoints(
        with_(points => {
          points[1].text += ' within 2 weeks';
        }),
        sentences,
      ),
    ).toBeNull();
    expect(
      validatePoints(
        {
          points: [
            { term: 'Spacing', text: 'short sessions', sentences: [0] },
            { term: 'Better', text: 'beats cramming', sentences: [1] },
            { term: 'Study', text: '1200 students, 30% more', sentences: [2] },
          ],
        },
        sentences,
      ),
    ).toBeNull();
    expect(validatePoints({ points: [{ term: 'All', text: paragraph, sentences: [0, 1, 2] }] }, sentences)).toBe(
      'one-point',
    );
    expect(validatePoints('not json', sentences)).toBeNull();
  });
});

describe('points and citations', () => {
  // A paragraph like a research article's: citations everywhere, a footnote mark at the end.
  const cited =
    'Dyslexia affects phonological skills (Bishop & Snowling, 2004; Ramus & Szenkovits, 2008; Vellutino et al., 2004) and morphological abilities (Casalis et al., 2004a; Melloni & Vender, 2022) [12]. Working memory is also compromised in 3 of 4 tasks (Nicolson & Fawcett, 2008; Varvara et al., 2014; see Vender, 2017, p. 12).1';
  const citedSentences = paragraphSentences(cited, 'en');

  // @feature POINTS-02
  it('lets points leave out citations, but still keeps every other number', () => {
    // "p. 12" in a citation doesn't end a sentence.
    expect(citedSentences).toHaveLength(2);
    expect(buildPointsRequest(citedSentences, 'en').prompt).toMatch(
      /Citations .* are references, not points: leave them out/,
    );
    const plain = {
      points: [
        { term: 'Phonological skills', text: 'dyslexia affects phonological skills', sentences: [0] },
        { term: 'Morphology', text: 'and morphological abilities', sentences: [0] },
        { term: 'Working memory', text: 'also compromised in 3 of 4 tasks', sentences: [1] },
      ],
    };
    expect(validatePoints(plain, citedSentences)).toHaveLength(3);
    const lost = structuredClone(plain);
    lost.points[2].text = 'also compromised in most tasks';
    expect(validatePoints(lost, citedSentences)).toBeNull();
    // Parentheses that hold more than references stay: "t(86)" and a year in the running text.
    expect(withoutCitations('Bishop (2004) showed it (β = -0.13, t(86) = -5.59).')).toBe(
      'Bishop (2004) showed it (β = -0.13, t(86) = -5.59).',
    );
  });
});

describe('making points', () => {
  // @feature POINTS-02
  it('asks once more when an answer fails the checks, then gives up with the paragraph unchanged', async () => {
    const retry = fake({ points: [] }, good);
    expect(await makePoints(paragraph, 'en', { settings: settings(), providers: { device: retry } })).toEqual({
      points: good.points,
      provider: 'device',
      where: 'device',
    });
    expect(retry.prompts).toHaveLength(2);
    const bad = fake({ points: [] });
    expect(await makePoints(paragraph, 'en', { settings: settings(), providers: { device: bad } })).toEqual({
      error: 'bad-output',
      detail: 'the answer had no bullets with text',
    });
    // Why an answer was not used, for the card and the console.
    const lost = structuredClone(good);
    lost.points[2].text = 'in one study, students remembered 30% more after a week';
    expect(await makePoints(paragraph, 'en', { settings: settings(), providers: { device: fake(lost) } })).toEqual({
      error: 'bad-output',
      detail: 'it left out 1200',
    });
    expect(pointsReply({ error: 'bad-output', detail: 'it left out 1200' })).toMatchObject({
      message: expect.stringContaining('(it left out 1200)'),
    });
    expect(bad.prompts).toHaveLength(2);
    // One bullet is an answer, not a failure: the paragraph is one point, and it isn't asked again.
    const single = fake({ points: [{ term: 'Spacing', text: paragraph, sentences: [0, 1, 2] }] });
    expect(await makePoints(paragraph, 'en', { settings: settings(), providers: { device: single } })).toEqual({
      error: 'one-point',
    });
    expect(single.prompts).toHaveLength(1);
  });

  // @feature POINTS-03
  it('uses the one AI the user chose, and never asks about a paragraph that is already short', async () => {
    const device = fake(good);
    expect(
      await makePoints(paragraph, 'en', { settings: settings({ provider: 'off' }), providers: { device } }),
    ).toEqual({ unavailable: 'off' });
    expect(
      await makePoints(paragraph, 'en', { settings: settings({ provider: 'gemini' }), providers: { device } }),
    ).toEqual({ unavailable: 'no-key' });
    expect(await makePoints('Short one.', 'en', { settings: settings(), providers: { device } })).toEqual({
      error: 'too-short',
    });
    expect(await makePoints('x '.repeat(4000), 'en', { settings: settings(), providers: { device } })).toEqual({
      error: 'too-long',
    });
    expect(device.prompts).toHaveLength(0);
    const gemini = { ...fake(good), id: 'gemini' as const, where: 'cloud' as const };
    expect(
      await makePoints(paragraph, 'en', {
        settings: settings({ provider: 'gemini', geminiKey: 'k' }),
        providers: { device, gemini },
      }),
    ).toMatchObject({ provider: 'gemini', where: 'cloud' });
    const controller = new AbortController();
    const slow: AiProvider = {
      ...fake(good),
      refine: (_request, signal) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    };
    const pending = makePoints(
      paragraph,
      'en',
      { settings: settings(), providers: { device: slow } },
      controller.signal,
    );
    controller.abort();
    expect(await pending).toEqual({ error: 'cancelled' });
  });

  // @feature POINTS-03
  it('tells the page why there are no points, and which reasons hold for every paragraph', () => {
    expect(pointsReply({ points: good.points, provider: 'device', where: 'device' })).toEqual({
      state: 'done',
      points: good.points,
      where: 'device',
    });
    expect(pointsReply({ error: 'too-short' })).toMatchObject({ state: 'short' });
    expect(pointsReply({ error: 'one-point' })).toEqual({
      state: 'short',
      message: 'This paragraph makes one point, so it stays as written.',
    });
    expect(pointsReply({ unavailable: 'off' })).toEqual({
      state: 'failed',
      message: 'AI is off. Turn it on in Reading settings.',
      everywhere: true,
    });
    expect(pointsReply({ error: 'network' })).toMatchObject({ state: 'failed', everywhere: true });
    expect(pointsReply({ error: 'bad-output' })).toMatchObject({
      state: 'failed',
      message: expect.stringMatching(/stays as written/),
    });
    expect(pointsReply({ error: 'bad-output' })).not.toHaveProperty('everywhere');
    expect(pointsReply({ error: 'cancelled' })).toBeUndefined();
  });
});

describe('points on the page', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top: 120,
      right: 620,
      bottom: 220,
      width: 600,
      height: 100,
    } as DOMRect);
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    openShadowRoots();
    stubReaderEnvironment(
      { cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speak: vi.fn(), getVoices: () => [] },
      { storage: { local: { get: () => Promise.resolve({}), set: () => Promise.resolve() } } },
    );
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.replaceChildren();
    document.documentElement.querySelectorAll('[data-pleat-ui]').forEach(node => node.remove());
  });

  /** An ask that answers when told to, recording what it was asked and whether it was cancelled. */
  const asker = () => {
    const calls: { text: string; update: (reply: PointsReply) => void; cancelled: boolean }[] = [];
    const ask: AskPoints = (text, _language, update) => {
      const call = { text, update, cancelled: false };
      calls.push(call);
      update({ state: 'working' });
      return () => {
        call.cancelled = true;
      };
    };
    return { ask, calls };
  };

  // @feature POINTS-01
  it('Read on page: the lit block offers Points, shows them in a card marked AI, and Escape closes it', async () => {
    const { setPageMode, setPagePoints } = await import('../src/content/page-mode');
    document.body.innerHTML = `<main><p id="one">${paragraph}</p><p>Another paragraph.</p></main>`;
    const { ask, calls } = asker();
    setPageMode(true, { ...DEFAULTS, ttsEnabled: false }, { reader: vi.fn(), exit: vi.fn() });
    const host = [...document.documentElement.querySelectorAll<HTMLElement>('[data-pleat-ui]')].find(
      node => node.shadowRoot,
    )!;
    const root = host.shadowRoot!;
    const toggle = root.querySelector<HTMLButtonElement>('.points-toggle')!;
    const page = document.getElementById('one')!;
    page.click();
    // AI off: no Points.
    expect(toggle.hidden).toBe(true);
    setPagePoints(ask);
    expect(toggle.hidden).toBe(false);
    toggle.click();
    expect(calls[0].text).toBe(paragraph);
    const card = root.querySelector<HTMLElement>('.points-card')!;
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain('Making points');
    calls[0].update({ state: 'done', points: good.points, where: 'device' });
    expect([...card.querySelectorAll('li')].map(item => item.textContent)).toEqual(
      good.points.map(point => `${point.term}: ${point.text}`),
    );
    expect(card.querySelector('.term')!.textContent).toBe('Spaced practice: ');
    expect(card.querySelector('.ai-tag')!.textContent).toBe('AI');
    // The page's own paragraph is untouched.
    expect(page.textContent).toBe(paragraph);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(card.hidden).toBe(true);
    // A new request, cancelled when the block changes before the answer comes.
    toggle.click();
    expect(calls).toHaveLength(2);
    page.nextElementSibling!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(calls[1].cancelled).toBe(true);
    expect(card.hidden).toBe(true);
    // That paragraph is short: no Points tab.
    expect(toggle.hidden).toBe(true);
    setPagePoints(undefined);
    expect(toggle.hidden).toBe(true);
    setPageMode(false, DEFAULTS);
  });

  // @feature PAGE-14
  it('Read on page: turned off, the page gets its clicks and keys back', async () => {
    const { setPageMode } = await import('../src/content/page-mode');
    document.body.innerHTML = `<main><p id="one">${paragraph}</p></main>`;
    const page = document.getElementById('one')!;
    /** Clicks the paragraph; true when Read on page took the click from the page. */
    const taken = () => !page.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    const exit = vi.fn();
    for (let time = 0; time < 2; time++) {
      setPageMode(true, { ...DEFAULTS, ttsEnabled: false }, { reader: vi.fn(), exit });
      expect(taken()).toBe(true);
      // The first Escape drops the outline, the second turns Read on page off.
      escape();
      escape();
      expect(exit).toHaveBeenCalledTimes(time + 1);
      setPageMode(false, DEFAULTS);
      expect(taken()).toBe(false);
      escape();
      expect(exit).toHaveBeenCalledTimes(time + 1);
    }
  });

  // @feature POINTS-01 PAGE-04
  it('Read on page: points stay while you are elsewhere, and the keyboard reaches them', async () => {
    const { pageCommand, setPageMode, setPagePoints } = await import('../src/content/page-mode');
    const { SpeechEngine } = await import('../src/content/speech');
    const read = vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
    document.body.innerHTML = `<main><p id="one">${paragraph} <a href="#more">More</a></p><p>Another paragraph.</p></main>`;
    const { ask, calls } = asker();
    setPagePoints(ask);
    // Read aloud and auto-next on: the defaults.
    setPageMode(true, { ...DEFAULTS, ttsEnabled: true, autoAdvance: true }, { reader: vi.fn(), exit: vi.fn() });
    const root = [...document.documentElement.querySelectorAll<HTMLElement>('[data-pleat-ui]')].find(
      node => node.shadowRoot,
    )!.shadowRoot!;
    const card = root.querySelector<HTMLElement>('.points-card')!;
    // Keyboard focus on a link inside the paragraph outlines it.
    const link = document.querySelector<HTMLAnchorElement>('#one a')!;
    link.focus();
    expect(root.querySelector<HTMLElement>('.outline')!.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('.points-toggle')!.hidden).toBe(false);
    // The Points shortcut opens the card with focus in it.
    pageCommand('points');
    expect(card.hidden).toBe(false);
    expect(root.activeElement).toBe(card);
    calls[0].update({ state: 'done', points: good.points, where: 'device' });
    expect(root.querySelector<HTMLElement>('.copy-points')!.hidden).toBe(false);
    // Going to the side panel (the window loses focus) keeps the points.
    window.dispatchEvent(new Event('blur'));
    expect(card.hidden).toBe(false);
    expect(card.querySelectorAll('li')).toHaveLength(3);
    // Escape closes them and puts focus back on the link.
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(card.hidden).toBe(true);
    expect(document.activeElement).toBe(link);
    // The Read shortcut reads the outlined block.
    pageCommand('read');
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0]).toContain('Spaced practice means studying');
    setPagePoints(undefined);
    setPageMode(false, DEFAULTS);
  });

  // @feature PAGE-04
  it('Read on page: Alt+Down and Alt+Up step the outline between blocks, and reading follows', async () => {
    const { setPageMode } = await import('../src/content/page-mode');
    const { SpeechEngine } = await import('../src/content/speech');
    const read = vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
    Element.prototype.scrollIntoView = vi.fn();
    document.body.innerHTML =
      '<nav><p>Menu</p></nav><main><h2>Title</h2><p>First.</p><ul><li>Item<ul><li>Nested</li></ul></li></ul><p>Last.</p><input id="field"></main>';
    setPageMode(
      true,
      { ...DEFAULTS, ttsEnabled: true, autoAdvance: false, delayMs: 0 },
      { reader: vi.fn(), exit: vi.fn() },
    );
    const root = [...document.documentElement.querySelectorAll<HTMLElement>('[data-pleat-ui]')].find(
      node => node.shadowRoot,
    )!.shadowRoot!;
    const outline = root.querySelector<HTMLElement>('.outline')!;
    const press = (key: string, target: EventTarget = document.body) => {
      const event = new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    // Nothing outlined: Alt+Down starts at the first block on screen, skipping navigation.
    expect(press('ArrowDown')).toBe(true);
    expect(outline.hidden).toBe(false);
    const status = () => root.querySelector('.status')!.textContent;
    expect(status()).toBe('Ready');
    expect(read).not.toHaveBeenCalled();
    press('ArrowDown');
    press('ArrowDown');
    // Reading aloud moves with the outline.
    document
      .querySelector('li')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 100, clientY: 150 }));
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0]).toBe('Item');
    press('ArrowDown');
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls[1][0]).toBe('Last.');
    press('ArrowDown');
    expect(status()).toBe('Last block on the page');
    // Up from Last. lands on the outer list item, as Auto-next would, then First.
    press('ArrowUp');
    expect(read.mock.calls[2][0]).toBe('Item');
    press('ArrowUp');
    expect(read.mock.calls[3][0]).toBe('First.');
    // Form fields keep their own Alt+arrows.
    expect(press('ArrowDown', document.getElementById('field')!)).toBe(false);
    expect(read).toHaveBeenCalledTimes(4);
    setPageMode(false, DEFAULTS);
  });

  // @feature POINTS-01
  it('Reader view: the current paragraph has a Points tab that shows its points under the text, which stays as written', async () => {
    vi.useFakeTimers();
    const { ReaderView } = await import('../src/content/reader');
    const { SpeechEngine } = await import('../src/content/speech');
    const read = vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
    document.body.innerHTML = `<main><p>${paragraph}</p><p>Second paragraph here.</p><h2>A heading</h2><p>Third paragraph.</p></main>`;
    const reader = new ReaderView({ ...DEFAULTS, enabled: true, delayMs: 500, ttsEnabled: false }, vi.fn(), vi.fn());
    const root = reader.host.shadowRoot!;
    // No switch for every paragraph in the header.
    expect(root.querySelector('header .points-button, header .points-tab')).toBeNull();
    expect(root.querySelector('.points-tab')).toBeNull();
    const { ask, calls } = asker();
    reader.setPoints(ask);
    const block = root.querySelector<HTMLElement>('.block.active')!;
    const tab = block.querySelector<HTMLButtonElement>('.points-tab')!;
    expect(tab.hidden).toBe(false);
    // Nothing is asked until the tab is pressed.
    expect(calls).toHaveLength(0);
    tab.click();
    expect(tab.getAttribute('aria-expanded')).toBe('true');
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toBe(paragraph);
    const box = block.querySelector<HTMLElement>('.points-box')!;
    expect(box.querySelector('.points-note')!.textContent).toContain('Making points');
    calls[0].update({ state: 'done', points: good.points, where: 'cloud' });
    expect(box.querySelectorAll('.points li')).toHaveLength(3);
    expect(box.querySelector('.ai-tag')!.getAttribute('title')).toMatch(/Gemini/);
    // The paragraph stays as written, above its points.
    expect(block.querySelector<HTMLElement>('.block-text')!.textContent).toBe(paragraph);
    expect(getComputedStyle(block.querySelector('.block-text')!).display).not.toBe('none');
    // Pressing the tab again hides them; the points are kept for next time.
    tab.click();
    expect(block.querySelector('.points-box')).toBeNull();
    tab.click();
    expect(calls).toHaveLength(1);
    expect(block.querySelectorAll('.points li')).toHaveLength(3);
    // Read aloud reads the paragraph as written.
    reader.update({ ...DEFAULTS, enabled: true, delayMs: 0, ttsEnabled: true });
    root.querySelector<HTMLButtonElement>('.play')!.click();
    await vi.advanceTimersByTimeAsync(10);
    expect(read.mock.calls.at(-1)![0]).toBe(paragraph);
    // Moving on closes them, and asks nothing. A short paragraph gets no tab.
    root.querySelector<HTMLButtonElement>('.next')!.click();
    const second = root.querySelector<HTMLElement>('.block.active')!;
    expect(second.textContent).toBe('Second paragraph here.');
    expect(root.querySelector('.points-box')).toBeNull();
    expect(root.querySelector('.points-tab')).toBeNull();
    expect(calls).toHaveLength(1);
    // Its shortcut still asks, and the answer says why under the text; Escape closes the note.
    reader.command('points');
    calls[1].update({ state: 'short', message: 'This paragraph is already short, so it stays as written.' });
    expect(second.textContent).toContain('Second paragraph here.');
    expect(second.querySelector('.points-note')!.textContent).toBe(
      'This paragraph is already short, so it stays as written.',
    );
    root
      .querySelector('.stage')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(root.querySelector('.points-box')).toBeNull();
    expect(reader.host.isConnected).toBe(true);
    // A heading has no tab; its shortcut says why.
    root.querySelector<HTMLButtonElement>('.next')!.click();
    expect(root.querySelector('.block.active')!.textContent).toBe('A heading');
    expect(root.querySelector('.points-tab')).toBeNull();
    reader.command('points');
    expect(root.querySelector('.status')!.textContent).toContain('Points shows paragraphs');
    reader.destroy();
  });

  // @feature POINTS-01
  it('Reader view, Scroll layout: the Points tab goes on the paragraph pointed at, not the one being read', async () => {
    const { ReaderView } = await import('../src/content/reader');
    const third = `Third paragraph. ${paragraph}`;
    document.body.innerHTML = `<main><p>${paragraph}</p><p>Short one.</p><p>${third}</p></main>`;
    const reader = new ReaderView(
      { ...DEFAULTS, enabled: true, ttsEnabled: false, readerLayout: 'scroll' },
      vi.fn(),
      vi.fn(),
    );
    const root = reader.host.shadowRoot!;
    const { ask, calls } = asker();
    reader.setPoints(ask);
    const blocks = [...root.querySelectorAll<HTMLElement>('.block')];
    // Pointing at a paragraph puts the tab there; a short one gets none, and the tab stays put.
    blocks[2].dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    expect(blocks[2].querySelector('.points-tab')).not.toBeNull();
    blocks[1].dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    expect(root.querySelector('.points-tab')).toBeNull();
    blocks[2].dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    blocks[2].querySelector<HTMLButtonElement>('.points-tab')!.click();
    expect(calls[0].text).toBe(third);
    calls[0].update({ state: 'done', points: good.points, where: 'device' });
    expect(blocks[2].querySelectorAll('.points-box li')).toHaveLength(3);
    // The block being read is still the first.
    expect(blocks[0].classList.contains('active')).toBe(true);
    // Pointing at another paragraph moves the tab; the open points stay until closed.
    blocks[0].dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    expect(blocks[0].querySelector('.points-tab')).not.toBeNull();
    expect(blocks[2].querySelector('.points-box')).not.toBeNull();
    blocks[2].querySelector<HTMLButtonElement>('.close-points')!.click();
    expect(root.querySelector('.points-box')).toBeNull();
    reader.destroy();
  });
});
