// What an AI provider is: what it is asked, what it answers, and how it fails.

export type ProviderId = 'device' | 'gemini';
/**
 * Chrome's own answers, plus why on-device AI can't run when the cause is known:
 * `no-browser-support`, this browser has no on-device AI at all (older Chrome, other browsers);
 * `unsupported-language`, it runs here but not for this page's language.
 */
export type Availability =
  'available' | 'downloadable' | 'downloading' | 'unavailable' | 'no-browser-support' | 'unsupported-language';

export interface RefineRequest {
  system: string;
  prompt: string;
  /** JSON Schema for the reply. */
  schema: Record<string, unknown>;
  language: string;
}

export interface AiProvider {
  id: ProviderId;
  /** Where the page text goes: stays on this device, or is sent to a cloud service. */
  where: 'device' | 'cloud';
  availability(language: string): Promise<Availability>;
  /** Returns the parsed JSON reply. Validation happens in one place, not per provider. */
  refine(request: RefineRequest, signal: AbortSignal): Promise<unknown>;
  /** Frees anything kept between the requests of one split. */
  dispose?(): void;
}

export type AiErrorCode = 'bad-key' | 'rate-limit' | 'network' | 'bad-output' | 'too-long' | 'unavailable' | 'failed';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}
