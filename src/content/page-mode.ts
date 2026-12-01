// Read on page: the original page mode, unchanged in behaviour. Hovering outlines a block,
// clicking reads it aloud (or focuses it silently with read aloud off) inside a spotlight that dims
// the rest of the page, Auto-next carries on block by block, Alt+Down and Alt+Up step the outline
// from block to block, and a toolbar holds Read selection,
// pause, read aloud, Auto-next, Reader view, More settings and Close. The side panel turns it on.
// With AI on, the outlined block also offers Points: the paragraph as bullets, in a card beside it.
import { DEFAULTS, type Settings } from '../shared/settings';
import { aiTag, type AskPoints, renderPoints } from './points-ui';
import { ReadingCache } from './reading-cache';
import { selectedText } from './selection';
import { type SpeechCallbacks, SpeechEngine } from './speech';
import { Spotlight } from './spotlight';
import {
  collectText,
  nextReadingBlock,
  previousReadingBlock,
  type ReadingText,
  sentenceRange,
  targetPath,
  visibleReadingBlock,
  wordAt,
} from './targets';
import { touchGestures } from './touch';

export interface PageModeHooks {
  /** The toolbar's Reader view button. */
  reader: () => void;
  /** Close, or a second Escape: Read on page turns off. */
  exit: () => void;
  /** The block being read or focused, for the panel's "you are here". */
  block?: (element: HTMLElement) => void;
}

const speech = new SpeechEngine(),
  cache = new ReadingCache();
const observer = new MutationObserver(pageChanged);

let settings: Settings = { ...DEFAULTS };
let enabled = false;
let hooks: PageModeHooks | undefined;
let spotlight: Spotlight | undefined;
let active: HTMLElement | undefined;
let countdown: ReturnType<typeof setInterval> | undefined;
let startTimer: ReturnType<typeof setTimeout> | undefined;
let locked = false;
let autoScrollUntil = 0;
let pointerX = -1,
  pointerY = -1;
let passiveReading = false;
let interactionPaused = false;
let resumeTarget: HTMLElement | undefined;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;
let completedTarget: HTMLElement | undefined;
let activeText = '';
let clickPaused = false;
let voiceRequested = false;
let countdownEnds = 0;
let remainingDelay = 0;
let selectionReading = false;
let selectionHintSeen = false;
let savedSelection: ReturnType<typeof selectedText>;
/** Aborted when Read on page turns off, which removes its listeners. */
let listening: AbortController | undefined;
let pointerType = 'mouse';
let askPoints: AskPoints | undefined;
let cancelPoints: (() => void) | undefined;

/** Turns Read on page on or off for this page. */
export function setPageMode(on: boolean, next: Settings, nextHooks?: PageModeHooks) {
  if (nextHooks) hooks = nextHooks;
  enabled = on;
  applySettings(next);
}

/**
 * The keyboard shortcuts (Alt+Shift+R and Alt+Shift+O by default, changeable in Chrome): read the
 * outlined block, or the block holding keyboard focus, and pause or resume it; or open its points
 * with focus in the card.
 */
export function pageCommand(name: 'read' | 'points') {
  if (!enabled || !spotlight) return;
  const target = active ?? targetPath(document.activeElement)[0];
  if (!target) return;
  if (name === 'points') {
    if (target !== active) choose(target);
    togglePoints(true);
    return;
  }
  readOrPause(target);
}

/** Points are offered while AI is on in Reading settings; without `ask`, they are hidden. */
export function setPagePoints(ask?: AskPoints) {
  askPoints = ask;
  if (!ask) closePoints();
  spotlight?.setPointsAvailable(Boolean(ask));
}

/** Saved settings changed (in the panel or the toolbar). */
export function updatePageMode(next: Settings) {
  applySettings(next);
}

/** The event happened on Pleat Reader's own UI (the toolbar, the Points card), not the page. */
const insideUi = (event: Event) => event.target instanceof Element && Boolean(event.target.closest('[data-pleat-ui]'));

function pointerDown(event: PointerEvent) {
  pointerType = event.pointerType;
}

