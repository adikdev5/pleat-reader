// The browser's built-in Prompt API: Gemini Nano in Chrome 138+, Phi-4-mini in Edge where Edge offers it.
// Feature-detected, since the manifest allows Chrome 120 and stable Edge may not have it yet.
import { AiError, type AiProvider, type Availability, type RefineRequest } from './types';

interface LanguageModelSession {
  prompt(input: string, options?: { responseConstraint?: unknown; signal?: AbortSignal }): Promise<string>;
  measureInputUsage?(input: string): Promise<number>;
  inputQuota?: number;
  clone?(options?: { signal?: AbortSignal }): Promise<LanguageModelSession>;
  destroy(): void;
}

interface LanguageModelOptions {
  expectedInputs?: { type: 'text'; languages: string[] }[];
  expectedOutputs?: { type: 'text'; languages: string[] }[];
  initialPrompts?: { role: 'system' | 'user' | 'assistant'; content: string }[];
  monitor?: (monitor: EventTarget) => void;
  signal?: AbortSignal;
}

interface LanguageModelStatic {
  availability(options?: LanguageModelOptions): Promise<Availability>;
  create(options?: LanguageModelOptions): Promise<LanguageModelSession>;
}

const api = () => (globalThis as { LanguageModel?: LanguageModelStatic }).LanguageModel;
const languages = (language: string) => {
  const base = language.split('-')[0].toLowerCase();
  return {
    expectedInputs: [{ type: 'text' as const, languages: [base] }],
    expectedOutputs: [{ type: 'text' as const, languages: [base] }],
  };
};

export function onDeviceProvider(options: { onDownloadProgress?: (fraction: number) => void } = {}): AiProvider {
  let base: Promise<LanguageModelSession> | undefined;
  return {
    id: 'device',
    where: 'device',
    async availability(language) {
      const model = api();
      if (!model) return 'no-browser-support';
      try {
        const result = await model.availability(languages(language));
        if (result !== 'unavailable') return result;
        // Asked again without a language: if the model runs here at all, the language is the reason.
        return (await model.availability()) === 'unavailable' ? 'unavailable' : 'unsupported-language';
      } catch {
        return 'unavailable';
      }
    },
    async refine(request: RefineRequest, signal) {
      const model = api();
      if (!model) throw new AiError('unavailable', 'This browser has no on-device AI.');
      const settings = {
        ...languages(request.language),
        initialPrompts: [{ role: 'system' as const, content: request.system }],
      };
      let session: LanguageModelSession;
      try {
        // Starting the model is slow, so one split starts it once and gives each request a fresh copy.
        base ??= model.create({
          ...settings,
          monitor: monitor =>
            monitor.addEventListener('downloadprogress', event =>
              options.onDownloadProgress?.((event as ProgressEvent).loaded),
            ),
        });
        const root = await untilAborted(base, signal);
        if (root.clone) session = await root.clone({ signal });
        else {
          // No copies in this browser: this request uses the session up, and the next starts another.
          session = root;
          base = undefined;
        }
      } catch (error) {
        if (signal.aborted) throw error;
        base = undefined;
        throw new AiError('unavailable', `On-device AI could not start: ${(error as Error).message}`);
      }
      try {
        if (
          session.measureInputUsage &&
          session.inputQuota !== undefined &&
          (await session.measureInputUsage(request.prompt)) > session.inputQuota
        ) {
          throw new AiError('too-long', 'The page is longer than on-device AI can read at once.');
        }
        const reply = await session.prompt(request.prompt, { responseConstraint: request.schema, signal });
        try {
          return JSON.parse(reply);
        } catch {
          throw new AiError('bad-output', `On-device AI did not reply with JSON: ${reply.slice(0, 2000)}`);
        }
      } catch (error) {
        if (error instanceof AiError || signal.aborted) throw error;
        if ((error as Error).name === 'QuotaExceededError')
          throw new AiError('too-long', 'The page is longer than on-device AI can read at once.');
        throw new AiError('failed', (error as Error).message);
      } finally {
        session.destroy();
      }
    },
    dispose() {
      void base?.then(session => session.destroy()).catch(() => {});
      base = undefined;
    },
  };
}

function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
