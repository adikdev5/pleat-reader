import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_DEFAULTS, type AiSettings, normalizeAiSettings, onDeviceProvider, proposeMap } from '../src/ai';
import { geminiProvider } from '../src/ai/gemini';
import { buildRequest, chunkRanges } from '../src/ai/prompt';
import { route } from '../src/ai/route';
import { isExcludedSite } from '../src/ai/settings';
import { AiError, type AiProvider } from '../src/ai/types';
import { validateProposal } from '../src/ai/validate';
import { buildRulesMap, checkCoverage, type SourceBlock } from '../src/map';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const p = (text: string): SourceBlock => ({ kind: 'paragraph', text, language: 'en' });
const h = (level: number, text: string): SourceBlock => ({ kind: 'heading', level, text, language: 'en' });
// A news-like page with no headings: 10 two-sentence paragraphs, sentences 0–19.
const headless = () =>
  buildRulesMap(Array.from({ length: 10 }, (_, i) => p(`Paragraph ${i} starts here. It ends here.`)));
// A page with headings and one long section, sentences 0–21 (heading at 0, heading at 21? no: see below).
const withHeadings = () =>
  buildRulesMap([
    h(2, 'Background'),
    p(Array.from({ length: 18 }, (_, i) => `Fact ${i}.`).join(' ')),
    h(2, 'Next steps'),
    p('Do this. Then that.'),
  ]);
const settings = (patch: Partial<AiSettings> = {}): AiSettings => ({ ...AI_DEFAULTS, ...patch });
const fake = (
  reply: unknown | ((prompt: string) => unknown),
  where: 'device' | 'cloud' = 'device',
): AiProvider & { calls: string[] } => {
  const calls: string[] = [];
  return {
    id: where === 'device' ? 'device' : 'gemini',
    where,
    calls,
    availability: async () => 'available',
    refine: async request => {
      calls.push(request.prompt);
      return typeof reply === 'function' ? (reply as (p: string) => unknown)(request.prompt) : reply;
    },
  };
};
const fiveParts = {
  parts: [
    { from: 0, to: 3, title: 'The vote' },
    { from: 4, to: 7, title: 'Who opposed it' },
    { from: 8, to: 11, title: 'Why supporters backed it' },
    { from: 12, to: 15, title: 'How it began' },
    { from: 16, to: 19, title: 'What happens next' },
  ],
};

