// A web page's side of the side panel: its Contents, the chosen part's highlight, "you are here",
// and the two reading modes.
import { buildRulesMap, type MapBlock, type ParsedMap } from '../map';
import { childrenOf, ownRange, rowAt } from '../map/rows';
import type { PageToPanel, PanelToPage } from '../shared/messages';
import type { Settings } from '../shared/settings';
import { pageCommand, setPageMode, setPagePoints, updatePageMode } from './page-mode';
import { PageMarks } from './page-ui';
import { outlineRowOf, PointsRequests, rowNames, sameRows, stateMessage } from './panel-requests';
import { ReaderView } from './reader';
import type { OutlineRow } from './reader-types';
import { clearUnitMarks, extractUnits, type PageUnit } from './units';

export interface Session {
  start(): Promise<void>;
  /**
   * The panel came back to this page: sends it the contents and state again, and repeats requests
   * it dropped while away. False when there is nothing to pick up (still loading, or nothing found).
   */
  resume(): boolean;
  handle(message: PanelToPage): void;
  update(settings: Settings): void;
  destroy(): void;
  command?(name: 'read' | 'points'): void;
}

const words = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * One connected side panel on a web page. The panel is for finding a part: Contents, the part's
 * highlight and "you are here". Reading is a mode turned on from the panel: Read on page (the original
 * spotlight and toolbar) or Reader view, the original Reader. Its Pleat layout folds by the panel's
 * Contents: the section being read is open at its part, other parts and sections fold into pleat lines.
 */
export class PageSession implements Session {
  private units: PageUnit[] = [];
  private map?: ParsedMap;
  private blocks: MapBlock[] = [];
  private current?: string;
  private readerOn = false;
  private pageOn = false;
  private marks?: PageMarks;
  private reader?: ReaderView;
  /** The page's own scrolling, locked while a reader covers it so only the reader's scroll bar shows. */
  private pageOverflow?: { value: string; priority: string };
  /** The row the reader is at: in view as the page scrolls, or the block being read. */
  private position?: string;
  private spyFrame = 0;
  private spyQuietUntil = 0;
  /** Each sentence's opening words, for finding the Contents row of a Reader block. */
  private sentenceKeys: string[] = [];
  /** AI is on in Reading settings, so the reading modes offer Points. */
  private aiOn = false;
  private readonly pointsRequests: PointsRequests;

  constructor(
    private readonly post: (message: PageToPanel) => void,
    private settings: Settings,
  ) {
    this.pointsRequests = new PointsRequests(post);
  }

  async start() {
    const { title, units } = extractUnits();
    this.units = units;
    const map = buildRulesMap(
      units.map(unit => unit.block),
      title,
    );
    if (!map.sentences.length) {
      this.post({ type: 'no-contents', reason: 'no-text' });
      return;
    }
    this.map = map;
    this.blocks = map.blocks;
    this.sentenceKeys = map.sentences.map(sentence => words(sentence.text).slice(0, 60));
    this.marks = new PageMarks();
    document.addEventListener('scroll', this.scrolled, { capture: true, passive: true });
    this.spy();
    this.post({ type: 'contents', contents: { kind: 'web', url: location.href, map } });
    this.notify();
  }

  resume() {
    if (!this.map) return false;
    this.post({ type: 'contents', contents: { kind: 'web', url: location.href, map: this.map } });
    this.notify();
    this.pointsRequests.resend();
    return true;
  }

  handle(message: PanelToPage) {
    if (!this.map) return;
    switch (message.type) {
      case 'go':
        this.go(message.id);
        break;
      case 'preview':
        this.marks?.preview(message.range && !this.readerOn ? this.rangeElements(message.range) : []);
        break;
      case 'reader':
        this.setReader(message.on);
        break;
      case 'page':
        this.setPage(message.on);
        break;
      case 'ai':
        this.aiOn = message.on;
        setPagePoints(this.points());
        this.reader?.setPoints(this.points());
        break;
      case 'points':
        this.pointsRequests.answer(message.id, message.reply);
        break;
      case 'blocks':
        if (sameRows(message.blocks, this.blocks)) break;
        this.blocks = message.blocks;
        if (this.current && !this.find(this.current)) this.current = undefined;
        this.reader?.outlineChanged();
        this.render();
        break;
    }
  }

