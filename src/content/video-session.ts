// A YouTube video with the side panel open (design F): Contents from the caption track, each
// part with its time, "Pause after each part", and a checkpoint card between parts. Read along
// shows the transcript of the part playing under the video, as paragraphs that follow playback.
// Reader view is the Reader, with the video at its top and the transcript as its blocks.
// Auto-captions get punctuation from the AI when it is on, kept only when every word is unchanged.
import { buildRulesMap, type MapBlock, type ParsedMap } from '../map';
import {
  chapterRows,
  clock,
  type Piece,
  piecesFor,
  sentenceTimes,
  type Transcript,
  transcriptBlocks,
  type TranscriptParagraph,
  transcriptParagraphs,
} from '../map/captions';
import { readingOrder } from '../map/rows';
import type { PageToPanel, PanelToPage } from '../shared/messages';
import type { Settings } from '../shared/settings';
import { applyTheme, watchSystemTheme } from '../shared/theme';
import type { Session } from './page-session';
import { outlineRowOf, rowNames, stateMessage } from './panel-requests';
import { ReadAlong } from './read-along';
import { ReaderView } from './reader';
import { loadLexend } from './reader-fonts';
import type { OutlineRow, ReaderBlock } from './reader-types';
import { UP_NEXT_STYLE } from './toolbar-style';
import { keptCaptions, loadCaptions } from './video-captions';
import { stripYouTube, type YouTubeStrip } from './youtube-strip';

const isYouTube = (url: URL) => /(^|\.)youtube\.com$/.test(url.hostname);
export const isVideoPage = (url: URL = new URL(location.href)) => isYouTube(url) && url.pathname === '/watch';
/** YouTube's other pages (home, search, channels) are lists of videos, not something to read. */
export const isVideoFeed = (url: URL = new URL(location.href)) => isYouTube(url) && url.pathname !== '/watch';

export class VideoSession implements Session {
  private map?: ParsedMap;
  private times: number[] = [];
  private blocks: MapBlock[] = [];
  private current?: string;
  private pauseAtEnd = true;
  /** Reader view shows the video small; remembered, like Pause after each part. */
  private videoSmall = false;
  private seeking = false;
  private video?: HTMLVideoElement;
  private card?: HTMLDivElement;
  /** While the card is up: the last moment of the part just done, which the reading modes stay on. */
  private heldAt?: number;
  private strip?: HTMLDivElement;
  /** Where the video's own chapters start, when they are the rows: YouTube's bar already shows them. */
  private chapterStarts?: string;
  private host?: HTMLDivElement;
  private font?: FontFace;
  private stopWatchingTheme?: () => void;
  private automatic = false;
  /** Captions with no full stops, auto-generated or not: split at every line, and punctuated by AI. */
  private bare = false;
  private language = 'en';
  private along?: ReadAlong;
  private reader?: ReaderView;
  /** Reader view: YouTube's page with only the player left, under the Reader. */
  private stripped?: YouTubeStrip;
  /** Reader view: each block's Contents row, by its text, for the Pleat layout's folds. */
  private readerRows = new Map<string, OutlineRow>();
  private transcript?: Transcript;
  /** Marks the word being said on every frame while the video plays, as words go by faster than timeupdate. */
  private frame = 0;
  private paragraphs: TranscriptParagraph[] = [];
  /** The part Read along shows, and its paragraphs (indexes into `paragraphs`). */
  private shownRow?: string;
  private shown: number[] = [];
  /** The paragraph being said, an index into `paragraphs`. */
  private said = 0;
  private aiOn = false;
  /** Auto-captions with punctuation, by their text as captioned; and paragraphs the AI couldn't punctuate. */
  private punctuated = new Map<string, string>();
  private unpunctuated = new Set<string>();
  private asking?: { id: number; text: string };
  private nextAsk = 0;
  private punctuateStopped = false;

  constructor(
    private readonly post: (message: PageToPanel) => void,
    private settings: Settings,
  ) {}

