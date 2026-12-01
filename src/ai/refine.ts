// Split with AI: asks the chosen AI for parts and names, and returns a proposal only when the
// reply passes the checks in validate.ts.
import { LONG, type ParsedMap } from '../map';
import { childrenOf } from '../map/rows';
import { geminiProvider } from './gemini';
import { onDeviceProvider } from './on-device';
import { buildRequest, buildSectionRequest, chunkRanges } from './prompt';
import { route, type RouteInput, type Unavailable } from './route';
import type { AiSettings } from './settings';
import { AiError, type AiErrorCode, type AiProvider, type ProviderId, type RefineRequest } from './types';
import { type AiPart, validateProposal } from './validate';

/** One request and what came back, for debugging: logged to the panel's console and copyable from the error card. */
export interface AiTraceEntry {
  label: string;
  prompt: string;
  reply?: unknown;
  error?: string;
  ms: number;
}

export interface ProposeContext {
  settings: AiSettings;
  /** The page's host, for the excluded-sites check on automatic runs. */
  host?: string;
  /** Injected in tests; built from settings otherwise. */
  providers?: Partial<Record<ProviderId, AiProvider>>;
  onDownloadProgress?: (fraction: number) => void;
  /** Requests answered so far, of how many. */
  onProgress?: (done: number, total: number) => void;
  onTrace?: (entry: AiTraceEntry) => void;
  /** A video's sentence start times, in seconds: the text is a transcript, split into chapters. */
  times?: number[];
  /** Time allowed for each request. */
  timeoutMs?: number;
}

export type ProposeResult =
  | { proposal: ParsedMap; provider: ProviderId; where: 'device' | 'cloud' }
  | { unavailable: Unavailable }
  | { error: AiErrorCode | 'cancelled' | 'timeout' | 'no-change' };

type Ask = (request: RefineRequest, label: string) => Promise<unknown>;

const MAX_PIECES = 8;

/**
 * Asks the chosen AI for better parts and names. It never commits anything: the panel shows the
 * proposal for review ("Use these" / "Keep paragraphs"), or applies it directly when the user
 * turned on "Use AI parts without asking". Any failure leaves the current Contents as it was.
 *
 * On a page with headings, the headings stay and AI can only add parts inside long stretches, so
 * only those stretches are sent, one at a time. A page without headings is sent whole, in pieces
 * if it is too long for one request.
 */
export async function proposeMap(
  map: ParsedMap,
  context: ProposeContext,
  trigger: 'user' | 'auto',
  signal?: AbortSignal,
): Promise<ProposeResult> {
  if (!map.sentences.length) return { unavailable: 'empty' };
  const chosen = await chooseProvider(context, map.language, { host: context.host, trigger, rough: map.rough });
  if ('unavailable' in chosen) return chosen;
  const { provider } = chosen;
  const { ask, timedOut } = asker(provider, context, signal);
  try {
    return await askForParts(map, ask, context, provider);
  } catch (error) {
    if (signal?.aborted) return { error: 'cancelled' };
    if (timedOut()) return { error: 'timeout' };
    console.warn('Pleat Reader could not split this page with AI', error);
    return { error: error instanceof AiError ? error.code : 'failed' };
  } finally {
    provider.dispose?.();
  }
}

/** The provider the settings choose for this request, or why there is none. Only on-device AI is asked if it can run. */
export async function chooseProvider(
  context: Pick<ProposeContext, 'settings' | 'providers' | 'onDownloadProgress'>,
  language: string,
  request: Pick<RouteInput, 'host' | 'trigger' | 'rough'>,
): Promise<{ provider: AiProvider } | { unavailable: Unavailable }> {
  const { settings } = context;
  const device = context.providers?.device ?? onDeviceProvider({ onDownloadProgress: context.onDownloadProgress });
  const deviceAvailability = settings.provider === 'device' ? await device.availability(language) : undefined;
  const decision = route({ settings, deviceAvailability, ...request });
  if ('unavailable' in decision) return decision;
  return {
    provider: decision.use === 'device' ? device : (context.providers?.gemini ?? geminiProvider(settings.geminiKey)),
  };
}

/** Asks for parts, then checks them against the page: a proposal only if they hold and change something. */
async function askForParts(
  map: ParsedMap,
  ask: Ask,
  context: ProposeContext,
  provider: AiProvider,
): Promise<ProposeResult> {
  const parts = map.blocks.some(block => block.fromHeading)
    ? await splitStretches(map, ask, context.onProgress)
    : await splitWhole(map, ask, context.onProgress, context.times);
  if (parts === 'nothing-long') return { unavailable: 'short-sections' };
  if (!parts) return { error: 'bad-output' };
  const blocks = validateProposal({ parts }, map);
  if (!blocks) {
    console.warn('Pleat Reader could not use the AI’s parts', { sentences: map.sentences.length, parts });
    return { error: 'bad-output' };
  }
  // The same rows under the same names: offering it for review would look like a suggestion.
  if (blocks.every(block => !block.isNew && !block.titleIsGenerated)) return { error: 'no-change' };
  return {
    proposal: { ...map, blocks, rough: false, roughReason: undefined },
    provider: provider.id,
    where: provider.where,
  };
}

