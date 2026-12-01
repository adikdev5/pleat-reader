// Points (AI) in Reader view. The current paragraph has a Points tab. It shows that paragraph's points
// in a box under its text, which stays as written; moving to another block closes them.
import { tooShortForPoints } from '../ai/short';
import { aiName } from '../shared/ai-name';
import type { PointsReply } from '../shared/messages';
import { aiTag, type AskPoints, POINTS_ICON, renderPoints } from './points-ui';
import type { ReaderBlock } from './reader-types';

/** What Points needs from Reader view. */
export interface PointsView {
  readonly blocks: readonly ReaderBlock[];
  /** Each block's element, in the same order. */
  readonly elements: readonly HTMLElement[];
  readonly stage: HTMLElement;
  /** The selected block. */
  current(): number;
  /**
   * Scroll layout lets you read anywhere, not only the current block, so Points goes with what you
   * are reading there: the paragraph pointed at, else the open one, else the one mid-screen.
   */
  free(): boolean;
  /** The block nearest the middle of the stage. */
  visibleBlockIndex(): number;
  /** Writes the footer's status line. */
  say(text: string): void;
}

export class ReaderPoints {
  /** The tab on the paragraph Points goes with; hidden when AI is off or the paragraph has none. */
  readonly tab: HTMLButtonElement;

  private box: HTMLElement;
  private body: HTMLElement;
  private ask?: AskPoints;
  /** The block whose points are showing, or -1. */
  private at = -1;
  /** Scroll layout: the paragraph last pointed at, which gets the Points tab; -1 for none. */
  private hovered = -1;
  private frame = 0;
  /** Each block's points, or why it has none; asked for once per block while Reader view is open. */
  private replies = new Map<number, PointsReply>();
  private pending?: { index: number; cancel: () => void };

  constructor(private view: PointsView) {
    this.tab = this.createTab();
    this.box = this.createBox();
    this.body = this.box.querySelector('.points-body')!;
  }

  /** Whether AI is on, so the Points shortcut does something. */
  get available() {
    return Boolean(this.ask);
  }

  /** AI is on in Reading settings (with how to ask for points), or off. */
  set(ask?: AskPoints) {
    this.ask = ask;
    if (!ask) this.close();
    this.place();
  }

  /** The tab (or its shortcut): shows its paragraph's points under it, or hides them. */
  toggle() {
    const at = this.target();
    if (this.at === at) {
      this.close();
      return;
    }
    if (!this.ask || !this.view.blocks.length) return;
    // A heading, image, list or table has no points; say why.
    if (!this.pointable(at)) {
      this.view.say(`${at + 1} of ${this.view.blocks.length} · Points shows paragraphs; move to one`);
      return;
    }
    this.open(at);
  }

  /** The Points tab sits on its paragraph when AI is on and the paragraph is long enough to split. */
  place() {
    const at = this.target();
    const element = this.view.elements[at],
      block = this.view.blocks[at];
    const show = Boolean(this.ask && element && this.pointable(at) && !tooShortForPoints(block.text, block.language));
    this.tab.hidden = !show;
    if (!show) this.tab.remove();
    else if (this.tab.parentElement !== element) element.prepend(this.tab);
    this.tab.setAttribute('aria-expanded', String(show && this.at === at));
  }

  /** Hides the points; a request still running is cancelled. The paragraph was never changed. */
  close() {
    this.pending?.cancel();
    this.pending = undefined;
    this.at = -1;
    this.box.remove();
    this.place();
  }

  /** The layout changed (Blocks or Scroll, Pleat): points stay only on the paragraph Points now goes with. */
  layoutChanged() {
    this.hovered = -1;
    if (this.at >= 0 && this.at !== this.target()) this.close();
    this.place();
  }

  /** Another block was selected: in Blocks layout, points close with the paragraph they belong to. */
  selected() {
    if (this.at >= 0 && this.at !== this.view.current() && !this.view.free()) this.close();
  }

  /** A block's text changed (a video paragraph got punctuation): its points were made from the old text. */
  textChanged(index: number) {
    this.replies.delete(index);
    if (this.at === index) this.open(index);
  }

