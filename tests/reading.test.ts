// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReaderView } from '../src/content/reader';
import type { OutlineRow } from '../src/content/reader-types';
import { ReadingCache } from '../src/content/reading-cache';
import { SpeechEngine } from '../src/content/speech';
import { collectText, nextReadingBlock, targetPath } from '../src/content/targets';
import { DEFAULTS, normalizeSettings } from '../src/shared/settings';
import { openShadowRoots, stubReaderEnvironment, stubUtterances } from './helpers/browser';

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 20,
    top: 20,
    right: 320,
    bottom: 220,
    width: 300,
    height: 200,
  } as DOMRect);
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

// @feature PAGE-08
it('maps spoken words across inline formatting without mutating the page', () => {
  document.body.innerHTML =
    '<article><h2>Hello</h2><p>Wo<b>rl</b>d   again.<br>Next line.</p><p hidden>Secret</p></article>';
  const article = document.querySelector('article')!;
  const before = article.innerHTML;
  const text = collectText(article);
  expect(text.text).toBe('Hello World again. Next line.');
  expect(text.words.map(w => w.range.toString())).toEqual(['Hello', 'World', 'again', 'Next', 'line']);
  expect(article.innerHTML).toBe(before);
  expect(text.words.map(w => text.text.slice(w.start, w.end))).toEqual(['Hello', 'World', 'again', 'Next', 'line']);
});
// @feature SPEECH-06
it('groups a sentence across formatting without replacing links or their listeners', () => {
  document.body.innerHTML = '<p>Hello <a href="#">lovely <b>world.</b> Next</a> sentence!</p>';
  const paragraph = document.querySelector('p')!;
  const link = paragraph.querySelector('a')!;
  const clicked = vi.fn();
  link.addEventListener('click', clicked);
  const before = paragraph.innerHTML;
  const reading = collectText(paragraph);
  const engine = new SpeechEngine({ cancel: vi.fn() } as unknown as SpeechSynthesis);
  expect(engine.prepare(reading.text, reading.language).map(chunk => chunk.text)).toEqual([
    'Hello lovely world.',
    'Next sentence!',
  ]);
  // The word inside <b> is marked where it is, in the page's own text node.
  const world = reading.words.find(word => word.range.toString() === 'world')!;
  expect(world.range.startContainer.parentElement?.tagName).toBe('B');
  expect(paragraph.innerHTML).toBe(before);
  expect(paragraph.querySelector('a')).toBe(link);
  link.click();
  expect(clicked).toHaveBeenCalledOnce();
});
// @feature SPEECH-06
it('skips editable or executable content and tolerates invalid language tags', () => {
  document.body.innerHTML =
    '<p>Before.</p><div contenteditable><p>Leave this alone.</p></div><p><code>code()</code></p><p lang="not_a_locale">Hello. Again!</p>';
  const [before, editable, code, invalid] = document.querySelectorAll('p');
  expect(targetPath(editable)).toEqual([]);
  expect(targetPath(code.firstElementChild)).toEqual([]);
  expect(nextReadingBlock(before)).toBe(code);
  expect(collectText(code).text).toBe('');
  const reading = collectText(invalid);
  expect(reading.language).toBe(navigator.language);
  const engine = new SpeechEngine({ cancel: vi.fn() } as unknown as SpeechSynthesis);
  expect(engine.prepare(reading.text, 'not_a_locale').map(chunk => chunk.text)).toEqual(['Hello.', 'Again!']);
});
// @feature SPEECH-05
it('reuses prepared text and invalidates it after DOM changes', () => {
  document.body.innerHTML = '<p>First text.</p>';
  const p = document.querySelector('p')!,
    cache = new ReadingCache();
  const first = cache.get(p);
  expect(cache.get(p)).toBe(first);
  const observer = new MutationObserver(() => {});
  observer.observe(p, { characterData: true, childList: true, subtree: true });
  p.firstChild!.textContent = 'Updated text.';
  cache.invalidate(observer.takeRecords());
  observer.disconnect();
  expect(cache.get(p).text).toBe('Updated text.');
  expect(cache.get(p)).not.toBe(first);
  const engine = new SpeechEngine({ cancel: vi.fn() } as unknown as SpeechSynthesis);
  expect(engine.prepare('Hello again.', 'en-US')).toBe(engine.prepare('Hello again.', 'en-US'));
});
// @feature SET-01
it('migrates old settings and clamps unsafe color and numeric values', () => {
  expect(normalizeSettings({ dimOpacity: 0 }).dimOpacity).toBe(0);
  expect(normalizeSettings({ dimOpacity: -1 }).dimOpacity).toBe(0);
  expect(normalizeSettings({}).ttsEnabled).toBe(true);
  expect(normalizeSettings({ ttsEnabled: false }).ttsEnabled).toBe(false);
  expect(normalizeSettings({}).showImages).toBe(true);
  expect(normalizeSettings({ showImages: false }).showImages).toBe(false);
  expect(normalizeSettings({ enabled: true, voiceURI: 'saved' })).toEqual({
    ...DEFAULTS,
    enabled: true,
    voiceURI: 'saved',
  });
  const settings = normalizeSettings({ dimOpacity: 2, fontSize: -5, delayMs: 0 });
  // Custom, a removed theme, falls back to Auto.
  expect(normalizeSettings({ theme: 'custom' }).theme).toBe('auto');
  expect(settings.dimOpacity).toBe(0.95);
  expect(settings.fontSize).toBe(16);
  expect(settings.delayMs).toBe(500);
  expect(normalizeSettings({}).readerFont).toBe('lexend');
  expect(normalizeSettings({ readerFont: 'literata' }).readerFont).toBe('literata');
  expect(normalizeSettings({ readerFont: 'Comic Sans' }).readerFont).toBe('lexend');
});
// @feature READER-06
it('sets Reader text in the chosen font, adding its faces once and removing them on close', () => {
  vi.stubGlobal('speechSynthesis', { cancel: vi.fn() });
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  const faces: { family: string; source: string; style?: string }[] = [];
  vi.stubGlobal(
    'FontFace',
    class {
      loaded = new Promise(() => {});
      constructor(
        public family: string,
        public source: string,
        descriptors: { style?: string } = {},
      ) {
        faces.push(this);
        Object.assign(this, descriptors);
      }
      load() {
        return new Promise(() => {});
      }
    },
  );
  const fonts = { add: vi.fn(), delete: vi.fn() };
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
  openShadowRoots();
  document.body.innerHTML = '<main><p>First paragraph.</p><p>Second paragraph.</p></main>';
  const settings = { ...DEFAULTS, enabled: true, ttsEnabled: false };
  const save = vi.fn();
  const reader = new ReaderView(settings, vi.fn(), save);
  const root = reader.host.shadowRoot!;
  expect(root.querySelector<HTMLElement>('.reader')!.dataset.font).toBe('lexend');
  expect(fonts.add).not.toHaveBeenCalled();
  // The font is chosen in the side panel's Reading settings; the Reader follows the saved setting.
  expect(root.querySelector('.font')).toBeNull();
  reader.update({ ...settings, readerFont: 'literata' });
  expect(root.querySelector<HTMLElement>('.reader')!.dataset.font).toBe('literata');
  const literata = faces.filter(face => face.family === 'PleatLiterata');
  expect(literata.map(face => face.source)).toEqual(
    expect.arrayContaining([
      expect.stringContaining('fonts/Literata-latin-normal.woff2'),
      expect.stringContaining('fonts/Literata-latin-ext-italic.woff2'),
    ]),
  );
  expect(literata).toHaveLength(4);
  reader.update({ ...settings, readerFont: 'lexend' });
  reader.update({ ...settings, readerFont: 'literata' });
  expect(fonts.add).toHaveBeenCalledTimes(4);
  reader.destroy();
  for (const face of literata) expect(fonts.delete).toHaveBeenCalledWith(face);
});

