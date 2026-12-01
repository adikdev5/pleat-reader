// Reader view's read-aloud: after a short countdown, the selected block is spoken, with the word or
// sentence being said marked, and Auto-next goes on to the next block. The play bar and status say
// what is happening.
import type { Settings } from '../shared/settings';
import type { ReaderBlock } from './reader-types';
import { type SpeechCallbacks, SpeechEngine } from './speech';

/** What reading aloud needs from Reader view. */
export interface VoiceView {
  readonly blocks: readonly ReaderBlock[];
  /** Each block's element, in the same order. */
  readonly elements: readonly HTMLElement[];
  readonly play: HTMLButtonElement;
  readonly status: HTMLElement;
  settings(): Settings;
  /** The selected block. */
  current(): number;
  /** Auto-next goes on to the next block (with Pleat on, never past a fold). */
  continues(): boolean;
  /** Selects a block and reads it after `delay` ms. */
  select(index: number, delay: number): void;
}

export class ReaderVoice {
  /** Reading stopped, by the reader or at the end; selecting a block then doesn't start it. */
  paused: boolean;

  private speech = new SpeechEngine();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private countdown: ReturnType<typeof setInterval> | undefined;
  /** The word being read, or the words of the sentence being read. */
  private highlighted: HTMLElement[] = [];
  /** Paused in the middle of a block, so it can resume there. */
  private held = false;
  private voiceRequested = false;

  constructor(
    private view: VoiceView,
    paused: boolean,
  ) {
    this.paused = paused;
  }

  stop() {
    this.held = false;
    this.voiceRequested = false;
    clearTimeout(this.timer);
    clearInterval(this.countdown);
    this.speech.cancel();
    this.unmark();
    this.cue();
  }

  /** Play or pause: pauses in the middle of a block, and resumes there, or reads the block again. */
  toggle() {
    if (!this.view.settings().ttsEnabled) return;
    const { play, status } = this.view;
    if (!this.paused) {
      this.paused = true;
      this.held = true;
      clearTimeout(this.timer);
      clearInterval(this.countdown);
      this.speech.pause();
      this.cue();
      play.textContent = 'Resume';
      play.dataset.paused = 'true';
      status.textContent = `${this.prefix} · Paused`;
      return;
    }
    this.paused = false;
    if (this.held && this.voiceRequested) {
      this.held = false;
      this.speech.resume();
      this.cue();
      play.textContent = 'Pause';
      play.dataset.paused = 'false';
      status.textContent = `${this.prefix} · Reading`;
    } else this.view.select(this.view.current(), 0);
  }

  /** The reader looked away (another window or tab, or a swipe): reading pauses. */
  suspend() {
    this.paused = true;
    this.stop();
    this.stopped('Read block');
    this.view.status.textContent = this.view.settings().ttsEnabled
      ? `${this.prefix} · Paused`
      : `${this.prefix} · Silent reading`;
  }

  /** The selected block was just selected: reads it after `delay`, unless reading is off or paused. */
  start(delay: number) {
    const { status } = this.view;
    const settings = this.view.settings();
    if (!settings.ttsEnabled) {
      status.textContent = `${this.prefix} · Silent reading`;
      return;
    }
    if (this.paused) {
      status.textContent = `${this.prefix} · Paused`;
      this.cue();
      return;
    }
    const index = this.view.current();
    const block = this.view.blocks[index],
      element = this.view.elements[index];
    if (block.imageOnly) {
      // Images are shown, never spoken; move on after the usual pause.
      status.textContent = `${this.prefix} · Image`;
      if (this.view.continues()) this.timer = setTimeout(() => this.view.select(index + 1, 250), Math.max(delay, 1200));
      else {
        this.paused = true;
        this.stopped('Read block');
      }
      return;
    }
    const begin = performance.now();
    const countdown = () => {
      status.textContent = `${this.prefix} · Reading in ${Math.max(0, (delay - performance.now() + begin) / 1000).toFixed(1)}s`;
    };
    countdown();
    this.countdown = setInterval(countdown, 50);
    const following = this.view.blocks[index + 1];
    if (following && !following.imageOnly && settings.autoAdvance)
      this.speech.prepare(following.text, following.language);
    element.scrollTop = 0;
    if (delay > 0) this.cue('countdown', delay);
    const speak = () => {
      clearInterval(this.countdown);
      this.cue('voice');
      status.textContent = `${this.prefix} · Starting…`;
      this.voiceRequested = true;
      const now = this.view.settings();
      this.speech.read(
        block.text,
        now.voiceURI,
        block.language,
        0,
        this.callbacks(element),
        now.speechRate,
        now.highlight,
      );
    };
    if (delay > 0) this.timer = setTimeout(speak, delay);
    else speak();
  }

