// Punctuation for auto-generated captions, which arrive as words with no full stops or capitals.
// The model adds only punctuation, capitals and sentence breaks; the check below keeps its answer
// only when every letter and digit is the one that was spoken, in the same order. Otherwise the
// paragraph stays as the captions have it.
import { geminiProvider } from './gemini';
import { onDeviceProvider } from './on-device';
import { asker } from './refine';
import { parseReply } from './reply';
import { route, type Unavailable } from './route';
import type { AiSettings } from './settings';
import { AiError, type AiErrorCode, type AiProvider, type ProviderId, type RefineRequest } from './types';

type PunctuateError = AiErrorCode | 'cancelled' | 'timeout' | 'changed-words';

export type PunctuateResult =
  | { text: string; provider: ProviderId; where: 'device' | 'cloud' }
  | { unavailable: Unavailable }
  | { error: PunctuateError; detail?: string };

export interface PunctuateContext {
  settings: AiSettings;
  /** Injected in tests; built from settings otherwise. */
  providers?: Partial<Record<ProviderId, AiProvider>>;
  timeoutMs?: number;
}

const SYSTEM =
  'You add punctuation to speech transcribed without it. You add full stops, commas, question marks, apostrophes and capital letters, and nothing else: you never add, drop, reorder or change a word, and you never fix grammar or remove filler words. Reply with JSON only.';

const SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: { text: { type: 'string' } },
  required: ['text'],
};

/** A paragraph's letters and digits only: what was said, without spacing, punctuation or case. */
const spoken = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** @internal Exported for tests. */
export function buildPunctuateRequest(text: string, language: string): RefineRequest {
  const prompt = [
    `Language: ${language}.`,
    'Add punctuation and capital letters to this transcript so it reads as sentences. Keep every word exactly as it is, in the same order, including repeated words and fillers such as "um" or "you know".',
    '',
    'Transcript:',
    text,
  ].join('\n');
  return { system: SYSTEM, prompt, schema: SCHEMA, language };
}

/**
 * The punctuated text, or why it can't be used: a word changed, added or dropped.
 * @internal Exported for tests.
 */
export function checkPunctuated(reply: unknown, original: string): { text: string } | { problem: string } {
  let value: unknown;
  try {
    value = parseReply(reply);
  } catch {
    return { problem: 'the answer wasn’t JSON' };
  }
  const text =
    typeof (value as { text?: unknown })?.text === 'string'
      ? (value as { text: string }).text.replace(/\s+/g, ' ').trim()
      : '';
  if (!text) return { problem: 'the answer had no text' };
  const before = spoken(original),
    after = spoken(text);
  if (before === after) return { text };
  let at = 0;
  while (at < before.length && before[at] === after[at]) at++;
  return { problem: `the words changed near “${before.slice(Math.max(0, at - 12), at + 12)}”` };
}

/**
 * Asks the chosen AI to punctuate one paragraph of captions. Asks once more when the first answer
 * changes the words, since small models vary between answers. Never starts the on-device model's
 * download: that needs a click on Split with AI or Points.
 */
export async function punctuate(
  text: string,
  language: string,
  context: PunctuateContext,
  signal?: AbortSignal,
): Promise<PunctuateResult> {
  const { settings } = context;
  const device = context.providers?.device ?? onDeviceProvider({});
  const deviceAvailability = settings.provider === 'device' ? await device.availability(language) : undefined;
  if (deviceAvailability === 'downloadable' || deviceAvailability === 'downloading')
    return { unavailable: `device-${deviceAvailability}` };
  const decision = route({ settings, deviceAvailability, trigger: 'user', rough: true });
  if ('unavailable' in decision) return decision;
  const provider =
    decision.use === 'device' ? device : (context.providers?.gemini ?? geminiProvider(settings.geminiKey));
  const { ask, timedOut } = asker(provider, context, signal);
  try {
    const request = buildPunctuateRequest(text, language);
    let detail = '';
    for (const label of ['punctuation', 'punctuation, second try']) {
      const checked = checkPunctuated(await ask(request, label), text);
      if ('text' in checked) return { text: checked.text, provider: provider.id, where: provider.where };
      detail = checked.problem;
      console.warn(`Pleat Reader AI · ${label} · not used: ${detail}`);
    }
    return { error: 'changed-words', detail };
  } catch (error) {
    if (signal?.aborted) return { error: 'cancelled' };
    if (timedOut()) return { error: 'timeout' };
    console.warn('Pleat Reader could not punctuate this paragraph', error);
    return { error: error instanceof AiError ? error.code : 'failed' };
  } finally {
    provider.dispose?.();
  }
}