// @feature READER-04
it('keeps reader navigation available with TTS off and cancels speech when switched off', () => {
  vi.useFakeTimers();
  stubReaderEnvironment();
  const read = vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
  const cancel = vi.spyOn(SpeechEngine.prototype, 'cancel');
  openShadowRoots();
  document.body.innerHTML = '<main><p>First paragraph.</p><p>Second paragraph.</p></main>';
  const silent = { ...DEFAULTS, enabled: true, ttsEnabled: false };
  const save = vi.fn();
  const reader = new ReaderView(silent, vi.fn(), save);
  const root = reader.host.shadowRoot!;
  const tts = root.querySelector<HTMLButtonElement>('.tts')!;
  vi.advanceTimersByTime(2000);
  expect(read).not.toHaveBeenCalled();
  expect(root.querySelector<HTMLButtonElement>('.play')!.hidden).toBe(true);
  expect(tts.hidden).toBe(false);
  expect(tts.getAttribute('aria-checked')).toBe('false');
  expect(root.querySelector<HTMLButtonElement>('.auto-next')!.hidden).toBe(true);
  root.querySelector<HTMLButtonElement>('.next')!.click();
  expect(root.querySelector('.active')!.textContent).toBe('Second paragraph.');
  window.dispatchEvent(new Event('blur'));
  tts.click();
  expect(save).toHaveBeenCalledWith({ ttsEnabled: true });
  reader.update({ ...silent, ttsEnabled: true });
  expect(tts.getAttribute('aria-checked')).toBe('true');
  const autoNext = root.querySelector<HTMLButtonElement>('.auto-next')!;
  expect(autoNext.hidden).toBe(false);
  expect(autoNext.getAttribute('aria-checked')).toBe('true');
  autoNext.click();
  expect(save).toHaveBeenCalledWith({ autoAdvance: false });
  vi.advanceTimersByTime(2000);
  expect(read).toHaveBeenCalledTimes(1);
  expect(root.querySelector<HTMLButtonElement>('.play')!.textContent).toBe('Pause');
  cancel.mockClear();
  reader.update(silent);
  expect(cancel).toHaveBeenCalled();
  vi.advanceTimersByTime(4000);
  expect(read).toHaveBeenCalledTimes(1);
  expect(root.querySelector('.status')!.textContent).toContain('Silent reading');
  expect(root.querySelector('.active')!.textContent).toBe('Second paragraph.');
  window.dispatchEvent(new Event('blur'));
  expect(root.querySelector('.status')!.textContent).toContain('Silent reading');
  expect(root.querySelector('.status')!.textContent).not.toContain('Paused');
  reader.destroy();
});

