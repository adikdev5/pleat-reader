// Read along: the transcript of the part playing, under the video, while it plays. Each paragraph
// starts with its time (press it to play from there); the one being said is lit and kept in view,
// unless the reader has scrolled away to read at their own pace. Inside it, the word being said
// (auto-captions time every word) or the line (creator captions time every line) is marked.
// Like Read on page, the rest of the page is dimmed (Reading settings → Dimming), leaving the
// player and the transcript clear; clicks still reach the page.
import { clock, type Piece } from '../map/captions';
import type { Settings } from '../shared/settings';
import { applyTheme, dimOverlay, watchSystemTheme } from '../shared/theme';
import { PLAY_ICON } from './reader-blocks';
import { addReaderFont, loadLexend } from './reader-fonts';
import { STAMP_STYLE } from './toolbar-style';

export interface ReadAlongPart {
  /** "2" or "2.1", or empty with section numbers off. */
  number: string;
  title: string;
  /** Each paragraph as the pieces it is said in, with their times. */
  paragraphs: Piece[][];
  next?: { title: string; time: number };
}

/** After scrolling the transcript by hand, it stops following the video for this long. */
const OWN_PACE_MS = 6000;

export class ReadAlong {
  readonly host = document.createElement('div');

  /** The dim layer over the page, with holes where the player and the transcript are. */
  private dim = document.createElement('div');
  private dimFrame = 0;
  private clip = '';
  /** The transcript's height that fits under the player in the window, as last set. */
  private fit = 0;
  private root: ShadowRoot;
  private head: HTMLElement;
  private note: HTMLElement;
  private body: HTMLElement;
  private paragraphs: HTMLElement[] = [];
  private pieces: Piece[][] = [];
  private current = -1;
  private said?: HTMLElement;
  /** The line of the piece being said that was last kept in view, as "paragraph:piece:line". */
  private saidLine = '';
  /** When the next part starts: the end of this part's last paragraph. */
  private nextTime?: number;
  private scrolledAt = 0;
  private stopWatchingTheme: () => void;
  /** Font faces added to the page for the chosen font (Reading settings → Font), removed on close. */
  private fonts = new Map<Settings['readerFont'], FontFace[]>();

