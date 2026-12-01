// A PDF's pages as Reader view blocks: each page's preview, its text and its embedded images.
import { bodyTextSize, type OutlineEntry, type PdfBlock, pdfBlocks, type PdfTextItem, rankHeadings } from './blocks';

/** What was read from one page of a PDF, before it becomes reader blocks. */
export interface PdfPage {
  /** From 1. */
  number: number;
  items: PdfTextItem[];
  language: string;
  /** Images embedded in the page. */
  pictures: Blob[];
  /** A picture of the whole page, for a page drawn rather than written (a scan, a chart). */
  preview?: Blob;
  /** The page needed a preview, but drawing it failed. */
  previewFailed: boolean;
}

export interface DocumentBlocks {
  blocks: PdfBlock[];
  /** The status line once the document is ready. */
  notice: string;
}

/**
 * Turns the pages of a PDF into reader blocks. Each page gives its preview first, then its text, then its embedded
 * images; pages with none of these are skipped, and a note at the top says how many.
 */
export function documentBlocks(pages: PdfPage[], outline: OutlineEntry[]): DocumentBlocks {
  // Headings and their levels are judged across the whole document: its body text size, its bookmarks.
  const bodySize = bodyTextSize(pages.flatMap(page => page.items));
  const used = new Set<OutlineEntry>();
  const blocks: PdfBlock[] = [];
  let emptyPages = 0;
  let imageOnlyPages = 0;
  for (const page of pages) {
    const text = pdfBlocks(page.items, page.language, { bodySize, outline, used, page: page.number });
    const pictures = pictureBlocks(page);
    if (!text.length && !pictures.length && !page.preview) {
      emptyPages++;
      continue;
    }
    if (!text.length) imageOnlyPages++;
    blocks.push(...previewBlocks(page), ...text, ...pictures);
  }
  rankHeadings(blocks);
  if (!blocks.length)
    throw new Error('No readable text or images found in this PDF. Try opening the original file in your browser.');
  if (emptyPages) blocks.unshift(skippedPagesNote(emptyPages));
  const failedPreviews = pages.filter(page => page.previewFailed).length;
  return { blocks, notice: readyNotice(imageOnlyPages, emptyPages, failedPreviews) };
}

function previewBlocks({ number, preview }: PdfPage): PdfBlock[] {
  if (!preview) return [];
  const label = `Original PDF page ${number}`;
  return [
    {
      text: label,
      heading: false,
      imageOnly: true,
      page: number,
      language: navigator.language,
      image: { source: preview, alt: label },
    },
  ];
}

function pictureBlocks({ number, pictures }: PdfPage): PdfBlock[] {
  return pictures.map((source, index) => ({
    text: `Image ${index + 1} on page ${number}`,
    heading: false,
    imageOnly: true,
    page: number,
    language: navigator.language,
    image: { source, alt: `Embedded image ${index + 1} on PDF page ${number}` },
  }));
}

function skippedPagesNote(emptyPages: number): PdfBlock {
  return {
    text: `${emptyPages} pages had no readable text and were skipped.`,
    heading: false,
    note: true,
    language: navigator.language,
  };
}

function readyNotice(imageOnlyPages: number, emptyPages: number, failedPreviews: number): string {
  let notice = 'PDF ready. Choose another document to read next.';
  if (imageOnlyPages)
    notice = `${imageOnlyPages} page(s) contain images without selectable text. You can view them here; to read their words aloud, use a PDF app’s text recognition feature and open the searchable copy.`;
  else if (emptyPages) notice = `${emptyPages} blank page(s) were skipped.`;
  if (failedPreviews) notice += ` Pictures on ${failedPreviews} page(s) could not be displayed.`;
  return notice;
}
