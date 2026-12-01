// The PDF tab's side of the side panel: it answers the panel as a web page's content script does.
import { outlineRowOf, PointsRequests, rowNames, sameRows, stateMessage } from '../content/panel-requests';
import type { ReaderView } from '../content/reader';
import type { OutlineRow } from '../content/reader-types';
import type { MapBlock } from '../map';
import { rowAt } from '../map/rows';
import type { PageToPanel, PanelToPage } from '../shared/messages';
import { CONTENT_VERSION } from '../shared/protocol';
import type { Settings } from '../shared/settings';
import { type PdfContents, pdfContents } from './contents';
import type { PdfSnapshot } from './session';

export interface PdfHost {
  reader(): ReaderView | undefined;
  /** Opens Reader view on the document; closed, the tab shows the file chooser. */
  open(): ReaderView | undefined;
  close(): void;
  settings(): Settings;
}

/**
 * The PDF tab's side of the side panel, as PageSession is a web page's: Contents from the PDF's
 * bookmarks and headings, "you are here" from the reader, and Points run by the panel. The reader is
 * the only reading mode. While no panel is connected, the reader keeps its own rail.
 */
export class PdfPanel {
  private port?: chrome.runtime.Port;
  private document?: PdfSnapshot;
  private contents?: PdfContents;
  private url = '';
  private loading = false;
  private blocks: MapBlock[] = [];
  private current?: string;
  private position?: string;
  /** AI is on in Reading settings, so the reader offers Points. */
  private aiOn = false;
  private readonly pointsRequests = new PointsRequests(message => this.post(message));

  constructor(private readonly host: PdfHost) {}

  connect(port: chrome.runtime.Port) {
    const previous = this.port;
    this.port = port;
    previous?.disconnect();
    port.onMessage.addListener((message: PanelToPage) => {
      if (this.port === port) this.handle(message);
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (this.port !== port) return;
      this.port = undefined;
      this.pointsRequests.forget();
      // The panel closed or went to another tab: the reader's rail is back until it returns.
      const reader = this.host.reader();
      reader?.setPoints(undefined);
      reader?.setPanel();
    });
    this.post({ type: 'hello', version: CONTENT_VERSION, pdf: false });
    this.announce();
    this.attach();
  }

  /** A PDF opened, or reading one began or ended: the panel's Contents follow. */
  setDocument(document: PdfSnapshot | undefined, loading = false) {
    const changed = document !== this.document;
    const started = loading && !this.loading;
    this.loading = loading;
    if (changed) {
      this.document = document;
      this.contents = undefined;
      this.current = this.position = undefined;
      try {
        if (document) this.contents = pdfContents(document.blocks, document.title);
      } catch (error) {
        console.warn('Pleat Reader could not build Contents for this PDF', error);
      }
      if (!this.contents?.map.sentences.length) this.contents = undefined;
      this.blocks = this.contents?.map.blocks ?? [];
      this.url = document
        ? `${location.origin}${location.pathname}?${new URLSearchParams({ pdf: document.title, sentences: String(this.contents?.map.sentences.length ?? 0) })}`
        : '';
    }
    // A new PDF loading keeps the current one's Contents until it is ready.
    if (changed || (started && !this.contents) || (!loading && !this.contents)) this.announce();
  }

  /** Links a newly opened reader to the panel, when one is connected. */
  attach() {
    const reader = this.host.reader();
    if (!reader || !this.port || !this.contents) return;
    reader.setPanel(this.selected, this.outlineRow);
    reader.setPoints(this.points());
  }

  notify() {
    this.post(
      stateMessage({
        current: this.current,
        position: this.position,
        reader: Boolean(this.host.reader()),
        page: false,
      }),
    );
  }

  private post(message: PageToPanel) {
    try {
      this.port?.postMessage(message);
    } catch {
      /* The panel closed. */
    }
  }

  private announce() {
    if (this.contents) {
      this.post({ type: 'contents', contents: { kind: 'pdf', url: this.url, map: this.contents.map } });
      this.notify();
    } else if (this.loading) this.post({ type: 'loading', step: 'pdf' });
    else this.post({ type: 'no-contents', reason: this.document ? 'no-text' : 'no-pdf' });
  }

  private handle(message: PanelToPage) {
    if (!this.contents) return;
    switch (message.type) {
      case 'go':
        this.go(message.id);
        break;
      case 'reader':
        if (message.on) this.host.open();
        else this.host.close();
        this.notify();
        break;
      case 'ai':
        this.aiOn = message.on;
        this.host.reader()?.setPoints(this.points());
        break;
      case 'points':
        this.pointsRequests.answer(message.id, message.reply);
        break;
      case 'blocks':
        if (sameRows(message.blocks, this.blocks)) break;
        this.blocks = message.blocks;
        if (this.current && !this.find(this.current)) this.current = undefined;
        this.host.reader()?.outlineChanged();
        this.notify();
        break;
    }
  }

  private find(id?: string) {
    return id ? this.blocks.find(block => block.id === id) : undefined;
  }

  /** Opens the reader if it is closed, at the row's first block. */
  private go(id: string) {
    const block = this.find(id);
    if (!block || !this.contents) return;
    const reader = this.host.reader() ?? this.host.open();
    this.current = this.position = id;
    reader?.goToBlock(this.contents.readerOf[this.contents.map.sentences[block.from]?.source ?? -1] ?? -1);
    this.notify();
  }

  private rowOf(index: number) {
    const order = this.contents?.sentenceOf[index] ?? -1;
    if (order < 0) return undefined;
    return rowAt(this.blocks, order) ?? this.blocks.find(row => !row.parentId && row.from <= order && order <= row.to);
  }

  /** A block selected in the reader: "you are here" moves to its row. */
  private selected = (_text: string, index: number) => {
    const row = this.rowOf(index);
    if (!row || row.id === this.position) return;
    this.position = row.id;
    this.notify();
  };

  /** A reader block's row and section, named as in the panel, for the Pleat layout's folds. */
  private outlineRow = (_text: string, index: number): OutlineRow | undefined => {
    const row = this.rowOf(index);
    if (!row) return undefined;
    return outlineRowOf(this.blocks, row, rowNames(this.blocks, this.host.settings().sectionNumbers));
  };

  private points() {
    return this.aiOn && this.port ? this.pointsRequests.ask : undefined;
  }
}
