// Reader view's View menu. Its header button shows a book and the view in use ("Pleat · Blocks ▾";
// screen readers hear "View: Pleat, Blocks") and opens a short list: Pleat, which folds by Contents,
// then how to read, Blocks or Scroll (the two combine), each with a line saying what it does, as
// "Pleat" means little on its own, and Show images where the page has images (not on a video).
// Theme, reading text, read aloud and fading are shared, in the side panel's Reading settings.
// Styles come from TOOLBAR_STYLE (.panel).
import { normalizeSettings, type Settings } from '../shared/settings';

/** Reader view layouts: how you read, as [setting, name, what it does]. */
const LAYOUTS = [
  ['blocks', 'Blocks', 'One block at a time'],
  ['scroll', 'Scroll', 'Free scrolling, like a page'],
] as const satisfies readonly (readonly [Settings['readerLayout'], string, string])[];

/** Header buttons: Points (hidden until AI is on), the View menu, and Close. */
export const READER_HEADER_BUTTONS = `<button class="view-button" aria-label="View: Pleat, Blocks" aria-expanded="false" aria-controls="reader-settings" title="Change how Reader view lays out the text"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v15M12 5C9 3 5 3 2 4v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Z"/></svg><span class="view-name">Pleat · Blocks</span><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button><button class="close icon-btn" aria-label="Close Reader view and turn off Pleat Reader" title="Close · Turn off Pleat Reader">Close</button>`;

export const READER_SETTINGS_STYLE = `
  .view-button { display:inline-flex; align-items:center; gap:6px; height:44px; margin-right:4px; padding:0 12px 0 14px; border:1px solid var(--u-control); border-radius:12px; background:transparent; color:var(--u-ink); font:inherit; font-size:14px; }
  .view-button:hover,.view-button[aria-expanded='true'] { background:var(--u-tint); color:var(--u-ink); }
  @media (max-width:560px) { .view-button { padding:0 10px; } }
  header .close { color:var(--u-muted); border-radius:12px; }
  .settings { position:absolute; z-index:5; top:64px; right:16px; width:min(280px,calc(100vw - 32px)); max-height:calc(100vh - 160px); overflow:auto; gap:4px; padding:8px; }
  .layouts { display:grid; gap:2px; margin:0; padding:0; border:0; }
  .layouts legend { padding:10px 10px 2px; font-size:12px; color:var(--u-muted); }
  .settings .fold-choice { border-bottom:1px solid var(--u-line); border-radius:12px 12px 0 0; padding-bottom:12px; margin-bottom:4px; }
  .layouts label,.settings .images { display:flex; align-items:flex-start; gap:10px; padding:10px; border-radius:12px; cursor:pointer; }
  .layouts label:hover,.settings .images:hover { background:var(--u-tint); }
  .layouts input,.fold-choice input { margin:2px 0 0; width:16px; height:16px; accent-color:var(--u-accent); }
  .layouts span,.fold-choice span { display:grid; gap:2px; }
  .layouts small,.fold-choice small { color:var(--u-muted); font-size:12px; }
  .settings .images { justify-content:space-between; align-items:center; margin-top:4px; border-top:1px solid var(--u-line); border-radius:0 0 12px 12px; padding-top:12px; }
  .settings .images[hidden] { display:none; }
`;

export const READER_SETTINGS_HTML = `<section class="settings panel" id="reader-settings" aria-label="View" hidden>
        <div class="layouts"><label class="fold-choice"><input class="reader-fold" type="checkbox"><span><span>Pleat</span><small>Fold by Contents: one section open, its parts folded</small></span></label></div>
        <fieldset class="layouts"><legend>Read</legend>${LAYOUTS.map(([value, name, hint]) => `<label><input type="radio" name="reader-layout" value="${value}"><span><span>${name}</span><small>${hint}</small></span></label>`).join('')}</fieldset>
        <label class="images"><span>Show images</span><input class="reader-images" type="checkbox"></label>
      </section>`;

/** Wires the View menu: each choice saves its setting; clicks outside close it. */
export class ReaderSettings {
  readonly panel: HTMLElement;
  readonly toggle: HTMLButtonElement;

  constructor(
    private readonly root: ShadowRoot,
    save: (patch: Partial<Settings>) => void,
    /** False on a video, whose transcript has no images to show or hide. */
    images = true,
  ) {
    this.panel = root.querySelector('.settings')!;
    this.toggle = root.querySelector('.view-button')!;
    this.toggle.addEventListener('click', () => this.open());
    root.addEventListener('pointerdown', event => {
      if (this.panel.hidden) return;
      const path = event.composedPath();
      if (!path.includes(this.panel) && !path.includes(this.toggle)) this.open(false);
    });
    // On a video the player beside the Reader is the page itself, outside the Reader's root.
    document.addEventListener('pointerdown', this.outside, true);
    for (const radio of root.querySelectorAll<HTMLInputElement>("input[name='reader-layout']"))
      radio.addEventListener('change', () =>
        save({
          readerLayout: normalizeSettings({ readerLayout: radio.value }).readerLayout,
        }),
      );
    const fold = root.querySelector<HTMLInputElement>('.reader-fold')!;
    fold.addEventListener('input', () => save({ readerFold: fold.checked }));
    const showImages = root.querySelector<HTMLInputElement>('.reader-images')!;
    showImages.closest<HTMLElement>('.images')!.hidden = !images;
    showImages.addEventListener('input', () => save({ showImages: showImages.checked }));
  }

  destroy() {
    document.removeEventListener('pointerdown', this.outside, true);
  }

  open(open = this.panel.hidden) {
    this.panel.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
  }

  /** Shows the saved values in the panel's controls. */
  sync(settings: Settings) {
    const root = this.root;
    for (const radio of root.querySelectorAll<HTMLInputElement>("input[name='reader-layout']"))
      radio.checked = radio.value === settings.readerLayout;
    root.querySelector<HTMLInputElement>('.reader-fold')!.checked = settings.readerFold;
    const name = viewName(settings);
    root.querySelector('.view-name')!.textContent = name;
    this.toggle.setAttribute('aria-label', `View: ${name.replace(' · ', ', ')}`);
    root.querySelector<HTMLInputElement>('.reader-images')!.checked = settings.showImages;
  }

  private outside = (event: PointerEvent) => {
    if (!this.panel.hidden && !event.composedPath().includes(this.root.host)) this.open(false);
  };
}

/** The View menu button's name: Pleat when folding, then the layout. */
function viewName(settings: Pick<Settings, 'readerFold' | 'readerLayout'>) {
  const layout = LAYOUTS.find(([value]) => value === settings.readerLayout)![1];
  return settings.readerFold ? `Pleat · ${layout}` : layout;
}