/** Sends requests to one provider, each with its own time limit, tracing every prompt and answer. */
export function asker(
  provider: AiProvider,
  context: Pick<ProposeContext, 'timeoutMs' | 'onTrace'>,
  signal?: AbortSignal,
): { ask: Ask; timedOut: () => boolean } {
  let timedOut = false;
  const ask: Ask = async (request, label) => {
    signal?.throwIfAborted();
    const timeout = new AbortController();
    const timer = setTimeout(
      () => {
        timedOut = true;
        timeout.abort();
      },
      context.timeoutMs ?? (provider.where === 'device' ? 90_000 : 45_000),
    );
    const started = Date.now();
    try {
      const reply = await provider.refine(request, signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal);
      trace(context, { label, prompt: request.prompt, reply, ms: Date.now() - started });
      return reply;
    } catch (error) {
      trace(context, {
        label,
        prompt: request.prompt,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
        ms: Date.now() - started,
      });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
  return { ask, timedOut: () => timedOut };
}

function trace(context: Pick<ProposeContext, 'onTrace'>, entry: AiTraceEntry) {
  context.onTrace?.(entry);
  // Right-click the side panel, Inspect, Console: every request with its prompt and the raw answer.
  console.groupCollapsed(
    `Pleat Reader AI · ${entry.label} · ${(entry.ms / 1000).toFixed(1)} s${entry.error ? ' · failed' : ''}`,
  );
  console.log(entry.prompt);
  console.log(entry.error ?? entry.reply);
  console.groupEnd();
}

/** A page without headings, whole; in pieces cut at row edges when it is too long for one request. */
async function splitWhole(
  map: ParsedMap,
  ask: Ask,
  onProgress?: ProposeContext['onProgress'],
  times?: number[],
): Promise<unknown[] | null> {
  for (let pieces = 1; pieces <= MAX_PIECES; pieces *= 2) {
    try {
      const ranges = chunkRanges(map, pieces);
      const parts: unknown[] = [];
      onProgress?.(0, ranges.length);
      for (const [i, range] of ranges.entries()) {
        const reply = (await ask(
          buildRequest(map, range.from, range.to, times),
          ranges.length > 1 ? `piece ${i + 1} of ${ranges.length}` : 'whole page',
        )) as { parts?: unknown[] } | null;
        if (!reply || !Array.isArray(reply.parts)) return null;
        parts.push(...reply.parts);
        onProgress?.(i + 1, ranges.length);
      }
      return parts;
    } catch (error) {
      if (!(error instanceof AiError && error.code === 'too-long') || pieces * 2 > MAX_PIECES) throw error;
    }
  }
  throw new AiError('too-long', 'The page is too long, even in pieces.');
}

/**
 * A page with headings: each stretch with no heading inside that runs longer than the rules allow
 * (a section without parts, a section's intro, a part) is asked about on its own, and the parts AI
 * finds are added inside it. Everything else stays as the rules made it.
 */
async function splitStretches(
  map: ParsedMap,
  ask: Ask,
  onProgress?: ProposeContext['onProgress'],
): Promise<AiPart[] | null | 'nothing-long'> {
  const sections: AiPart[] = map.blocks
    .filter(block => !block.parentId)
    .map(block => ({
      from: block.from,
      to: block.to,
      title: block.title,
      children: childrenOf(map.blocks, block.id).map(child => ({ from: child.from, to: child.to, title: child.title })),
    }));
  const stretches: { from: number; to: number; heading: string }[] = [];
  for (const section of sections) {
    const children = section.children!;
    if (!children.length) stretches.push({ from: section.from, to: section.to, heading: section.title });
    else {
      stretches.push({ from: section.from, to: children[0].from - 1, heading: section.title });
      for (const child of children) stretches.push({ from: child.from, to: child.to, heading: child.title });
    }
  }
  const long = stretches.filter(stretch => stretch.to - stretch.from + 1 > LONG);
  if (!long.length) return 'nothing-long';

  // A stretch too long for one request is halved; each half gets its own parts.
  const askStretch = async (
    from: number,
    to: number,
    heading: string,
    label: string,
    depth = 0,
  ): Promise<{ from: number; title: string }[]> => {
    try {
      const reply = (await ask(buildSectionRequest(map, from, to, heading), label)) as { parts?: unknown[] } | null;
      return (Array.isArray(reply?.parts) ? reply.parts : []).flatMap(part => {
        const p = part as Record<string, unknown> | null;
        const start = Number(p?.from);
        return Number.isInteger(start) && start >= from && start <= to
          ? [{ from: start, title: typeof p?.title === 'string' ? p.title : '' }]
          : [];
      });
    } catch (error) {
      if (!(error instanceof AiError && error.code === 'too-long') || depth >= 3 || to - from < 8) throw error;
      const middle = Math.floor((from + to + 1) / 2);
      return [
        ...(await askStretch(from, middle - 1, heading, `${label}, first half`, depth + 1)),
        ...(await askStretch(middle, to, heading, `${label}, second half`, depth + 1)),
      ];
    }
  };
  let added = 0;
  onProgress?.(0, long.length);
  for (const [i, stretch] of long.entries()) {
    for (const found of await askStretch(
      stretch.from,
      stretch.to,
      stretch.heading,
      `“${stretch.heading}” (${i + 1} of ${long.length})`,
    )) {
      // The stretch's own first sentence already starts a row.
      if (found.from === stretch.from) continue;
      const section = sections.find(item => item.from <= found.from && found.from <= item.to)!;
      section.children!.push({ from: found.from, to: found.from, title: found.title });
      added++;
    }
    onProgress?.(i + 1, long.length);
  }
  return added ? sections : null;
}