// @feature READER-04
it('keeps a pause when scrolling to the next block', () => {
  vi.useFakeTimers();
  stubReaderEnvironment({ cancel: vi.fn(), pause: vi.fn(), resume: vi.fn() });
  const read = vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
  vi.spyOn(SpeechEngine.prototype, 'pause').mockImplementation(() => {});
  openShadowRoots();
  document.body.innerHTML = '<main><p>First paragraph.</p><p>Second paragraph.</p></main>';
  const reader = new ReaderView({ ...DEFAULTS, enabled: true, ttsEnabled: true }, vi.fn(), vi.fn());
  const root = reader.host.shadowRoot!;
  vi.advanceTimersByTime(2000);
  expect(read).toHaveBeenCalledTimes(1);
  root.querySelector<HTMLButtonElement>('.play')!.click();
  root
    .querySelector('.stage')!
    .dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
  vi.advanceTimersByTime(4000);
  expect(root.querySelector('.active')!.textContent).toBe('Second paragraph.');
  expect(read).toHaveBeenCalledTimes(1);
  expect(root.querySelector('.status')!.textContent).toContain('Paused');
  expect(root.querySelector<HTMLButtonElement>('.play')!.dataset.paused).toBe('true');
  reader.destroy();
});
// @feature READER-08
it('closes the settings panel on the first Escape, then Reader view, and with Close', () => {
  stubReaderEnvironment();
  vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
  openShadowRoots();
  document.body.innerHTML = '<main><p>First paragraph.</p><p>Second paragraph.</p></main>';
  const close = vi.fn();
  const reader = new ReaderView({ ...DEFAULTS, enabled: true, ttsEnabled: false }, close, vi.fn());
  const root = reader.host.shadowRoot!;
  const escape = () =>
    root
      .querySelector('.stage')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
  root.querySelector<HTMLButtonElement>('.view-button')!.click();
  expect(root.querySelector<HTMLElement>('.settings')!.hidden).toBe(false);
  // A press on the page outside the Reader (a video's player) closes the View menu.
  document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
  expect(root.querySelector<HTMLElement>('.settings')!.hidden).toBe(true);
  root.querySelector<HTMLButtonElement>('.view-button')!.click();
  escape();
  expect(root.querySelector<HTMLElement>('.settings')!.hidden).toBe(true);
  expect(close).not.toHaveBeenCalled();
  escape();
  expect(close).toHaveBeenCalledTimes(1);
  root.querySelector<HTMLButtonElement>('.close')!.click();
  expect(close).toHaveBeenCalledTimes(2);
  reader.destroy();
});
// @feature READER-09
it('waits for the Reader view delay before reading a block', () => {
  vi.useFakeTimers();
  stubReaderEnvironment();
  const read = vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
  openShadowRoots();
  document.body.innerHTML = '<main><p>First paragraph.</p><p>Second paragraph.</p></main>';
  const reader = new ReaderView({ ...DEFAULTS, enabled: true, delayMs: 2000 }, vi.fn(), vi.fn());
  vi.advanceTimersByTime(1900);
  expect(read).not.toHaveBeenCalled();
  vi.advanceTimersByTime(200);
  expect(read).toHaveBeenCalledTimes(1);
  reader.destroy();
});
// @feature READER-03
it('moves keyboard focus with reader block navigation', () => {
  vi.useFakeTimers();
  stubReaderEnvironment();
  openShadowRoots();
  document.body.innerHTML = '<main><p>First paragraph.</p><p>Second paragraph.</p><p>Third paragraph.</p></main>';
  const reader = new ReaderView({ ...DEFAULTS, enabled: true, ttsEnabled: false }, vi.fn(), vi.fn());
  const root = reader.host.shadowRoot!;
  const blocks = [...root.querySelectorAll<HTMLButtonElement>('.block')];

  expect(root.activeElement).toBe(blocks[0]);
  expect(blocks.map(block => block.tabIndex)).toEqual([0, -1, -1]);
  blocks[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }));
  expect(root.activeElement).toBe(blocks[1]);
  expect(blocks.map(block => block.tabIndex)).toEqual([-1, 0, -1]);
  blocks[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, composed: true }));
  expect(root.activeElement).toBe(blocks[2]);
  blocks[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, composed: true }));
  expect(root.activeElement).toBe(blocks[0]);

  reader.destroy();
});
// @feature READER-05
it('switches reader view to continuous scrolling, with Pleat on by default', () => {
  stubReaderEnvironment();
  openShadowRoots();
  document.body.innerHTML = '<main><p>First paragraph.</p><p>Second paragraph.</p></main>';
  const save = vi.fn();
  const reader = new ReaderView({ ...DEFAULTS, ttsEnabled: false }, vi.fn(), save);
  const root = reader.host.shadowRoot!;
  const stage = root.querySelector<HTMLElement>('.stage')!;
  const layout = (value: string) =>
    root.querySelector<HTMLInputElement>(`input[name="reader-layout"][value="${value}"]`)!;
  const first = root.querySelector<HTMLElement>('.block')!;
  const fold = root.querySelector<HTMLInputElement>('.reader-fold')!;
  expect(layout('blocks').checked).toBe(true);
  expect(fold.checked).toBe(true);
  expect(root.querySelector('.view-button')!.getAttribute('aria-label')).toBe('View: Pleat, Blocks');
  expect(root.querySelector('.view-name')!.textContent).toBe('Pleat · Blocks');
  layout('scroll').click();
  expect(save).toHaveBeenCalledWith({ readerLayout: 'scroll' });
  fold.click();
  expect(save).toHaveBeenCalledWith({ readerFold: false });
  reader.update({ ...DEFAULTS, ttsEnabled: false, readerLayout: 'scroll', readerFold: false });
  expect(root.querySelector('.view-button')!.getAttribute('aria-label')).toBe('View: Scroll');
  expect(root.querySelector('.view-name')!.textContent).toBe('Scroll');
  expect(root.querySelector('.reader')!.classList.contains('pleat')).toBe(false);
  expect(root.querySelector('.reader')!.classList.contains('scroll')).toBe(true);
  expect(stage.getAttribute('aria-label')).toBe('Article. Scroll to read.');
  window.dispatchEvent(new Event('blur'));
  expect(root.querySelector('.status')!.textContent).toContain('Silent reading');
  expect(root.querySelector('.status')!.textContent).not.toContain('Paused');
  const wheel = new WheelEvent('wheel', { deltaY: 100, cancelable: true });
  stage.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(false);
  const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
  first.dispatchEvent(down);
  expect(down.defaultPrevented).toBe(false);
  expect(root.querySelector('.active')).toBe(first);
  const second = root.querySelectorAll<HTMLElement>('.block')[1];
  second.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
  expect(second.classList.contains('hovered')).toBe(true);
  expect(first.classList.contains('hovered')).toBe(false);
  expect(root.querySelector('.reader')!.classList.contains('hovering')).toBe(true);
  first.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
  expect(first.classList.contains('hovered')).toBe(true);
  expect(second.classList.contains('hovered')).toBe(false);
  stage.dispatchEvent(new MouseEvent('pointerleave'));
  expect(root.querySelector('.reader')!.classList.contains('hovering')).toBe(false);
  reader.update({ ...DEFAULTS, ttsEnabled: false });
  expect(root.querySelector('.reader')!.classList.contains('scroll')).toBe(false);
  expect(layout('blocks').checked).toBe(true);
  expect(fold.checked).toBe(true);
  reader.destroy();
  expect(normalizeSettings({})).toMatchObject({ readerLayout: 'blocks', readerFold: true });
  expect(normalizeSettings({ readerLayout: 'scroll' }).readerLayout).toBe('scroll');
  expect(normalizeSettings({ readerFold: false }).readerFold).toBe(false);
  // Pleat was once a layout of its own: saved so, it is Blocks with folding on.
  expect(normalizeSettings({ readerLayout: 'pleat' })).toMatchObject({ readerLayout: 'blocks', readerFold: true });
});
// @feature READER-05
it('folds every section but the one being read in the Pleat layout', () => {
  stubReaderEnvironment();
  openShadowRoots();
  document.body.innerHTML =
    '<main><h2>Alpha</h2><p>Alpha one.</p><p>Alpha two.</p><h2>Beta</h2><p>Beta one.</p></main>';
  const reader = new ReaderView({ ...DEFAULTS, ttsEnabled: false }, vi.fn(), vi.fn());
  const root = reader.host.shadowRoot!;
  const blocks = [...root.querySelectorAll<HTMLElement>('.block')];
  expect(root.querySelector('.reader')!.classList.contains('pleat')).toBe(true);
  // Alpha is open; Beta is a pleat line saying what it folds.
  expect(blocks.map(block => block.classList.contains('folded'))).toEqual([false, false, false, false, true]);
  expect(blocks[3].classList.contains('closed')).toBe(true);
  expect(blocks[3].dataset.folded).toBe('1 ¶ folded');
  // Choosing Beta's heading opens Beta and folds Alpha.
  blocks[3].dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(blocks.map(block => block.classList.contains('folded'))).toEqual([false, true, true, false, false]);
  expect(blocks[0].dataset.folded).toBe('2 ¶ folded');
  expect(blocks[3].classList.contains('closed')).toBe(false);
  reader.destroy();
});
// @feature READER-05
it('combines Pleat with Scroll, and fades other blocks only when chosen', () => {
  stubReaderEnvironment();
  openShadowRoots();
  document.body.innerHTML =
    '<main><h2>Alpha</h2><p>Alpha one.</p><p>Alpha two.</p><h2>Beta</h2><p>Beta one.</p></main>';
  const settings = { ...DEFAULTS, ttsEnabled: false, readerLayout: 'scroll' as const };
  const reader = new ReaderView(settings, vi.fn(), vi.fn());
  const root = reader.host.shadowRoot!;
  const blocks = [...root.querySelectorAll<HTMLElement>('.block')];
  const folded = () => blocks.map(block => block.classList.contains('folded'));
  // Pleat is how the text is folded; Scroll is how you move through it. Both apply at once.
  const classes = root.querySelector('.reader')!.classList;
  expect(classes.contains('scroll') && classes.contains('pleat')).toBe(true);
  expect(root.querySelector('.view-name')!.textContent).toBe('Pleat · Scroll');
  expect(folded()).toEqual([false, false, false, false, true]);
  expect(blocks[3].dataset.folded).toBe('1 ¶ folded');
  // Other blocks stay full strength unless fading is chosen.
  expect(reader.host.style.getPropertyValue('--fade')).toBe('1');
  reader.update({ ...settings, fadeOthers: true });
  expect(reader.host.style.getPropertyValue('--fade')).toBe(String(1 - DEFAULTS.dimOpacity));
  reader.update({ ...settings, readerFold: false });
  expect(folded()).toEqual([false, false, false, false, false]);
  expect(classes.contains('pleat')).toBe(false);
  reader.destroy();
});
// @feature SPEECH-03
it('uses real word boundaries when present and ignores callbacks after cancellation', () => {
  vi.useFakeTimers();
  stubUtterances();
  const synth = { cancel: vi.fn(), getVoices: () => [], speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>() };
  const engine = new SpeechEngine(synth as unknown as SpeechSynthesis);
  const onWord = vi.fn(),
    onEnd = vi.fn();
  engine.read('Hello world.', '', 'en-US', 500, { onWord, onEnd });
  vi.advanceTimersByTime(500);
  const utterance = synth.speak.mock.calls[0][0];
  utterance.onstart?.call(utterance, {} as SpeechSynthesisEvent);
  expect(onWord).toHaveBeenLastCalledWith(0, true);
  utterance.onboundary?.call(utterance, { name: 'word', charIndex: 6 } as SpeechSynthesisEvent);
  expect(onWord).toHaveBeenLastCalledWith(6, false);
  vi.advanceTimersByTime(3000);
  expect(onWord).toHaveBeenCalledTimes(2);
  engine.cancel();
  utterance.onboundary?.call(utterance, { name: 'word', charIndex: 0 } as SpeechSynthesisEvent);
  utterance.onend?.call(utterance, {} as SpeechSynthesisEvent);
  expect(onWord).toHaveBeenCalledTimes(2);
  expect(onEnd).not.toHaveBeenCalled();
});