  update(settings: Settings) {
    this.settings = settings;
    updatePageMode(settings);
    this.reader?.update(settings);
    this.notify();
  }

  destroy() {
    this.pointsRequests.cancelAll();
    setPagePoints(undefined);
    document.removeEventListener('scroll', this.scrolled, { capture: true });
    cancelAnimationFrame(this.spyFrame);
    setPageMode(false, this.settings);
    this.closeReaders();
    this.marks?.destroy();
    clearUnitMarks();
  }

  /** A keyboard shortcut, for whichever reading mode is on. */
  command(name: 'read' | 'points') {
    if (this.readerOn) this.reader?.command(name);
    else if (this.pageOn) pageCommand(name);
  }

  private points() {
    return this.aiOn ? this.pointsRequests.ask : undefined;
  }

  private find(id?: string) {
    return id ? this.blocks.find(block => block.id === id) : undefined;
  }

  /** Page elements of a row's own text (a section with parts: its heading and intro). */
  private elements(block?: MapBlock) {
    if (!block || !this.map) return [];
    return this.rangeElements(childrenOf(this.blocks, block.id).length ? ownRange(this.blocks, block) : block);
  }

  private rangeElements(range: { from: number; to: number }) {
    if (!this.map) return [];
    const sources = new Set<number>();
    for (let order = Math.max(0, range.from); order <= Math.min(range.to, this.map.sentences.length - 1); order++)
      sources.add(this.map.sentences[order].source);
    return [...sources]
      .map(source => this.units[source]?.element)
      .filter((element): element is HTMLElement => Boolean(element?.isConnected));
  }

  private go(id: string) {
    const block = this.find(id);
    if (!block) return;
    this.current = id;
    this.position = id;
    // The page is scrolling to the part; rows passed on the way aren't where the reader is.
    this.spyQuietUntil = Date.now() + 1000;
    // In Reader view, the reader moves to the part's heading or first sentence.
    if (this.readerOn && this.map) this.reader?.goToText(this.map.sentences[block.from]?.text ?? block.title);
    this.render(true);
  }

