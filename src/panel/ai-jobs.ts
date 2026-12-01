// AI the page asks for: Points for a paragraph, and punctuation for a paragraph of auto-captions. AI
// runs in the panel, since only extension pages can use it. Answers are kept per paragraph, so going
// back to one is instant.
import { type AiSettings, makePoints, punctuate } from '../ai';
import type { PanelToPage, PointsReply } from '../shared/messages';
import { pointsReply } from './text';

/** Reasons a punctuation request fails that hold for every paragraph: AI off, no key, offline. */
const EVERYWHERE = ['bad-key', 'rate-limit', 'network', 'unavailable'];

export class AiJobs {
  /** Requests in progress, by the page's request id. */
  private pointsJobs = new Map<number, AbortController>();
  private punctuateJobs = new Map<number, AbortController>();
  private pointsCache = new Map<string, PointsReply>();
  private punctuateCache = new Map<string, { text: string; where: 'device' | 'cloud' }>();

  constructor(
    private send: (message: PanelToPage) => void,
    /** The AI settings now, as a plain object. */
    private settings: () => AiSettings,
  ) {}

  /** Points for one paragraph, asked for by Read on page or Reader view. */
  async points(id: number, text: string, language: string) {
    const settings = this.settings();
    const key = `${settings.provider}|${language}|${text}`;
    const known = this.pointsCache.get(key);
    if (known) {
      this.send({ type: 'points', id, reply: known });
      return;
    }
    const controller = new AbortController();
    this.pointsJobs.set(id, controller);
    const result = await makePoints(
      text,
      language,
      {
        settings,
        onDownloadProgress: download => this.send({ type: 'points', id, reply: { state: 'working', download } }),
      },
      controller.signal,
    );
    if (this.pointsJobs.get(id) !== controller) return;
    this.pointsJobs.delete(id);
    const reply = pointsReply(result);
    if (!reply) return;
    if (reply.state === 'done' || reply.state === 'short') remember(this.pointsCache, 300, key, reply);
    this.send({ type: 'points', id, reply });
  }

  /** Punctuation for a paragraph of auto-captions, asked for by a video's Read along. */
  async punctuate(id: number, text: string, language: string) {
    const settings = this.settings();
    const key = `${settings.provider}|${language}|${text}`;
    const known = this.punctuateCache.get(key);
    if (known) {
      this.send({ type: 'punctuated', id, ...known });
      return;
    }
    const controller = new AbortController();
    this.punctuateJobs.set(id, controller);
    const result = await punctuate(text, language, { settings }, controller.signal);
    if (this.punctuateJobs.get(id) !== controller) return;
    this.punctuateJobs.delete(id);
    if ('error' in result && result.error === 'cancelled') return;
    if ('text' in result) {
      remember(this.punctuateCache, 500, key, { text: result.text, where: result.where });
      this.send({ type: 'punctuated', id, text: result.text, where: result.where });
    } else {
      const everywhere = 'unavailable' in result || EVERYWHERE.includes(result.error);
      this.send({ type: 'punctuated', id, everywhere });
    }
  }

  /** The page no longer needs this answer. */
  cancel(kind: 'points' | 'punctuate', id: number) {
    const jobs = kind === 'points' ? this.pointsJobs : this.punctuateJobs;
    jobs.get(id)?.abort();
    jobs.delete(id);
  }

  /** The panel leaves this page: nothing asked for is needed any more. */
  cancelAll() {
    for (const controller of [...this.pointsJobs.values(), ...this.punctuateJobs.values()]) controller.abort();
    this.pointsJobs.clear();
    this.punctuateJobs.clear();
  }
}

/** Keeps an answer, forgetting the oldest past `limit`. */
function remember<T>(cache: Map<string, T>, limit: number, key: string, value: T) {
  if (cache.size >= limit) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
}
