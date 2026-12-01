/** One unit of source text, in reading order. Adapters build these from pages, PDFs and captions. */
export interface SourceBlock {
  text: string;
  kind: 'heading' | 'paragraph' | 'list-item';
  /** Headings only: 1–6. */
  level?: number;
  /** List items only: true inside a numbered list. */
  ordered?: boolean;
  language: string;
  /** PDFs only: the page the block starts on. */
  page?: number;
}

export interface Sentence {
  order: number;
  text: string;
  source: number;
  language: string;
}

/** A row in Contents. Ranges are inclusive sentence orders. */
export interface MapBlock {
  id: string;
  title: string;
  /** True only for names an AI wrote. Rules always name rows with source text. */
  titleIsGenerated: boolean;
  /** A heading starts this row, so AI must keep its edge and its name. */
  fromHeading: boolean;
  from: number;
  to: number;
  parentId?: string;
  by: 'rules' | 'ai';
  page?: number;
  /** AI rows whose range was not a row before. */
  isNew?: boolean;
}

/** Why a map is rough. `no-punctuation`: text like auto-captions, where sentences can't be found until transcript cleanup restores them. */
export type RoughReason = 'no-headings' | 'long-sections' | 'no-punctuation';

export interface ParsedMap {
  /** The document's name (its h1 or page title). Not a row. */
  title: string;
  sentences: Sentence[];
  blocks: MapBlock[];
  rough: boolean;
  roughReason?: RoughReason;
  language: string;
}
