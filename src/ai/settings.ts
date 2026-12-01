// AI settings live under their own storage key, apart from reading preferences, so the
// Gemini key is not part of the settings object every tab applies.
export interface AiSettings {
  provider: 'device' | 'gemini' | 'off';
  geminiKey: string;
  /** "Use AI parts without asking" on rough pages. */
  autoApply: boolean;
  /** Sites where AI never runs by itself. `*.` matches subdomains; `private-network` matches localhost and private IP addresses. */
  excludedSites: string[];
}

const DEFAULT_EXCLUDED_SITES = [
  'mail.google.com',
  'docs.google.com',
  'drive.google.com',
  'outlook.live.com',
  'outlook.office.com',
  'outlook.office365.com',
  'mail.yahoo.com',
  'mail.proton.me',
  'www.icloud.com',
  'notion.so',
  '*.notion.so',
  '*.notion.site',
  '*.sharepoint.com',
  '*.local',
  '*.internal',
  '*.intranet',
  '*.corp',
  'private-network',
];

export const AI_DEFAULTS: AiSettings = {
  provider: 'device',
  geminiKey: '',
  autoApply: false,
  excludedSites: DEFAULT_EXCLUDED_SITES,
};

export function normalizeAiSettings(data: unknown): AiSettings {
  const value = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const sites = Array.isArray(value.excludedSites)
    ? value.excludedSites
        .filter((site): site is string => typeof site === 'string' && /^[\w.*-]{1,253}$/.test(site.trim()))
        .map(site => site.trim().toLowerCase())
    : DEFAULT_EXCLUDED_SITES;
  return {
    provider: value.provider === 'gemini' || value.provider === 'off' ? value.provider : 'device',
    geminiKey: typeof value.geminiKey === 'string' ? value.geminiKey.trim().slice(0, 200) : '',
    autoApply: value.autoApply === true,
    excludedSites: sites,
  };
}

export async function readAiSettings(): Promise<AiSettings> {
  const { ai } = await chrome.storage.local.get('ai');
  return normalizeAiSettings(ai);
}

export async function saveAiSettings(patch: Partial<AiSettings>): Promise<AiSettings> {
  const next = normalizeAiSettings({ ...(await readAiSettings()), ...patch });
  await chrome.storage.local.set({ ai: next });
  return next;
}

export function isExcludedSite(host: string | undefined, sites: string[]): boolean {
  if (!host) return false;
  const name = host.toLowerCase().replace(/\.$/, '');
  return sites.some(site => {
    if (site === 'private-network') return isPrivateHost(name);
    if (site.startsWith('*.')) return name.endsWith(site.slice(1));
    return name === site;
  });
}

function isPrivateHost(host: string) {
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]') return true;
  const ip = host.split('.').map(Number);
  if (ip.length !== 4 || ip.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return (
    ip[0] === 10 ||
    ip[0] === 127 ||
    (ip[0] === 192 && ip[1] === 168) ||
    (ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31) ||
    (ip[0] === 169 && ip[1] === 254)
  );
}