// @feature SPEECH-03
it('speaks a sentence at a time, putting estimated timing back on the voice at each sentence', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  stubUtterances();
  const synth = { cancel: vi.fn(), getVoices: () => [], speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>() };
  const engine = new SpeechEngine(synth as unknown as SpeechSynthesis);
  const onWord = vi.fn(),
    onStart = vi.fn(),
    onEnd = vi.fn();
  const text = 'One two three four five. Six seven eight nine ten.';
  engine.read(text, '', 'en-US', 0, { onWord, onStart, onEnd });
  const first = synth.speak.mock.calls[0][0];
  expect(first.text).toBe('One two three four five.');
  first.onstart?.call(first, {} as SpeechSynthesisEvent);
  // The estimate runs to the sentence's last word and waits there for the voice.
  vi.advanceTimersByTime(10_000);
  expect(onWord).toHaveBeenLastCalledWith(text.indexOf('five'), true);
  first.onend?.call(first, {} as SpeechSynthesisEvent);
  const second = synth.speak.mock.calls[1][0];
  expect(second.text).toBe('Six seven eight nine ten.');
  expect(onEnd).not.toHaveBeenCalled();
  second.onstart?.call(second, {} as SpeechSynthesisEvent);
  expect(onWord).toHaveBeenLastCalledWith(text.indexOf('Six'), true);
  // Real word events are offsets in the sentence; the callback gets offsets in the whole text.
  second.onboundary?.call(second, { name: 'word', charIndex: 4 } as SpeechSynthesisEvent);
  expect(onWord).toHaveBeenLastCalledWith(text.indexOf('seven'), false);
  second.onend?.call(second, {} as SpeechSynthesisEvent);
  expect(onStart).toHaveBeenCalledOnce();
  expect(onEnd).toHaveBeenCalledOnce();
});