function selectionChanged() {
  const selection = selectedText();
  if (selectionReading && !selection) return;
  if (!selection && document.activeElement?.closest('[data-pleat-ui]')) return;
  savedSelection = selection;
  if (selection) clearHover();
  spotlight?.selectionControls(Boolean(selection));
  if (!selection) spotlight?.setPaused(interactionPaused);
  if (selection && !selectionHintSeen) {
    selectionHintSeen = true;
    spotlight?.selectionHint();
    void chrome.storage.local.set({ selectionHintSeen: true }).catch(() => {});
  }
}

function readSelection() {
  const selection = selectedText() ?? savedSelection;
  if (!selection || !selection.element.isConnected) return;
  const reading = collectText(selection.element, selection.range);
  if (!reading.text) return;
  if (!settings.ttsEnabled) return;
  clearHover();
  selectionReading = true;
  interactionPaused = false;
  savedSelection = undefined;
  window.getSelection()?.removeAllRanges();
  spotlight?.selectionControls(false);
  spotlight?.setPaused(interactionPaused);
  spotlight?.show(selection.element);
  spotlight?.status('Starting voice…');
  const done = () => {
    clearHover();
    spotlight?.selectionControls(Boolean(selectedText()));
  };
  say(reading, {
    onStart: () => spotlight?.status('Reading'),
    onWord: index => {
      spotlight?.highlight(wordAt(reading, index));
      spotlight?.status('Reading');
    },
    onSentence: (start, end) => spotlight?.highlight(sentenceRange(reading, start, end)),
    onEnd: done,
    onError: done,
  });
}

/** Reads the text aloud from its start, with the voice, speed and highlight in settings. */
function say(reading: ReadingText, callbacks: SpeechCallbacks) {
  speech.read(reading.text, settings.voiceURI, reading.language, 0, callbacks, settings.speechRate, settings.highlight);
}

function setPaused(paused: boolean) {
  interactionPaused = paused;
  spotlight?.setPaused(paused);
}

function togglePause() {
  if (selectionReading) {
    clearHover();
    return;
  }
  if (!interactionPaused) {
    resumeTarget = active;
    clearHover();
    setPaused(true);
  } else {
    setPaused(false);
    pointerX = pointerY = -1;
    if (resumeTarget?.isConnected) {
      choose(resumeTarget);
      startReading(0);
    }
    resumeTarget = undefined;
  }
}

/** The Points tab: opens the outlined block's points, or closes them. From the keyboard, focus moves into the card. */
function togglePoints(focus = false) {
  if (spotlight?.pointsOpen) {
    closePoints();
    return;
  }
  const element = active;
  if (!element || !askPoints || !spotlight) return;
  const { text, language } = collectText(element);
  const body = spotlight.openPoints(focus);
  cancelPoints = askPoints(text, language, reply => {
    if (active !== element || !spotlight?.pointsOpen) return;
    renderPoints(body, reply);
    if (reply.state === 'done') spotlight.markPoints(aiTag(reply.where));
  });
}

function closePoints() {
  cancelPoints?.();
  cancelPoints = undefined;
  spotlight?.closePoints();
}

// While a block's points are open, the block stays lit: hover and scrolling don't move it.
const pinned = () => Boolean(spotlight?.pointsOpen);

function clearHover(keepOverlay = false) {
  closePoints();
  selectionReading = false;
  clickPaused = false;
  voiceRequested = false;
  clearTimeout(leaveTimer);
  leaveTimer = undefined;
  clearInterval(countdown);
  clearTimeout(startTimer);
  active = undefined;
  locked = false;
  passiveReading = false;
  speech.cancel();
  if (!keepOverlay) spotlight?.show();
  spotlight?.selectionControls(Boolean(selectedText()));
}

function choose(element?: HTMLElement) {
  if (active === element) return;
  clearHover(Boolean(element));
  if (!element) return;
  if (element !== completedTarget) completedTarget = undefined;
  activeText = element.textContent ?? '';
  active = element;
  spotlight?.show(element);
  spotlight?.status('Ready');
  hooks?.block?.(element);
}

