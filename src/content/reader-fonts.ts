// The fonts drawn on web pages. Lexend is the UI's font and the default reading font, so every view loads it;
// the other reading fonts are added only once chosen, and each file downloads only when its characters or italics appear.
import type { Settings } from '../shared/settings';

const RANGES = {
  latin:
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
};

const FILES = {
  atkinson: { family: 'PleatAtkinson', file: 'AtkinsonHyperlegibleNext', weight: '200 800' },
  literata: { family: 'PleatLiterata', file: 'Literata', weight: '200 900' },
};

/** The .block text styles for each font: Lexend's extra letter and word spacing would crowd the other two apart. */
export const READER_FONT_STYLE = `
  .reader[data-font='atkinson'] .block { font-family:PleatAtkinson,'Atkinson Hyperlegible Next',system-ui,sans-serif; letter-spacing:0; }
  .reader[data-font='literata'] .block { font-family:PleatLiterata,Literata,Georgia,serif; letter-spacing:0; word-spacing:0; --leading:1.65; }
  .block::after { font-family:PleatLexend,Lexend,system-ui,sans-serif; }
`;

/** Adds a font's faces to the page; they load on first use. Returns the faces, for removal on close. */
export function addReaderFont(font: Exclude<Settings['readerFont'], 'lexend'>, onLoad: () => void): FontFace[] {
  const { family, file, weight } = FILES[font];
  const faces = (['normal', 'italic'] as const).flatMap(style =>
    (['latin', 'latin-ext'] as const).map(
      subset =>
        new FontFace(
          family,
          `url("${chrome.runtime.getURL(`fonts/${file}-${subset}-${style}.woff2`)}") format("woff2")`,
          {
            style,
            weight,
            unicodeRange: RANGES[subset],
            display: 'swap',
          },
        ),
    ),
  );
  for (const face of faces) {
    document.fonts.add(face);
    void face.loaded.then(onLoad, () => {});
  }
  return faces;
}

/**
 * Lexend, as PleatLexend: added to the page once it has loaded, if `host` is still on the page, then `onLoad`
 * runs. Returns the face, for removal on close.
 */
export function loadLexend(host: HTMLElement, onLoad?: () => void): FontFace {
  const face = new FontFace('PleatLexend', `url("${chrome.runtime.getURL('fonts/Lexend.ttf')}")`, {
    weight: '100 900',
  });
  void face
    .load()
    .then(loaded => {
      if (!host.isConnected) return;
      document.fonts.add(loaded);
      onLoad?.();
    })
    .catch(() => {});
  return face;
}
