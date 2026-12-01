// Reader view's map of the document, left of the text. The rail has a mark per block (in a long
// article, a mark per section over a light texture), the current one lit, and the section's name
// beside it. With Pleat on and the side panel open, the part rail instead shows where you are in
// the open part. Pointing at a mark, or moving along the rail with the arrow keys, shows a peek card.
import type { Sections } from './reader-sections';
import type { ReaderBlock } from './reader-types';

/** What the rail needs from Reader view. */
export interface RailView {
  readonly blocks: readonly ReaderBlock[];
  /** Each block's element, in the same order. */
  readonly elements: readonly HTMLElement[];
  readonly sections: Sections;
  readonly root: ShadowRoot;
  /** The Reader's frame (`.reader`), which carries its state classes. */
  readonly frame: HTMLElement;
  /** The selected block. */
  current(): number;
  /** Pleat is on in Reading settings. */
  pleat(): boolean;
  /** The block is in a folded part or section. */
  folded(index: number): boolean;
  /** Goes to a block chosen on the rail. */
  jump(index: number): void;
}

/** Past this many blocks, the rail is compact: marks only for section starts. */
const COMPACT_AFTER = 48;
/** A section's peek card lists this many of its paragraphs. */
const PEEK_ITEMS = 4;

const short = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
const firstSentence = (text: string) => text.match(/^[\s\S]*?[.!?。！？](?=\s|$)/)?.[0] ?? text;

export class ReaderRail {
  /** Placed by Reader view's layout, beside the text column (or the video). */
  readonly partRail: HTMLElement;

