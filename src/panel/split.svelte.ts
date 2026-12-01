// Split with AI: asks the model for parts, then holds the proposal for review, or why it failed.
import { type AiSettings, type AiTraceEntry, proposeMap, type Unavailable } from '../ai';
import type { MapBlock, ParsedMap } from '../map';
import { errorText, unavailableText } from './text';

export type Phase = 'idle' | 'working' | 'review' | 'error';

export class Split {
  phase = $state<Phase>('idle');
  /** The suggested parts, while they are reviewed. */
  proposal = $state.raw<MapBlock[] | undefined>();
  /** Why the split failed. */
  message = $state('');
  /** How far the on-device model has downloaded, from 0 to 1. */
  progress = $state<number | undefined>();
  /** Requests answered so far, of how many. */
  steps = $state<{ done: number; total: number } | undefined>();
  /** The last split's requests and answers, for "Copy details" when it fails. */
  trace = $state.raw<AiTraceEntry[]>([]);
  copied = $state(false);

  private running: AbortController | undefined;

  /**
   * Asks for parts. Returns true when there is a proposal, now in review: an automatic split (or
   * "use them without asking") then applies it at once. An automatic split fails quietly.
   */
  async run(
    map: ParsedMap,
    context: { settings: AiSettings; host: string; times?: number[] },
    trigger: 'user' | 'auto',
  ): Promise<boolean> {
    if (this.phase === 'working') return false;
    this.running?.abort();
    const controller = new AbortController();
    this.running = controller;
    this.phase = 'working';
    this.message = '';
    this.progress = undefined;
    this.steps = undefined;
    this.copied = false;
    this.trace = [];
    const result = await proposeMap(
      map,
      {
        ...context,
        onDownloadProgress: fraction => {
          this.progress = fraction;
        },
        onProgress: (done, total) => {
          this.steps = { done, total };
        },
        onTrace: entry => {
          this.trace = [...this.trace, entry];
        },
      },
      trigger,
      controller.signal,
    );
    if (this.running !== controller) return false;
    if ('proposal' in result) {
      this.proposal = result.proposal.blocks;
      this.phase = 'review';
      return true;
    }
    if ('error' in result && result.error === 'cancelled') {
      this.phase = 'idle';
      return false;
    }
    this.phase = trigger === 'auto' ? 'idle' : 'error';
    this.message =
      'unavailable' in result ? unavailableText(result.unavailable as Unavailable) : errorText(result.error);
    return false;
  }

  /** Stops a split and forgets its proposal or error. */
  reset() {
    this.running?.abort();
    this.proposal = undefined;
    this.phase = 'idle';
    this.message = '';
  }

  /** The reviewed proposal, accepted: returns it and goes back to idle. */
  accept() {
    const accepted = this.proposal;
    this.proposal = undefined;
    this.phase = 'idle';
    return accepted;
  }

  /** The failed split's prompts and answers, to paste into a bug report. They include the page's text. */
  async copyDetails(page: string, provider: AiSettings['provider']) {
    const details = { page, provider, error: this.message, requests: this.trace };
    await navigator.clipboard.writeText(JSON.stringify(details, null, 2));
    this.copied = true;
  }
}
