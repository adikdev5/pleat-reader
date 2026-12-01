// On page's view, drawn over the page: the outline round the block being read, its status label,
// the toolbar, and the Points card.
import { tooShortForPoints } from '../ai/short';
import type { Settings } from '../shared/settings';
import { applyTheme, dimOverlay, watchSystemTheme } from '../shared/theme';
import { loadLexend } from './reader-fonts';
import { spotlightHtml } from './spotlight-frame';
import { collectText } from './targets';

const TUCK_AFTER_MS = 6000;
const HINT_MS = 7000;

export class Spotlight {
  readonly host = document.createElement('div');

  private outline: HTMLDivElement;
  private readingStatus: HTMLDivElement;
  private statusLabel: HTMLSpanElement;
  private spinner: HTMLSpanElement;
  private pauseIcon: HTMLSpanElement;
  private readonly highlightName = `pleat-word-${crypto.randomUUID()}`;
  private readonly highlightStyle = document.createElement('style');
  private readonly wordHighlight =
    typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && CSS.highlights ? new Highlight() : undefined;
  private active?: HTMLElement;
  private frame = 0;
  private font?: FontFace;
  private outlineAnimation?: Animation;
  private read: HTMLButtonElement;
  private playback: HTMLDivElement;
  private autoNext: HTMLButtonElement;
  private help: HTMLDivElement;
  private pause: HTMLButtonElement;
  private paused = false;
  private ttsEnabled = true;
  private tts: HTMLButtonElement;
  private hasSelection = false;
  private toolbar: HTMLDivElement;
  private settings: Settings;
  private hovering = false;
  private tuckTimer: ReturnType<typeof setTimeout> | undefined;
  private hintTimer: ReturnType<typeof setTimeout> | undefined;
  private stopWatchingTheme: () => void;
  private pointsToggle: HTMLButtonElement;
  private pointsCard: HTMLElement;
  private pointsHead: HTMLElement;
  private pointsBody: HTMLElement;
  private pointsAvailable = false;
  /** The outlined block is long enough for points: a short one gets no tab. */
  private pointsWorth = false;
  private pointsCopy!: HTMLButtonElement;
  /** Where keyboard focus was before a shortcut moved it into the card; it goes back on close. */
  private pointsReturn?: HTMLElement;

  constructor(
    settings: Settings,
    private actions: {
      read: () => void;
      stop: () => void;
      reader: () => void;
      exit: () => void;
      autoNext: () => void;
      tts: () => void;
      /** The Points tab on the outline, and the card's Close. */
      points?: () => void;
    },
  ) {
    this.settings = settings;
    this.host.dataset.pleatUi = '';
    this.host.style.cssText =
      'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important;';
    const root = this.host.attachShadow({ mode: 'closed' });
    root.innerHTML = spotlightHtml;
    this.outline = root.querySelector('.outline')!;
    this.readingStatus = root.querySelector('.reading-status')!;
    this.statusLabel = root.querySelector('.status')!;
    this.spinner = root.querySelector('.spinner')!;
    this.pauseIcon = root.querySelector('.pause-icon')!;
    this.read = root.querySelector('.read')!;
    this.playback = root.querySelector('.playback')!;
    this.toolbar = root.querySelector('.toolbar')!;
    this.pointsToggle = root.querySelector('.points-toggle')!;
    this.pointsCard = root.querySelector('.points-card')!;
    this.pointsHead = root.querySelector('.points-head')!;
    this.pointsBody = root.querySelector('.points-body')!;
    this.pointsCopy = root.querySelector('.copy-points')!;
    this.tts = root.querySelector('.tts')!;
    this.autoNext = root.querySelector('.auto-next')!;
    this.help = root.querySelector('.help')!;
    this.pause = root.querySelector('.stop')!;
    this.wirePoints(root);
    this.wireToolbar(root);
    window.addEventListener('scroll', this.progress, { passive: true });
    this.selectionControls(false);
    document.documentElement.append(this.host);
    this.addHighlightStyle();
    this.stopWatchingTheme = watchSystemTheme(() => applyTheme(this.host, this.settings));
    this.update(settings);
    this.progress();
    this.showHint();
    this.font = loadLexend(this.host);
  }

  selectionControls(hasTarget: boolean) {
    this.hasSelection = hasTarget;
    this.read.hidden = !this.ttsEnabled || !hasTarget;
    this.read.disabled = !hasTarget;
    this.read.textContent = 'Read selection';
    this.read.title = !this.ttsEnabled ? 'Turn on TTS to read selected text aloud' : 'Read the selected text aloud';
    this.playback.hidden = this.read.hidden && this.pause.hidden;
    if (hasTarget) this.untuck();
  }

