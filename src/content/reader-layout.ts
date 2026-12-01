// Reader view's stage: where the text sits between the header and the footer (and beside or under
// a video), and how it scrolls so the block being read is in view.
import type { Settings } from '../shared/settings';
import type { ReaderBlock, ReaderVideo } from './reader-types';

/** What laying out the stage needs from Reader view. */
export interface LayoutView {
  readonly root: ShadowRoot;
  readonly stage: HTMLElement;
  readonly blocks: readonly ReaderBlock[];
  /** Each block's element, in the same order. */
  readonly elements: readonly HTMLElement[];
  readonly video?: ReaderVideo;
  /** The part rail, which stands beside the text. */
  partRail(): HTMLElement;
  settings(): Settings;
  /** The selected block. */
  current(): number;
  /** Pleat: the block is folded away. */
  folded(index: number): boolean;
  /** On a video: the reader has scrolled ahead, so the text stays where they put it. */
  readingAhead(): boolean;
  /** On a video: keeps the words being said on screen. */
  keepInView(): void;
}

/** Beside a floating video: 80px for the part rail, 32px between the text and the video, 24px at the edge. */
const CORNER_MARGINS = 136;

export class ReaderLayout {
  /** The small video floats in the corner, beside the text, this wide. */
  private corner = false;
  private cornerWidth = 0;

  constructor(private view: LayoutView) {}

  /** The stage between the header (or a video's player under it) and the footer. */
  layOut = () => {
    const { root, stage, video } = this.view;
    const header = root.querySelector('header')!.getBoundingClientRect().height;
    if (video) {
      // The page places the video under the header (see --pleat-reader-top); the text starts below it.
      const style = document.documentElement.style,
        top = `${header}px`;
      if (style.getPropertyValue('--pleat-reader-top') !== top) {
        style.setProperty('--pleat-reader-top', top);
        requestAnimationFrame(this.layOut);
      }
    }
    const player = video?.player()?.getBoundingClientRect();
    const column = this.placeCorner();
    const partRail = this.view.partRail();
    if (this.corner) {
      const space = innerWidth - this.cornerWidth - 56;
      const left = Math.max(80, (space - column) / 2);
      stage.style.paddingLeft = `${left}px`;
      stage.style.paddingRight = `${innerWidth - left - column}px`;
      partRail.style.left = `${Math.max(8, left - 64)}px`;
    } else {
      stage.style.paddingLeft = stage.style.paddingRight = partRail.style.left = '';
    }
    // The text starts under the video, or under the header with the video floating beside it.
    stage.style.top = `${Math.max(header, player?.height && !this.corner ? player.bottom + 8 : 0)}px`;
    stage.style.bottom = `${root.querySelector('footer')!.getBoundingClientRect().height}px`;
    this.pad(this.view.settings());
    // The text leaves a hole where the floating video is, so the player is seen and clicked there.
    const box = stage.getBoundingClientRect();
    stage.style.clipPath =
      this.corner && player?.width
        ? `path(evenodd, "M0 0H${box.width}V${box.height}H0Z M${player.left - box.left - 8} ${player.top - box.top - 8}h${player.width + 16}v${player.height + 16}h${-player.width - 16}Z")`
        : '';
    // The part rail stands beside the text, below a video.
    if (video) partRail.style.top = `${stage.offsetTop + stage.clientHeight / 2}px`;
    this.center();
    this.view.keepInView();
  };

  /**
   * Room above the first block and below the last, so either can be centered: half the stage's
   * height. On a video the current paragraph sits at the top, under the video, so there is little
   * room above, and none to scroll into below the last paragraph (it sits lower instead); a video in
   * the corner leaves the whole height, so it is centered as without one. Measured from where the stage
   * starts and ends, as padding wider than a short stage (under a video) would stretch it past the window.
   */
  pad(settings: Settings) {
    const style = this.view.stage.style;
    if (settings.readerLayout === 'scroll') style.paddingBlock = '';
    else if (this.view.video && !this.corner) {
      style.paddingTop = '16px';
      style.paddingBottom = '32px';
    } else style.paddingBlock = `${Math.max(24, this.stageHeight() / 2 - 60)}px`;
  }