function startReading(delay = settings.delayMs, passive = false) {
  const element = active;
  if (!element) return;
  clickPaused = false;
  voiceRequested = false;
  countdownEnds = performance.now() + delay;
  clearTimeout(startTimer);
  clearInterval(countdown);
  speech.cancel();
  locked = true;
  passiveReading = passive;
  if (!settings.ttsEnabled) {
    spotlight?.highlight();
    spotlight?.status('');
    return;
  }
  if (element instanceof HTMLImageElement && !collectText(element).text) {
    spotlight?.status('Image · No description available');
    locked = false;
    return;
  }
  const started = performance.now();
  const preview = () => {
    const elapsed = performance.now() - started;
    spotlight?.status(`Reading in ${Math.max(0, (delay - elapsed) / 1000).toFixed(1)}s`);
  };
  preview();
  countdown = setInterval(preview, 50);
  const begin = () => {
    clearInterval(countdown);
    if (active !== element || !element.isConnected) {
      clearHover();
      return;
    }
    const reading = cache.get(element);
    if (!reading.text) {
      clearHover();
      return;
    }
    // Prepare the next text and word map now. Native speech exposes no audio cache.
    const next = nextReadingBlock(element);
    if (next && settings.autoAdvance) {
      const prepared = cache.get(next);
      speech.prepare(prepared.text, prepared.language);
    }
    spotlight?.status('Starting voice…');
    voiceRequested = true;
    say(reading, {
      onStart: () => spotlight?.status('Reading'),
      onWord: (index, estimated) => {
        spotlight?.highlight(wordAt(reading, index));
        spotlight?.status(`Reading${estimated ? ' · estimated word timing' : ''}`);
      },
      onSentence: (start, end) => {
        spotlight?.highlight(sentenceRange(reading, start, end));
        spotlight?.status('Reading');
      },
      onEnd: () => {
        const following = settings.autoAdvance ? nextReadingBlock(element) : undefined;
        completedTarget = element;
        if (!following || !spotlight || document.hidden) {
          clearHover();
          return;
        }
        choose(following);
        // Ignore only our own immediate scroll; deliberate wheel/touch cancels.
        autoScrollUntil = performance.now() + 300;
        following.scrollIntoView({ block: 'center', behavior: 'instant' });
        startReading(250);
      },
      onError: error => {
        locked = false;
        spotlight?.highlight();
        spotlight?.status(
          error === 'not-allowed' ? 'Click the paragraph to allow speech' : 'Voice unavailable · choose another voice',
        );
      },
    });
  };
  if (delay > 0) startTimer = setTimeout(begin, delay);
  else begin();
}

// Once the voice has started, hover no longer steers: only pause, stop or a click does.
function speaking() {
  return locked && voiceRequested;
}

function point(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return;
  if (
    event.buttons ||
    selectedText() ||
    selectionReading ||
    (settings.ttsEnabled && settings.autoAdvance) ||
    interactionPaused ||
    clickPaused ||
    speaking() ||
    pinned()
  )
    return;
  // Layout/auto-scroll can dispatch mouse events without actual pointer movement.
  if (event.clientX === pointerX && event.clientY === pointerY) return;
  pointerX = event.clientX;
  pointerY = event.clientY;
  if (insideUi(event)) {
    clearTimeout(leaveTimer);
    leaveTimer = undefined;
    return;
  }
  const target = targetPath(event.target)[0];
  passiveTarget(target);
}

function passiveTarget(target?: HTMLElement) {
  if (!target) {
    if (!leaveTimer)
      leaveTimer = setTimeout(() => {
        leaveTimer = undefined;
        if (!speaking()) clearHover();
      }, 350);
    return;
  }
  clearTimeout(leaveTimer);
  leaveTimer = undefined;
  if (target === active || target === completedTarget) return;
  // Hover only outlines; reading starts on click.
  choose(target);
  if (settings.ttsEnabled) spotlight?.status('Click to read');
  else startReading(0, true);
}

function leave(event: PointerEvent) {
  if (
    event.pointerType === 'mouse' &&
    !pinned() &&
    (!settings.ttsEnabled || !settings.autoAdvance) &&
    !event.relatedTarget &&
    !speaking()
  ) {
    pointerX = pointerY = -1;
    passiveTarget();
  }
}

function focused(event: FocusEvent) {
  if (pointerType === 'touch' || pointerType === 'pen') return;
  // Keyboard focus outlines its block even with auto-next on, unless a voice is reading.
  if (
    selectedText() ||
    selectionReading ||
    speaking() ||
    interactionPaused ||
    clickPaused ||
    pinned() ||
    insideUi(event)
  )
    return;
  const target = targetPath(event.target)[0];
  // Allow the browser to bring keyboard focus into view without canceling its countdown.
  if (target) autoScrollUntil = performance.now() + 200;
  passiveTarget(target);
}

