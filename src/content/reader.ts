// Reader view: a full-window reader drawn over the page, one block at a time or as one scroll.
// ReaderView builds its parts (rail, pleat, points, voice, layout, keys), selects a block, and
// passes settings and the side panel's messages on to them.
import { clock } from '../map/captions';
import type { Settings } from '../shared/settings';
import { applyTheme, watchSystemTheme } from '../shared/theme';
import { extractBlocks } from './extract';
import type { AskPoints } from './points-ui';
import { renderBlock, writeWords } from './reader-blocks';
import { addReaderFont, loadLexend } from './reader-fonts';
import { buildTitle, READER_HTML } from './reader-frame';
import { readerKeys } from './reader-keys';
import { ReaderLayout } from './reader-layout';
import { ReaderPleat } from './reader-pleat';
import { ReaderPoints } from './reader-points';
import { ReaderRail } from './reader-rail';
import { type Sections, sectionsOf } from './reader-sections';
import { ReaderSettings } from './reader-settings';
import type { OutlineRow, ReaderBlock, ReaderVideo } from './reader-types';
import { VideoFollow, videoSizeButton } from './reader-video';
import { ReaderVoice } from './reader-voice';
import { touchGestures } from './touch';

/** Settings whose change restarts reading the current block. */
const RESTART_ON = ['ttsEnabled', 'voiceURI', 'delayMs', 'speechRate', 'highlight'] as const;

export class ReaderView {
  readonly host = document.createElement('div');

  private root: ShadowRoot;
  private stage: HTMLDivElement;
  private status: HTMLSpanElement;
  private previous: HTMLButtonElement;
  private next: HTMLButtonElement;
  private play: HTMLButtonElement;
  private tts: HTMLButtonElement;
  private autoNext: HTMLButtonElement;
  private blocks: ReaderBlock[];
  private removeTouch: () => void;
  private layoutObserver?: ResizeObserver;
  private elements: HTMLElement[] = [];
  private index = 0;
  private wheelUntil = 0;
  private hovered?: HTMLElement;
  /** Read aloud: the countdown, the voice, and what it is saying. */
  private voice: ReaderVoice;
  private priorFocus = document.activeElement;
  private inertElements: { element: HTMLElement; inert: boolean }[] = [];
  private font?: FontFace;
  /** Text fonts other than Lexend, added to the page once chosen. */
  private textFonts = new Map<Settings['readerFont'], FontFace[]>();
  private imageUrls: string[] = [];
  private viewSettings: ReaderSettings;
  /** The position rail, part rail and peek card, left of the text. */
  private rail: ReaderRail;
  /** Pleat: what folds around the section being read, and the header's section name. */
  private pleat: ReaderPleat;
  private sections: Sections;
  private stopWatchingTheme: () => void;
  /** Points (AI): the current paragraph as bullet points, under its text. */
  private points: ReaderPoints;
  private video?: ReaderVideo;
  /** On a video: what is being said, and whether the reader is reading ahead. */
  private follow?: VideoFollow;
  /** Where the text sits, and how it scrolls to the block being read. */
  private layout: ReaderLayout;
  /** Selecting the paragraph being said, which mustn't move the video. */
  private following = false;