// @feature SPEECH-08
it('marks the sentence the voice starts, by default for a voice with no word timing', () => {
  vi.useFakeTimers();
  stubUtterances();
  const google = {
    name: 'Google US English',
    voiceURI: 'Google US English',
    lang: 'en-US',
    default: false,
    localService: false,
  };
  const local = {
    name: 'Microsoft David',
    voiceURI: 'Microsoft David',
    lang: 'en-US',
    default: false,
    localService: true,
  };
  const synth = {
    cancel: vi.fn(),
    getVoices: () => [google, local],
    speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>(),
  };
  const engine = new SpeechEngine(synth as unknown as SpeechSynthesis);
  const text = 'One two three. Four five six.';
  const read = (voiceURI: string, highlight: 'auto' | 'word' | 'sentence') => {
    synth.speak.mockClear();
    const onWord = vi.fn(),
      onSentence = vi.fn();
    engine.read(text, voiceURI, 'en-US', 0, { onWord, onSentence }, 1, highlight);
    const first = synth.speak.mock.calls[0][0];
    first.onstart?.call(first, {} as SpeechSynthesisEvent);
    // Only the voice on this device sends word events.
    if (voiceURI === 'Microsoft David')
      first.onboundary?.call(first, { name: 'word', charIndex: 4 } as SpeechSynthesisEvent);
    vi.advanceTimersByTime(5000);
    first.onend?.call(first, {} as SpeechSynthesisEvent);
    const second = synth.speak.mock.calls[1][0];
    second.onstart?.call(second, {} as SpeechSynthesisEvent);
    engine.cancel();
    return { onWord, onSentence };
  };
  // Automatic with a Google voice: whole sentences, from their exact starts, and no word guesses.
  let calls = read('Google US English', 'auto');
  expect(calls.onSentence.mock.calls).toEqual([
    [0, 14],
    [15, 29],
  ]);
  expect(calls.onWord).not.toHaveBeenCalled();
  // Automatic with a voice that reports its words: words.
  calls = read('Microsoft David', 'auto');
  expect(calls.onSentence).not.toHaveBeenCalled();
  expect(calls.onWord).toHaveBeenCalledWith(4, false);
  // A pick holds for every voice.
  calls = read('Google US English', 'word');
  expect(calls.onSentence).not.toHaveBeenCalled();
  expect(calls.onWord).toHaveBeenCalledWith(0, true);
  calls = read('Microsoft David', 'sentence');
  expect(calls.onSentence.mock.calls).toEqual([
    [0, 14],
    [15, 29],
  ]);
  expect(calls.onWord).not.toHaveBeenCalled();
  expect(normalizeSettings({}).highlight).toBe('auto');
  expect(normalizeSettings({ highlight: 'sentence' }).highlight).toBe('sentence');
  expect(normalizeSettings({ highlight: 'line' }).highlight).toBe('auto');
});