  constructor(
    private settings: Settings,
    private seek: (time: number) => void,
    private player: () => Element | null | undefined,
  ) {
    this.dim.dataset.pleatUi = '';
    this.dim.setAttribute('aria-hidden', 'true');
    this.dim.style.cssText =
      'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483646!important;';
    document.documentElement.append(this.dim);
    this.dimFrame = requestAnimationFrame(this.trackDim);
    this.host.dataset.pleatUi = '';
    this.root = this.host.attachShadow({ mode: 'closed' });
    this.root.innerHTML = `<style>
      :host { all: initial; display: block; margin: 12px 0 4px; }
      .along { color-scheme: var(--u-scheme, light); background: var(--u-bg); color: var(--u-ink); border: 1px solid var(--u-line); border-radius: 12px; font-family: PleatLexend, Lexend, system-ui, sans-serif; overflow: hidden; }
      .along[data-font='atkinson'] p span { font-family: PleatAtkinson, 'Atkinson Hyperlegible Next', system-ui, sans-serif; letter-spacing: 0; }
      .along[data-font='literata'] p span { font-family: PleatLiterata, Literata, Georgia, serif; letter-spacing: 0; }
      header { display: flex; align-items: baseline; gap: 10px; padding: 12px 18px 10px; border-bottom: 1px solid var(--u-line); }
      .number { color: var(--u-muted); font-variant-numeric: tabular-nums; font-size: 14px; }
      h2 { flex: 1; min-width: 0; margin: 0; font-size: 16px; font-weight: 600; line-height: 1.35; }
      .note { flex: none; font-size: 12px; color: var(--u-muted); }
      .body { position: relative; max-height: var(--fit, min(42vh, 440px)); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 6px 18px 14px; }
      p { margin: 0; padding: 8px 12px 8px 10px; border-left: 3px solid transparent; border-radius: 0 8px 8px 0; font-size: var(--size); line-height: 1.7; letter-spacing: .01em; opacity: var(--fade); transition: opacity .2s ease, background-color .2s ease; }
      p.now { opacity: 1; border-left-color: var(--u-accent); background: var(--u-tint); }
      .said { background: var(--u-mark); color: inherit; border-radius: 4px; box-shadow: 0 0 0 2px var(--u-mark); }
      ${STAMP_STYLE}
      .stamp { margin:0 .6em 0 0; vertical-align:.15em; }
      .next { display: block; margin: 10px 0 0; padding: 10px 12px; width: 100%; border: 0; border-top: 1px solid var(--u-line); background: none; color: var(--u-muted); font: 400 14px PleatLexend, system-ui, sans-serif; text-align: start; cursor: pointer; }
      .next b { color: var(--u-ink); font-weight: 600; }
      .next:hover { background: var(--u-tint); }
      button:focus-visible { outline: 2px solid var(--u-accent); outline-offset: 2px; }
      .body:focus-visible { outline: 2px solid var(--u-accent); outline-offset: -2px; }
      @media (prefers-reduced-motion: reduce) { p { transition: none; } }
    </style>
    <section class="along" aria-label="Transcript of the part playing">
      <header><span class="number"></span><h2></h2><span class="note"></span></header>
      <div class="body" tabindex="0"></div>
    </section>`;
    this.head = this.root.querySelector('header')!;
    this.note = this.root.querySelector('.note')!;
    this.body = this.root.querySelector('.body')!;
    for (const type of ['wheel', 'touchmove'])
      this.body.addEventListener(
        type,
        () => {
          this.scrolledAt = Date.now();
        },
        { passive: true },
      );
    this.body.addEventListener('keydown', event => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key))
        this.scrolledAt = Date.now();
    });
    // YouTube's own shortcuts (space, k, j, l, arrows) mustn't act while the transcript has focus.
    for (const type of ['keydown', 'keyup', 'keypress'])
      this.host.addEventListener(type, event => event.stopPropagation());
    this.stopWatchingTheme = watchSystemTheme(() => this.update(this.settings));
    this.update(settings);
  }

  /** Puts the transcript under the player, above the video's title. Again if YouTube redraws. */
  place() {
    const target = document.querySelector<HTMLElement>('ytd-watch-flexy #below, #below');
    if (!target) return false;
    if (this.host.parentElement !== target) target.prepend(this.host);
    return true;
  }

  show(part: ReadAlongPart) {
    this.head.querySelector('.number')!.textContent = part.number;
    this.head.querySelector('h2')!.textContent = part.title;
    this.current = -1;
    this.said = undefined;
    this.saidLine = '';
    this.nextTime = part.next?.time;
    this.pieces = part.paragraphs;
    this.paragraphs = part.paragraphs.map(pieces => {
      const time = pieces[0]?.time ?? 0;
      const paragraph = document.createElement('p');
      const stamp = document.createElement('button');
      stamp.type = 'button';
      stamp.className = 'stamp';
      stamp.innerHTML = PLAY_ICON;
      stamp.append(clock(time));
      stamp.setAttribute('aria-label', `Play from ${clock(time)}`);
      stamp.title = `Play from ${clock(time)}`;
      stamp.addEventListener('click', () => this.seek(time));
      paragraph.append(stamp, document.createElement('span'));
      return paragraph;
    });
    this.paragraphs.forEach((_, index) => this.drawPieces(index));
    const items: HTMLElement[] = [...this.paragraphs];
    if (part.next) {
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'next';
      const name = document.createElement('b');
      name.textContent = part.next.title;
      next.append('Next · ', name, ` · ${clock(part.next.time)}`);
      const time = part.next.time;
      next.addEventListener('click', () => this.seek(time));
      items.push(next);
    }
    this.body.replaceChildren(...items);
    this.body.scrollTop = 0;
    this.scrolledAt = 0;
  }

  /** Marks what is being said at `time`; returns the paragraph's index. */
  setTime(time: number) {
    const at = (pieces: Piece[]) => pieces.reduce((found, piece, i) => (piece.time <= time + 0.05 ? i : found), 0);
    const index = at(this.pieces.map(pieces => pieces[0] ?? { text: '', time: 0 }));
    const moved = index !== this.current;
    this.setCurrent(index);
    const order = at(this.pieces[index] ?? []);
    const piece = this.paragraphs[index]?.lastElementChild?.children[order] as HTMLElement | undefined;
    if (piece !== this.said) {
      this.said?.classList.remove('said');
      piece?.classList.add('said');
      this.said = piece;
    }
    this.keepSaidInView(index, order, time, moved);
    return index;
  }

  /** New pieces for a paragraph with the same words (auto-captions given punctuation). */
  setPieces(index: number, pieces: Piece[]) {
    if (!this.paragraphs[index]) return;
    this.pieces[index] = pieces;
    this.drawPieces(index);
  }

  setNote(note: string) {
    this.note.textContent = note;
  }

  update(settings: Settings) {
    this.settings = settings;
    applyTheme(this.host, settings);
    this.dim.style.setProperty('background', dimOverlay(settings.dimOpacity), 'important');
    this.root.querySelector<HTMLElement>('.along')!.dataset.font = settings.readerFont;
    if (!this.fonts.has(settings.readerFont))
      this.fonts.set(
        settings.readerFont,
        settings.readerFont === 'lexend' ? [loadLexend(this.host)] : addReaderFont(settings.readerFont, () => {}),
      );
    // The same text size as Reader view and the page Reader: one setting, one size.
    this.host.style.setProperty('--size', `${settings.fontSize}px`);
    // Other paragraphs fade only when chosen (Fade other paragraphs); the one being said keeps its bar and tint.
    this.host.style.setProperty(
      '--fade',
      String(settings.fadeOthers ? Math.max(0.45, 1 - settings.dimOpacity * 0.6) : 1),
    );
  }

  destroy() {
    cancelAnimationFrame(this.dimFrame);
    this.dim.remove();
    this.stopWatchingTheme();
    for (const face of [...this.fonts.values()].flat()) document.fonts.delete(face);
    this.host.remove();
  }

  /**
   * Keeps the line being said in view as a long paragraph goes on. A piece can run for lines (a
   * sentence of auto-captions the AI tidied), so the line is the one as far through the piece as
   * the video is through its time.
   */
  private keepSaidInView(index: number, order: number, time: number, moved: boolean) {
    const lines = this.said?.getClientRects();
    if (!lines?.length) return;
    const pieces = this.pieces[index],
      from = pieces[order].time;
    const to = pieces[order + 1]?.time ?? this.pieces[index + 1]?.[0]?.time ?? this.nextTime ?? from;
    const share = to > from ? Math.min(1, Math.max(0, (time - from) / (to - from))) : 0;
    const line = Math.min(lines.length - 1, Math.floor(share * lines.length));
    const key = `${index}:${order}:${line}`;
    if (key === this.saidLine) return;
    this.saidLine = key;
    // A paragraph just begun is already scrolled to its top.
    if (moved || Date.now() - this.scrolledAt < OWN_PACE_MS) return;
    const box = this.body.getBoundingClientRect(),
      rect = lines[line];
    if (rect.bottom > box.bottom - 12 || rect.top < box.top)
      this.body.scrollTo({
        top: this.body.scrollTop + rect.top - box.top - box.height / 3,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
  }

  /** The paragraph being said: lit, and scrolled into view unless the reader is reading elsewhere. */
  private setCurrent(index: number) {
    if (index === this.current) return;
    this.paragraphs[this.current]?.classList.remove('now');
    this.current = index;
    const paragraph = this.paragraphs[index];
    if (!paragraph) return;
    paragraph.classList.add('now');
    if (Date.now() - this.scrolledAt < OWN_PACE_MS) return;
    const top = paragraph.offsetTop - 12;
    this.body.scrollTo({
      top: Math.max(0, top),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }

  private drawPieces(index: number) {
    const text = this.paragraphs[index].lastElementChild!;
    if (this.said && text.contains(this.said)) this.said = undefined;
    text.replaceChildren(
      ...this.pieces[index].map(piece => {
        const span = document.createElement('span');
        span.textContent = piece.text;
        return span;
      }),
    );
  }

  /** Keeps the dim layer's holes on the player and the transcript as the page scrolls or changes layout. */
  private trackDim = () => {
    this.dimFrame = requestAnimationFrame(this.trackDim);
    // In full screen the player covers everything; nothing needs dimming.
    this.dim.style.setProperty('display', document.fullscreenElement ? 'none' : 'block', 'important');
    this.fitToWindow();
    const player = this.player()?.getBoundingClientRect();
    const box = this.host.isConnected ? this.host.getBoundingClientRect() : undefined;
    let path = `M0 0H${innerWidth}V${innerHeight}H0Z`;
    if (player?.width) path += hole(player, 0);
    if (box?.width) path += hole(box, 12);
    const clip = `path(evenodd, "${path}")`;
    if (clip === this.clip) return;
    this.clip = clip;
    this.dim.style.setProperty('clip-path', clip, 'important');
  };

  /**
   * Sizes the transcript to end at the bottom of the window with the page at its top, so the video and
   * the whole transcript fit on screen together. Measured from the page's top, it keeps its size as
   * the page scrolls; when there's next to no room under the player, the page scrolls to it instead.
   */
  private fitToWindow() {
    if (!this.host.isConnected) return;
    const top = this.body.getBoundingClientRect().top + scrollY;
    // The body's padding (6 + 14), the box's border and a gap under it.
    const fit = Math.max(160, Math.round(innerHeight - top - 21 - 12));
    if (fit === this.fit) return;
    this.fit = fit;
    this.host.style.setProperty('--fit', `${fit}px`);
  }
}

/** A rectangle (with rounded corners of `r`) as SVG path commands, cut out of the dim layer. */
function hole(rect: DOMRect, r: number) {
  const [x, y, w, h] = [rect.left, rect.top, rect.width, rect.height].map(Math.round);
  if (!r) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}
