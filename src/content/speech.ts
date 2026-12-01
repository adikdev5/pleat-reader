// Read aloud: speaks a block a sentence at a time with the Web Speech API, and says which word
// or sentence is being said.
import type { Settings } from '../shared/settings';
import { highlightFor, selectVoice, WORD_TIMING_KEY, type WordTiming } from '../shared/voices';

export interface SpeechCallbacks {
  onStart?: () => void;
  onWord?: (charIndex: number, estimated: boolean) => void;
  /** Marking by sentence: the sentence (or slice of a long one) the voice starts, from start to end in the text. */
  onSentence?: (start: number, end: number) => void;
  onEnd?: () => void;
  onError?: (error: string) => void;
}

/** A word: where it starts in the whole text, and its estimated length in ms at 1× (pause after it included). */
interface TimedWord {
  index: number;
  ms: number;
}

/** One utterance: a sentence (or a slice of a long one), where it starts in the whole text, and its words. */
interface Chunk {
  start: number;
  text: string;
  words: TimedWord[];
}

/** Longer sentences are split, at a comma when there is one: Chrome's network voices stop after about 15 s. */
const MAX_CHUNK = 220;

/** Extension storage, when there is one (tests may run without it). */
const store = () => (globalThis as { chrome?: typeof chrome }).chrome?.storage;

// Voices without word events (Chrome's Google voices) get estimated timing. Speaking a sentence at
// a time puts the estimate back on the voice at each sentence start, so drift can't build up across
// a block, and each sentence's real length teaches the estimate the voice's pace.
export class SpeechEngine {
  private prepared = new Map<string, Chunk[]>();
  /** How long each voice really takes, against the estimate (1 = as estimated). */
  private pace = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wordTimer: ReturnType<typeof setTimeout> | undefined;
  private utterance: SpeechSynthesisUtterance | undefined;
  private paused = false;
  private resumeWork?: () => void;
  /** Time spent speaking the current utterance, not counting pauses. */
  private spokenMs = 0;
  private speakingSince: number | undefined;

  /** Which voices send word events, as reading has shown; shared through storage with other pages and the panel. */
  private wordTiming: WordTiming = {};

  constructor(private synth: SpeechSynthesis = window.speechSynthesis) {
    const storage = store();
    if (!storage?.local) return;
    void storage.local
      .get({ [WORD_TIMING_KEY]: {} })
      .then(data => {
        this.wordTiming = { ...(data[WORD_TIMING_KEY] as WordTiming), ...this.wordTiming };
      })
      .catch(() => {});
    storage.onChanged?.addListener((changes, area) => {
      const change = changes[WORD_TIMING_KEY];
      if (area === 'local' && change) this.wordTiming = (change.newValue as WordTiming | undefined) ?? {};
    });
  }

  pause() {
    this.paused = true;
    clearTimeout(this.wordTimer);
    this.synth.pause();
    if (this.speakingSince !== undefined) {
      this.spokenMs += performance.now() - this.speakingSince;
      this.speakingSince = undefined;
    }
  }

  resume() {
    this.paused = false;
    this.synth.resume();
    if (this.utterance) this.speakingSince = performance.now();
    const work = this.resumeWork;
    this.resumeWork = undefined;
    work?.();
  }

  prepare(text: string, language: string) {
    let locale = language;
    try {
      Intl.getCanonicalLocales(locale);
    } catch {
      locale = navigator.language;
    }
    const key = `${locale}\u0000${text}`;
    let chunks = this.prepared.get(key);
    if (!chunks) {
      chunks = chunksOf(text, locale);
      this.prepared.set(key, chunks);
      if (this.prepared.size > 32) this.prepared.delete(this.prepared.keys().next().value!);
    }
    return chunks;
  }

  cancel() {
    const wasPaused = this.paused;
    this.paused = false;
    this.resumeWork = undefined;
    clearTimeout(this.timer);
    clearTimeout(this.wordTimer);
    this.utterance = undefined;
    this.speakingSince = undefined;
    this.synth.cancel();
    if (wasPaused) this.synth.resume();
  }

