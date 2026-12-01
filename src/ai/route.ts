// Whether AI may run, and which one: the one the reader chose, or why it cannot run here.
import { type AiSettings, isExcludedSite } from './settings';
import type { Availability, ProviderId } from './types';

export type Unavailable =
  | 'off'
  | 'no-key'
  | 'device-no-browser-support'
  | 'device-language'
  | 'device-unsupported'
  | 'device-downloadable'
  | 'device-downloading'
  | 'auto-off'
  | 'not-rough'
  | 'excluded-site'
  | 'empty'
  | 'short-sections';

export interface RouteInput {
  settings: AiSettings;
  /** On-device availability for this page's language. Only consulted when the user chose on-device AI. */
  deviceAvailability?: Availability;
  host?: string;
  /** `user`: the Split with AI button. `auto`: a rough page with "Use AI parts without asking" on. */
  trigger: 'user' | 'auto';
  rough: boolean;
}

/** Uses the one AI the user chose. There is no fallback chain: choosing Gemini is the opt-in to sending text to Google. */
export function route(input: RouteInput): { use: ProviderId } | { unavailable: Unavailable } {
  const { settings } = input;
  if (settings.provider === 'off') return { unavailable: 'off' };
  const blocked = input.trigger === 'auto' ? autoBlocked(input) : undefined;
  if (blocked) return { unavailable: blocked };
  if (settings.provider === 'gemini') return settings.geminiKey ? { use: 'gemini' } : { unavailable: 'no-key' };
  return deviceRoute(input);
}

/** Why AI may not run without a click here, if it may not. */
function autoBlocked({ settings, rough, host }: RouteInput): Unavailable | undefined {
  if (!settings.autoApply) return 'auto-off';
  if (!rough) return 'not-rough';
  if (isExcludedSite(host, settings.excludedSites)) return 'excluded-site';
  return undefined;
}

function deviceRoute({ deviceAvailability, trigger }: RouteInput): { use: 'device' } | { unavailable: Unavailable } {
  switch (deviceAvailability) {
    case 'available':
      return { use: 'device' };
    // Starting or waiting for the one-time model download needs a click, never an automatic run.
    case 'downloadable':
      return trigger === 'user' ? { use: 'device' } : { unavailable: 'device-downloadable' };
    case 'downloading':
      return trigger === 'user' ? { use: 'device' } : { unavailable: 'device-downloading' };
    case 'no-browser-support':
      return { unavailable: 'device-no-browser-support' };
    case 'unsupported-language':
      return { unavailable: 'device-language' };
    default:
      return { unavailable: 'device-unsupported' };
  }
}
