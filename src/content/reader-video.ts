// Reader view on a video follows playback: the word or line being said is marked in the current
// paragraph and kept on screen, unless the reader has just scrolled away to read at their own pace.
import type { ReaderVideo } from './reader-types';

/** What following a video needs from Reader view. */
export interface FollowView {
  /** Each block's element, in the same order. */
  readonly elements: readonly HTMLElement[];
  readonly stage: HTMLElement;
  /** The selected block. */
  current(): number;
}

/** The video size switch's icon and label, for each size it switches to. */
const LARGER =
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg><span>Larger video</span>';
const SMALLER =
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg><span>Smaller video</span>';

/** After scrolling the text by hand, it stops following the words for this long. */
const OWN_PACE_MS = 6000;

export class VideoFollow {
  /** Whether the video is paused, and where it is, in seconds. */
  paused = true;
  time = 0;

  /** The words of the piece being said, and which piece of the current block it is. */
  private said: HTMLElement[] = [];
  private saidPiece = -1;
  /** The word of the piece being said now, estimated from how far the video is through the piece. */
  private saying?: HTMLElement;
  /** When the reader last scrolled the text by hand. */
  private ownPaceAt = 0;

  constructor(
    private video: ReaderVideo,
    private view: FollowView,
  ) {}

  /** The block being said at `time`: the last one that has started. */
  blockAt(time: number) {
    let index = 0;
    this.video.times.forEach((start, i) => {
      if (start <= time + 0.05) index = i;
    });
    return index;
  }

  /** Records where the video is. Returns whether the play bar's state or clock should change. */
  setState(time: number, paused: boolean) {
    const changed = paused !== this.paused || Math.floor(time) !== Math.floor(this.time);
    this.paused = paused;
    this.time = time;
    return changed;
  }

  /** Marks the piece of the current block being said at `time`, and the word reached by now. */
  follow(time: number) {
    const current = this.view.current();
    const marks = this.video.marks[current] ?? [];
    let piece = -1;
    marks.forEach((mark, i) => {
      if (mark.time <= time + 0.05) piece = i;
    });
    this.mark(piece);
    // A piece can be a whole sentence or paragraph (captions the AI tidied): the text follows the
    // word reached by now, as far through the piece's words as the video is through its time.
    if (piece < 0 || !this.said.length) return;
    const from = marks[piece].time,
      to = marks[piece + 1]?.time ?? this.video.times[current + 1] ?? this.video.duration();
    const share = to > from ? Math.min(1, (time - from) / (to - from)) : 0;
    const word = this.said[Math.floor(Math.max(0, share) * (this.said.length - 1))];
    if (word !== this.saying) {
      this.saying = word;
      this.keepInView();
    }
  }

  /** Marks the words of the current block's piece being said (none for -1). */
  mark(piece: number) {
    if (piece === this.saidPiece && (piece < 0 || this.said.length)) return;
    for (const word of this.said) word.classList.remove('spoken');
    this.said = [];
    this.saying = undefined;
    this.saidPiece = piece;
    const current = this.view.current();
    const marks = this.video.marks[current],
      element = this.view.elements[current];
    if (!marks || piece < 0 || !element) return;
    const from = marks[piece].offset,
      to = marks[piece + 1]?.offset ?? Infinity;
    this.said = [...element.querySelectorAll<HTMLElement>(':scope > .block-text [data-start]')].filter(word => {
      const start = Number(word.dataset.start);
      return start >= from && start < to;
    });
    for (const word of this.said) word.classList.add('spoken');
    this.keepInView();
  }

  /** Keeps what is being said on screen: as it moves on, and when the layout around it changes. */
  keepInView() {
    const said = this.saying ?? this.said[0];
    if (!said) return;
    // The text scrolls to it (the only scroll: paragraphs aren't cut off), unless the reader has
    // just scrolled away to read at their own pace.
    const word = said.getBoundingClientRect(),
      stage = this.view.stage.getBoundingClientRect();
    if (!this.readingAhead() && (word.bottom > stage.bottom - 20 || word.top < stage.top + 20))
      this.view.stage.scrollTop += word.top - stage.top - stage.height / 2;
  }

  /** The reader scrolled away a moment ago: the text waits there instead of following. */
  readingAhead() {
    return Date.now() - this.ownPaceAt < OWN_PACE_MS;
  }

  /** The reader scrolled the text by hand. */
  scrolledByHand() {
    this.ownPaceAt = Date.now();
  }

  /** The reader went somewhere (the rail, ◀ ▶, a time, a pleat line, the arrow keys): the text goes there too. */
  wentTo() {
    this.ownPaceAt = 0;
  }

  /**
   * The block one step from the selected one. A part's heading starts when its first paragraph does:
   * a step onto it would play from where the video already is, and following it would put the text
   * right back, so a step goes past blocks that start at the same time as this one.
   */
  stepped(by: 1 | -1) {
    const from = this.view.current(),
      times = this.video.times,
      at = times[from];
    let index = from + by;
    while (
      index + by >= 0 &&
      index + by < this.view.elements.length &&
      at !== undefined &&
      Math.abs((times[index] ?? at) - at) < 0.05
    )
      index += by;
    return index;
  }
}

/** The header's switch between the video at its usual size, above the text, and small, in the corner. */
export function videoSizeButton(video: ReaderVideo, resized: () => void) {
  const size = document.createElement('button');
  size.type = 'button';
  size.className = 'video-size';
  const draw = () => {
    size.innerHTML = video.small ? LARGER : SMALLER;
    size.title = video.small
      ? 'Show the video at its usual size, above the text'
      : 'Show the video small, in the corner beside the text when there is room';
  };
  draw();
  size.addEventListener('click', () => {
    video.small = !video.small;
    video.setSmall(video.small);
    draw();
    resized();
  });
  return size;
}