describe('routing', () => {
  // @feature AI-02
  it('uses only the AI the user chose, and says why when it cannot run', () => {
    const base = { trigger: 'user' as const, rough: true };
    expect(route({ ...base, settings: settings({ provider: 'off' }) })).toEqual({ unavailable: 'off' });
    expect(route({ ...base, settings: settings({ provider: 'gemini' }) })).toEqual({ unavailable: 'no-key' });
    expect(
      route({ ...base, settings: settings({ provider: 'gemini', geminiKey: 'k' }), deviceAvailability: 'available' }),
    ).toEqual({ use: 'gemini' });
    expect(route({ ...base, settings: settings(), deviceAvailability: 'available' })).toEqual({ use: 'device' });
    expect(route({ ...base, settings: settings(), deviceAvailability: 'unavailable' })).toEqual({
      unavailable: 'device-unsupported',
    });
    expect(route({ ...base, settings: settings(), deviceAvailability: 'downloadable' })).toEqual({ use: 'device' });
    expect(route({ ...base, settings: settings(), deviceAvailability: 'downloading' })).toEqual({ use: 'device' });
    expect(route({ ...base, settings: settings() })).toEqual({ unavailable: 'device-unsupported' });
    expect(route({ ...base, settings: settings(), deviceAvailability: 'no-browser-support' })).toEqual({
      unavailable: 'device-no-browser-support',
    });
    expect(route({ ...base, settings: settings(), deviceAvailability: 'unsupported-language' })).toEqual({
      unavailable: 'device-language',
    });
  });

  // @feature AI-05
  it('runs by itself only when opted in, on rough pages, off excluded sites, and never starts a download', () => {
    const auto = { trigger: 'auto' as const, rough: true, deviceAvailability: 'available' as const };
    expect(route({ ...auto, settings: settings() })).toEqual({ unavailable: 'auto-off' });
    expect(route({ ...auto, settings: settings({ autoApply: true }), rough: false })).toEqual({
      unavailable: 'not-rough',
    });
    expect(route({ ...auto, settings: settings({ autoApply: true }), host: 'mail.google.com' })).toEqual({
      unavailable: 'excluded-site',
    });
    expect(route({ ...auto, settings: settings({ autoApply: true }), host: 'news.example' })).toEqual({
      use: 'device',
    });
    expect(route({ ...auto, settings: settings({ autoApply: true }), deviceAvailability: 'downloadable' })).toEqual({
      unavailable: 'device-downloadable',
    });
    expect(route({ ...auto, settings: settings({ autoApply: true }), deviceAvailability: 'downloading' })).toEqual({
      unavailable: 'device-downloading',
    });
    expect(
      route({
        trigger: 'user',
        rough: false,
        deviceAvailability: 'available',
        settings: settings(),
        host: 'mail.google.com',
      }),
    ).toEqual({ use: 'device' });
  });

  // @feature AI-02
  it('matches excluded sites by exact host, subdomain pattern and private network, and normalizes stored settings', () => {
    const sites = AI_DEFAULTS.excludedSites;
    expect(isExcludedSite('docs.google.com', sites)).toBe(true);
    expect(isExcludedSite('team.notion.site', sites)).toBe(true);
    expect(isExcludedSite('wiki.corp', sites)).toBe(true);
    expect(isExcludedSite('localhost', sites)).toBe(true);
    expect(isExcludedSite('192.168.1.20', sites)).toBe(true);
    expect(isExcludedSite('172.20.0.1', sites)).toBe(true);
    expect(isExcludedSite('172.40.0.1', sites)).toBe(false);
    expect(isExcludedSite('www.google.com', sites)).toBe(false);
    expect(isExcludedSite(undefined, sites)).toBe(false);
    expect(
      normalizeAiSettings({
        provider: 'nope',
        geminiKey: '  key  ',
        autoApply: 'yes',
        excludedSites: ['Example.com', 3, 'bad site'],
      }),
    ).toEqual({ provider: 'device', geminiKey: 'key', autoApply: false, excludedSites: ['example.com'] });
    expect(normalizeAiSettings(undefined)).toEqual(AI_DEFAULTS);
  });
});

describe('requests', () => {
  // @feature AI-04
  it('numbers every sentence, marks heading rows as fixed, and asks for names in the page language', () => {
    const map = withHeadings();
    const request = buildRequest(map);
    expect(request.prompt).toContain('Document language: en');
    expect(request.prompt).toContain('FIXED [0] "Background"');
    expect(request.prompt).toContain('"Background"');
    for (const sentence of map.sentences) expect(request.prompt).toContain(`[${sentence.order}] ${sentence.text}`);
    expect(request.schema).toMatchObject({ required: ['parts'] });
    // Rows the rules made from paragraphs are not shown: a small model copies them back.
    const plain = buildRequest(headless()).prompt;
    expect(plain).not.toContain(JSON.stringify(headless().blocks[1].title));
    expect(plain).not.toContain('FIXED');
    const ranges = chunkRanges(map, 2);
    expect(ranges[0].from).toBe(0);
    expect(ranges.at(-1)!.to).toBe(map.sentences.length - 1);
    expect(ranges.every((range, i) => i === 0 || range.from === ranges[i - 1].to + 1)).toBe(true);
  });
});