  /** Scroll layout: the pointer is on a block, and the Points tab follows it. */
  pointAt(index: number) {
    this.hovered = index;
    this.place();
  }

  /** Scroll layout: once the paragraph pointed at scrolls away, the tab goes to the one mid-screen. */
  follow = () => {
    if (!this.view.free() || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const pointed = this.view.elements[this.hovered];
      if (pointed) {
        const rect = pointed.getBoundingClientRect(),
          stage = this.view.stage.getBoundingClientRect();
        if (rect.bottom < stage.top || rect.top > stage.bottom) this.hovered = -1;
      }
      this.place();
    });
  };

  /**
   * Escape closes open points, and returns focus from inside them to the tab or the paragraph.
   * Returns false when no points were open, so Escape goes on to close Reader view.
   */
  escape(origin: Node) {
    if (this.at < 0) return false;
    const inside = this.box.contains(origin),
      at = this.at;
    this.close();
    if (inside) (this.view.free() ? this.tab : this.view.elements[at])?.focus({ preventScroll: true });
    return true;
  }

  destroy() {
    this.close();
    cancelAnimationFrame(this.frame);
  }

  private target() {
    if (!this.view.free()) return this.view.current();
    if (this.hovered >= 0) return this.hovered;
    return this.at >= 0 ? this.at : this.view.visibleBlockIndex();
  }

  private pointable(index: number) {
    const block = this.view.blocks[index];
    return Boolean(block && !block.heading && !block.imageOnly && !block.rows && !block.marker && block.text.trim());
  }

  /** Shows a block's points in a box under its text, asking for them once; a failed answer is asked again. */
  private open(index: number) {
    this.close();
    const element = this.view.elements[index],
      ask = this.ask;
    if (!element || !ask) return;
    this.at = index;
    if (this.replies.get(index)?.state === 'failed') this.replies.delete(index);
    element.insertBefore(this.box, element.querySelector(':scope > figure'));
    this.draw(this.replies.get(index) ?? { state: 'working' });
    this.place();
    if (this.replies.has(index)) return;
    const block = this.view.blocks[index];
    const pending = { index, cancel: () => {} };
    this.pending = pending;
    const cancel = ask(block.text, block.language, reply => {
      if (this.pending !== pending) return;
      if (reply.state !== 'working') {
        this.pending = undefined;
        this.replies.set(index, reply);
      }
      if (this.at === index) this.draw(reply);
    });
    if (this.pending === pending) pending.cancel = cancel;
  }

  /** The note saying points are coming or why there are none, or the points with the AI mark. */
  private draw(reply: PointsReply) {
    renderPoints(this.body, reply);
    const tag = reply.state === 'done' ? aiTag(reply.where) : document.createElement('span');
    if (reply.state !== 'done') {
      tag.className = 'ai-tag';
      tag.hidden = true;
    }
    this.box.querySelector('.ai-tag')!.replaceWith(tag);
  }

  private createTab() {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'points-tab points-button';
    tab.hidden = true;
    tab.setAttribute('aria-expanded', 'false');
    tab.setAttribute('aria-controls', 'reader-points');
    tab.title = `Show this paragraph as bullet points, one per term or point (${aiName}). The paragraph stays as written.`;
    tab.innerHTML = `${POINTS_ICON}<span>Points</span>`;
    tab.addEventListener('click', event => {
      event.stopPropagation();
      this.toggle();
    });
    return tab;
  }

  private createBox() {
    const box = document.createElement('section');
    box.className = 'points-box';
    box.id = 'reader-points';
    box.setAttribute('aria-label', 'Points for this paragraph');
    box.innerHTML = `<div class="points-head"><span>Points</span><span class="ai-tag" hidden></span><button class="close-points" type="button" aria-label="Close points" title="Close points · the paragraph is unchanged">×</button></div><div class="points-body"></div>`;
    // Inside the box is reading, not a click on the block (which reads or pauses it).
    box.addEventListener('click', event => event.stopPropagation());
    box.querySelector('.close-points')!.addEventListener('click', () => this.close());
    return box;
  }
}
