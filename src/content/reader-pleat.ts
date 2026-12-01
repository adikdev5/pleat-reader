// Pleat in Reader view: the section being read is open; every other section folds to its heading,
// with a pleat line saying how much is folded inside. Beside the side panel, folds follow the panel's
// Contents rows: only the open section shows, and each of its other parts folds into one line.
// Moving into a section (Next, Auto-next, a heading, a Contents row) unfolds it and folds the one left.
import type { Sections } from './reader-sections';
import type { OutlineRow, ReaderBlock } from './reader-types';

/** What Pleat needs from Reader view. */
export interface PleatView {
  readonly blocks: readonly ReaderBlock[];
  /** Each block's element, in the same order. */
  readonly elements: readonly HTMLElement[];
  readonly sections: Sections;
  /** The selected block. */
  current(): number;
  /** Pleat is on in Reading settings. */
  on(): boolean;
  /** Opens a folded part, chosen on its pleat line. */
  open(index: number): void;
  /** Goes on to the next section from the end of this one (on a video, plays from there). */
  continueTo(index: number): void;
  /** The section's name from its heading, when the panel gives no Contents rows. */
  sectionName(index: number): string;
}

export class ReaderPleat {
  /** Each block's Contents row, when the side panel gives them. */
  private rows: (OutlineRow | undefined)[] = [];
  /** The pleat lines and section-end card added between blocks, removed at each refold. */
  private added: HTMLElement[] = [];

  /** `sectionLabel`: the header's "2 Section name", under the page title. */
  constructor(
    private view: PleatView,
    private sectionLabel: HTMLElement,
  ) {}

  /** Each block's Contents row; a block the panel doesn't list (an image, a split paragraph) joins the one before. */
  build(outline?: (text: string, index: number) => OutlineRow | undefined) {
    let last: OutlineRow | undefined;
    this.rows = outline ? this.view.blocks.map((block, index) => (last = outline(block.text, index) ?? last)) : [];
    this.numberHeadings();
  }

  /** Folds and unfolds the blocks around the current one. */
  apply() {
    for (const element of this.added) element.remove();
    this.added = [];
    if (!this.view.elements.length || !this.view.sections.of.length) return;
    if (this.view.on() && this.rows.some(Boolean)) this.foldByOutline();
    else this.foldBySections();
  }

  /** The block is in a folded part or section. */
  folded(index: number) {
    const element = this.view.elements[index];
    return (
      this.view.on() &&
      Boolean(element) &&
      (element.classList.contains('folded') || element.classList.contains('closed'))
    );
  }

  /** The header names the section being read, as the panel's Contents does (with its number when Numbers is on). */
  showSection() {
    const current = this.view.current();
    const row = this.rows[current];
    const number = row?.sectionNumber && row.sectionTitle ? row.sectionNumber : '';
    const name = row ? (number ? row.sectionTitle! : row.sectionLabel) : this.view.sectionName(current);
    const text = document.createElement('span');
    text.className = 'text';
    if (number) {
      const badge = document.createElement('span');
      badge.className = 'number';
      badge.textContent = number;
      text.append(badge);
    }
    text.append(name);
    this.sectionLabel.replaceChildren(text);
    this.sectionLabel.title = number ? `${number} ${name}` : name;
    this.sectionLabel.hidden = !name;
  }

  /** Without Contents rows: sections by heading; a closed heading says how many paragraphs it folds. */
  private foldBySections() {
    const pleat = this.view.on();
    const { of, members } = this.view.sections;
    const open = of[this.view.current()];
    this.view.elements.forEach((element, index) => {
      const heading = this.view.blocks[index].heading;
      element.classList.toggle('folded', pleat && !heading && of[index] !== open);
      const closed = pleat && heading && index !== open;
      element.classList.toggle('closed', closed);
      if (heading) {
        const count = members.get(index)?.length ?? 0;
        if (closed && count) element.dataset.folded = `${count} ¶ folded`;
        else delete element.dataset.folded;
      }
    });
  }