// Scrolling, by focus, wheel or touch, only drops a hover outline.
// A started reading keeps going so long paragraphs can be followed down the page.
function scroll() {
  if (!settings.autoAdvance && !locked && !pinned() && performance.now() >= autoScrollUntil) clearHover();
}

function interruptScroll(event?: Event) {
  // Scrolling the points card is not scrolling the page.
  if (event && insideUi(event)) return;
  autoScrollUntil = 0;
  if (!locked && !pinned()) clearHover();
}

function click(event: MouseEvent) {
  if (insideUi(event)) return;
  if (selectedText()) return;
  if (spotlight?.hasTarget() && !spotlight.containsPoint(event.clientX, event.clientY)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    completedTarget = active;
    clearHover();
    setPaused(false);
    resumeTarget = undefined;
    return;
  }
  const target = targetPath(event.target)[0];
  if (!target) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  readOrPause(target);
}

/** Reads a block from its start; the block already being read pauses instead, or resumes. */
function readOrPause(target: HTMLElement) {
  if (target === active && locked && settings.ttsEnabled) {
    pauseOrResume();
    return;
  }
  setPaused(false);
  resumeTarget = undefined;
  choose(target);
  startReading(0);
}

/** Clicking the block being read (or its shortcut) pauses it, and again resumes it. */
function pauseOrResume() {
  clearTimeout(leaveTimer);
  leaveTimer = undefined;
  if (!clickPaused) {
    clickPaused = true;
    remainingDelay = Math.max(0, countdownEnds - performance.now());
    clearTimeout(startTimer);
    clearInterval(countdown);
    speech.pause();
    spotlight?.status('Paused · Click to resume');
  } else {
    clickPaused = false;
    if (voiceRequested) {
      speech.resume();
      spotlight?.status('Reading');
    } else startReading(remainingDelay, passiveReading);
  }
}

function exit() {
  hooks?.exit();
}

function openReader() {
  hooks?.reader();
}

/**
 * Alt+Down and Alt+Up move the outline to the next or previous block, bringing it on screen.
 * Reading aloud carries on from the new block; otherwise it is outlined, ready to read.
 */
function step(down: boolean) {
  const from = active ?? targetPath(document.activeElement)[0];
  const target = from ? (down ? nextReadingBlock(from) : previousReadingBlock(from)) : visibleReadingBlock(!down);
  if (!target) {
    if (active) spotlight?.status(down ? 'Last block on the page' : 'First block on the page');
    return;
  }
  const reading = locked && settings.ttsEnabled && !passiveReading && !clickPaused && !selectionReading;
  setPaused(false);
  resumeTarget = undefined;
  choose(target);
  const rect = target.getBoundingClientRect();
  // Our own scroll must not drop the new outline.
  if (rect.top < 0 || rect.bottom > innerHeight - 84) {
    autoScrollUntil = performance.now() + 300;
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
  }
  if (reading) startReading(0);
  else if (!settings.ttsEnabled) startReading(0, true);
}