  async start() {
    const stored = await chrome.storage.local
      .get({ pauseAtEnd: true, videoSmall: false })
      .catch(() => ({ pauseAtEnd: true, videoSmall: false }));
    this.pauseAtEnd = stored.pauseAtEnd !== false;
    this.videoSmall = stored.videoSmall === true;
    // The player's own video: a selector list would return whichever comes first in the page, and
    // YouTube keeps another, hidden one for thumbnail previews.
    const video =
      document.querySelector<HTMLVideoElement>('#movie_player video') ??
      document.querySelector<HTMLVideoElement>('video');
    // Coming back to the tab reconnects the panel: captions already loaded are used again.
    const kept = keptCaptions();
    if (!kept) this.post({ type: 'loading', step: 'captions' });
    const captions = kept ?? (await loadCaptions().catch(() => undefined));
    if (!video || !captions?.cues.length) {
      this.post({ type: 'no-contents', reason: video ? 'no-captions' : 'not-ready' });
      return;
    }
    this.video = video;
    this.automatic = captions.automatic;
    this.bare = captions.unpunctuated;
    this.language = captions.language;
    if (!kept) {
      this.post({ type: 'loading', step: 'contents' });
      // Let the panel show the step before the rows are worked out.
      await new Promise(resolve => setTimeout(resolve));
    }
    // Without full stops, a line (or an auto-caption phrase) is the only place a sentence can end:
    // as one paragraph, the whole video would be one sentence, with no place for chapters to start.
    const transcript = transcriptBlocks(captions.cues, captions.language, { separate: captions.unpunctuated });
    const rules = buildRulesMap(transcript.blocks, captions.title, { transcript: true });
    this.times = sentenceTimes(rules, transcript);
    this.transcript = transcript;
    // The video's own chapters, when it has them, are its Contents; otherwise Split with AI can find some.
    const chapters = chapterRows(captions.chapters, this.times);
    if (chapters.length >= 2) this.chapterStarts = chapters.map(row => row.from).join();
    const map: ParsedMap =
      chapters.length >= 2 ? { ...rules, blocks: chapters, rough: false, roughReason: undefined } : rules;
    this.map = map;
    this.blocks = map.blocks;
    video.addEventListener('timeupdate', this.tick);
    video.addEventListener('seeking', this.seek);
    video.addEventListener('seeked', this.seeked);
    video.addEventListener('play', this.played);
    video.addEventListener('pause', this.played);
    this.mount();
    this.post({ type: 'contents', contents: { kind: 'video', url: location.href, map, times: this.times } });
    this.tick();
  }

  resume() {
    if (!this.map || !this.video) return false;
    this.post({ type: 'contents', contents: { kind: 'video', url: location.href, map: this.map, times: this.times } });
    this.notify();
    if (this.asking)
      this.post({ type: 'punctuate', id: this.asking.id, text: this.asking.text, language: this.language });
    return true;
  }

  handle(message: PanelToPage) {
    if (!this.map || !this.video) return;
    switch (message.type) {
      case 'go': {
        const block = this.blocks.find(row => row.id === message.id);
        if (block) this.playFrom(this.startOf(block));
        break;
      }
      case 'pause-at-end':
        this.pauseAtEnd = message.on;
        void chrome.storage.local.set({ pauseAtEnd: message.on }).catch(() => {});
        break;
      case 'blocks':
        this.setBlocks(message.blocks);
        break;
      // The panel's reading modes: On page is Read along under the video, Reader view the Reader.
      case 'page':
        this.setAlong(message.on);
        break;
      case 'reader':
        this.setReader(message.on);
        break;
      case 'ai':
        this.aiOn = message.on;
        this.punctuateStopped = false;
        this.punctuateNext();
        break;
      case 'punctuated':
        this.punctuatedReply(message);
        break;
    }
  }

  /** A keyboard shortcut: in Reader view, Read block plays or pauses the video. Points isn't offered on a video. */
  command(name: 'read' | 'points') {
    this.reader?.command(name);
  }

  update(settings: Settings) {
    this.settings = settings;
    if (this.host) applyTheme(this.host, settings);
    this.along?.update(settings);
    if (this.along) {
      this.shownRow = undefined;
      this.follow();
    }
    this.reader?.update(settings);
    if (this.reader) this.stripped?.setBackground(this.reader.host.style.getPropertyValue('--u-bg'));
  }

  destroy() {
    this.setAlong(false);
    this.setReader(false);
    this.video?.removeEventListener('timeupdate', this.tick);
    this.video?.removeEventListener('play', this.played);
    this.video?.removeEventListener('pause', this.played);
    this.video?.removeEventListener('seeking', this.seek);
    this.video?.removeEventListener('seeked', this.seeked);
    this.stopWatchingTheme?.();
    if (this.font) document.fonts.delete(this.font);
    this.host?.remove();
  }

