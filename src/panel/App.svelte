<script lang="ts">
  // The side panel (designs F and G). It shows the active tab: Contents, On page / Reader view,
  // Split with AI and Reading settings. It replaces the toolbar popup.
  import { onMount, tick } from 'svelte';
  import { AI_DEFAULTS, type AiSettings, normalizeAiSettings, readAiSettings, saveAiSettings } from '../ai';
  import type { MapBlock } from '../map';
  import { type PageContents, type PageToPanel, PANEL_PORT, type PanelToPage } from '../shared/messages';
  import { pdfSource } from '../shared/pdf-source';
  import { CONTENT_VERSION } from '../shared/protocol';
  import { DEFAULTS, normalizeSettings, readSettings, type Settings } from '../shared/settings';
  import { applyTheme, watchSystemTheme } from '../shared/theme';
  import { AiJobs } from './ai-jobs';
  import { type Connection, tabKind } from './connection';
  import ContentsList from './ContentsList.svelte';
  import { browserName, feedbackUrl } from './feedback';
  import ModeBar from './ModeBar.svelte';
  import PageState from './PageState.svelte';
  import SettingsPanel from './SettingsPanel.svelte';
  import { Split } from './split.svelte';
  import SplitOffer from './SplitOffer.svelte';
  import SplitStatus from './SplitStatus.svelte';

  let settings = $state<Settings>({ ...DEFAULTS });
  let ai = $state<AiSettings>({ ...AI_DEFAULTS });
  let connection = $state<Connection>('checking');
  let contents = $state.raw<PageContents | undefined>();
  let aiBlocks = $state.raw<MapBlock[] | undefined>();
  let view = $state<'rules' | 'ai'>('rules');
  let current = $state<string | undefined>();
  let position = $state<string | undefined>();
  let readerOn = $state(false);
  let pageOn = $state(false);
  let loading = $state<'captions' | 'contents' | 'pdf' | undefined>();
  let pauseAtEnd = $state(true);
  let settingsOpen = $state(false);
  let settingsView = $state<'main' | 'text' | 'voice' | 'ai'>('main');
  let actionError = $state('');
  const split = new Split();

  let port: chrome.runtime.Port | undefined;
  let tabId: number | undefined;
  let tabUrl = '';
  let windowId: number | undefined;
  // Reading settings take the place of Contents under the mode bar. Contents keeps its scroll position,
  // so closing settings returns to the same rows.
  let contentsScroll = 0;
  const jobs = new AiJobs(send, () => $state.snapshot(ai));

  const feedbackHref = $derived(
    feedbackUrl(
      chrome.runtime.getManifest().version,
      browserName(
        navigator as Navigator & {
          userAgentData?: { brands: { brand: string; version: string }[] };
        },
      ),
      pageOn ? 'On page' : readerOn ? 'Reader view' : 'Off',
    ),
  );
  const rules = $derived(contents?.map.blocks ?? []);
  const reviewing = $derived(split.phase === 'review' && split.proposal !== undefined);
  const shown = $derived(reviewing ? split.proposal! : view === 'ai' && aiBlocks ? aiBlocks : rules);
  const video = $derived(contents?.kind === 'video');
  const rough = $derived(Boolean(contents?.map.rough) && view === 'rules');
  // The page has headings and only some sections run long: the offer to split waits under the list.
  const longSections = $derived(contents?.map.roughReason === 'long-sections' && !video);
  // Where the reader is: the part in view on the page, or being read.
  const here = $derived(split.phase === 'review' ? undefined : (position ?? current));
  // What the rules' rows are, for "Use …" and "Keep …".
  const rulesName = $derived.by(() => {
    const headings = rules.some(block => block.fromHeading);
    if (video) return headings ? 'chapters' : 'transcript rows';
    return headings ? 'headings' : 'paragraphs';
  });

  function send(message: PanelToPage) {
    try {
      port?.postMessage(message);
    } catch {
      /* The page went away; the next attach reconnects. */
    }
  }

  /** Forgets the page's Contents, parts and place: the panel shows another page or file. */
  function forget() {
    split.reset();
    aiBlocks = undefined;
    view = 'rules';
    current = undefined;
    position = undefined;
  }

  async function attach() {
    // The page keeps its reading mode while the panel shows another tab; closing the panel ends it.
    send({ type: 'away' });
    port?.disconnect();
    port = undefined;
    jobs.cancelAll();
    forget();
    contents = undefined;
    readerOn = false;
    pageOn = false;
    loading = undefined;
    actionError = '';
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    tabId = tab?.id;
    tabUrl = tab?.url ?? '';
    const kind = tabKind(tabUrl, chrome.runtime.getURL('pdf.html'));
    if (kind !== 'page' || tabId === undefined) {
      connection = kind === 'page' ? 'unavailable' : kind;
      return;
    }
    connection = 'loading';
    const connected = chrome.tabs.connect(tabId, { name: PANEL_PORT });
    port = connected;
    let greeted = false;
    connected.onMessage.addListener((reply: PageToPanel) => {
      if (port !== connected) return;
      if (reply.type === 'hello') greeted = true;
      handle(reply);
    });
    connected.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (port !== connected) return;
      port = undefined;
      // No content script answered: the page was open before Pleat Reader was installed or updated.
      if (!greeted || connection === 'loading') connection = 'stale';
    });
  }

  /** A message from the page. */
  function handle(reply: PageToPanel) {
    if (reply.type === 'hello') {
      if (reply.pdf) connection = 'pdf';
      else if (reply.version !== CONTENT_VERSION) connection = 'stale';
    } else if (reply.type === 'loading') {
      loading = reply.step;
      // A PDF tab can start reading a new file after saying it had none.
      if (connection !== 'ready') connection = 'loading';
    } else if (reply.type === 'contents') void receive(reply.contents);
    else if (reply.type === 'no-contents') connection = reply.reason;
    else if (reply.type === 'state') {
      current = reply.current;
      position = reply.position ?? reply.current;
      readerOn = reply.reader;
      pageOn = reply.page;
    } else if (reply.type === 'points') void jobs.points(reply.id, reply.text, reply.language);
    else if (reply.type === 'punctuate') void jobs.punctuate(reply.id, reply.text, reply.language);
    else if (reply.type === 'points-cancel') jobs.cancel('points', reply.id);
    else if (reply.type === 'punctuate-cancel') jobs.cancel('punctuate', reply.id);
  }

  // A PDF's parts are kept by the document: every PDF opens at the same reader address.
  const storageKey = () => `pleat:${(contents?.url ?? tabUrl).split('#')[0]}`;

  async function receive(next: PageContents) {
    // A PDF tab opened another file: the last one's parts and place don't apply.
    if (contents && contents.url !== next.url) forget();
    contents = next;
    connection = 'ready';
    const stored: Record<string, unknown> = await chrome.storage.session.get(storageKey()).catch(() => ({}));
    const saved = stored[storageKey()] as { view?: 'rules' | 'ai'; aiBlocks?: MapBlock[] } | undefined;
    if (saved?.aiBlocks?.length && saved.aiBlocks.at(-1)!.to === next.map.sentences.length - 1) {
      aiBlocks = saved.aiBlocks;
      view = saved.view ?? 'ai';
      if (view === 'ai') send({ type: 'blocks', blocks: aiBlocks });
    } else if (ai.autoApply && next.map.rough) void runSplit('auto');
  }

  function remember() {
    void chrome.storage.session.set({ [storageKey()]: { view, aiBlocks } }).catch(() => {});
  }

  /** Reading mode: Off, Read on page, or Reader view. The page keeps the two exclusive. */
  function setMode(next: 'off' | 'page' | 'reader') {
    if (next === 'page') send({ type: 'page', on: true });
    else if (next === 'reader') send({ type: 'reader', on: true });
    else {
      send({ type: 'page', on: false });
      send({ type: 'reader', on: false });
    }
  }

  function preview(range?: { from: number; to: number }) {
    send(range ? { type: 'preview', range } : { type: 'preview' });
  }

  function go(block: MapBlock) {
    if (reviewing) {
      preview(block);
      return;
    }
    preview();
    send({ type: 'go', id: block.id });
  }

  async function runSplit(trigger: 'user' | 'auto') {
    if (!contents) return;
    const proposed = await split.run(
      { ...contents.map, blocks: rules },
      { settings: $state.snapshot(ai), host: new URL(tabUrl).hostname, times: contents.times },
      trigger,
    );
    if (proposed && (ai.autoApply || trigger === 'auto')) apply();
  }

  async function copyDetails() {
    try {
      await split.copyDetails(tabUrl, ai.provider);
    } catch {
      actionError = "Could not copy. The details are in the panel's console: right-click the panel, Inspect.";
    }
  }

  function apply() {
    const accepted = split.accept();
    if (!accepted) return;
    aiBlocks = accepted;
    view = 'ai';
    preview();
    send({ type: 'blocks', blocks: aiBlocks });
    remember();
  }

  function keep() {
    split.reset();
    preview();
  }

  function useRules() {
    view = 'rules';
    send({ type: 'blocks', blocks: rules });
    remember();
  }

  function useAi() {
    if (!aiBlocks) return;
    view = 'ai';
    send({ type: 'blocks', blocks: aiBlocks });
    remember();
  }

  async function saveSettings(patch: Partial<Settings>) {
    settings = normalizeSettings({ ...settings, ...patch });
    await chrome.storage.local.set(patch).catch(() => {
      actionError = 'Could not save. Please try again.';
    });
  }

  async function saveAi(patch: Partial<AiSettings>) {
    ai = await saveAiSettings(patch);
  }

  async function togglePause() {
    pauseAtEnd = !pauseAtEnd;
    send({ type: 'pause-at-end', on: pauseAtEnd });
    await chrome.storage.local.set({ pauseAtEnd }).catch(() => {});
  }

  async function openPdf() {
    try {
      const fromTab = /^(https?|file):/.test(tabUrl);
      if (fromTab && !(await chrome.permissions.request(pdfSource(tabUrl).permission))) {
        actionError = tabUrl.startsWith('file:')
          ? 'Enable “Allow access to file URLs” in Pleat Reader’s extension settings to read this PDF directly.'
          : 'Allow access to this site to read its PDF.';
        return;
      }
      await chrome.tabs.create({
        url: chrome.runtime.getURL('pdf.html') + (fromTab ? `#${new URLSearchParams({ url: tabUrl, auto: '1' })}` : ''),
      });
    } catch {
      actionError = 'Could not open the PDF reader. Please try again.';
    }
  }

  async function refreshPage() {
    if (tabId === undefined) return;
    try {
      await chrome.tabs.reload(tabId);
    } catch {
      actionError = 'Could not refresh this page. Refresh it in the browser.';
    }
  }

  function openSettings(view: typeof settingsView) {
    if (!settingsOpen) contentsScroll = window.scrollY;
    settingsView = view;
    settingsOpen = true;
    window.scrollTo(0, 0);
  }

  function closeSettings() {
    settingsOpen = false;
    void tick().then(() => {
      window.scrollTo(0, contentsScroll);
      document.getElementById('settings-button')?.focus();
    });
  }

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && settingsOpen) closeSettings();
  }

  $effect(() => {
    applyTheme(document.documentElement, settings);
  });

  // Points shows on the page only while AI is on.
  $effect(() => {
    if (connection === 'ready') send({ type: 'ai', on: ai.provider !== 'off' });
  });

  // The settings button lives in the mode bar. When the bar goes (a reload, another tab, a page
  // that can't be read), settings close with it, so they never cover the page's message unclosable.
  $effect(() => {
    if (connection !== 'ready' || !contents) settingsOpen = false;
  });

  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void attach(), delay);
    };
    const activated = (info: chrome.tabs.OnActivatedInfo) => {
      if (windowId === undefined || info.windowId === windowId) later(0);
    };
    const updated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id !== tabId) return;
      // A new address (including YouTube's in-page navigation) or a finished reload: read the page again.
      // A reload at the same address closes the page's side of the connection while Contents still show.
      if (info.url && info.url !== tabUrl) {
        tabUrl = info.url;
        later(900);
      } else if (info.status === 'complete' && (connection !== 'ready' || !port)) later(0);
    };
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if ('ai' in changes) ai = normalizeAiSettings(changes.ai.newValue);
      const patch = Object.fromEntries(
        Object.entries(changes)
          .filter(([name]) => name in DEFAULTS)
          .map(([name, value]) => [name, value.newValue]),
      );
      if (Object.keys(patch).length) settings = normalizeSettings({ ...settings, ...patch });
    };
    chrome.tabs.onActivated.addListener(activated);
    chrome.tabs.onUpdated.addListener(updated);
    chrome.storage.onChanged.addListener(changed);
    void chrome.windows
      ?.getCurrent()
      .then(win => {
        windowId = win.id;
      })
      .catch(() => {});
    void Promise.all([readSettings(), readAiSettings(), chrome.storage.local.get({ pauseAtEnd: true })])
      .then(([stored, storedAi, other]) => {
        settings = stored;
        ai = storedAi;
        pauseAtEnd = other.pauseAtEnd !== false;
        return attach();
      })
      .catch(() => {
        connection = 'unavailable';
        actionError = 'Could not load settings. Reopen the side panel.';
      });
    const stopWatchingTheme = watchSystemTheme(() => applyTheme(document.documentElement, settings));
    return () => {
      clearTimeout(timer);
      stopWatchingTheme();
      chrome.tabs.onActivated.removeListener(activated);
      chrome.tabs.onUpdated.removeListener(updated);
      chrome.storage.onChanged.removeListener(changed);
      port?.disconnect();
    };
  });
