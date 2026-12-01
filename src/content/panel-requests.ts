// What every tab's side of the panel connection shares: web pages, videos and the PDF reader alike.
import type { MapBlock } from '../map';
import { rowNumbers } from '../map/rows';
import type { PageToPanel, PointsReply } from '../shared/messages';
import type { AskPoints } from './points-ui';
import type { OutlineRow } from './reader-types';

interface PointsJob {
  update: (reply: PointsReply) => void;
  text: string;
  language: string;
}

/** Rows named as the panel shows them: "2.1 Title" when sections are numbered. */
export interface RowNames {
  numbers?: Map<string, string>;
  name: (row: MapBlock) => string;
}

/** Points: the panel runs the AI, so each request goes there and its answer comes back by id. */
export class PointsRequests {
  private jobs = new Map<number, PointsJob>();
  private nextId = 0;

  constructor(private readonly post: (message: PageToPanel) => void) {}

  readonly ask: AskPoints = (text, language, update) => {
    const id = ++this.nextId;
    this.jobs.set(id, { update, text, language });
    update({ state: 'working' });
    this.post({ type: 'points', id, text, language });
    return () => {
      if (this.jobs.delete(id)) this.post({ type: 'points-cancel', id });
    };
  };

  /** An answer, or progress, from the panel. */
  answer(id: number, reply: PointsReply) {
    const job = this.jobs.get(id);
    if (!job) return;
    if (reply.state !== 'working') this.jobs.delete(id);
    job.update(reply);
  }

  /** Asks again for every open request: the panel came back to the tab. */
  resend() {
    for (const [id, job] of this.jobs) this.post({ type: 'points', id, text: job.text, language: job.language });
  }

  /** Tells the panel to stop working on every open request, and forgets them. */
  cancelAll() {
    for (const id of this.jobs.keys()) this.post({ type: 'points-cancel', id });
    this.forget();
  }

  /** Forgets every open request without telling the panel: it is gone. */
  forget() {
    this.jobs.clear();
  }
}

export function rowNames(blocks: MapBlock[], numbered: boolean): RowNames {
  const numbers = numbered ? rowNumbers(blocks) : undefined;
  return { numbers, name: row => `${numbers?.get(row.id) ? `${numbers.get(row.id)} ` : ''}${row.title}` };
}

/** A row and its section, named as in the panel, for Reader view's folds and running head. */
export function outlineRowOf(blocks: MapBlock[], row: MapBlock, { numbers, name }: RowNames): OutlineRow {
  const section = blocks.find(block => block.id === row.parentId) ?? row;
  return {
    id: row.id,
    section: section.id,
    label: name(row),
    sectionLabel: name(section),
    sectionNumber: numbers?.get(section.id) || undefined,
    sectionTitle: section.title,
    number: numbers?.get(row.id) || undefined,
    title: row.title,
  };
}

/** The panel sends the rows it shows again when it comes back to the tab: nothing changed then. */
export function sameRows(sent: MapBlock[], held: MapBlock[]) {
  return JSON.stringify(sent) === JSON.stringify(held);
}

/**
 * Where the reader is, and which reading mode is on, for the panel's "you are here" and mode bar. `reading`: a
 * video is playing.
 */
export function stateMessage(state: {
  current?: string;
  position?: string;
  reading?: boolean;
  reader: boolean;
  page: boolean;
}): PageToPanel {
  return {
    type: 'state',
    current: state.current,
    position: state.position ?? state.current,
    reading: state.reading ?? false,
    reader: state.reader,
    page: state.page,
  };
}
