import { afterEach, describe, expect, it, vi } from 'vitest';

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

async function nameIn(navigator: object) {
  vi.resetModules();
  vi.stubGlobal('navigator', navigator);
  return (await import('../src/shared/ai-name')).aiName;
}

describe('AI name', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says Gemini in Google Chrome and AI in other Chromium browsers', async () => {
    const brands = (...names: string[]) => ({
      userAgent: CHROME,
      userAgentData: { brands: names.map(brand => ({ brand })) },
    });
    expect(await nameIn(brands('Google Chrome', 'Chromium', 'Not_A Brand'))).toBe('Gemini');
    expect(await nameIn(brands('Microsoft Edge', 'Chromium', 'Not_A Brand'))).toBe('AI');
    expect(await nameIn(brands('Brave', 'Chromium', 'Not_A Brand'))).toBe('AI');
    expect(await nameIn(brands('Chromium', 'Not_A Brand'))).toBe('AI');
  });

  it('falls back to the user-agent string where client hints are missing', async () => {
    expect(await nameIn({ userAgent: CHROME })).toBe('Gemini');
    expect(await nameIn({ userAgent: `${CHROME} Edg/142.0.0.0` })).toBe('AI');
    expect(await nameIn({ userAgent: `${CHROME} OPR/120.0.0.0` })).toBe('AI');
    expect(await nameIn({ userAgent: CHROME, brave: {} })).toBe('AI');
    expect(await nameIn({ userAgent: CHROME.replace('Chrome/', 'HeadlessChrome/') })).toBe('AI');
    expect(
      await nameIn({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0' }),
    ).toBe('AI');
  });
});