// @feature SPEECH-08
it('learns which voices send word events, and Automatic marks sentences for one that sends none', async () => {
  vi.useFakeTimers();
  stubUtterances();
  const saved: Record<string, unknown> = {};
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: () => Promise.resolve({ voiceWordTiming: {} }),
        set: (items: Record<string, unknown>) => {
          Object.assign(saved, items);
          return Promise.resolve();
        },
      },
      onChanged: { addListener: () => {} },
    },
  });
  // A voice on this device, named like Chrome's natural voices: its name can't say whether it sends word events.
  const natural = {
    name: 'Google US English 1 (Natural)',
    voiceURI: 'natural',
    lang: 'en-US',
    default: false,
    localService: true,
  };
  const synth = {
    cancel: vi.fn(),
    getVoices: () => [natural],
    speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>(),
  };
  const engine = new SpeechEngine(synth as unknown as SpeechSynthesis);
  await Promise.resolve();
  const onWord = vi.fn(),
    onSentence = vi.fn();
  engine.read('One two three. Four five six.', 'natural', 'en-US', 0, { onWord, onSentence }, 1, 'auto');
  const first = synth.speak.mock.calls[0][0];
  first.onstart?.call(first, {} as SpeechSynthesisEvent);
  expect(onWord).toHaveBeenCalledWith(0, true);
  expect(onSentence).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5000);
  first.onend?.call(first, {} as SpeechSynthesisEvent);
  // No word events in a whole sentence: saved for every page and the panel, and the next sentence is marked whole.
  expect(saved).toEqual({ voiceWordTiming: { natural: false } });
  const second = synth.speak.mock.calls[1][0];
  second.onstart?.call(second, {} as SpeechSynthesisEvent);
  expect(onSentence).toHaveBeenCalledWith(15, 29);
  engine.cancel();
});

// @feature SPEECH-03
it('learns how fast a voice without word events really speaks', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  stubUtterances();
  const synth = { cancel: vi.fn(), getVoices: () => [], speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>() };
  const engine = new SpeechEngine(synth as unknown as SpeechSynthesis);
  const onWord = vi.fn();
  const text = 'Read this sentence slowly please. Then read this one.';
  engine.read(text, '', 'en-US', 0, { onWord });
  const first = synth.speak.mock.calls[0][0];
  first.onstart?.call(first, {} as SpeechSynthesisEvent);
  // Estimated at about 1.9 s; the voice takes about twice that.
  vi.advanceTimersByTime(4000);
  first.onend?.call(first, {} as SpeechSynthesisEvent);
  const second = synth.speak.mock.calls[1][0];
  second.onstart?.call(second, {} as SpeechSynthesisEvent);
  expect(onWord).toHaveBeenLastCalledWith(text.indexOf('Then'), true);
  // "Then" is estimated at 272 ms; at the voice's pace it lasts about twice that.
  vi.advanceTimersByTime(300);
  expect(onWord).toHaveBeenLastCalledWith(text.indexOf('Then'), true);
  vi.advanceTimersByTime(300);
  expect(onWord).toHaveBeenLastCalledWith(text.indexOf('read', text.indexOf('Then')), true);
  engine.cancel();
});

// @feature SPEECH-03
it('splits a very long sentence into utterances, at a comma when there is one', () => {
  const engine = new SpeechEngine({ cancel: vi.fn() } as unknown as SpeechSynthesis);
  const text = `${'word '.repeat(30)}and then, ${'more '.repeat(30)}words.`;
  const chunks = engine.prepare(text, 'en-US');
  expect(chunks).toHaveLength(2);
  expect(chunks[0].text.endsWith('then,')).toBe(true);
  expect(
    chunks.every(
      chunk => chunk.text.length <= 220 && text.slice(chunk.start, chunk.start + chunk.text.length) === chunk.text,
    ),
  ).toBe(true);
  expect(chunks.flatMap(chunk => chunk.words)).toHaveLength(63);
});

// @feature SPEECH-04
it('pauses and resumes the same utterance without speaking it again', () => {
  vi.useFakeTimers();
  stubUtterances();
  const synth = {
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    getVoices: () => [],
    speak: vi.fn<(u: SpeechSynthesisUtterance) => void>(),
  };
  const engine = new SpeechEngine(synth as unknown as SpeechSynthesis);
  const onWord = vi.fn();
  engine.read('First second third.', '', 'en', 0, { onWord });
  vi.advanceTimersByTime(0);
  const utterance = synth.speak.mock.calls[0][0];
  utterance.onstart?.call(utterance, {} as SpeechSynthesisEvent);
  engine.pause();
  vi.advanceTimersByTime(2000);
  expect(onWord).toHaveBeenCalledTimes(1);
  engine.resume();
  expect(synth.pause).toHaveBeenCalledOnce();
  expect(synth.resume).toHaveBeenCalledOnce();
  expect(synth.speak).toHaveBeenCalledOnce();
  expect(onWord).toHaveBeenLastCalledWith(6, true);
  engine.cancel();
});