  selectionHint() {
    this.help.textContent = 'Text selected · Choose Read selection to hear just those words.';
    this.help.setAttribute('role', 'status');
    this.showHint();
  }

  update(settings: Settings) {
    this.settings = settings;
    applyTheme(this.host, settings);
    this.host.style.setProperty('--dim-overlay', dimOverlay(settings.dimOpacity));
    this.ttsEnabled = settings.ttsEnabled;
    this.tts.setAttribute('aria-checked', String(settings.ttsEnabled));
    this.tts.textContent = `TTS: ${settings.ttsEnabled ? 'On' : 'Off'}`;
    this.tts.title = `Read aloud: ${settings.ttsEnabled ? 'on' : 'off'}`;
    this.selectionControls(this.hasSelection);
    this.autoNext.hidden = !settings.ttsEnabled;
    this.autoNext.setAttribute('aria-checked', String(settings.autoAdvance));
    this.autoNext.textContent = 'Auto-next';
    this.autoNext.title = settings.autoAdvance
      ? 'Auto-next is on: keeps reading the following paragraphs'
      : 'Auto-next is off: stops after each paragraph';
    this.setPaused(this.paused);
  }

  setPaused(paused: boolean) {
    if (paused) this.status('Paused');
    else if (this.paused) this.status('');
    this.paused = paused;
    this.pause.hidden = !this.ttsEnabled || (!this.active && !paused);
    this.playback.hidden = this.read.hidden && this.pause.hidden;
    this.pause.textContent = paused ? 'Resume reading' : 'Stop reading';
    this.pause.setAttribute('aria-pressed', String(paused));
    this.pause.title = this.pause.textContent;
    this.help.textContent = paused
      ? 'Paused · Choose Resume reading or click a paragraph to continue.'
      : !this.ttsEnabled
        ? 'Click any paragraph, or press Alt+↓, to focus it for silent reading.'
        : 'Click any paragraph to start, or press Alt+↓ to step to it. Click it again to pause.';
    if (paused) this.untuck();
    else this.scheduleTuck();
  }

  status(label: string) {
    this.statusLabel.textContent = label;
    this.readingStatus.hidden = !label || !this.active;
    // Waits (countdown, voice startup) share one compact spinner.
    this.spinner.hidden = !label.startsWith('Reading in') && !label.includes('Starting voice');
    this.pauseIcon.hidden = !label.startsWith('Paused');
    // Mirror waits on the outlined block itself, where the reader is looking.
    const cue = label.startsWith('Reading in') ? 'countdown' : label.includes('Starting voice') ? 'voice' : '';
    if (cue === (this.outline.dataset.cue ?? '')) return;
    delete this.outline.dataset.cue;
    if (!cue) return;
    if (cue === 'countdown') {
      const seconds = Number.parseFloat(label.slice('Reading in'.length));
      this.outline.style.setProperty('--wait', `${Number.isFinite(seconds) ? seconds * 1000 : 1000}ms`);
      void this.outline.offsetWidth; // restart the fill animation
    }
    this.outline.dataset.cue = cue;
  }

  show(element?: HTMLElement) {
    const changed = this.active !== element;
    this.active = element;
    if (changed) {
      this.closePoints();
      const reading = element && collectText(element);
      this.pointsWorth = Boolean(reading && !tooShortForPoints(reading.text, reading.language));
    }
    this.pointsToggle.hidden = !element || !this.pointsAvailable || !this.pointsWorth;
    this.status('');
    this.setPaused(this.paused);
    this.highlight();
    cancelAnimationFrame(this.frame);
    this.outlineAnimation?.cancel();
    this.outline.hidden = !element;
    if (element) this.untuck();
    this.draw();
    // Only the border settles into place; page brightness and the opening stay fixed.
    if (changed && element && !this.outline.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.outlineAnimation = this.outline.animate([{ transform: 'scale(1.015)' }, { transform: 'scale(1)' }], {
        duration: 160,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      });
    }
  }

  containsPoint(x: number, y: number) {
    if (!this.active) return true;
    const rect = this.active.getBoundingClientRect();
    return x >= rect.left - 12 && x <= rect.right + 12 && y >= rect.top - 6 && y <= rect.bottom + 6;
  }

  hasTarget() {
    return Boolean(this.active);
  }

  /** Marks the word being read, or the whole sentence being read. */
  highlight(range?: Range) {
    if (!this.wordHighlight) return;
    this.wordHighlight.clear();
    if (range && this.active?.isConnected) {
      this.wordHighlight.add(range);
      CSS.highlights.set(this.highlightName, this.wordHighlight);
    } else {
      CSS.highlights.delete(this.highlightName);
    }
  }