describe('transcripts', () => {
  // @feature AI-04
  it('asks for video chapters by length, without speaker marks or the rules rows', () => {
    const map = buildRulesMap(Array.from({ length: 40 }, (_, i) => p(`>> Line ${i} of the talk.`)));
    const times = map.sentences.map((_, i) => i * 45);
    const request = buildRequest(map, 0, map.sentences.length - 1, times);
    expect(request.prompt).toContain('transcript of about 29 minutes of a spoken video');
    expect(request.prompt).toContain('Use about 7 parts');
    expect(request.prompt).toContain('[3] Line 3 of the talk.');
    expect(request.prompt).not.toContain('>>');
    expect(request.prompt).not.toContain('FIXED');
    expect(request.schema).toMatchObject({ properties: { parts: { items: { required: ['from', 'to', 'title'] } } } });
    expect(JSON.stringify(request.schema)).not.toContain('children');
  });
});

describe('validation', () => {
  // @feature AI-03
  it('accepts a full tiling, marks AI names and new ranges, and repairs gaps and overlaps from where parts start', () => {
    const map = headless();
    const blocks = validateProposal(fiveParts, map)!;
    expect(blocks.map(b => b.title)).toEqual([
      'The vote',
      'Who opposed it',
      'Why supporters backed it',
      'How it began',
      'What happens next',
    ]);
    expect(blocks.every(b => b.by === 'ai' && b.titleIsGenerated && !b.fromHeading)).toBe(true);
    expect(blocks.filter(b => b.isNew).length).toBeGreaterThan(0);
    expect(checkCoverage(blocks, map.sentences.length)).toEqual([]);
    expect(validateProposal(JSON.stringify(fiveParts), map)).not.toBeNull();
    expect(validateProposal('```json\n' + JSON.stringify(fiveParts) + '\n```', map)).not.toBeNull();
    // A small model's ranges may leave holes or overlap: each part runs until the next one starts.
    const repaired = validateProposal(
      {
        parts: [
          { from: 2, to: 9, title: 'A' },
          { from: 12, to: 14, title: 'B' },
          { from: 10, to: 30, title: 'C' },
        ],
      },
      map,
    )!;
    expect(repaired.map(b => [b.title, b.from, b.to])).toEqual([
      ['A', 0, 9],
      ['C', 10, 11],
      ['B', 12, map.sentences.length - 1],
    ]);
    expect(checkCoverage(repaired, map.sentences.length)).toEqual([]);
    expect(validateProposal({ parts: [{ from: 0, to: 19, title: 'Everything' }] }, map)).toBeNull();
    // A part with no name is named by its first sentence, like a rules row.
    expect(
      validateProposal(
        {
          parts: [
            { from: 0, to: 9, title: ' ' },
            { from: 10, to: 19, title: 'B' },
          ],
        },
        map,
      )![0],
    ).toMatchObject({ title: expect.stringMatching(/\w/), titleIsGenerated: false });
    expect(validateProposal({ parts: [{ from: '0', to: 9, title: 'A' }] }, map)).toBeNull();
    expect(validateProposal('not json', map)).toBeNull();
    expect(validateProposal(null, map)).toBeNull();
  });

  // @feature AI-03
  it('does not count a copied opening line as an AI name', () => {
    const map = headless();
    const blocks = validateProposal(
      {
        parts: [
          { from: 0, to: 9, title: map.sentences[0].text },
          { from: 10, to: 15, title: '>> paragraph 5 starts' },
          { from: 16, to: 19, title: 'What happens next' },
        ],
      },
      map,
    )!;
    expect(blocks.map(b => b.titleIsGenerated)).toEqual([false, false, true]);
    expect(blocks[0].title).toBe(map.sentences[0].text);
  });

  // @feature AI-06
  it('keeps every heading edge and restores heading names from the page, adding AI parts inside long sections', () => {
    const map = withHeadings();
    const next = map.blocks.find(b => b.title === 'Next steps')!;
    const good = {
      parts: [
        {
          from: 0,
          to: next.from - 1,
          title: 'Renamed by model',
          children: [
            { from: 1, to: 9, title: 'Early facts' },
            { from: 10, to: next.from - 1, title: 'Later facts' },
          ],
        },
        { from: next.from, to: next.to, title: 'Next steps' },
      ],
    };
    const blocks = validateProposal(good, map)!;
    expect(blocks[0]).toMatchObject({ title: 'Background', fromHeading: true, titleIsGenerated: false });
    expect(blocks.filter(b => b.parentId === 's1').map(b => [b.title, b.titleIsGenerated])).toEqual([
      ['Early facts', true],
      ['Later facts', true],
    ]);
    // A heading the model left out still starts its row, under its own name.
    const dropped = {
      parts: [
        { from: 0, to: 10, title: 'A' },
        { from: 11, to: map.sentences.length - 1, title: 'B' },
      ],
    };
    expect(
      validateProposal(dropped, map)!
        .filter(b => b.fromHeading)
        .map(b => [b.title, b.from]),
    ).toEqual([
      ['Background', 0],
      ['Next steps', next.from],
    ]);
  });
});