  /** Parts from the panel: rules, or Split with AI's. */
  private setBlocks(blocks: MapBlock[]) {
    // The panel sends the parts it shows again when it comes back to the tab: the Reader stays as it is.
    if (JSON.stringify(blocks) === JSON.stringify(this.blocks)) return;
    this.blocks = blocks;
    this.drawStrip();
    this.tick();
    // New parts: Read along shows the part playing under its new title; Reader view refolds.
    if (this.along || this.reader) this.layOut();
    if (this.reader) this.openReader();
    this.follow();
  }

  private startOf(block: MapBlock) {
    return this.times[block.from] ?? 0;
  }

  private jump(time: number) {
    if (!this.video) return;
    this.seeking = true;
    this.video.currentTime = time;
  }

  /**
   * Plays from `time`. Every way of playing from somewhere
   * comes here: the card's Continue and Replay, Contents, the Reader's Continue, ◀ ▶ and times, and
   * Read along's times and Next. The card goes, and the part playing there (a section's first
   * subsection, when it has some) becomes the current one first, so going on into a part isn't taken
   * for crossing into it and stopped at the checkpoint again.
   * YouTube's player keeps a paused video paused through a seek, so a paused video plays once it
   * has got there; one already there (stopped just past the start of the next part) plays where it is.
   */
  private playFrom(time: number) {
    const video = this.video;
    if (!video) return;
    this.hideCard();
    this.current = this.partAt(time)?.id;
    const play = () => void video.play().catch(() => {});
    if (video.paused && time <= video.currentTime && video.currentTime - time < 0.5) play();
    else {
      if (video.paused) video.addEventListener('seeked', play, { once: true });
      this.jump(time);
    }
    this.notify();
  }

  /** The part playing at `time`, in reading order. */
  private partAt(time: number): MapBlock | undefined {
    let found: MapBlock | undefined;
    for (const row of readingOrder(this.blocks)) if (this.startOf(row) <= time + 0.05) found = row;
    return found ?? readingOrder(this.blocks)[0];
  }

  private seek = () => {
    this.seeking = true;
  };

  private seeked = () => {
    this.seeking = false;
    this.tick();
  };

  /** Playing or paused: the reading modes show it, and follow the words while it plays. */
  private played = () => {
    // Played again some other way than the card (the Reader's play button, space, YouTube's own controls):
    // that's going on, so the card goes, and the part playing becomes the current one without stopping again.
    if (this.video && !this.video.paused && this.card && !this.card.hidden) {
      this.hideCard();
      this.current = undefined;
      this.tick();
      return;
    }
    this.follow();
  };

  /** Follows playback: tracks the playing part, and stops at the end of a part when asked to. */
  private tick = () => {
    const video = this.video;
    if (!video || !this.blocks.length) return;
    const order = readingOrder(this.blocks);
    const time = video.currentTime;
    let index = 0;
    for (let i = 0; i < order.length; i++) if (this.startOf(order[i]) <= time + 0.05) index = i;
    const playing = order[index];
    const previous = order.findIndex(row => row.id === this.current);
    if (playing.id !== this.current) {
      // Crossing into the next part during normal playback: stop at the checkpoint.
      if (this.pauseAtEnd && !this.seeking && !video.paused && previous >= 0 && index === previous + 1) {
        video.pause();
        // The video stops a moment into the next part: the text stays on the part just done.
        this.heldAt = Math.max(this.startOf(order[previous]), this.startOf(playing) - 0.1);
        this.showCard(order[previous], playing);
        return;
      }
      this.current = playing.id;
      this.notify();
    }
    this.drawStrip();
    this.follow();
  };