  read(
    text: string,
    voiceURI: string,
    language: string,
    delayMs = 1200,
    callbacks: SpeechCallbacks = {},
    speechRate = 1,
    highlight: Settings['highlight'] = 'auto',
  ) {
    this.cancel();
    if (!text.trim()) return;
    const chunks = this.prepare(text, language);
    const rate = Number.isFinite(speechRate) ? Math.max(0.5, Math.min(2, speechRate)) : 1;
    let hasBoundaries = false,
      started = false,
      paceKey = '';
    const speak = (at: number) => {
      if (this.paused) {
        this.resumeWork = () => speak(at);
        return;
      }
      const chunk = chunks[at];
      if (!chunk) {
        this.utterance = undefined;
        callbacks.onEnd?.();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunk.text);
      const voice = selectVoice(this.synth.getVoices(), voiceURI, language);
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || language;
      utterance.rate = rate;
      paceKey = voice?.voiceURI || utterance.lang;
      // Each utterance is a sentence, so its start is exact even for a voice that sends no word events.
      const bySentence =
        Boolean(callbacks.onSentence) && highlightFor(highlight, voice, this.wordTiming) === 'sentence';
      let sentWords = false;
      this.utterance = utterance;
      const current = () => this.utterance === utterance;
      const { words } = chunk;
      // Fall back to explicitly labeled estimates when voices omit word events.
      const estimate = (index: number) => {
        if (!current() || hasBoundaries || bySentence || !words[index]) return;
        if (this.paused) {
          this.resumeWork = () => estimate(index);
          return;
        }
        callbacks.onWord?.(words[index].index, true);
        this.resumeWork = () => estimate(index + 1);
        this.wordTimer = setTimeout(
          () => estimate(index + 1),
          (words[index].ms * (this.pace.get(paceKey) ?? 1)) / rate,
        );
      };
      utterance.onstart = () => {
        if (!current()) return;
        this.spokenMs = 0;
        this.speakingSince = performance.now();
        if (!started) {
          started = true;
          callbacks.onStart?.();
        }
        if (bySentence) callbacks.onSentence?.(chunk.start, chunk.start + chunk.text.length);
        estimate(0);
      };
      utterance.onboundary = event => {
        if (!current() || event.name !== 'word') return;
        sentWords = true;
        if (this.paused || bySentence) return;
        hasBoundaries = true;
        clearTimeout(this.wordTimer);
        callbacks.onWord?.(chunk.start + event.charIndex, false);
      };
      utterance.onend = () => {
        if (!current()) return;
        clearTimeout(this.wordTimer);
        if (this.speakingSince !== undefined) this.spokenMs += performance.now() - this.speakingSince;
        this.speakingSince = undefined;
        // Learn the voice's pace from sentences long enough to say something about it.
        const expected = words.reduce((total, word) => total + word.ms, 0) / rate;
        if (!hasBoundaries && words.length >= 4 && this.spokenMs > 0) {
          const ratio = Math.max(0.5, Math.min(2.5, this.spokenMs / expected));
          const known = this.pace.get(paceKey);
          this.pace.set(paceKey, known === undefined ? ratio : known * 0.5 + ratio * 0.5);
        }
        // A sentence of several words shows whether the voice sends word events; Automatic follows that.
        if (voice && words.length >= 3) this.learn(voice.voiceURI, sentWords);
        speak(at + 1);
      };
      utterance.onerror = event => {
        if (!current()) return;
        clearTimeout(this.wordTimer);
        this.utterance = undefined;
        this.speakingSince = undefined;
        callbacks.onError?.(event.error);
      };
      this.synth.speak(utterance);
    };
    const start = () => speak(0);
    if (delayMs > 0) this.timer = setTimeout(start, delayMs);
    else start();
  }

  /** Saves whether a voice sent word events while saying a sentence, when that is news. */
  private learn(voiceURI: string, sendsWords: boolean) {
    if (!voiceURI || this.wordTiming[voiceURI] === sendsWords) return;
    this.wordTiming = { ...this.wordTiming, [voiceURI]: sendsWords };
    void store()
      ?.local?.set({ [WORD_TIMING_KEY]: this.wordTiming })
      .catch(() => {});
  }
}

/** Splits text into the utterances it is spoken as, with each word's estimated timing. */
function chunksOf(text: string, locale: string): Chunk[] {
  const words = [...new Intl.Segmenter(locale, { granularity: 'word' }).segment(text)].filter(w => w.isWordLike);
  const timed = words.map((word, i): TimedWord => {
    // A comma or a sentence's end between this word and the next is a pause in speech.
    const gap = text.slice(word.index + word.segment.length, words[i + 1]?.index ?? text.length);
    const pause = /[.!?…。！？]/u.test(gap) ? 350 : /[,;:—–、，；：]/u.test(gap) ? 200 : 0;
    return { index: word.index, ms: 160 + Math.min(400, word.segment.length * 28) + pause };
  });
  const chunks: Chunk[] = [];
  const add = (start: number, end: number) => {
    const raw = text.slice(start, end),
      lead = raw.length - raw.trimStart().length,
      body = raw.trim();
    if (!body) return;
    const from = start + lead;
    chunks.push({ start: from, text: body, words: timed.filter(w => w.index >= from && w.index < from + body.length) });
  };
  for (const sentence of new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(text)) {
    let start = sentence.index;
    const end = start + sentence.segment.length;
    while (end - start > MAX_CHUNK) {
      const slice = text.slice(start, start + MAX_CHUNK);
      const comma = Math.max(...[...slice.matchAll(/[,;:—–、，；：]\s/gu)].map(m => m.index! + 1));
      const space = slice.lastIndexOf(' ');
      // Prefer a comma past the slice's first third; otherwise the last space; otherwise a hard cut.
      const cut = comma > MAX_CHUNK / 3 ? comma : space > 0 ? space : MAX_CHUNK;
      add(start, start + cut);
      start += cut;
    }
    add(start, end);
  }
  return chunks;
}