  /** AI is on in Reading settings: the outlined block offers Points. */
  setPointsAvailable(on: boolean) {
    this.pointsAvailable = on;
    this.pointsToggle.hidden = !this.active || !on || !this.pointsWorth;
    if (!on) this.closePoints();
  }

  get pointsOpen() {
    return !this.pointsCard.hidden;
  }

  /** Opens the card beside the outlined block and returns where its points go. With `focus`, keyboard focus moves into it. */
  openPoints(focus = false) {
    this.pointsCard.hidden = false;
    this.pointsToggle.setAttribute('aria-expanded', 'true');
    this.pointsHead.querySelector<HTMLElement>('.ai-tag')!.hidden = true;
    this.pointsCopy.hidden = true;
    this.pointsCopy.textContent = 'Copy';
    this.pointsBody.replaceChildren();
    this.pointsReturn = undefined;
    if (focus) {
      const before = document.activeElement;
      this.pointsReturn = before instanceof HTMLElement && before !== document.body ? before : undefined;
      this.pointsCard.focus({ preventScroll: true });
    }
    return this.pointsBody;
  }

  /** Shows the AI mark once points have arrived, saying where they were written, and Copy. */
  markPoints(tag: HTMLElement) {
    this.pointsHead.querySelector('.ai-tag')!.replaceWith(tag);
    this.pointsCopy.hidden = false;
  }

  closePoints() {
    if (this.pointsCard.hidden) return;
    this.pointsCard.hidden = true;
    this.pointsToggle.setAttribute('aria-expanded', 'false');
    this.pointsBody.replaceChildren();
    this.pointsReturn = undefined;
  }

  destroy() {
    this.highlight();
    this.highlightStyle.remove();
    cancelAnimationFrame(this.frame);
    this.outlineAnimation?.cancel();
    clearTimeout(this.tuckTimer);
    clearTimeout(this.hintTimer);
    this.stopWatchingTheme();
    window.removeEventListener('scroll', this.progress);
    if (this.font) document.fonts.delete(this.font);
    this.host.remove();
  }