describe('providers', () => {
  // @feature AI-01
  it('reports on-device availability for the page language, and none where the API is missing', async () => {
    expect(await onDeviceProvider().availability('en')).toBe('no-browser-support');
    const availability = vi.fn(async (options?: { expectedInputs: { languages: string[] }[] }) =>
      !options ? 'available' : options.expectedInputs[0].languages[0] === 'es' ? 'downloadable' : 'unavailable',
    );
    vi.stubGlobal('LanguageModel', { availability, create: vi.fn() });
    expect(await onDeviceProvider().availability('es-ES')).toBe('downloadable');
    expect(await onDeviceProvider().availability('fr')).toBe('unsupported-language');
    vi.stubGlobal('LanguageModel', { availability: async () => 'unavailable', create: vi.fn() });
    expect(await onDeviceProvider().availability('en')).toBe('unavailable');
    vi.stubGlobal('LanguageModel', {
      availability: async () => {
        throw new Error('boom');
      },
      create: vi.fn(),
    });
    expect(await onDeviceProvider().availability('en')).toBe('unavailable');
  });

  // @feature AI-04
  it('prompts on-device AI with the JSON schema, reports download progress, and maps quota errors to too-long', async () => {
    const progress: number[] = [];
    const prompt = vi.fn(async () => JSON.stringify(fiveParts));
    const destroy = vi.fn();
    const create = vi.fn(async (options: { monitor: (m: EventTarget) => void }) => {
      const monitor = new EventTarget();
      options.monitor(monitor);
      monitor.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 0.5 }));
      return { prompt, destroy, inputQuota: 1000, measureInputUsage: async () => 10 };
    });
    vi.stubGlobal('LanguageModel', { availability: async () => 'available', create });
    const request = buildRequest(headless());
    expect(
      await onDeviceProvider({ onDownloadProgress: f => progress.push(f) }).refine(
        request,
        new AbortController().signal,
      ),
    ).toEqual(fiveParts);
    expect(prompt).toHaveBeenCalledWith(
      request.prompt,
      expect.objectContaining({ responseConstraint: request.schema }),
    );
    expect(progress).toEqual([0.5]);
    expect(destroy).toHaveBeenCalled();
    vi.stubGlobal('LanguageModel', {
      availability: async () => 'available',
      create: async () => ({ prompt, destroy, inputQuota: 5, measureInputUsage: async () => 10 }),
    });
    await expect(onDeviceProvider().refine(request, new AbortController().signal)).rejects.toMatchObject({
      code: 'too-long',
    });
  });

  // @feature AI-04
  it('sends Gemini the key in a header with an OpenAPI-style schema, and maps bad keys and limits', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(fiveParts) }] } }] })),
    );
    const request = buildRequest(headless());
    expect(
      await geminiProvider('secret', fetcher as typeof fetch).refine(request, new AbortController().signal),
    ).toEqual(fiveParts);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(':generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('secret');
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT' },
    });
    expect(body.contents[0].parts[0].text).toBe(request.prompt);
    const failing = (status: number, text = '') =>
      geminiProvider('k', (async () => new Response(text, { status })) as typeof fetch).refine(
        request,
        new AbortController().signal,
      );
    await expect(failing(400, 'API key not valid. Please pass a valid API key.')).rejects.toMatchObject({
      code: 'bad-key',
    });
    await expect(failing(403)).rejects.toMatchObject({ code: 'bad-key' });
    await expect(failing(429)).rejects.toMatchObject({ code: 'rate-limit' });
    await expect(failing(500)).rejects.toMatchObject({ code: 'failed' });
    await expect(
      geminiProvider('k', (async () => {
        throw new TypeError('offline');
      }) as typeof fetch).refine(request, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'network' });
    await expect(
      geminiProvider('k', (async () => new Response('{}')) as typeof fetch).refine(
        request,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'bad-output' });
  });
});