// @feature SPEECH-02
it('applies saved speed to speech and scales estimated word timing', () => {
  vi.useFakeTimers();
  stubUtterances();
  const synth = { cancel: vi.fn(), getVoices: () => [], speak: vi.fn<(utterance: SpeechSynthesisUtterance) => void>() };
  const engine = new SpeechEngine(synth as unknown as SpeechSynthesis);
  const onWord = vi.fn();
  engine.read('Hello world.', '', 'en-US', 0, { onWord }, 2);
  vi.advanceTimersByTime(0);
  const utterance = synth.speak.mock.calls[0][0];
  expect(utterance.rate).toBe(2);
  utterance.onstart?.call(utterance, {} as SpeechSynthesisEvent);
  vi.advanceTimersByTime(149);
  expect(onWord).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(onWord).toHaveBeenLastCalledWith(6, true);
  engine.cancel();
  expect(normalizeSettings({ speechRate: 10 }).speechRate).toBe(2);
  expect(normalizeSettings({ speechRate: 0 }).speechRate).toBe(0.5);
  expect(normalizeSettings({}).speechRate).toBe(1);
});

// @feature READER-10
it('Pleat layout by Contents: only the open section shows, its other parts fold, and its end offers the next section', () => {
  stubReaderEnvironment();
  openShadowRoots();
  // As papers nest them: a section holding only its parts, each in its own section.
  const one = 'One text, long enough to count as prose in the section that holds it.';
  document.body.innerHTML = `<main><p>Lead text before any section.</p><section><h2>Intro</h2><section><h3>Part one</h3><p>${one}</p><h4>Aside</h4><p>Aside text.</p></section>
    <section><h3>Part two</h3><p>Two text.</p></section></section><section><h2>Method</h2><p>Method text.</p></section></main>`;
  const rows: Record<string, OutlineRow> = {
    Intro: { id: 'i', section: 'i', label: '1 Intro', sectionLabel: '1 Intro', number: '1', title: 'Intro' },
    'Part one': {
      id: 'p1',
      section: 'i',
      label: '1.1 Part one',
      sectionLabel: '1 Intro',
      number: '1.1',
      title: 'Part one',
    },
    'Part two': {
      id: 'p2',
      section: 'i',
      label: '1.2 Part two',
      sectionLabel: '1 Intro',
      sectionNumber: '1',
      sectionTitle: 'Intro',
      number: '1.2',
      title: 'Part two',
    },
    Method: {
      id: 'm',
      section: 'm',
      label: '2 Method',
      sectionLabel: '2 Method',
      sectionNumber: '2',
      sectionTitle: 'Method',
      number: '2',
      title: 'Method',
    },
  };
  const reader = new ReaderView(
    { ...DEFAULTS, ttsEnabled: false, readerFold: true },
    vi.fn(),
    vi.fn(),
    undefined,
    vi.fn(),
    text => rows[text.trim()],
  );
  const root = reader.host.shadowRoot!;
  reader.goToText('Intro');
  const blocks = [...root.querySelectorAll<HTMLElement>('.block')];
  const shown = () => blocks.filter(block => !block.classList.contains('folded')).map(block => block.textContent);
  // Intro has no text of its own, so its first part opens with it; Method and the lead text don't show.
  expect(shown()).toEqual(['Intro', 'Part one', one, 'Aside', 'Aside text.']);
  expect([...root.querySelectorAll('.fold')].map(fold => fold.textContent)).toEqual(['Folded part: 1.2 Part two']);
  // Part two is still to read, so the section isn't done yet; opening it brings the end.
  expect(root.querySelector('.section-end')).toBeNull();
  root.querySelector<HTMLButtonElement>('.fold')!.click();
  expect(shown()).toEqual(['Intro', 'Part two', 'Two text.']);
  // Headings carry their Contents number, as the folded parts do, so the open part is placed in
  // its section; the text (read aloud) stays as written. A heading the row only takes in (as a
  // page title or a lesser heading is) isn't the row's, so it has no number.
  const numbered = () =>
    blocks
      .filter(block => block.classList.contains('heading'))
      .map(block => [block.textContent, block.querySelector<HTMLElement>('.block-text')!.dataset.number]);
  expect(numbered()).toEqual([
    ['Intro', '1'],
    ['Part one', '1.1'],
    ['Aside', undefined],
    ['Part two', '1.2'],
    ['Method', '2'],
  ]);
  // The number stands apart from the name, as in the panel.
  expect(root.querySelector('.section-end .up-next .number')!.textContent).toBe('2 ');
  expect(root.querySelector('.section-end .up-next')!.textContent).toBe('2 Method');
  root.querySelector<HTMLButtonElement>('.section-end button')!.click();
  expect(root.querySelector('.block.active')!.textContent).toBe('Method');
  expect(shown()).toEqual(['Method', 'Method text.']);
  expect(root.querySelectorAll('.fold, .section-end')).toHaveLength(0);
  reader.destroy();
});
// @feature READER-10 PAGE-05
it('Pleat layout: Auto-next and scrolling stay in the open part and stop at a fold', () => {
  vi.useFakeTimers();
  stubReaderEnvironment();
  const ends: (() => void)[] = [];
  vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation((_text, _voice, _language, _start, callbacks) => {
    ends.push(() => callbacks?.onEnd?.());
  });
  openShadowRoots();
  document.body.innerHTML =
    '<main><h2>First section</h2><p>First paragraph.</p><p>Second paragraph.</p><h2>Next section</h2><p>Folded paragraph.</p></main>';
  // Opened from the side panel, as on web pages: the panel follows the block being read.
  const reader = new ReaderView(
    { ...DEFAULTS, enabled: true, readerFold: true, autoAdvance: true, delayMs: 0 },
    vi.fn(),
    vi.fn(),
    undefined,
    vi.fn(),
  );
  const root = reader.host.shadowRoot!;
  vi.advanceTimersByTime(10);
  for (const text of ['First paragraph.', 'Second paragraph.']) {
    ends.at(-1)!();
    vi.advanceTimersByTime(300);
    expect(root.querySelector('.block.active')!.textContent).toBe(text);
  }
  const reads = ends.length;
  ends.at(-1)!();
  vi.advanceTimersByTime(1000);
  expect(ends).toHaveLength(reads);
  expect(root.querySelector('.block.active')!.textContent).toBe('Second paragraph.');
  expect(root.querySelector('.status')!.textContent).toContain('End of this part');
  // Left of the text: where you are in the open part, position only.
  const marker = root.querySelector<HTMLElement>('.part-rail')!;
  expect(marker.hidden).toBe(false);
  expect(marker.querySelectorAll('.part-tick')).toHaveLength(3);
  expect(marker.querySelector('.part-count')!.textContent).toBe('¶ 3 of 3');
  expect(marker.querySelectorAll('[aria-current]')).toHaveLength(1);
  // Scrolling stops at the fold too.
  root
    .querySelector('.stage')!
    .dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
  expect(root.querySelector('.block.active')!.textContent).toBe('Second paragraph.');
  expect(root.querySelector('.status')!.textContent).toContain('End of this part');
  // Next opens the folded section and reads on from there.
  root.querySelector<HTMLButtonElement>('.next')!.click();
  expect(root.querySelector('.block.active')!.textContent).toBe('Next section');
  expect(marker.querySelector('.part-count')!.textContent).toBe('¶ 1 of 2');
  marker.querySelectorAll<HTMLButtonElement>('.part-tick')[1].click();
  expect(root.querySelector('.block.active')!.textContent).toBe('Folded paragraph.');
  reader.destroy();
});
// @feature READER-07
it('the position rail marks each block, peeks at a section with the arrow keys, and jumps with Enter', () => {
  vi.useFakeTimers();
  stubReaderEnvironment();
  vi.spyOn(SpeechEngine.prototype, 'read').mockImplementation(() => {});
  openShadowRoots();
  document.body.innerHTML =
    '<main><h2>Memory</h2><p>Sleep helps memory. It replays the day.</p><p>Short naps help too.</p><h2>Attention</h2><p>Attention drifts after a short night.</p></main>';
  // No side panel (the PDF reader on its own): the rail is the map.
  const reader = new ReaderView({ ...DEFAULTS, enabled: true, ttsEnabled: false, readerFold: false }, vi.fn(), vi.fn());
  const root = reader.host.shadowRoot!;
  const rail = root.querySelector<HTMLElement>('.rail')!;
  const ticks = [...rail.querySelectorAll<HTMLButtonElement>('.tick')];
  expect(rail.hidden).toBe(false);
  expect(rail.classList.contains('compact')).toBe(false);
  expect(ticks.map(tick => tick.getAttribute('aria-label'))).toEqual([
    'Section: Memory',
    'Memory, paragraph 1 of 2',
    'Memory, paragraph 2 of 2',
    'Section: Attention',
    'Attention, paragraph 1 of 1',
  ]);
  expect(ticks[0].getAttribute('aria-current')).toBe('location');
  expect(root.querySelector('.rail-label')!.textContent).toBe('Memory');

  // Focusing a section's mark peeks at it: its name, its size, and the first line of each paragraph.
  const peek = root.querySelector<HTMLElement>('.peek')!;
  ticks[0].focus();
  expect(peek.hidden).toBe(false);
  expect(peek.querySelector('.peek-title')!.textContent).toBe('Memory');
  expect(peek.querySelector('.peek-meta')!.textContent).toBe('2 ¶');
  expect([...peek.querySelectorAll('li')].map(item => item.textContent)).toEqual([
    'Sleep helps memory.',
    'Short naps help too.',
  ]);
  // The arrow keys move along the rail, peeking without moving the reader.
  ticks[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  expect(root.activeElement).toBe(ticks[1]);
  expect(peek.querySelector('.peek-meta')!.textContent).toBe('¶ 1 of 2');
  ticks[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
  expect(root.activeElement).toBe(ticks[4]);
  expect(peek.querySelector('.peek-title')!.textContent).toBe('Attention');
  expect(root.querySelector('.block.active')!.textContent).toBe('Memory');
  // Escape closes the card first; Reader view stays open.
  root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect(peek.hidden).toBe(true);
  expect(reader.host.isConnected).toBe(true);
  // Enter (a click on the mark) jumps there.
  ticks[4].click();
  expect(root.querySelector('.block.active')!.textContent).toBe('Attention drifts after a short night.');
  expect(ticks[4].getAttribute('aria-current')).toBe('location');
  expect(root.querySelector('.rail-label')!.textContent).toBe('Attention');
  reader.destroy();
});