  private scrollTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private settings: Settings,
    private close: () => void,
    private saveSettings: (patch: Partial<Settings>) => void,
    source?: { blocks: ReaderBlock[]; paused?: boolean; video?: ReaderVideo },
    /** The block now selected, for the side panel's "you are here". */
    private onSelect?: (text: string, index: number) => void,
    /** The Contents row of a block; with it, Pleat folds by the panel's sections and parts. */
    private outline?: (text: string, index: number) => OutlineRow | undefined,
  ) {
    this.blocks = source?.blocks ?? extractBlocks();
    this.video = source?.video;
    if (this.video) this.settings = { ...settings, ttsEnabled: false };
    this.host.dataset.pleatUi = '';
    this.host.style.cssText =
      'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;';
    this.root = this.host.attachShadow({ mode: 'closed' });
    this.root.innerHTML = READER_HTML;
    this.stage = this.root.querySelector('.stage')!;
    if (this.video)
      this.follow = new VideoFollow(this.video, {
        elements: this.elements,
        stage: this.stage,
        current: () => this.index,
      });
    this.sections = sectionsOf(this.blocks);
    this.rail = this.makeRail();
    this.status = this.root.querySelector('.status')!;
    this.previous = this.root.querySelector('.previous')!;
    this.next = this.root.querySelector('.next')!;
    this.play = this.root.querySelector('.play')!;
    this.voice = this.makeVoice(source?.paused ?? false);
    this.viewSettings = new ReaderSettings(this.root, saveSettings, !this.video);
    this.viewSettings.toggle.addEventListener('click', () => {
      if (!this.viewSettings.panel.hidden) this.rail.hidePeek();
    });
    this.pleat = this.makePleat(buildTitle(this.root));
    this.layout = this.makeLayout();
    this.root.querySelector('.close')!.addEventListener('click', close);
    this.points = this.makePoints();
    this.tts = this.root.querySelector('.tts')!;
    this.autoNext = this.root.querySelector('.auto-next')!;
    this.listenToControls();
    this.removeTouch = this.listenToStage();
    this.renderBlocks();
    this.rail.build(Boolean(this.onSelect));
    this.pleat.build(this.outline);
    if (this.video) this.addVideoControls(this.video);
    else this.makePageInert();
    document.documentElement.append(this.host);
    this.observeLayout();
    this.stopWatchingTheme = watchSystemTheme(() => applyTheme(this.host, this.settings));
    this.update(settings);
    this.font = loadLexend(this.host, () => this.layout.center());
    this.select(0, this.settings.delayMs, true);
    window.addEventListener('resize', this.layout.center);
    window.addEventListener('resize', this.rail.placeLabel);
    window.addEventListener('blur', this.suspend);
    document.addEventListener('visibilitychange', this.visibility);
  }

  update(settings: Settings) {
    if (this.video) settings = { ...settings, ttsEnabled: false };
    const old = this.settings;
    const layoutChanged = old.readerLayout !== settings.readerLayout || old.readerFold !== settings.readerFold;
    const ttsTurnedOn = !old.ttsEnabled && settings.ttsEnabled;
    const restart = RESTART_ON.some(key => old[key] !== settings[key]);
    this.settings = settings;
    this.drawFrame(settings);
    this.pleat.build(this.outline);
    this.fold();
    if (layoutChanged) {
      this.clearHover();
      this.points.layoutChanged();
      this.layout.pad(settings);
      if (settings.readerLayout === 'scroll') this.layout.toSelected();
    }
    this.viewSettings.sync(settings);
    this.drawSwitches(settings);
    this.layout.center();
    this.follow?.keepInView();
    if (restart) {
      if (ttsTurnedOn) this.voice.paused = false;
      const index = ttsTurnedOn && settings.readerLayout === 'scroll' ? this.layout.visibleBlockIndex() : this.index;
      this.select(index, ttsTurnedOn ? 0 : this.settings.delayMs);
    }
  }

  /** The block selected: on a video, the paragraph being said or the one moved to. */
  get selected() {
    return this.index;
  }

  /**
   * A video: follows playback. The paragraph being said is selected (opening its part, with Pleat
   * on) and the word or line being said is marked; the play bar shows whether it plays.
   */
  setVideoTime(time: number, paused: boolean) {
    const follow = this.follow;
    if (!follow || !this.blocks.length) return;
    const index = follow.blockAt(time);
    const stateChanged = follow.setState(time, paused);
    if (index !== this.index) {
      this.following = true;
      this.select(index, 0);
      this.following = false;
    } else if (stateChanged) this.showVideoState();
    follow.follow(time);
  }

  /** A paragraph's new text with the same words (auto-captions given punctuation) and its pieces. */
  setText(index: number, text: string, marks: { offset: number; time: number }[]) {
    const block = this.blocks[index],
      element = this.elements[index];
    const content = element?.querySelector<HTMLElement>(':scope > .block-text');
    if (!block || !content || !this.video) return;
    block.text = text;
    this.video.marks[index] = marks;
    content.replaceChildren();
    writeWords(content, text, block.language);
    this.points.textChanged(index);
    if (index === this.index) this.follow?.mark(-1);
    this.pleat.build(this.outline);
  }

  /** The keyboard shortcuts: Read block (pause, resume) and Points, on the current block. */
  command(name: 'read' | 'points') {
    if (name === 'read') this.togglePlayback();
    else if (this.points.available) this.points.toggle();
  }

  /** AI is on in Reading settings: the current paragraph gets a Points tab. */
  setPoints(ask?: AskPoints) {
    this.points.set(ask);
  }

  /**
   * The side panel connected (or left): with it, the panel's Contents is the map and the rail goes;
   * without it, the rail is back. The PDF reader stays open as the panel comes and goes.
   */
  setPanel(
    onSelect?: (text: string, index: number) => void,
    outline?: (text: string, index: number) => OutlineRow | undefined,
  ) {
    this.onSelect = onSelect;
    this.outline = outline;
    this.rail.hidePeek();
    this.rail.build(Boolean(this.onSelect));
    this.rail.update();
    this.outlineChanged();
    onSelect?.(this.blocks[this.index]?.text ?? '', this.index);
  }

  /** The panel's parts changed (AI parts, or back to headings): refold by the new rows. */
  outlineChanged() {
    this.pleat.build(this.outline);
    this.fold();
    this.pleat.showSection();
    this.layout.center();
  }

  /** Moves to the first block holding this text (a part's heading or first sentence), paused. */
  goToText(text: string) {
    const words = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
    const wanted = words(text).slice(0, 80);
    this.goToBlock(this.blocks.findIndex(block => words(block.text).includes(wanted)));
  }

  /** Moves to a block by its place, paused: for text that repeats, like a PDF's "Overview" in every chapter. */
  goToBlock(index: number) {
    if (index < 0 || index >= this.blocks.length) return;
    this.rail.hidePeek();
    this.voice.paused = true;
    this.select(index, this.settings.delayMs, false);
  }

  destroy() {
    this.points.destroy();
    this.viewSettings.destroy();
    this.stopWatchingTheme();
    this.rail.destroy();
    for (const url of this.imageUrls) URL.revokeObjectURL(url);
    this.removeTouch();
    this.layoutObserver?.disconnect();
    this.voice.stop();
    clearTimeout(this.scrollTimer);
    this.host.remove();
    window.removeEventListener('resize', this.layout.center);
    window.removeEventListener('resize', this.rail.placeLabel);
    window.removeEventListener('blur', this.suspend);
    document.removeEventListener('visibilitychange', this.visibility);
    if (this.font) document.fonts.delete(this.font);
    for (const face of [...this.textFonts.values()].flat()) document.fonts.delete(face);
    for (const { element, inert } of this.inertElements) element.inert = inert;
    if (this.video) document.documentElement.style.removeProperty('--pleat-reader-top');
    if (this.priorFocus instanceof HTMLElement && this.priorFocus.isConnected)
      this.priorFocus.focus({ preventScroll: true });
  }

  // The parts of Reader view, each told what it needs to know of it.
  private makeRail() {
    return new ReaderRail({
      blocks: this.blocks,
      elements: this.elements,
      sections: this.sections,
      root: this.root,
      frame: this.root.querySelector<HTMLElement>('.reader')!,
      current: () => this.index,
      pleat: () => this.settings.readerFold,
      folded: index => this.pleat.folded(index),
      jump: index => {
        this.voice.paused = false;
        this.select(index, this.settings.delayMs, true);
      },
    });
  }

  private makeVoice(paused: boolean) {
    return new ReaderVoice(
      {
        blocks: this.blocks,
        elements: this.elements,
        play: this.play,
        status: this.status,
        settings: () => this.settings,
        current: () => this.index,
        continues: () => this.continues(),
        select: (index, delay) => this.select(index, delay),
      },
      paused,
    );
  }

  private makePleat(sectionLabel: HTMLElement) {
    return new ReaderPleat(
      {
        blocks: this.blocks,
        elements: this.elements,
        sections: this.sections,
        current: () => this.index,
        on: () => this.settings.readerFold,
        open: index => this.select(index, this.settings.delayMs, true),
        // On a video, Continue plays the next part: after stopping at the end of a part, going there isn't enough.
        continueTo: index => {
          if (this.video) this.playFrom(index);
          else this.select(index, this.settings.delayMs, true);
        },
        sectionName: index => this.rail.sectionName(index),
      },
      sectionLabel,
    );
  }

  private makeLayout() {
    return new ReaderLayout({
      root: this.root,
      stage: this.stage,
      blocks: this.blocks,
      elements: this.elements,
      video: this.video,
      partRail: () => this.rail.partRail,
      settings: () => this.settings,
      current: () => this.index,
      folded: index => this.pleat.folded(index),
      readingAhead: () => this.follow?.readingAhead() ?? false,
      keepInView: () => this.follow?.keepInView(),
    });
  }

  private makePoints() {
    return new ReaderPoints({
      blocks: this.blocks,
      elements: this.elements,
      stage: this.stage,
      current: () => this.index,
      free: () => this.settings.readerLayout === 'scroll' && !this.video,
      visibleBlockIndex: () => this.layout.visibleBlockIndex(),
      say: text => {
        this.status.textContent = text;
      },
    });
  }

  /** The footer: previous, play or pause, next, and the read-aloud and Auto-next switches. */
  private listenToControls() {
    this.previous.addEventListener('click', () => {
      this.voice.paused = false;
      this.select(this.stepped(-1));
    });
    this.next.addEventListener('click', () => {
      this.voice.paused = false;
      this.select(this.stepped(1));
    });
    this.play.addEventListener('click', () => this.togglePlayback());
    this.tts.addEventListener('click', () => this.saveSettings({ ttsEnabled: !this.settings.ttsEnabled }));
    this.autoNext.addEventListener('click', () => this.saveSettings({ autoAdvance: !this.settings.autoAdvance }));
  }

  /** Keys, wheel, scrolling, hover and touch on the text. Returns what removes the touch handling. */
  private listenToStage() {
    const keys = readerKeys({
      root: this.root,
      video: Boolean(this.video),
      settings: () => this.settings,
      closeTop: from => this.closeTop(from),
      close: this.close,
      toggleVideo: () => this.video?.toggle(),
      go: to => this.go(to),
    });
    this.root.addEventListener('keydown', keys as EventListener);
    this.stage.addEventListener('wheel', this.wheel, { passive: false });
    for (const type of ['wheel', 'touchmove'])
      this.stage.addEventListener(
        type,
        () => {
          this.follow?.scrolledByHand();
        },
        { passive: true, capture: true },
      );
    this.stage.addEventListener('scroll', this.scrolled);
    this.stage.addEventListener('scroll', this.points.follow, { passive: true });
    this.stage.addEventListener('pointermove', this.hover);
    this.stage.addEventListener('pointerleave', this.clearHover);
    this.stage.style.touchAction = 'pan-y pinch-zoom';
    return touchGestures(this.stage, {
      move: () => {
        if (!this.voice.paused) this.suspend();
      },
      tap: event => {
        if (!window.getSelection()?.isCollapsed) return false;
        const block = event.target instanceof Element ? event.target.closest<HTMLElement>('.block') : null;
        if (!block) return false;
        block.click();
        return true;
      },
      swipe: direction => {
        if (this.settings.readerLayout === 'scroll' || this.video) return;
        clearTimeout(this.scrollTimer);
        if (this.stopAtFold(this.index + direction)) return;
        this.voice.paused = false;
        this.select(this.index + direction);
      },
    });
  }

  private renderBlocks() {
    this.blocks.forEach((block, index) => {
      const { element, imageUrl } = renderBlock(block, index, this.blocks.length, () => this.playFrom(index));
      if (imageUrl) this.imageUrls.push(imageUrl);
      element.addEventListener('click', () => {
        // On a video the text is text (to read and select); its ▶ time plays from there.
        if (this.settings.readerLayout === 'scroll' || this.video) return;
        if (index === this.index && this.settings.ttsEnabled) this.togglePlayback();
        else this.select(index);
      });
      this.elements.push(element);
      this.stage.append(element);
    });
    if (!this.blocks.length) {
      const message = document.createElement('p');
      message.className = 'empty';
      message.textContent = 'No article text found on this page. Try Block focus instead.';
      this.stage.append(message);
    }
  }

  /** On a video, the page stays live under the Reader, and the header gets the video size switch. */
  private addVideoControls(video: ReaderVideo) {
    const reader = this.root.querySelector<HTMLElement>('.reader')!;
    // The video plays in the page under the Reader, which leaves it a clear space: the page stays live.
    reader.classList.add('video');
    reader.setAttribute('aria-modal', 'false');
    // The video can be made small for more text, and back.
    const size = videoSizeButton(video, () => this.layout.layOut());
    this.root.querySelector('.view-button')!.before(size);
    // Moving to a paragraph moves the video too; the tips say so.
    this.previous.title = 'Previous paragraph: play from there (↑)';
    this.next.title = 'Next paragraph: play from there (↓)';
    this.host.style.setProperty('pointer-events', 'none', 'important');
  }

  /** Reader view is modal: the page under it takes no focus or clicks until it closes. */
  private makePageInert() {
    for (const element of document.body.children)
      if (element instanceof HTMLElement) {
        this.inertElements.push({ element, inert: element.inert });
        element.inert = true;
      }
  }

  /** Lays the stage out again when the header, footer or video player change size. */
  private observeLayout() {
    if (typeof ResizeObserver === 'undefined') return;
    this.layoutObserver = new ResizeObserver(this.layout.layOut);
    this.layoutObserver.observe(this.root.querySelector('header')!);
    this.layoutObserver.observe(this.root.querySelector('footer')!);
    const player = this.video?.player();
    if (player) this.layoutObserver.observe(player);
  }

  /** The look settings choose: one block or a scroll, Pleat, images, the font and its size, the theme. */
  private drawFrame(settings: Settings) {
    const reader = this.root.querySelector<HTMLElement>('.reader')!;
    reader.classList.toggle('scroll', settings.readerLayout === 'scroll');
    reader.classList.toggle('pleat', settings.readerFold);
    reader.classList.toggle('hide-images', !settings.showImages);
    reader.dataset.font = settings.readerFont;
    if (settings.readerFont !== 'lexend' && !this.textFonts.has(settings.readerFont))
      this.textFonts.set(
        settings.readerFont,
        addReaderFont(settings.readerFont, () => {
          if (this.host.isConnected) this.layout.center();
        }),
      );
    this.stage.setAttribute(
      'aria-label',
      settings.readerLayout === 'scroll'
        ? 'Article. Scroll to read.'
        : 'Reading blocks. Scroll or use arrow keys to move.',
    );
    this.host.style.setProperty('--size', `${settings.fontSize}px`);
    // Other blocks fade only when chosen (Fade other paragraphs); otherwise the tint marks the block being read.
    this.host.style.setProperty('--fade', String(settings.fadeOthers ? 1 - settings.dimOpacity : 1));
    applyTheme(this.host, settings);
  }

  /** The play bar: play, and the read-aloud and Auto-next switches. */
  private drawSwitches(settings: Settings) {
    // On a video the play button plays the video, read-aloud or not.
    const playable = settings.ttsEnabled || Boolean(this.video);
    this.play.disabled = !playable || !this.blocks.length;
    this.play.hidden = !playable;
    // The same quick switches as the page toolbar: read aloud on or off (silent reading), and auto-next.
    // A video plays itself, so it has neither.
    for (const element of this.root.querySelectorAll<HTMLElement>('.listen')) element.hidden = Boolean(this.video);
    this.tts.setAttribute('aria-checked', String(settings.ttsEnabled));
    this.tts.textContent = `TTS: ${settings.ttsEnabled ? 'On' : 'Off'}`;
    this.tts.title = `Read aloud: ${settings.ttsEnabled ? 'on' : 'off'}`;
    this.autoNext.hidden = Boolean(this.video) || !settings.ttsEnabled;
    this.autoNext.setAttribute('aria-checked', String(settings.autoAdvance));
    this.autoNext.title = settings.autoAdvance
      ? 'Auto-next is on: keeps reading the following paragraphs'
      : 'Auto-next is off: stops after each paragraph';
  }

  private togglePlayback() {
    if (this.video) this.video.toggle();
    else this.voice.toggle();
  }

  /** The block one step away (on a video, past blocks that start at the same time). */
  private stepped(by: 1 | -1) {
    return this.follow?.stepped(by) ?? this.index + by;
  }

  private select(index: number, delay = this.settings.delayMs, moveFocus = false) {
    if (!this.blocks.length) {
      this.previous.disabled = this.next.disabled = this.play.disabled = true;
      return;
    }
    if (document.hidden) this.voice.paused = true;
    this.voice.stop();
    const before = this.index;
    this.index = Math.max(0, Math.min(this.blocks.length - 1, index));
    // On a video, moving to a paragraph plays from there; following playback doesn't move it.
    if (this.video && !this.following && this.index !== before) this.video.seek(this.video.times[this.index] ?? 0);
    // Going somewhere (the rail, ◀ ▶, a time, a pleat line, the arrow keys) ends reading ahead: the text goes there too.
    if (!this.following) this.follow?.wentTo();
    this.follow?.mark(-1);
    this.points.selected();
    this.fold();
    this.onSelect?.(this.blocks[this.index].text, this.index);
    this.elements.forEach((element, i) => {
      const active = i === this.index;
      element.classList.toggle('active', active);
      element.setAttribute('aria-current', String(active));
      element.tabIndex = active ? 0 : -1;
    });
    this.points.place();
    this.previous.disabled = this.index === 0;
    this.next.disabled = this.index === this.blocks.length - 1;
    this.play.dataset.paused = String(this.voice.paused);
    this.play.textContent = this.voice.paused ? 'Read block' : 'Pause';
    this.layout.reveal();
    // Keep focus with the active block so its focus ring never stays behind.
    if (moveFocus || this.elements.includes(this.root.activeElement as HTMLElement))
      this.elements[this.index]?.focus({ preventScroll: true });
    this.rail.update();
    this.pleat.showSection();
    if (this.video) this.showVideoState();
    else this.voice.start(delay);
  }

  /** A video: plays from a paragraph's start (its time was pressed), selecting it. */
  private playFrom(index: number) {
    if (!this.video) return;
    this.video.seek(this.video.times[index] ?? 0, true);
    this.follow?.wentTo();
    this.following = true;
    this.select(index, 0);
    this.following = false;
  }

  /** The play bar on a video: play or pause, and where the video is, as YouTube shows it. */
  private showVideoState() {
    const { paused, time } = this.follow!;
    this.play.dataset.paused = String(paused);
    this.play.textContent = paused ? 'Play' : 'Pause';
    this.play.title = paused ? 'Play the video (space)' : 'Pause the video (space)';
    const duration = this.video?.duration();
    this.status.textContent = `${clock(time)}${duration ? ` / ${clock(duration)}` : ''} · ${paused ? 'Paused' : 'Playing'}`;
  }

  /**
   * Auto-next goes on to the next block, but with Pleat on never past a fold: another part or
   * section stays folded until it is chosen (a pleat line, Next, or the panel).
   */
  private continues() {
    return this.settings.autoAdvance && this.index < this.blocks.length - 1 && !this.pleat.folded(this.index + 1);
  }

  /**
   * Scrolling (wheel or swipe) stays in the open part, like Auto-next: it stops at a fold and says
   * so. Next, the arrow keys, a pleat line or the panel open the next part.
   */
  private stopAtFold(index: number) {
    if (!this.pleat.folded(index)) return false;
    this.status.textContent = `${this.index + 1} of ${this.blocks.length} · End of this part`;
    return true;
  }

  private wheel = (event: WheelEvent) => {
    // On a video, scrolling reads ahead or back; only ◀ ▶, the arrow keys and the times move the video.
    if (this.settings.readerLayout === 'scroll' || this.video) return;
    if (event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    const now = performance.now();
    if (now < this.wheelUntil) {
      this.wheelUntil = now + 180;
      return;
    }
    this.wheelUntil = now + 450;
    if (this.stopAtFold(this.index + Math.sign(event.deltaY))) return;
    // Scrolling moves the reader; it never undoes a pause.
    this.select(this.index + Math.sign(event.deltaY));
  };

  private hover = (event: PointerEvent) => {
    if (this.settings.readerLayout !== 'scroll' || event.pointerType === 'touch') return;
    const block = event.target instanceof Element ? event.target.closest<HTMLElement>('.block') : null;
    const next = block && this.stage.contains(block) ? block : undefined;
    if (next === this.hovered) return;
    this.hovered?.classList.remove('hovered');
    this.hovered = next;
    this.hovered?.classList.add('hovered');
    this.root.querySelector('.reader')!.classList.toggle('hovering', Boolean(next));
    // The Points tab follows the pointer, and stays on that paragraph across the gaps between them.
    if (next && !this.video) this.points.pointAt(this.elements.indexOf(next));
  };

  private clearHover = () => {
    this.hovered?.classList.remove('hovered');
    this.hovered = undefined;
    this.root.querySelector('.reader')!.classList.remove('hovering');
  };

  private scrolled = () => {
    if (this.settings.readerLayout === 'scroll' || this.video) return;
    if (this.settings.autoAdvance) return;
    clearTimeout(this.scrollTimer);
    this.scrollTimer = setTimeout(() => {
      if (this.settings.autoAdvance) return;
      const nearest = this.layout.centeredBlock();
      if (nearest !== this.index) this.select(nearest);
    }, 180);
  };

  /** Closes what is open on top of the text: a peek card, Reading settings, or Points. */
  private closeTop(from: Node) {
    if (this.rail.closePeek()) return true;
    if (!this.viewSettings.panel.hidden) {
      this.viewSettings.open(false);
      this.viewSettings.toggle.focus();
      return true;
    }
    return this.points.escape(from);
  }

  /** The arrow keys, Page Up and Down, Home and End: go there, and read it. */
  private go(to: -1 | 1 | 'first' | 'last') {
    this.voice.paused = false;
    let index = this.blocks.length - 1;
    if (to === 'first') index = 0;
    else if (to !== 'last') index = this.stepped(to);
    this.select(index, this.settings.delayMs, true);
  }

  private suspend = () => {
    // A video goes on playing in the background; the Reader keeps following it.
    if (!this.video) this.voice.suspend();
  };

  private visibility = () => {
    if (document.hidden) this.suspend();
  };

  /** Folds by Pleat around the current block, and draws the part rail for what shows. */
  private fold() {
    this.pleat.apply();
    this.rail.drawParts();
  }
}
