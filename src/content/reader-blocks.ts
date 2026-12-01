// One Reader view block as DOM: its text as word spans, a table as the page showed it, a list marker,
// an image, and a video paragraph's time. Each word span's data-start is the word's offset in the
// block's text, which is how read-aloud and video captions find the word being said.
import type { InlinePart, ReaderBlock } from './reader-types';

export interface RenderedBlock {
  element: HTMLDivElement;
  /** An object URL made for the block's image, to revoke when the Reader closes. */
  imageUrl?: string;
}

type TableCell = NonNullable<ReaderBlock['rows']>[number][number];

/** A video paragraph's time is a button that plays from there; the triangle says so. */
export const PLAY_ICON =
  '<svg width="7" height="8" viewBox="0 0 7 8" aria-hidden="true"><path d="M0 0L7 4L0 8Z" fill="currentColor"/></svg>';

/**
 * Builds a block's element. `playFrom` runs when its video time is pressed. Enter and space on the
 * focused block click it; the caller decides what a click does.
 */
export function renderBlock(block: ReaderBlock, index: number, total: number, playFrom: () => void): RenderedBlock {
  const element = document.createElement('div');
  element.className = `block${block.heading ? ' heading' : ''}`;
  element.lang = block.language;
  element.tabIndex = -1;
  element.setAttribute('aria-label', `Reading block ${index + 1} of ${total}`);
  const words = new WordWriter(block.language);
  if (block.rows) {
    // A table keeps a table's look: page-sized type and whole words, scrolling sideways if
    // wide, instead of the reading size squeezed into narrow columns.
    element.classList.add('table');
    element.append(renderTable(block, words));
  } else if (!block.imageOnly) renderText(element, block, words, playFrom);
  let imageUrl: string | undefined;
  if (block.image) {
    const figure = document.createElement('figure');
    const image = document.createElement('img');
    if (typeof block.image.source === 'string') image.src = block.image.source;
    else {
      image.src = URL.createObjectURL(block.image.source);
      imageUrl = image.src;
    }
    image.alt = block.image.alt;
    image.loading = 'lazy';
    figure.append(image);
    element.append(figure);
  }
  element.addEventListener('keydown', event => {
    // Buttons inside the block (its Points tab, the points' close) keep Enter and space.
    if (event.target !== element) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      element.click();
    }
  });
  return { element, imageUrl };
}

/** Writes a block's whole text as word spans and the gaps between them, as `renderBlock` does. */
export function writeWords(parent: HTMLElement, text: string, language: string) {
  new WordWriter(language).write(parent, text);
}

/** Writes text as word spans and the gaps between them, counting offsets through the block's text. */
class WordWriter {
  /** Where the next text starts in the block's text. */
  offset = 0;

  constructor(private language: string) {}

  /** Appends `text`, then counts one space after it, as the block's text joins its pieces. */
  write(parent: HTMLElement, text: string) {
    for (const part of new Intl.Segmenter(this.language, {
      granularity: 'word',
    }).segment(text)) {
      if (part.isWordLike) {
        const word = document.createElement('span');
        word.dataset.start = String(this.offset + part.index);
        word.textContent = part.segment;
        parent.append(word);
      } else {
        // The space or punctuation between words, so a sentence being read is marked as one band.
        const gap = document.createElement('span');
        gap.dataset.gap = '';
        gap.textContent = part.segment;
        parent.append(gap);
      }
    }
    this.offset += text.length + 1;
  }
}

function renderTable(block: ReaderBlock, words: WordWriter) {
  const table = document.createElement('table');
  // Offsets follow the block's text: the caption, then each cell's runs, one space between cells.
  if (block.caption) words.write(table.createCaption(), block.caption);
  const head = block.headRows ? table.createTHead() : undefined;
  const body = table.createTBody();
  block.rows!.forEach((row, rowIndex) => {
    const tr = (head && rowIndex < block.headRows! ? head : body).insertRow();
    for (const cell of row) tr.append(renderCell(cell, words));
  });
  return table;
}

function renderCell(cell: TableCell, words: WordWriter) {
  const td = document.createElement(cell.header ? 'th' : 'td');
  td.colSpan = cell.colspan;
  td.rowSpan = cell.rowspan;
  if (cell.align) td.style.textAlign = cell.align;
  if (cell.parts?.length) writeRuns(td, cell.parts, words);
  else if (cell.text) words.write(td, cell.text);
  return td;
}

/** A cell's formatted runs (bold, superscript, line breaks…), back to back, then the space before the next cell. */
function writeRuns(td: HTMLTableCellElement, runs: InlinePart[], words: WordWriter) {
  for (const run of runs) {
    if (run.tag === 'br') {
      td.append(document.createElement('br'));
      words.offset += 1;
      continue;
    }
    const target = run.tag ? document.createElement(run.tag) : td;
    words.write(target, run.text);
    // write() counts a space after each run; runs inside a cell sit back to back.
    words.offset -= 1;
    if (target !== td) td.append(target);
  }
  words.offset += 1;
}

function renderText(element: HTMLElement, block: ReaderBlock, words: WordWriter, playFrom: () => void) {
  if (block.stamp) {
    // The time plays the video from this paragraph, even the one being said.
    const stamp = document.createElement('button');
    stamp.type = 'button';
    stamp.className = 'stamp';
    stamp.tabIndex = -1;
    stamp.innerHTML = PLAY_ICON;
    stamp.append(block.stamp);
    stamp.setAttribute('aria-label', `Play from ${block.stamp}`);
    stamp.title = `Play from ${block.stamp}`;
    stamp.addEventListener('click', event => {
      event.stopPropagation();
      playFrom();
    });
    element.append(stamp);
  }
  const content = document.createElement(block.heading ? 'h2' : 'div');
  content.className = 'block-text';
  content.style.cssText = 'font:inherit;margin:0';
  if (block.marker) {
    element.classList.add('list-content');
    const marker = document.createElement('span');
    marker.className = 'marker';
    marker.textContent = block.marker;
    marker.setAttribute('aria-hidden', 'true');
    element.append(marker);
  }
  words.write(content, block.text);
  element.append(content);
}