  /** The Points tab and the card's Copy and Close; Escape in the card closes it and puts focus back. */
  private wirePoints(root: ShadowRoot) {
    this.pointsToggle.addEventListener('mousedown', event => event.preventDefault());
    this.pointsToggle.addEventListener('click', () => this.actions.points?.());
    root.querySelector('.close-points')!.addEventListener('click', () => this.actions.points?.());
    this.pointsCopy.addEventListener('click', () => this.copyPoints());
    this.pointsCard.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      const back = this.pointsReturn;
      this.actions.points?.();
      (back?.isConnected ? back : this.pointsToggle).focus();
    });
  }

  private copyPoints() {
    const lines = [...this.pointsBody.querySelectorAll('li')].map(item => `• ${item.textContent?.trim()}`);
    void navigator.clipboard.writeText(lines.join('\n')).then(
      () => {
        this.pointsCopy.textContent = 'Copied';
        setTimeout(() => {
          this.pointsCopy.textContent = 'Copy';
        }, 1500);
      },
      () => {
        this.pointsCopy.textContent = "Couldn't copy";
      },
    );
  }

  /** The toolbar's buttons, and tucking it away when the pointer and focus leave. */
  private wireToolbar(root: ShadowRoot) {
    const { actions } = this;
    // These buttons don't take focus from the page on click, so the selection they act on stays.
    this.read.addEventListener('mousedown', event => event.preventDefault());
    this.tts.addEventListener('mousedown', event => event.preventDefault());
    this.tts.addEventListener('click', actions.tts);
    this.autoNext.addEventListener('click', actions.autoNext);
    this.read.addEventListener('click', actions.read);
    this.pause.addEventListener('click', actions.stop);
    root.querySelector('.reader')!.addEventListener('click', actions.reader);
    root.querySelector('.exit')!.addEventListener('click', actions.exit);
    root.querySelector('.tuck')!.addEventListener('click', () => {
      this.untuck();
      root.querySelector<HTMLButtonElement>('.pill button:not([hidden]):not(:disabled)')?.focus();
    });
    this.toolbar.addEventListener('pointerenter', () => {
      this.hovering = true;
      this.untuck();
    });
    this.toolbar.addEventListener('pointerleave', () => {
      this.hovering = false;
      this.scheduleTuck();
    });
    this.toolbar.addEventListener('focusin', () => this.untuck());
    this.toolbar.addEventListener('focusout', () => this.scheduleTuck());
  }

  /**
   * Page text needs a document-level rule; a shadow-root rule cannot style it. Native highlights paint the fill
   * behind the glyphs without changing the DOM.
   */
  private addHighlightStyle() {
    if (!this.wordHighlight) return;
    this.highlightStyle.dataset.pleatUi = '';
    this.highlightStyle.textContent = `::highlight(${this.highlightName}) { background-color:#F4DC9C; color:#1E1D1A; }`;
    document.documentElement.append(this.highlightStyle);
  }

  private progress = () => {
    const range = document.documentElement.scrollHeight - innerHeight;
    const fraction = range > 0 ? Math.min(1, Math.max(0, scrollY / range)) : 0;
    this.host.style.setProperty('--progress', fraction.toFixed(3));
  };

  private showHint() {
    clearTimeout(this.hintTimer);
    if (!this.help.textContent) return;
    this.help.classList.add('visible');
    this.untuck();
    this.hintTimer = setTimeout(() => {
      this.help.classList.remove('visible');
      this.scheduleTuck();
    }, HINT_MS);
  }

  private untuck() {
    clearTimeout(this.tuckTimer);
    this.toolbar.classList.remove('tucked');
    this.scheduleTuck();
  }

  /** The widget shrinks to a small button when nothing needs it. */
  private scheduleTuck() {
    clearTimeout(this.tuckTimer);
    if (
      this.active ||
      this.hovering ||
      this.hasSelection ||
      this.paused ||
      this.help.classList.contains('visible') ||
      this.toolbar.matches(':focus-within')
    )
      return;
    this.tuckTimer = setTimeout(() => {
      if (!this.active && !this.hovering && !this.toolbar.matches(':focus-within'))
        this.toolbar.classList.add('tucked');
    }, TUCK_AFTER_MS);
  }

  private draw = () => {
    if (!this.active?.isConnected) {
      this.highlight();
      this.outline.hidden = true;
      this.readingStatus.hidden = true;
      this.pointsToggle.hidden = true;
      this.closePoints();
      return;
    }
    const rect = this.active.getBoundingClientRect();
    const l = Math.max(0, rect.left - 12),
      t = Math.max(0, rect.top - 6);
    const r = Math.min(innerWidth, rect.right + 12),
      b = Math.min(innerHeight, rect.bottom + 6);
    if (l < r && t < b) {
      Object.assign(this.outline.style, {
        left: `${l}px`,
        top: `${t}px`,
        width: `${r - l}px`,
        height: `${b - t}px`,
      });
      this.outline.hidden = false;
      Object.assign(this.readingStatus.style, {
        left: `${Math.min(l + 8, Math.max(8, innerWidth - 308))}px`,
        top: `${t >= 44 ? t - 36 : t + 8}px`,
      });
      this.readingStatus.hidden = !this.statusLabel.textContent;
      this.placePoints(l, t, r, b);
    } else {
      // Scrolled out of view: park the outline past the nearest edge so its shadow keeps the page dimmed.
      Object.assign(this.outline.style, {
        left: '0px',
        top: rect.bottom <= 0 ? '-20px' : `${innerHeight + 20}px`,
        width: `${innerWidth}px`,
        height: '0px',
      });
      this.outline.hidden = false;
      Object.assign(this.readingStatus.style, {
        left: `${Math.min(Math.max(8, l + 8), Math.max(8, innerWidth - 308))}px`,
        top: '8px',
      });
      this.readingStatus.hidden = !this.statusLabel.textContent;
      // The block is off screen: its points wait until it is back.
      this.pointsToggle.style.visibility = this.pointsCard.style.visibility = 'hidden';
    }
    this.frame = requestAnimationFrame(this.draw);
  };

  /** The Points tab sits on the outline's top edge at the right; the card below the block, or above it when there is no room. */
  private placePoints(l: number, t: number, r: number, b: number) {
    this.pointsToggle.style.visibility = this.pointsCard.style.visibility = '';
    if (!this.pointsToggle.hidden) {
      const width = this.pointsToggle.offsetWidth || 90;
      Object.assign(this.pointsToggle.style, {
        left: `${Math.max(8, Math.min(r - width - 14, innerWidth - width - 8))}px`,
        top: `${t >= 11 ? t - 11 : t + 4}px`,
      });
    }
    if (this.pointsCard.hidden) return;
    const width = Math.min(Math.max(r - l, 320), 640, innerWidth - 16);
    const height = this.pointsCard.offsetHeight;
    const floor = innerHeight - 84;
    let top = b + 8;
    if (top + height > floor) top = t - 8 - height >= 8 ? t - 8 - height : Math.max(8, floor - height);
    Object.assign(this.pointsCard.style, {
      left: `${Math.max(8, Math.min(l, innerWidth - width - 8))}px`,
      top: `${top}px`,
      width: `${width}px`,
    });
  }
}