  private render(scroll = false) {
    const block = this.find(this.current);
    const elements = this.readerOn ? [] : this.elements(block);
    this.marks?.mark(elements);
    if (scroll && elements[0]) {
      const top = elements[0].getBoundingClientRect().top + scrollY - 80;
      window.scrollTo({
        top: Math.max(0, top),
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }
    this.notify();
  }

  /** The row a page paragraph belongs to; a section's intro belongs to the section itself. */
  private rowOf(index: number) {
    const first = this.map?.sentences.find(sentence => sentence.source === index);
    return first ? this.rowAtSentence(first.order) : undefined;
  }

  private rowAtSentence(order: number) {
    return rowAt(this.blocks, order) ?? this.blocks.find(row => !row.parentId && row.from <= order && order <= row.to);
  }

  /** Where the reader is: "you are here" in the panel. */
  private moveTo(row?: MapBlock) {
    if (!row || row.id === this.position) return;
    this.position = row.id;
    this.notify();
  }

  private scrolled = () => {
    if (!this.spyFrame)
      this.spyFrame = requestAnimationFrame(() => {
        this.spyFrame = 0;
        this.spy();
      });
  };

  /** Finds the first paragraph reaching below the top quarter of the window. */
  private spy() {
    if (!this.map || this.readerOn || Date.now() < this.spyQuietUntil) return;
    const line = innerHeight / 4;
    let low = 0,
      high = this.units.length - 1,
      found = this.units.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (this.units[middle].element.getBoundingClientRect().bottom > line) {
        found = middle;
        high = middle - 1;
      } else low = middle + 1;
    }
    // At the end of the page the last parts can't reach the top; the last paragraph in view counts.
    const page = document.scrollingElement;
    if (page && page.scrollTop + innerHeight >= page.scrollHeight - 4) {
      for (let index = this.units.length - 1; index > found; index--) {
        if (this.units[index].element.getBoundingClientRect().top < innerHeight) {
          found = index;
          break;
        }
      }
    }
    if (found >= 0) this.moveTo(this.rowOf(found));
  }

  /** A block chosen in Read on page: its row, if it is part of the article. */
  private pageBlock = (element: HTMLElement) => {
    const index = this.units.findIndex(
      unit => unit.element === element || unit.element.contains(element) || element.contains(unit.element),
    );
    if (index >= 0) this.moveTo(this.rowOf(index));
  };

  /** The Contents row holding a Reader block's first sentence. */
  private readerRow(text: string) {
    // The longest opening that fits, ending at a word's end: a short heading ("Spacing effect")
    // mustn't claim a paragraph that merely starts with its words ("Spacing effects in…").
    const block = words(text);
    let order = -1;
    this.sentenceKeys.forEach((key, index) => {
      if (
        key &&
        block.startsWith(key) &&
        (key.length >= 60 || !/[\p{L}\p{N}]/u.test(block[key.length] ?? '')) &&
        key.length > (this.sentenceKeys[order]?.length ?? 0)
      )
        order = index;
    });
    return order >= 0 ? this.rowAtSentence(order) : undefined;
  }

  /** A block selected in Reader view: "you are here" moves to its row. */
  private readerBlock = (text: string) => this.moveTo(this.readerRow(text));

  /** A Reader block's row and section, named as in the panel, for the Pleat layout's folds. */
  private outlineRow = (text: string): OutlineRow | undefined => {
    const row = this.readerRow(text);
    if (!row) return undefined;
    return outlineRowOf(this.blocks, row, rowNames(this.blocks, this.settings.sectionNumbers));
  };

  private setPage(on: boolean) {
    if (on === this.pageOn) return;
    if (on) this.setReader(false);
    this.pageOn = on;
    setPagePoints(this.points());
    setPageMode(on, this.settings, {
      reader: () => this.setReader(true),
      exit: () => this.setPage(false),
      block: this.pageBlock,
    });
    this.notify();
  }

  private setReader(on: boolean) {
    if (on === this.readerOn) return;
    if (on) this.setPage(false);
    this.readerOn = on;
    if (on && this.map) {
      const style = document.documentElement.style;
      this.pageOverflow = {
        value: style.getPropertyValue('overflow'),
        priority: style.getPropertyPriority('overflow'),
      };
      style.setProperty('overflow', 'hidden', 'important');
      // Opens at the part in view, so the reader starts where the page was.
      const block = this.find(this.position ?? this.current);
      this.reader = new ReaderView(
        this.settings,
        () => this.setReader(false),
        patch => void chrome.storage.local.set(patch).catch(() => {}),
        undefined,
        this.readerBlock,
        this.outlineRow,
      );
      this.reader.setPoints(this.points());
      if (block) this.reader.goToText(this.map.sentences[block.from]?.text ?? block.title);
    } else {
      this.closeReaders();
      this.spy();
    }
    this.render();
  }

  private closeReaders() {
    if (this.pageOverflow) {
      const { value, priority } = this.pageOverflow;
      if (value) document.documentElement.style.setProperty('overflow', value, priority);
      else document.documentElement.style.removeProperty('overflow');
      this.pageOverflow = undefined;
    }
    this.reader?.destroy();
    this.reader = undefined;
  }

  private notify() {
    this.post(
      stateMessage({ current: this.current, position: this.position, reader: this.readerOn, page: this.pageOn }),
    );
  }
}
