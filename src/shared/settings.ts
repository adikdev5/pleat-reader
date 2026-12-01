// Reading settings: what they are, their defaults, and how saved values are read and checked.

export interface Settings {
  showImages: boolean;
  enabled: boolean;
  ttsEnabled: boolean;
  voiceURI: string;
  dimOpacity: number;
  /** Reader view and Read along fade the paragraphs not being read; off, every paragraph stays full strength. */
  fadeOthers: boolean;
  delayMs: number;
  targetMode: 'auto' | 'block' | 'card';
  readingMode: 'block' | 'reader';
  readerLayout: 'blocks' | 'scroll';
  readerFont: 'lexend' | 'atkinson' | 'literata';
  fontSize: number;
  speechRate: number;
  autoAdvance: boolean;
  /** Pleat: Reader view folds by Contents (one section open, its parts folded), with either layout. */
  readerFold: boolean;
  theme: 'auto' | 'light' | 'dark';
  /** What read aloud marks: each word, or the sentence. Automatic marks sentences for voices that
   * send no word timing (Chrome's Google voices) and words for the rest, until the reader picks one. */
  highlight: 'auto' | 'word' | 'sentence';
  /** Number badges in Contents and section numbers in Reader view. */
  sectionNumbers: boolean;
}

/** Reader view text fonts, as [setting, label]. */
export const READER_FONTS = [
  ['lexend', 'Lexend'],
  ['atkinson', 'Atkinson'],
  ['literata', 'Literata'],
] as const satisfies readonly (readonly [Settings['readerFont'], string])[];
export const DEFAULTS: Settings = {
  showImages: true,
  enabled: false,
  ttsEnabled: true,
  voiceURI: '',
  dimOpacity: 0.8,
  fadeOthers: false,
  delayMs: 1200,
  targetMode: 'auto',
  readingMode: 'block',
  readerLayout: 'blocks',
  readerFold: true,
  readerFont: 'lexend',
  fontSize: 24,
  speechRate: 1,
  autoAdvance: true,
  theme: 'auto',
  highlight: 'auto',
  sectionNumbers: true,
};

export function normalizeSettings(data: Record<string, unknown>): Settings {
  const number = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  return {
    showImages: data.showImages !== false,
    enabled: data.enabled === true,
    ttsEnabled: data.ttsEnabled !== false,
    voiceURI: typeof data.voiceURI === 'string' ? data.voiceURI : '',
    dimOpacity: number(data.dimOpacity, DEFAULTS.dimOpacity, 0, 0.95),
    delayMs: number(data.delayMs, DEFAULTS.delayMs, 500, 3000),
    targetMode: data.targetMode === 'block' || data.targetMode === 'card' ? data.targetMode : 'auto',
    readingMode: data.readingMode === 'reader' ? 'reader' : 'block',
    fadeOthers: data.fadeOthers === true,
    // Pleat was once a third layout; saved as such, it reads as Blocks with folding on (the default).
    readerLayout: data.readerLayout === 'scroll' ? 'scroll' : 'blocks',
    readerFold: data.readerFold !== false,
    readerFont: data.readerFont === 'atkinson' || data.readerFont === 'literata' ? data.readerFont : 'lexend',
    fontSize: number(data.fontSize, DEFAULTS.fontSize, 16, 40),
    speechRate: number(data.speechRate, DEFAULTS.speechRate, 0.5, 2),
    autoAdvance: data.autoAdvance !== false,
    theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : 'auto',
    sectionNumbers: data.sectionNumbers !== false,
    highlight: data.highlight === 'word' || data.highlight === 'sentence' ? data.highlight : 'auto',
  };
}

export async function readSettings(): Promise<Settings> {
  // Saved values can be anything an older version wrote, so they are read untyped and checked.
  const data = await chrome.storage.local.get<Record<string, unknown>>({ ...DEFAULTS });
  return normalizeSettings(data);
}