  private mount() {
    const player = this.video?.closest<HTMLElement>('#movie_player') ?? this.video?.parentElement;
    if (!player) return;
    this.host = document.createElement('div');
    this.host.dataset.pleatUi = '';
    this.host.style.cssText =
      'all:initial!important;position:absolute!important;inset:0!important;pointer-events:none!important;z-index:70!important;';
    const root = this.host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .strip { position:absolute; left:12px; right:12px; top:8px; height:4px; display:flex; gap:2px; opacity:.9; }
      .strip span { border-radius:2px; background:rgba(255,255,255,.3); }
      .backdrop { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:rgba(8,8,8,.6); pointer-events:auto; }
      .card { max-width:420px; margin:16px; padding:22px 24px; border-radius:16px; background:var(--u-surface); color:var(--u-ink); font-family:PleatLexend, system-ui, sans-serif; display:flex; flex-direction:column; gap:10px; }
      ${UP_NEXT_STYLE}
      .actions { display:flex; gap:8px; margin-top:4px; }
      button { min-height:44px; padding:0 18px; border-radius:999px; font:600 14px PleatLexend, system-ui, sans-serif; cursor:pointer; }
      .continue { border:0; background:var(--u-accent); color:var(--u-on-accent); }
      .replay { border:1px solid var(--u-line); background:transparent; color:var(--u-ink); font-weight:400; }
      button:focus-visible { outline:2px solid var(--u-accent); outline-offset:2px; }
      [hidden] { display:none !important; }
    </style>
    <div class="strip" aria-hidden="true"></div>
    <div class="backdrop" hidden><div class="card" role="dialog" aria-label="Part done">
      <span class="kicker">Part done · next up</span><span class="up-next"></span>
      <div class="actions"><button type="button" class="continue">Continue</button><button type="button" class="replay">Replay this part</button></div>
    </div></div>`;
    this.strip = root.querySelector('.strip')!;
    this.card = root.querySelector('.backdrop')!;
    // The card is inside YouTube's player: a click on Continue would also reach the player, which takes
    // a click as play or pause and stops the video Continue just started. Keys likewise (space, k, j, l).
    for (const type of [
      'click',
      'dblclick',
      'mousedown',
      'mouseup',
      'pointerdown',
      'pointerup',
      'keydown',
      'keyup',
      'keypress',
    ])
      this.card.addEventListener(type, event => event.stopPropagation());
    if (getComputedStyle(player).position === 'static') player.style.position = 'relative';
    player.append(this.host);
    this.font = loadLexend(this.host);
    applyTheme(this.host, this.settings);
    this.stopWatchingTheme = watchSystemTheme(() => this.host && applyTheme(this.host, this.settings));
    this.drawStrip();
  }

  private showCard(done: MapBlock, next: MapBlock) {
    if (!this.card) return;
    this.card.querySelector('.up-next')!.textContent = rowNames(this.blocks, this.settings.sectionNumbers).name(next);
    this.card.hidden = false;
    const continueButton = this.card.querySelector<HTMLButtonElement>('.continue')!;
    const replay = this.card.querySelector<HTMLButtonElement>('.replay')!;
    continueButton.onclick = () => this.playFrom(this.startOf(next));
    replay.onclick = () => this.playFrom(this.startOf(done));
    continueButton.focus();
  }

  private hideCard() {
    if (this.card) this.card.hidden = true;
    this.heldAt = undefined;
  }

  /** The time the reading modes show: the video's, or the end of the part just done while the card is up. */
  private shownTime() {
    const time = this.video?.currentTime ?? 0;
    return this.heldAt === undefined ? time : Math.min(time, this.heldAt);
  }

  private drawStrip() {
    if (!this.strip || !this.video) return;
    const order = readingOrder(this.blocks);
    // Parts that are YouTube's chapters would only draw a second copy of its chapter bar.
    this.strip.hidden = order.map(row => row.from).join() === this.chapterStarts;
    if (this.strip.hidden) return;
    const duration = Number.isFinite(this.video.duration) ? this.video.duration : (this.times.at(-1) ?? 1);
    if (this.strip.children.length !== order.length)
      this.strip.replaceChildren(...order.map(() => document.createElement('span')));
    order.forEach((row, i) => {
      const start = this.startOf(row),
        end = i + 1 < order.length ? this.startOf(order[i + 1]) : duration;
      const span = this.strip!.children[i] as HTMLElement;
      span.style.flex = `${Math.max(0.5, end - start)} 1 0`;
      span.style.background = row.id === this.current ? '#E8957A' : 'rgba(255,255,255,.3)';
    });
  }

  /** Read along: the transcript of the part playing, under the video, which goes on playing. */
  private setAlong(on: boolean) {
    if (on === Boolean(this.along) || !this.map) return;
    if (on) {
      this.setReader(false);
      this.along = new ReadAlong(
        this.settings,
        time => {
          this.playFrom(time);
        },
        () => this.player(),
      );
      this.layOut();
      this.follow();
    } else {
      this.stopFollowing();
      this.along?.destroy();
      this.along = undefined;
    }
    this.notify();
  }

  /**
   * Reader view: the Reader, as on a web page (header, Aa, pleats, the play bar; not Points), with the
   * video at its top. The page under it keeps only the player; the transcript is the Reader's blocks.
   */
  private setReader(on: boolean) {
    if (on === Boolean(this.reader) || !this.map || !this.video) return;
    if (on) {
      this.setAlong(false);
      this.stripped = stripYouTube();
      this.stripped.setSmall(this.videoSmall);
      this.layOut();
      this.openReader();
    } else {
      this.stopFollowing();
      this.reader?.destroy();
      this.reader = undefined;
      this.stripped?.remove();
      this.stripped = undefined;
    }
    this.notify();
  }

  private player() {
    return this.video?.closest('#movie_player') ?? this.video;
  }

  /** Stops asking for punctuation and marking words, as a reading mode closes. */
  private stopFollowing() {
    if (this.asking) this.post({ type: 'punctuate-cancel', id: this.asking.id });
    this.asking = undefined;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** (Re)builds the Reader from the transcript: a heading per part, then its paragraphs with their times. */
  private openReader() {
    const video = this.video;
    if (!video) return;
    this.reader?.destroy();
    const names = rowNames(this.blocks, this.settings.sectionNumbers);
    const { name } = names;
    const times: number[] = [];
    const marks: { offset: number; time: number }[][] = [];
    this.readerRows.clear();
    const blocks = this.paragraphs.map((paragraph, i): ReaderBlock => {
      const row = this.blocks.find(block => block.id === paragraph.row)!;
      const pieces = paragraph.heading ? [] : this.piecesOf(i);
      const time = paragraph.heading ? this.startOf(row) : (pieces[0]?.time ?? this.times[paragraph.from] ?? 0);
      const text = paragraph.heading ? name(row) : pieces.map(piece => piece.text).join('');
      times.push(time);
      marks.push(offsets(pieces));
      this.readerRows.set(text, outlineRowOf(this.blocks, row, names));
      return {
        text,
        heading: paragraph.heading,
        language: this.language,
        ...(paragraph.heading ? {} : { stamp: clock(time) }),
      };
    });
    this.reader = new ReaderView(
      this.settings,
      () => this.setReader(false),
      patch => void chrome.storage.local.set(patch).catch(() => {}),
      {
        blocks,
        video: {
          times,
          marks,
          player: () => this.player(),
          seek: (time, play) => {
            if (play) this.playFrom(time);
            else {
              this.hideCard();
              this.jump(time);
            }
          },
          toggle: () => {
            if (video.paused) void video.play().catch(() => {});
            else video.pause();
          },
          duration: () => video.duration,
          small: this.videoSmall,
          setSmall: small => {
            this.videoSmall = small;
            this.stripped?.setSmall(small);
            void chrome.storage.local.set({ videoSmall: small }).catch(() => {});
          },
          setCorner: (corner, height) => this.stripped?.setCorner(corner, height),
        },
      },
      () => {},
      text => this.readerRows.get(text),
    );
    this.stripped?.setBackground(this.reader.host.style.getPropertyValue('--u-bg'));
    this.follow();
  }

  private layOut() {
    if (!this.map) return;
    this.paragraphs = transcriptParagraphs(this.map, this.blocks, this.bare, this.transcript);
    this.shownRow = undefined;
  }

  /** Keeps the reading mode on the part playing, with the paragraph being said lit. */
  private follow() {
    const reader = this.reader;
    if (reader && this.video) {
      reader.setVideoTime(this.shownTime(), this.video.paused);
      this.said = reader.selected;
      this.punctuateNext();
      if (!this.video.paused && !this.frame) this.frame = requestAnimationFrame(this.animate);
      return;
    }
    const along = this.along,
      video = this.video;
    if (!along || !video || !this.blocks.length || !along.place()) return;
    const order = readingOrder(this.blocks);
    const row = order.find(block => block.id === this.current) ?? order[0];
    if (row.id !== this.shownRow) {
      this.shownRow = row.id;
      this.shown = this.paragraphs.flatMap((paragraph, i) =>
        !paragraph.heading && paragraph.row === row.id ? [i] : [],
      );
      const { numbers, name } = rowNames(this.blocks, this.settings.sectionNumbers);
      const next = order[order.indexOf(row) + 1];
      along.show({
        number: numbers?.get(row.id) ?? '',
        title: row.title,
        paragraphs: this.shown.map(i => this.piecesOf(i)),
        next: next && {
          title: name(next),
          time: this.startOf(next),
        },
      });
      this.markPunctuated();
    }
    this.said = this.shown[along.setTime(this.shownTime())] ?? 0;
    this.punctuateNext();
    if (!video.paused && !this.frame) this.frame = requestAnimationFrame(this.animate);
  }

  private animate = () => {
    this.frame = 0;
    if ((this.along || this.reader) && this.video && !this.video.paused) {
      if (this.reader) this.reader.setVideoTime(this.video.currentTime, false);
      else this.along?.setTime(this.video.currentTime);
      this.frame = requestAnimationFrame(this.animate);
    }
  };

  /** A paragraph as said: its words (or lines) and their times, over the AI's punctuation when there is some. */
  private piecesOf(index: number): Piece[] {
    const paragraph = this.paragraphs[index];
    const pieces = paragraph.pieces ?? [{ text: paragraph.text, time: this.times[paragraph.from] ?? 0 }];
    const punctuated = this.punctuated.get(paragraph.text);
    if (!punctuated) return pieces;
    return piecesFor(pieces, punctuated) ?? [{ text: punctuated, time: pieces[0]?.time ?? 0 }];
  }

  /**
   * Asks for punctuation for the next paragraph of auto-captions in the part being read, from the
   * one selected on, one paragraph at a time.
   */
  private punctuateNext() {
    if ((!this.along && !this.reader) || !this.bare || !this.aiOn || this.punctuateStopped || this.asking) return;
    const row = this.paragraphs[this.said]?.row;
    const waiting = (paragraph: TranscriptParagraph) =>
      !paragraph.heading &&
      paragraph.row === row &&
      !this.punctuated.has(paragraph.text) &&
      !this.unpunctuated.has(paragraph.text);
    const next = this.paragraphs.findIndex((paragraph, i) => i >= this.said && waiting(paragraph));
    const index = next >= 0 ? next : this.paragraphs.findIndex(waiting);
    if (index < 0) return;
    this.asking = { id: ++this.nextAsk, text: this.paragraphs[index].text };
    this.post({ type: 'punctuate', id: this.asking.id, text: this.asking.text, language: this.language });
  }

  private punctuatedReply(reply: { id: number; text?: string; everywhere?: boolean }) {
    if (reply.id !== this.asking?.id) return;
    const original = this.asking.text;
    this.asking = undefined;
    if (reply.text) {
      this.punctuated.set(original, reply.text);
      this.paragraphs.forEach((paragraph, i) => {
        if (paragraph.text !== original) return;
        if (this.shown.includes(i)) this.along?.setPieces(this.shown.indexOf(i), this.piecesOf(i));
        if (this.reader) {
          const pieces = this.piecesOf(i),
            text = pieces.map(piece => piece.text).join('');
          const row = [...this.readerRows.values()].find(row => row.id === paragraph.row);
          if (row) this.readerRows.set(text, row);
          this.reader.setText(i, text, offsets(pieces));
        }
      });
      this.markPunctuated();
    } else {
      this.unpunctuated.add(original);
      if (reply.everywhere) this.punctuateStopped = true;
    }
    this.punctuateNext();
  }

  /** Generated text is marked: the AI added punctuation (and only that) to some of these captions. */
  private markPunctuated() {
    const some = this.shown.some(i => this.punctuated.has(this.paragraphs[i].text));
    this.along?.setNote(some ? 'Punctuation by AI' : this.automatic ? 'Auto-captions' : '');
  }

  private notify() {
    this.post(
      stateMessage({
        current: this.current,
        reading: Boolean(this.video && !this.video.paused),
        reader: Boolean(this.reader),
        page: Boolean(this.along),
      }),
    );
  }
}

/** Where each piece starts in the text they make up together. */
function offsets(pieces: Piece[]) {
  let offset = 0;
  return pieces.map(piece => {
    const mark = { offset, time: piece.time };
    offset += piece.text.length;
    return mark;
  });
}
