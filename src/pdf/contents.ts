// Contents for a PDF: the map the side panel shows, built from the PDF's blocks.
import { buildRulesMap, type ParsedMap, type SourceBlock } from '../map';
import type { PdfBlock } from './blocks';

export interface PdfContents {
  map: ParsedMap;
  /** Each reader block's first sentence in the map, for its Contents row. An image or note goes with the text before it. */
  sentenceOf: number[];
  /** Each map source block's reader block. */
  readerOf: number[];
}

/** The side panel's Contents for a PDF: bookmarks and headings make the rows, with the page each starts on. */
export function pdfContents(blocks: PdfBlock[], title: string): PdfContents {
  const sources: SourceBlock[] = [];
  const sourceOf: number[] = [];
  const readerOf: number[] = [];
  blocks.forEach((block, index) => {
    if (block.imageOnly || block.note || !block.text.trim()) {
      sourceOf.push(-1);
      return;
    }
    // A heading without a level (found by size beside bookmarks) is shown as a heading but isn't a row.
    const heading = block.heading && block.level !== undefined;
    sourceOf.push(sources.length);
    readerOf.push(index);
    sources.push({
      text: block.text,
      kind: heading ? 'heading' : 'paragraph',
      level: heading ? block.level : undefined,
      language: block.language,
      page: block.page,
    });
  });
  const map = buildRulesMap(sources, title.replace(/\.pdf$/i, ''), { maxRows: Infinity });
  const firstSentence: number[] = [];
  for (const sentence of map.sentences) firstSentence[sentence.source] ??= sentence.order;
  const sentenceOf = blocks.map((_, index) => {
    for (const direction of [-1, 1])
      for (let at = index; at >= 0 && at < blocks.length; at += direction)
        if (sourceOf[at] >= 0 && firstSentence[sourceOf[at]] !== undefined) return firstSentence[sourceOf[at]];
    return -1;
  });
  return { map, sentenceOf, readerOf };
}