  private get prefix() {
    return `${this.view.current() + 1} of ${this.view.blocks.length}`;
  }

  /** Shows waiting and paused states on the block itself, where the reader is looking. */
  private cue(state?: 'countdown' | 'voice', ms = 0) {
    for (const element of this.view.elements) if (element.dataset.cue) delete element.dataset.cue;
    const element = this.view.elements[this.view.current()];
    if (!element || !state) return;
    if (state === 'countdown') {
      element.style.setProperty('--wait', `${ms}ms`);
      void element.offsetWidth; // restart the fill animation
    }
    element.dataset.cue = state;
  }

  /** The play button after reading stopped. */
  private stopped(label: 'Read block' | 'Read again') {
    this.view.play.dataset.paused = 'true';
    this.view.play.textContent = label;
  }

  /** Marks what the voice says in the block, and goes on (or stops) at its end. */
  private callbacks(element: HTMLElement): SpeechCallbacks {
    const { status } = this.view;
    return {
      onWord: (offset, estimated) => {
        const word = [...element.querySelectorAll<HTMLElement>('[data-start]')].find(
          word =>
            offset >= Number(word.dataset.start) && offset < Number(word.dataset.start) + word.textContent!.length,
        );
        this.mark(element, word ? [word] : []);
        status.textContent = `${this.prefix} · Reading`;
        status.title = estimated ? 'Word timing is estimated for this voice' : '';
      },
      onSentence: (start, end) => {
        const pieces = [...element.querySelectorAll<HTMLElement>('[data-start],[data-gap]')];
        const inside = (piece: HTMLElement) =>
          piece.dataset.start !== undefined &&
          Number(piece.dataset.start) >= start &&
          Number(piece.dataset.start) < end;
        const from = pieces.findIndex(inside);
        let to = pieces.length - 1;
        while (to > from && !inside(pieces[to])) to--;
        this.mark(element, from < 0 ? [] : pieces.slice(from, to + 1));
        status.textContent = `${this.prefix} · Reading`;
        status.title = '';
      },
      onEnd: () => {
        if (this.view.continues()) {
          this.view.select(this.view.current() + 1, 250);
          return;
        }
        this.unmark();
        this.cue();
        this.paused = true;
        this.stopped('Read again');
        const more = this.view.settings().autoAdvance && this.view.current() < this.view.blocks.length - 1;
        status.textContent = `${this.prefix} · ${more ? 'End of this part' : 'Finished'}`;
      },
      onError: error => {
        this.unmark();
        this.cue();
        this.paused = true;
        this.view.play.textContent = 'Read block';
        status.textContent =
          error === 'not-allowed' ? 'Press play to allow speech' : 'Voice unavailable · choose another';
      },
    };
  }

  /** Marks what read aloud is saying in a block, keeping its first word in the block's view. */
  private mark(element: HTMLElement, words: HTMLElement[]) {
    if (element.dataset.cue) this.cue();
    this.unmark();
    this.highlighted = words;
    for (const word of words) word.classList.add('spoken', ...(words.length > 1 ? ['joined'] : []));
    words[0]?.classList.add('first');
    words.at(-1)?.classList.add('last');
    if (!words.length) return;
    const first = words[0].getBoundingClientRect(),
      last = words[words.length - 1].getBoundingClientRect(),
      box = element.getBoundingClientRect();
    if (last.bottom > box.bottom - 20 || first.top < box.top + 20)
      element.scrollTop += first.top - box.top - box.height / 2;
  }

  private unmark() {
    for (const word of this.highlighted) word.classList.remove('spoken', 'joined', 'first', 'last');
    this.highlighted = [];
  }
}
