// Reader view's frame: the header, Reading settings, rails, stage and play bar, and the running head.
import { LOGO } from './logo';
import { READER_HEADER_BUTTONS, READER_SETTINGS_HTML } from './reader-settings';
import { READER_STYLE } from './reader-style';

/** Reader view's frame: header, settings, rail, stage and play bar. Blocks are added to the stage. */
export const READER_HTML = `<style>${READER_STYLE}</style><div class="reader" role="dialog" aria-modal="true" aria-label="Pleat Reader reader view">
      <header><span class="title"></span>${READER_HEADER_BUTTONS}</header>
      ${READER_SETTINGS_HTML}
      <nav class="rail" aria-label="Position in document. Arrow keys preview, Enter jumps."></nav>
      <div class="part-rail" hidden></div>
      <span class="rail-label" aria-hidden="true" hidden></span>
      <div class="peek" hidden></div>
      <div class="stage" tabindex="0" aria-label="Reading blocks. Scroll or use arrow keys to move."></div>
      <footer><div class="pill" role="group" aria-label="Playback"><button class="previous icon-btn" title="Previous paragraph (↑)">Previous</button><button class="play icon-btn accent">Pause</button><button class="next icon-btn" title="Next paragraph (↓)">Next</button><span class="divider listen" aria-hidden="true"></span><button class="tts listen icon-btn" role="switch" aria-label="Text to speech" aria-checked="true">TTS: On</button><button class="auto-next listen icon-btn labeled" role="switch" aria-label="Auto-next paragraph" aria-checked="true">Auto-next</button><span class="divider" aria-hidden="true"></span><span class="status" role="status"></span></div></footer>
    </div>`;

/** The running head: the logo, the page title, and the section being read (returned, for Pleat to fill in). */
export function buildTitle(root: ShadowRoot) {
  const title = root.querySelector('.title')!;
  const brand = document.createElement('span');
  brand.className = 'brand';
  brand.title = 'Pleat Reader';
  brand.innerHTML = LOGO;
  const pageTitle = document.createElement('span');
  pageTitle.className = 'page-title';
  pageTitle.textContent = document.title;
  const sectionLabel = document.createElement('span');
  sectionLabel.className = 'section-name';
  sectionLabel.hidden = true;
  title.append(brand, pageTitle, sectionLabel);
  return sectionLabel;
}
