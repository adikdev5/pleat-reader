// The side panel's icons, each drawn once: SVG shapes on a 24-unit grid, stroked in the text color.
// Icon.svelte draws them; a filled part says fill="currentColor" stroke="none" itself.

/** A screen: the page as it is, with no reading mode on. */
export const SCREEN = '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/>';
/** A web page with one block lit: reading on the site itself, the rest dimmed. */
export const ON_PAGE =
  '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18"/><rect x="6" y="11" width="12" height="5" rx="1" fill="currentColor" stroke="none"/>';
/** An open book: Reader view. */
export const BOOK = '<path d="M12 5v15M12 5C9 3 5 3 2 4v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Z"/>';
export const CLOSE = '<path d="M6 6l12 12M18 6 6 18"/>';
/** Sliders: Reading settings. */
export const SLIDERS =
  '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>';
export const PAUSE =
  '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>';
export const CHEVRON_LEFT = '<path d="M15 18l-6-6 6-6"/>';
export const CHEVRON_DOWN = '<path d="M6 9l6 6 6-6"/>';
export const CHEVRON_UP = '<path d="M6 15l6-6 6 6"/>';
export const SUN =
  '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>';
export const MOON = '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>';
/** A half-filled circle: the theme, and Auto, which follows the system's light or dark. */
export const CONTRAST =
  '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" stroke="none"/>';
/** A T: reading text. */
export const TEXT = '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>';
export const SPEAKER = '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>';
/** A frame with one block lit inside: dimming the rest of the page. */
export const DIM =
  '<rect x="3" y="3" width="18" height="18" rx="3"/><rect x="7" y="9" width="10" height="6" rx="1.5" fill="currentColor" stroke="none"/>';
export const LIST = '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>';
export const WARNING = '<path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17h.01"/>';
/** Rays: Split with AI, where the AI's own logo isn't shown. */
export const SPLIT =
  '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>';
/** Lines with one word marked: read aloud highlights word by word. */
export const WORD_MARK =
  '<path d="M3 6h18M3 18h11M3 12h3M18 12h3"/><rect x="8.5" y="9" width="7" height="6" rx="1.5" fill="currentColor" stroke="none"/>';
/** Lines with one whole line marked: read aloud highlights the sentence. */
export const SENTENCE_MARK =
  '<path d="M3 6h18M3 18h11"/><rect x="3" y="9" width="18" height="6" rx="1.5" fill="currentColor" stroke="none"/>';