describe('proposing a split', () => {
  // @feature AI-05
  it('asks no AI on automatic runs unless opted in, and works on any page when the user asks', async () => {
    const device = fake(fiveParts);
    expect(await proposeMap(headless(), { settings: settings(), providers: { device } }, 'auto')).toEqual({
      unavailable: 'auto-off',
    });
    expect(device.calls).toHaveLength(0);
    const result = await proposeMap(headless(), { settings: settings(), providers: { device } }, 'user');
    expect(result).toMatchObject({ provider: 'device', where: 'device' });
    if (!('proposal' in result)) throw new Error('expected a proposal');
    expect(result.proposal.blocks.map(b => b.title)[0]).toBe('The vote');
    expect(result.proposal.rough).toBe(false);
    const goodHeadings = buildRulesMap([h(2, 'A'), p('One. Two.'), h(2, 'B'), p('Three. Four.')]);
    const echo = fake(() => ({ parts: goodHeadings.blocks.map(b => ({ from: b.from, to: b.to, title: b.title })) }));
    // With headings, AI only adds parts inside long stretches; here every section is short.
    expect(await proposeMap(goodHeadings, { settings: settings(), providers: { device: echo } }, 'user')).toEqual({
      unavailable: 'short-sections',
    });
    expect(echo.calls).toHaveLength(0);
    expect(await proposeMap(buildRulesMap([]), { settings: settings(), providers: { device } }, 'user')).toEqual({
      unavailable: 'empty',
    });
  });

  // @feature AI-03 AI-04
  it('reports cancel, timeout, bad output and provider errors without changing the map', async () => {
    const map = headless();
    const controller = new AbortController();
    const hanging: AiProvider = {
      id: 'device',
      where: 'device',
      availability: async () => 'available',
      refine: (_request, signal) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    };
    const pending = proposeMap(
      map,
      { settings: settings(), providers: { device: hanging } },
      'user',
      controller.signal,
    );
    controller.abort();
    expect(await pending).toEqual({ error: 'cancelled' });
    expect(
      await proposeMap(map, { settings: settings(), providers: { device: hanging }, timeoutMs: 5 }, 'user'),
    ).toEqual({ error: 'timeout' });
    expect(
      await proposeMap(
        map,
        { settings: settings(), providers: { device: fake({ parts: [{ from: 0, to: 3, title: 'Gap' }] }) } },
        'user',
      ),
    ).toEqual({ error: 'bad-output' });
    expect(
      await proposeMap(map, { settings: settings(), providers: { device: fake({ nothing: true }) } }, 'user'),
    ).toEqual({ error: 'bad-output' });
    const broken: AiProvider = {
      ...fake(null),
      refine: async () => {
        throw new AiError('rate-limit', 'slow down');
      },
    };
    expect(await proposeMap(map, { settings: settings(), providers: { device: broken } }, 'user')).toEqual({
      error: 'rate-limit',
    });
    const crashing: AiProvider = {
      ...fake(null),
      refine: async () => {
        throw new Error('unexpected');
      },
    };
    expect(await proposeMap(map, { settings: settings(), providers: { device: crashing } }, 'user')).toEqual({
      error: 'failed',
    });
    expect(map.blocks.every(b => b.by === 'rules')).toBe(true);
  });

  // @feature AI-04
  it('sends a page that is too long in pieces cut at row edges, and joins the replies', async () => {
    const map = headless();
    const chunked: AiProvider & { calls: string[] } = fake(null);
    chunked.refine = async request => {
      chunked.calls.push(request.prompt);
      const [, from, to] = /numbered \[(\d+)\] to \[(\d+)\]/.exec(request.prompt)!.map(Number);
      if (to - from + 1 > 12) throw new AiError('too-long', 'too long');
      const middle = Math.floor((from + to) / 2);
      return {
        parts: [
          { from, to: middle, title: `Part from ${from}` },
          { from: middle + 1, to, title: `Part to ${to}` },
        ],
      };
    };
    const result = await proposeMap(map, { settings: settings(), providers: { device: chunked } }, 'user');
    expect(result).toHaveProperty('proposal');
    if ('proposal' in result) expect(checkCoverage(result.proposal.blocks, map.sentences.length)).toEqual([]);
    expect(chunked.calls).toHaveLength(3); // one whole-page try, then two pieces
  });

  // @feature AI-04 AI-06
  it('on a page with headings, sends only the long stretch, adds parts inside it, and traces every request', async () => {
    const map = withHeadings();
    const long = map.blocks.find(b => b.title === 'Background')!;
    const device = fake((prompt: string) => {
      const [, from, to] = /Sentences \[(\d+)\] to \[(\d+)\]/.exec(prompt)!.map(Number);
      return {
        parts: [
          { from, to: from + 8, title: 'Early facts' },
          { from: from + 9, to, title: 'Later facts' },
        ],
      };
    });
    const steps: [number, number][] = [];
    const traced: { label: string; reply?: unknown }[] = [];
    const result = await proposeMap(
      map,
      {
        settings: settings(),
        providers: { device },
        onProgress: (done, total) => steps.push([done, total]),
        onTrace: entry => traced.push(entry),
      },
      'user',
    );
    if (!('proposal' in result)) throw new Error('expected a proposal');
    expect(device.calls).toHaveLength(1);
    expect(device.calls[0]).toContain('under the heading "Background"');
    expect(device.calls[0]).not.toContain('Do this.');
    const blocks = result.proposal.blocks;
    expect(blocks.filter(b => b.fromHeading).map(b => b.title)).toEqual(['Background', 'Next steps']);
    expect(blocks.find(b => b.title === 'Later facts')).toMatchObject({
      parentId: blocks[0].id,
      from: long.from + 9,
      titleIsGenerated: true,
    });
    expect(steps).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(traced).toHaveLength(1);
    expect(traced[0].label).toContain('Background');
    expect(traced[0].reply).toMatchObject({ parts: expect.any(Array) });
  });

  // @feature AI-03
  it('reports no change when the AI hands back the rules rows, and sends video times along', async () => {
    const map = headless();
    const echo = fake({ parts: map.blocks.map(b => ({ from: b.from, to: b.to, title: b.title })) });
    expect(await proposeMap(map, { settings: settings(), providers: { device: echo } }, 'user')).toEqual({
      error: 'no-change',
    });
    const video = fake(fiveParts);
    const times = map.sentences.map((_, i) => i * 60);
    expect(await proposeMap(map, { settings: settings(), providers: { device: video }, times }, 'user')).toHaveProperty(
      'proposal',
    );
    expect(video.calls[0]).toContain('spoken video');
  });

  // @feature AI-02
  it('uses the Gemini key when chosen, and on-device is not asked', async () => {
    const device = fake(fiveParts);
    const gemini = fake(fiveParts, 'cloud');
    const result = await proposeMap(
      headless(),
      { settings: settings({ provider: 'gemini', geminiKey: 'k' }), providers: { device, gemini } },
      'user',
    );
    expect(result).toMatchObject({ provider: 'gemini', where: 'cloud' });
    expect(device.calls).toHaveLength(0);
    expect(
      await proposeMap(
        headless(),
        { settings: settings({ provider: 'gemini' }), providers: { device, gemini } },
        'user',
      ),
    ).toEqual({ unavailable: 'no-key' });
  });
});