function key(event: KeyboardEvent) {
  pointerType = 'mouse';
  if (
    (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  ) {
    // Form fields and editors keep Alt+arrows; so do our own controls.
    const target = event.composedPath()[0];
    if (
      target instanceof Element &&
      target.closest(
        'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="listbox"],[role="combobox"],[data-pleat-ui]',
      )
    )
      return;
    if (insideUi(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    step(event.key === 'ArrowDown');
    return;
  }
  if (event.key !== 'Escape') return;
  if (pinned()) {
    closePoints();
    return;
  }
  if (locked) {
    clearHover();
    return;
  }
  exit();
}

function clearOnWindowExit() {
  // Open points stay while you are elsewhere (the side panel, another window or tab); reading pauses instead.
  if (pinned()) {
    if (locked && settings.ttsEnabled && voiceRequested && !clickPaused) pauseOrResume();
    return;
  }
  clearHover();
}

function visibility() {
  if (document.hidden) clearOnWindowExit();
}

/** The page changed under the reader: prepared text is dropped, and reading stops if its block went or changed. */
function pageChanged(records: MutationRecord[]) {
  cache.invalidate(records);
  // Hover classes and style changes must not restart unchanged text.
  if (
    active &&
    (!active.isConnected || active.textContent !== activeText || active.closest('[hidden],[aria-hidden="true"]'))
  )
    clearHover();
}

function applySettings(next: Settings) {
  const ttsChanged = settings.ttsEnabled !== next.ttsEnabled;
  const autoChanged = settings.autoAdvance !== next.autoAdvance;
  const speechChanged =
    settings.speechRate !== next.speechRate ||
    settings.voiceURI !== next.voiceURI ||
    settings.delayMs !== next.delayMs ||
    settings.highlight !== next.highlight;
  settings = next;
  if (autoChanged) {
    pointerX = pointerY = -1;
    if (next.autoAdvance && (passiveReading || !locked)) clearHover();
  }
  if (enabled && !spotlight) turnOn();
  else if (!enabled && spotlight) turnOff(spotlight);
  spotlight?.update(settings);
  spotlight?.selectionControls(Boolean(selectedText() ?? savedSelection));
  if (ttsChanged && !settings.ttsEnabled && selectionReading) clearHover();
  spotlight?.setPaused(interactionPaused);
  if ((speechChanged || ttsChanged) && locked && active) startReading(settings.delayMs, passiveReading);
}

/** A switch on the toolbar: applied here at once, and saved for the panel and other pages. */
function toggleSetting(name: 'ttsEnabled' | 'autoAdvance') {
  const value = !settings[name];
  applySettings({ ...settings, [name]: value });
  void chrome.storage.local.set({ [name]: value }).catch(() => {});
}

function turnOn() {
  locked = false;
  interactionPaused = false;
  resumeTarget = undefined;
  pointerX = pointerY = -1;
  spotlight = new Spotlight(settings, {
    read: readSelection,
    stop: togglePause,
    reader: openReader,
    exit,
    tts: () => toggleSetting('ttsEnabled'),
    autoNext: () => toggleSetting('autoAdvance'),
    points: togglePoints,
  });
  spotlight.setPointsAvailable(Boolean(askPoints));
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['hidden', 'aria-hidden', 'lang', 'class', 'style'],
  });
  listen();
  selectionChanged();
}

function turnOff(shown: Spotlight) {
  observer.disconnect();
  clearHover();
  cache.clear();
  shown.destroy();
  spotlight = undefined;
  listening?.abort();
  listening = undefined;
}

/**
 * Every listener Read on page needs while it is on. They share one signal, so turning off removes
 * them all. The touch gestures come before `click`: they swallow the click that follows a tap.
 */
function listen() {
  listening = new AbortController();
  const { signal } = listening;
  const capture = { capture: true, signal };
  document.addEventListener('pointermove', point, capture);
  document.addEventListener('pointerout', leave, capture);
  document.addEventListener('pointerdown', pointerDown, capture);
  signal.addEventListener('abort', touchGestures(document, { ignore: insideUi, move: interruptScroll, tap }));
  document.addEventListener('click', click, capture);
  document.addEventListener('keydown', key, capture);
  document.addEventListener('focusin', focused, capture);
  for (const type of ['selectionchange', 'mouseup', 'keyup'] as const)
    document.addEventListener(type, selectionChanged, { signal });
  document.addEventListener('visibilitychange', visibility, { signal });
  document.addEventListener('scroll', scroll, capture);
  document.addEventListener('wheel', interruptScroll, { ...capture, passive: true });
  window.addEventListener('blur', clearOnWindowExit, { signal });
  window.addEventListener('pagehide', clearOnWindowExit, { signal });
}

/** A tap on a block, or anywhere while one is lit, acts as a click. Other taps are left to the page. */
function tap(event: PointerEvent) {
  if (
    selectedText() ||
    !(event.target instanceof Element) ||
    (!spotlight?.hasTarget() && !targetPath(event.target).length)
  )
    return false;
  event.target.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: event.clientX,
      clientY: event.clientY,
    }),
  );
  return true;
}

void chrome.storage.local
  .get({ selectionHintSeen: false })
  .then(data => {
    selectionHintSeen = data.selectionHintSeen === true;
  })
  .catch(() => {});
