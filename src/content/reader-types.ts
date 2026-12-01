/** What Reader view shows: a page's, a PDF's or a video transcript's blocks, and the video it follows. */

export interface ReaderBlock {
  text: string;
  heading: boolean;
  language: string;
  image?: { source: string | Blob; alt: string };
  imageOnly?: boolean;
  marker?: string;
  rows?: {
    text: string;
    header: boolean;
    colspan: number;
    rowspan: number;
    /** The page's own column alignment. */
    align?: 'left' | 'center' | 'right';
    /** The cell's text with its inline formatting; joined, they are `text`. */
    parts?: InlinePart[];
  }[][];
  /** How many leading rows are the table's header. */
  headRows?: number;
  caption?: string;
  /** A video's paragraph: when it is said ("1:06"), shown above its text. */
  stamp?: string;
}

/** A run of table-cell text and how the page formats it. Never HTML: only these few kinds survive. */
export interface InlinePart {
  text: string;
  tag?: 'sup' | 'sub' | 'b' | 'i' | 'br';
}

/**
 * A video read in Reader view. Its transcript is the blocks; the video plays at the top, in the
 * space the Reader leaves under its header. The Reader follows playback (the paragraph being said
 * is selected, its word or line marked) and moving to a paragraph plays the video from there.
 * The play bar drives the video; read-aloud is off, as the video has its own voice.
 */
export interface ReaderVideo {
  /** Where each block starts, in seconds; a heading, where its part starts. */
  times: number[];
  /** Each block's pieces (words or lines) as said: where each starts in the block's text, and when. */
  marks: { offset: number; time: number }[][];
  /** YouTube's player, which sits in the space above the transcript. */
  player: () => Element | null | undefined;
  /** Moves the video to `time`; with `play`, plays it from there. */
  seek(time: number, play?: boolean): void;
  /** Plays or pauses the video. */
  toggle(): void;
  /** The video's length in seconds (NaN until it is known). */
  duration(): number;
  /** Shown small (more room for the text), or at its usual size. */
  small: boolean;
  setSmall(small: boolean): void;
  /** Small, it floats in the corner beside the text (this high) when there is room there, or sits above the text. */
  setCorner(corner: boolean, height: number): void;
}

/** Where a block sits in the side panel's Contents: its row (a part, or a section's own text) and section. */
export interface OutlineRow {
  id: string;
  section: string;
  label: string;
  sectionLabel: string;
  /** The section's number and bare title, shown apart where the number must not read as part of the name. */
  sectionNumber?: string;
  sectionTitle?: string;
  /** The same for the part, when the row is a part of its section. */
  number?: string;
  title?: string;
}