  private nav: HTMLElement;
  private label: HTMLElement;
  private peek: HTMLElement;
  private ticks: HTMLButtonElement[] = [];
  /** The block each tick stands for. */
  private tickIndex: number[] = [];
  private compact = false;
  private railHere?: HTMLSpanElement;
  private railHover?: HTMLSpanElement;
  private peekIndex = -1;
  private peekTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private view: RailView) {
    this.nav = view.root.querySelector('.rail')!;
    this.label = view.root.querySelector('.rail-label')!;
    this.partRail = view.root.querySelector('.part-rail')!;
    this.peek = view.root.querySelector('.peek')!;
    this.partRail.addEventListener('pointermove', this.partRailMove);
    this.partRail.addEventListener('pointerleave', () => this.hidePeek());
  }

  /**
   * Builds the rail's marks. With the side panel open, its Contents is the map, so the rail is left
   * out; the PDF reader shows it while no panel is open.
   */
  build(withPanel: boolean) {
    const { blocks } = this.view;
    this.nav.replaceChildren();
    this.ticks = [];
    this.tickIndex = [];
    this.nav.hidden = withPanel || blocks.length < 2;
    this.view.frame.classList.toggle('has-rail', !this.nav.hidden);
    // Long articles cannot fit one mark per paragraph. Compact mode keeps a light
    // texture for the whole article and only real buttons for section starts.
    // A hidden rail drops it (its display would show the texture) and its label.
    this.compact = !this.nav.hidden && blocks.length > COMPACT_AFTER;
    this.nav.classList.toggle('compact', this.compact);
    if (this.nav.hidden) {
      this.label.hidden = true;
      return;
    }
    this.nav.style.setProperty('--count', String(blocks.length));
    for (const index of this.markedBlocks()) {
      const tick = document.createElement('button');
      tick.type = 'button';
      tick.className = `tick${blocks[index].heading ? ' heading' : ''}`;
      tick.tabIndex = -1;
      tick.setAttribute('aria-label', this.tickLabel(index));
      if (this.compact) tick.style.top = `${this.fraction(index) * 100}%`;
      tick.addEventListener('click', event => {
        event.stopPropagation();
        this.jump(index);
      });
      tick.addEventListener('focus', () => this.showPeek(index));
      this.nav.append(tick);
      this.ticks.push(tick);
      this.tickIndex.push(index);
    }
    if (this.compact) {
      this.railHere = document.createElement('span');
      this.railHere.className = 'rail-mark here';
      this.railHover = document.createElement('span');
      this.railHover.className = 'rail-mark hover';
      this.railHover.hidden = true;
      this.nav.append(this.railHere, this.railHover);
      this.nav.addEventListener('click', this.railClick);
    }
    // Named handlers: the rail is built again when the side panel comes and goes, and these mustn't double.
    this.nav.addEventListener('pointermove', this.railMove);
    this.nav.addEventListener('pointerleave', this.railLeave);
    this.nav.addEventListener('focusout', this.railFocusOut);
    this.nav.addEventListener('keydown', this.railKey);
  }

  /** Lights the current block's mark and names its section beside the rail. */
  update() {
    if (this.nav.hidden) return;
    const current = this.view.current();
    const railFocused = this.ticks.includes(this.view.root.activeElement as HTMLButtonElement);
    const here = this.tickPosition(current);
    this.ticks.forEach((tick, position) => {
      const index = this.tickIndex[position];
      tick.classList.toggle('current', !this.compact && index === current);
      tick.classList.toggle('section-here', this.compact && position === here);
      if (position === here) tick.setAttribute('aria-current', 'location');
      else tick.removeAttribute('aria-current');
      if (!railFocused) tick.tabIndex = position === here ? 0 : -1;
    });
    if (this.compact && this.railHere) this.railHere.style.top = `${this.fraction(current) * 100}%`;
    const name = this.sectionName(current);
    this.label.textContent = name;
    this.label.hidden = !name;
    this.placeLabel();
  }

  /**
   * Pleat: where you are in the open part, on the left of the text. One tick per block shown
   * (the section's heading and intro, and the open part), the current one lit, and "¶ 2 of 5".
   * Only where you are: blocks already passed look the same as the rest.
   */
  drawParts() {
    const rail = this.partRail;
    const current = this.view.current();
    const shown = this.view.elements.flatMap((_, index) => (this.view.folded(index) ? [] : [index]));
    // The PDF reader without a side panel keeps its whole-document rail on the left instead.
    rail.hidden =
      !this.view.pleat() || !this.nav.hidden || shown.length === this.view.elements.length || shown.length < 2;
    if (rail.hidden) {
      rail.replaceChildren();
      return;
    }
    // The ticks are rebuilt below, so a card would point at a tick that is gone.
    this.hidePeek();
    const at = shown.indexOf(current);
    // A gap where a folded part sits between the blocks shown, as on the page.
    const ticks = shown.flatMap((index, position) => {
      const tick = document.createElement('button');
      tick.type = 'button';
      tick.className = `part-tick${this.view.blocks[index].heading ? ' heading' : ''}`;
      tick.tabIndex = -1;
      tick.dataset.index = String(index);
      tick.dataset.position = String(position + 1);
      tick.setAttribute('aria-label', `Go to ¶ ${position + 1} of ${shown.length}`);
      if (index === current) tick.setAttribute('aria-current', 'location');
      tick.addEventListener('click', event => {
        event.stopPropagation();
        this.jump(index);
      });
      if (position === 0 || index === shown[position - 1] + 1) return [tick];
      const gap = document.createElement('span');
      gap.className = 'part-gap';
      return [gap, tick];
    });
    const count = document.createElement('span');
    count.className = 'part-count';
    count.textContent = at >= 0 ? `¶ ${at + 1} of ${shown.length}` : `${shown.length} ¶`;
    rail.replaceChildren(...ticks, count);
  }

  /** Keeps the section's name beside the current mark; also on window resize. */
  placeLabel = () => {
    if (this.nav.hidden || this.label.hidden) return;
    this.label.style.top = `${this.railY(this.view.current())}px`;
  };

  /** The name of the section a block is in, shortened; empty before the first heading. */
  sectionName(index: number) {
    const heading = this.view.sections.of[index];
    return heading >= 0 ? short(this.view.blocks[heading].text, 80) : '';
  }

  hidePeek() {
    clearTimeout(this.peekTimer);
    if (this.peek.hidden && this.peekIndex < 0) return;
    this.peek.hidden = true;
    this.peekIndex = -1;
    for (const tick of this.ticks) tick.classList.remove('peeking');
    if (this.railHover) this.railHover.hidden = true;
    this.view.frame.classList.remove('peeking');
  }

  /** Escape: closes the peek card. Returns false when none was showing, so Escape goes on. */
  closePeek() {
    if (this.peek.hidden) return false;
    this.hidePeek();
    return true;
  }

  destroy() {
    clearTimeout(this.peekTimer);
  }

  /** The blocks that get a mark: every block, or in compact mode the section starts. */
  private markedBlocks() {
    const { blocks } = this.view;
    const all = blocks.map((_, index) => index);
    if (!this.compact) return all;
    const headings = all.filter(index => blocks[index].heading);
    if (headings.length >= 2) return headings;
    // Without headings, offer evenly spaced landmarks so the rail stays usable by keyboard.
    const step = Math.ceil(blocks.length / 20);
    return all.filter(index => index % step === 0);
  }

  private jump(index: number) {
    this.hidePeek();
    this.view.jump(index);
  }

  private railClick = () => {
    if (this.peekIndex >= 0) this.jump(this.peekIndex);
  };

  private railFocusOut = (event: FocusEvent) => {
    if (!(event.relatedTarget instanceof Node) || !this.nav.contains(event.relatedTarget)) this.hidePeek();
  };

  private fraction(index: number) {
    const total = this.view.blocks.length;
    return total > 1 ? index / (total - 1) : 0;
  }

  private sectionPosition(index: number) {
    const members = this.view.sections.members.get(this.view.sections.of[index]) ?? [];
    return { number: members.indexOf(index) + 1, total: members.length };
  }

  private tickLabel(index: number) {
    const block = this.view.blocks[index];
    if (block.heading) return `Section: ${short(block.text, 80)}`;
    const { number, total } = this.sectionPosition(index);
    const name = this.sectionName(index);
    return `${name ? `${name}, ` : ''}${block.imageOnly ? 'image' : 'paragraph'} ${number} of ${total}`;
  }

  /** The tick that stands for a block: itself, or in compact mode its section's tick. */
  private tickPosition(index: number) {
    if (!this.compact) return index;
    let found = 0;
    this.tickIndex.forEach((blockIndex, position) => {
      if (blockIndex <= index) found = position;
    });
    return found;
  }

  /** Vertical centre of a block's place on the rail, relative to the reader. */
  private railY(index: number) {
    const box = this.view.frame.getBoundingClientRect();
    if (this.compact) {
      const rail = this.nav.getBoundingClientRect();
      return rail.top - box.top + this.fraction(index) * rail.height;
    }
    const rect = this.ticks[index]?.getBoundingClientRect();
    return rect ? rect.top - box.top + rect.height / 2 : 0;
  }

  private railMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    let index: number;
    if (this.compact) {
      const rail = this.nav.getBoundingClientRect();
      if (!rail.height) return;
      const y = event.clientY - rail.top;
      index = Math.round(Math.max(0, Math.min(1, y / rail.height)) * (this.view.blocks.length - 1));
      // Snap to a nearby section start so headings are easy to hit.
      for (const blockIndex of this.tickIndex)
        if (this.view.blocks[blockIndex].heading && Math.abs(this.fraction(blockIndex) * rail.height - y) <= 7) {
          index = blockIndex;
          break;
        }
    } else {
      const tick = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.tick') : null;
      index = tick ? (this.tickIndex[this.ticks.indexOf(tick)] ?? -1) : -1;
    }
    this.hoverPeek(index);
  };

  private partRailMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const tick = event.target instanceof Element ? event.target.closest<HTMLElement>('.part-tick') : null;
    this.hoverPeek(tick ? Number(tick.dataset.index) : -1);
  };

  private hoverPeek(index: number) {
    if (index < 0 || index === this.peekIndex) return;
    clearTimeout(this.peekTimer);
    // The first card waits briefly so a pointer crossing the rail does not flash cards.
    if (!this.peek.hidden) this.showPeek(index);
    else this.peekTimer = setTimeout(() => this.showPeek(index), 150);
  }

  private railLeave = () => {
    if (this.ticks.includes(this.view.root.activeElement as HTMLButtonElement)) return;
    this.hidePeek();
  };

  private railKey = (event: KeyboardEvent) => {
    const current = this.ticks.indexOf(this.view.root.activeElement as HTMLButtonElement);
    if (current < 0) return;
    const target =
      event.key === 'ArrowDown'
        ? current + 1
        : event.key === 'ArrowUp'
          ? current - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? this.ticks.length - 1
              : -1;
    if (target < 0 || target >= this.ticks.length) return;
    event.preventDefault();
    event.stopPropagation();
    this.ticks[current].tabIndex = -1;
    this.ticks[target].tabIndex = 0;
    this.ticks[target].focus();
  };

  /** The peek card for a block: a section's heading and first lines, or a paragraph's text or picture. */
  private showPeek(index: number) {
    clearTimeout(this.peekTimer);
    const block = this.view.blocks[index];
    if (!block) return;
    // In the pleat layout the card belongs to the part rail and counts the way it does.
    const partTick = this.partRail.hidden
      ? null
      : this.partRail.querySelector<HTMLElement>(`.part-tick[data-index="${index}"]`);
    const head = document.createElement('div');
    head.className = 'peek-head';
    const title = document.createElement('span');
    title.className = 'peek-title';
    const meta = document.createElement('span');
    meta.className = 'peek-meta';
    head.append(title, meta);
    const body = block.heading ? this.peekSection(index, title, meta) : this.peekBlock(index, partTick, title, meta);
    this.peek.replaceChildren(head, ...body);
    this.peek.hidden = false;
    this.peekIndex = index;
    this.ticks.forEach((tick, i) => tick.classList.toggle('peeking', this.tickIndex[i] === index));
    if (this.compact && this.railHover) {
      this.railHover.hidden = false;
      this.railHover.style.top = `${this.fraction(index) * 100}%`;
      this.railHover.classList.toggle('heading', Boolean(block.heading));
    }
    this.view.frame.classList.add('peeking');
    this.placePeek(index, partTick);
  }

  /** A section's card: its heading, how many paragraphs, and the first line of the first few. */
  private peekSection(index: number, title: HTMLElement, meta: HTMLElement) {
    const { blocks } = this.view;
    const members = this.view.sections.members.get(index) ?? [];
    title.textContent = short(blocks[index].text, 120);
    title.title = blocks[index].text;
    meta.textContent = `${members.length} ¶`;
    if (!members.length) return [];
    const list = document.createElement('ul');
    // One line per paragraph: enough to judge the section without reading it.
    for (const member of members.slice(0, PEEK_ITEMS)) {
      const item = document.createElement('li');
      const text = blocks[member].imageOnly
        ? `Image: ${blocks[member].image?.alt || 'no description'}`
        : firstSentence(blocks[member].text);
      const line = document.createElement('span');
      line.textContent = short(text, 90);
      item.append(line);
      if (member === this.view.current()) item.className = 'here';
      list.append(item);
    }
    if (members.length > PEEK_ITEMS) {
      const more = document.createElement('li');
      more.className = 'more';
      more.textContent = `+ ${members.length - PEEK_ITEMS} more`;
      list.append(more);
    }
    return [list];
  }

  /** A paragraph's or picture's card: its section, its place there, and its text or a thumbnail. */
  private peekBlock(index: number, partTick: HTMLElement | null, title: HTMLElement, meta: HTMLElement) {
    const block = this.view.blocks[index];
    const { number, total } = partTick
      ? {
          number: Number(partTick.dataset.position),
          total: this.partRail.querySelectorAll('.part-tick').length,
        }
      : this.sectionPosition(index);
    title.textContent = this.sectionName(index) || short(document.title, 80);
    meta.textContent = `¶ ${number} of ${total}${index === this.view.current() ? ' · here' : ''}`;
    const body: HTMLElement[] = [];
    // Pictures preview as a thumbnail with a short caption, not a wall of caption text.
    const picture = block.image ? this.view.elements[index]?.querySelector('img')?.src : undefined;
    if (picture) {
      const image = document.createElement('img');
      image.src = picture;
      image.alt = '';
      body.push(image);
    }
    const text = document.createElement('p');
    if (block.imageOnly) {
      text.className = 'caption';
      text.textContent = short(block.image?.alt || 'Image without a description', 140);
    } else text.textContent = short(block.text, 200);
    body.push(text);
    return body;
  }

  /** Beside its tick, kept inside the window. */
  private placePeek(index: number, partTick: HTMLElement | null) {
    const box = this.view.frame.getBoundingClientRect();
    const anchor = partTick?.getBoundingClientRect();
    this.peek.style.left = anchor ? `${this.partRail.getBoundingClientRect().right - box.left + 8}px` : '';
    const height = this.peek.offsetHeight;
    const top = (anchor ? anchor.top - box.top + anchor.height / 2 : this.railY(index)) - 24;
    this.peek.style.top = `${Math.max(72, Math.min(top, box.height - height - 16))}px`;
  }
}