  /** The block nearest the middle of the stage. */
  visibleBlockIndex() {
    const { elements, stage } = this.view;
    if (!elements.length) return this.view.current();
    const middle = stage.getBoundingClientRect().top + stage.clientHeight / 2;
    let nearest = this.view.current(),
      distance = Infinity;
    elements.forEach((element, index) => {
      const rect = element.getBoundingClientRect();
      const gap = Math.max(rect.top - middle, middle - rect.bottom, 0);
      if (gap < distance) {
        nearest = index;
        distance = gap;
      }
    });
    return nearest;
  }

  /** The block whose middle is nearest the stage's middle, of those not folded away. */
  centeredBlock() {
    const { elements, stage } = this.view;
    const middle = stage.getBoundingClientRect().top + stage.clientHeight / 2;
    let nearest = this.view.current(),
      distance = Infinity;
    elements.forEach((element, index) => {
      if (element.classList.contains('folded') || element.classList.contains('closed')) return;
      const rect = element.getBoundingClientRect(),
        diff = Math.abs(rect.top + rect.height / 2 - middle);
      if (diff < distance) {
        distance = diff;
        nearest = index;
      }
    });
    return nearest;
  }

  /** One block at a time: scrolls the selected block to the middle of the stage. */
  center = () => {
    const { blocks, elements, stage, video } = this.view;
    if (this.view.settings().readerLayout === 'scroll' || this.view.readingAhead()) return;
    const index = this.view.current();
    const element = elements[index];
    if (!element) return;
    const rect = element.getBoundingClientRect(),
      box = stage.getBoundingClientRect();
    // On a video the paragraph being said sits at the top, under the video (its part's heading
    // above it when it is the part's first); the text then scrolls along with what is being said.
    // With the video in the corner the text has the window's height, so it centers as without one.
    if (video && !this.corner) {
      const before = index - 1;
      const heading =
        blocks[before]?.heading && !this.view.folded(before) ? elements[before].getBoundingClientRect() : undefined;
      const top = heading && rect.bottom - heading.top <= stage.clientHeight - 32 ? heading.top : rect.top;
      stage.scrollTop += top - box.top - 16;
    } else stage.scrollTop += rect.top + rect.height / 2 - box.top - stage.clientHeight / 2;
  };

  /** Brings the selected block into view: centered one block at a time, scrolled to only when out of view. */
  reveal() {
    this.center();
    if (this.view.settings().readerLayout !== 'scroll') return;
    const selected = this.view.elements[this.view.current()].getBoundingClientRect();
    const box = this.view.stage.getBoundingClientRect();
    if (selected.top < box.top || selected.bottom > box.bottom)
      this.view.stage.scrollTop += selected.top - box.top - 24;
  }

  /** Scroll layout: puts the selected block at the top, after the layout changed. */
  toSelected() {
    const selected = this.view.elements[this.view.current()];
    if (selected)
      this.view.stage.scrollTop +=
        selected.getBoundingClientRect().top - this.view.stage.getBoundingClientRect().top - 24;
  }

  /**
   * A small video floats in the corner beside the text, as wide as the room the text column (up to
   * 760px, with 80px on its left for the part rail) leaves: the window's width sets its size, not its
   * height, so a short window gets no gap. At most 720px wide and three fifths of the window high; the
   * column gives way down to 420px for the video to have 240px, else the video sits small above the text.
   * Returns the column's width.
   */
  private placeCorner() {
    const video = this.view.video;
    const column = Math.min(760, innerWidth - CORNER_MARGINS - 240);
    const width = Math.min(720, (innerHeight * 0.6 * 16) / 9, innerWidth - CORNER_MARGINS - column);
    const corner = Boolean(video?.small) && column >= 420 && width >= 240;
    if (video && (corner !== this.corner || (corner && Math.abs(width - this.cornerWidth) > 1))) {
      this.corner = corner;
      this.cornerWidth = width;
      video.setCorner(corner, (width * 9) / 16);
      requestAnimationFrame(this.layOut);
    }
    return column;
  }

  private stageHeight() {
    const stage = this.view.stage;
    const top = parseFloat(stage.style.top),
      bottom = parseFloat(stage.style.bottom);
    return Number.isFinite(top) && Number.isFinite(bottom) ? innerHeight - top - bottom : stage.clientHeight;
  }
}
