// The side panel talks to the page through one long-lived port per tab. The port closing (panel
// closed, page unloaded) clears everything Pleat Reader drew on the page. When the panel says it is
// going `away` to another tab first, the page keeps its reading mode for the panel's return.
// Pleat Reader's own PDF tab (an extension page, with no content script) takes the same port:
// tabs.connect reaches the extension page in that tab, and no other.
import type { Point } from '../ai/points';
import type { MapBlock, ParsedMap } from '../map';

export interface PageContents {
  kind: 'web' | 'video' | 'pdf';
  /** The document's address: its Split with AI parts are kept by it. */
  url: string;
  map: ParsedMap;
  /** Videos: the start time of every sentence, in seconds. */
  times?: number[];
}

export type PanelToPage =
  /** The panel is leaving for another tab (or reading this one again): keep the session for its return. */
  | { type: 'away' }
  | { type: 'go'; id: string }
  /** Outline a sentence range on the page (pointing at a row, including suggested AI parts not applied yet). */
  | { type: 'preview'; range?: { from: number; to: number } }
  | { type: 'step'; delta: 1 | -1 }
  | { type: 'read' }
  | { type: 'reader'; on: boolean }
  /** Read on page: the pill, click a paragraph to read, Read selection. Off until turned on. */
  | { type: 'page'; on: boolean }
  | { type: 'blocks'; blocks: MapBlock[] }
  | { type: 'pause-at-end'; on: boolean }
  /** Whether Points can be offered: false when AI is off in Reading settings. */
  | { type: 'ai'; on: boolean }
  | { type: 'points'; id: number; reply: PointsReply }
  /** A paragraph of auto-captions with punctuation; without `text`, it stays as captioned. `everywhere`: stop asking. */
  | { type: 'punctuated'; id: number; text?: string; where?: 'device' | 'cloud'; everywhere?: boolean };

export type PageToPanel =
  | { type: 'hello'; version: string; pdf: boolean }
  /** Slow steps before the contents arrive: a video's captions, then its rows; a PDF being read. */
  | { type: 'loading'; step: 'captions' | 'contents' | 'pdf' }
  | { type: 'contents'; contents: PageContents }
  | { type: 'no-contents'; reason: 'no-text' | 'no-captions' | 'not-ready' | 'video-feed' | 'no-pdf' }
  /** `current` is the picked row; `position` is where the reader is (in view, or being read). */
  | { type: 'state'; current?: string; position?: string; reading: boolean; reader: boolean; page: boolean }
  /** Points for one paragraph: the AI runs in the panel, where the browser's AI and the Gemini key are. */
  | { type: 'points'; id: number; text: string; language: string }
  | { type: 'points-cancel'; id: number }
  /** Punctuation for a paragraph of auto-captions in Reader view, also run by the panel's AI. */
  | { type: 'punctuate'; id: number; text: string; language: string }
  | { type: 'punctuate-cancel'; id: number };

/**
 * `working` may repeat with the on-device model's download progress, 0–1. `short`: the paragraph is
 * already one point. `failed` with `everywhere`: no paragraph will get points (AI off, no key, offline).
 */
export type PointsReply =
  | { state: 'working'; download?: number }
  | { state: 'done'; points: Point[]; where: 'device' | 'cloud' }
  | { state: 'short'; message: string }
  | { state: 'failed'; message: string; everywhere?: boolean };

/** The name of the port the side panel opens to a tab. */
export const PANEL_PORT = 'pleat-panel';