  /**
   * Pleat beside the side panel: only the section being read shows, its heading, intro and
   * the part being read; each of its other parts folds into one pleat line. Other sections (and
   * text before the first, such as the page title) don't show; the panel or Next opens them.
   */
  private foldByOutline() {
    const open = this.rows[this.view.current()];
    // A section with no intro of its own (only its heading) opens its first part too, so there is
    // something to read and Auto-next goes on from the heading.
    const own = this.rows.flatMap((row, index) =>
      row && open && row.section === open.section ? [{ row, index }] : [],
    );
    const lead =
      open?.id === open?.section &&
      !own.some(({ row, index }) => row.id === row.section && !this.view.blocks[index].heading)
        ? own.find(({ row }) => row.id !== row.section)?.row.id
        : undefined;
    let group = '';
    this.view.elements.forEach((element, index) => {
      const row = this.rows[index];
      element.classList.remove('closed');
      delete element.dataset.folded;
      const inSection = Boolean(open && row?.section === open.section);
      const shown = !open || (inSection && (row!.id === row!.section || row!.id === open.id || row!.id === lead));
      element.classList.toggle('folded', !shown);
      if (shown || !inSection) {
        group = '';
        return;
      }
      if (row!.id === group) return;
      group = row!.id;
      element.before(this.pleatLine(row!, index));
    });
    // Only once the last part is the one open (or the lead shown with the heading), not while earlier parts remain.
    const end = own.at(-1);
    if (end && (end.row.id === open!.id || end.row.id === lead)) this.addSectionEnd(open, end.index);
  }

  /** One line for a folded part, named as in Contents; choosing it opens the part. */
  private pleatLine(row: OutlineRow, index: number) {
    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'fold';
    const label = document.createElement('span');
    label.className = 'fold-label';
    const hint = document.createElement('span');
    hint.className = 'sr-only';
    hint.textContent = 'Folded part: ';
    label.append(hint, row.label);
    fold.append(label);
    fold.addEventListener('click', () => this.view.open(index));
    this.added.push(fold);
    return fold;
  }

  /** After the open section's last block, the next section and Continue, as at the end of a video's part. */
  private addSectionEnd(open: OutlineRow | undefined, last: number | undefined) {
    if (!open || last === undefined) return;
    const next = this.rows.findIndex((row, index) => index > last && row && row.section !== open.section);
    if (next < 0) return;
    const end = document.createElement('div');
    end.className = 'section-end';
    const kicker = document.createElement('span');
    kicker.className = 'kicker';
    kicker.textContent = 'Section done · next up';
    const name = document.createElement('span');
    name.className = 'up-next';
    const { sectionNumber, sectionTitle, sectionLabel } = this.rows[next]!;
    if (sectionNumber && sectionTitle) {
      const number = document.createElement('span');
      number.className = 'number';
      number.textContent = `${sectionNumber} `;
      name.append(number, sectionTitle);
    } else name.textContent = sectionLabel;
    const go = document.createElement('button');
    go.type = 'button';
    go.textContent = 'Continue';
    go.setAttribute('aria-label', `Continue to ${this.rows[next]!.sectionLabel}`);
    go.addEventListener('click', () => this.view.continueTo(next));
    end.append(kicker, name, go);
    this.view.elements[last].after(end);
    this.added.push(end);
  }

  /**
   * Headings carry their Contents number ("2.2 Dyslexia in adults"), as the folded parts beside
   * them do, so the part being read is placed in its section. Only a row's own heading: not the
   * page title or a lesser heading the row takes in, nor a heading the text already numbers.
   */
  private numberHeadings() {
    const plain = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/[.:]$/, '').toLowerCase();
    this.view.elements.forEach((element, index) => {
      const text = element.querySelector<HTMLElement>('.block-text');
      const block = this.view.blocks[index];
      if (!text || !block.heading) return;
      const row = this.rows[index];
      const own = row?.number && row.title && plain(row.title) === plain(block.text);
      if (own && !/^\s*\d+(\.\d+)*\.?\s/.test(block.text)) text.dataset.number = row.number;
      else delete text.dataset.number;
    });
  }
}