</script>

<svelte:window onkeydown={keydown} />

<main>
  {#if connection === 'ready' && contents}
    <ModeBar
      kind={contents.kind}
      {pageOn}
      {readerOn}
      {pauseAtEnd}
      {settingsOpen}
      {setMode}
      {togglePause}
      toggleSettings={() => (settingsOpen ? closeSettings() : openSettings('main'))}
    />

    {#if settingsOpen}
      <SettingsPanel
        {settings}
        {ai}
        language={contents.map.language ?? navigator.language}
        bind:view={settingsView}
        save={saveSettings}
        {saveAi}
        close={closeSettings}
      />
    {/if}
    <section class="map" aria-labelledby="contents-title" hidden={settingsOpen}>
      <div class="heading">
        <h1 id="contents-title">
          {reviewing ? 'Suggested contents' : 'Contents'}
        </h1>
        <span class="numbers">
          <span id="numbers-label">Numbers</span>
          <button
            type="button"
            class="switch"
            role="switch"
            aria-labelledby="numbers-label"
            aria-checked={settings.sectionNumbers}
            onclick={() => saveSettings({ sectionNumbers: !settings.sectionNumbers })}
          ></button>
        </span>
        {#if reviewing}<span>{split.proposal!.length} parts</span>
        {/if}
      </div>

      <SplitStatus
        {split}
        {ai}
        kind={contents.kind}
        reason={contents.map.roughReason}
        aiParts={Boolean(aiBlocks)}
        {view}
        {rulesName}
        offer={rough && !longSections}
        run={runSplit}
        {apply}
        {keep}
        {useRules}
        {useAi}
        {saveAi}
        openAiSettings={() => {
          openSettings('ai');
          split.reset();
        }}
        {copyDetails}
      />

      {#key contents.url}
        <ContentsList
          blocks={shown}
          {contents}
          {here}
          review={split.phase === 'review'}
          numbered={settings.sectionNumbers}
          {go}
          {preview}
        >
          {#if !aiBlocks && split.phase === 'idle' && (!rough || longSections)}
            <SplitOffer
              variant={rough ? 'list' : 'more'}
              kind={contents.kind}
              reason={contents.map.roughReason}
              provider={ai.provider}
              split={() => runSplit('user')}
            />
          {/if}
        </ContentsList>
      {/key}
    </section>
  {:else}
    <PageState {connection} {loading} {refreshPage} {openPdf} retry={() => attach()} />
  {/if}
  {#if actionError}<p class="action-error" role="alert">{actionError}</p>{/if}
  <footer>
    <span class="links">
      <a href="https://pleatreader.com" target="_blank" rel="noopener noreferrer">About</a>
      <a href={feedbackHref} target="_blank" rel="noopener noreferrer">Feedback</a>
    </span>
    <span>Made with &hearts; by <a href="https://adik.dev" target="_blank" rel="noopener noreferrer">ADIK</a></span>
  </footer>
</main>

<style>
  main {
    position: relative;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
  }
  .map {
    display: flex;
    flex-direction: column;
    flex: 1;
  }
  .map[hidden] {
    display: none;
  }
  .heading {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 18px 16px 12px 18px;
  }
  h1 {
    flex: 1;
    margin: 0;
    font-size: 20px;
    line-height: 26px;
    font-weight: 700;
  }
  .heading span {
    font-size: 12px;
    color: var(--u-muted);
  }
  .numbers {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .action-error {
    margin: 8px 18px;
    color: var(--u-accent);
    font-size: 12.5px;
  }
  /* Pinned to the bottom of the panel, under the list on any page. */
  footer {
    position: sticky;
    bottom: 0;
    z-index: 5;
    margin-top: auto;
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 18px;
    background: var(--u-surface);
    border-top: 1px solid var(--u-line);
    color: var(--u-muted);
    font-size: 12px;
  }
  footer .links {
    display: flex;
    gap: 14px;
  }
  footer a {
    color: inherit;
    text-underline-offset: 3px;
  }
  footer a:hover {
    color: var(--u-ink);
  }
</style>
