<script lang="ts">
  // The bar at the top of the panel: the reading mode for this tab, and the button for Reading settings.
  import type { PageContents } from '../shared/messages';
  import Icon from './Icon.svelte';
  import { BOOK, CLOSE, ON_PAGE, PAUSE, SCREEN, SLIDERS } from './icons';

  type Mode = 'off' | 'page' | 'reader';

  interface Props {
    /** A web page, a video (Read along, and pausing after each part), or a PDF (Reader view only). */
    kind: PageContents['kind'];
    pageOn: boolean;
    readerOn: boolean;
    pauseAtEnd: boolean;
    settingsOpen: boolean;
    setMode: (next: Mode) => void;
    togglePause: () => void;
    toggleSettings: () => void;
  }
  let { kind, pageOn, readerOn, pauseAtEnd, settingsOpen, setMode, togglePause, toggleSettings }: Props = $props();
</script>

<header class="modebar">
  <span class="bar-label" id="mode-label">Reading mode</span>
  <div class="bar-row">
    <div class="seg" role="group" aria-labelledby="mode-label">
      <button
        type="button"
        class="off"
        aria-pressed={kind === 'pdf' ? !readerOn : !pageOn && !readerOn}
        onclick={() => setMode('off')}
      >
        Off
      </button>
      <!-- A PDF is read in the reader only; Off shows the tab's file chooser. -->
      {#if kind !== 'pdf'}
        <button type="button" aria-pressed={pageOn} onclick={() => setMode('page')}>
          {#if kind === 'video'}
            <Icon shape={SCREEN} size={15} />
            Read along
          {:else}
            <Icon shape={ON_PAGE} size={15} />
            On page
          {/if}
        </button>
      {/if}
      <button type="button" aria-pressed={readerOn} onclick={() => setMode('reader')}>
        <Icon shape={BOOK} size={15} />
        Reader view
      </button>
    </div>
    <!-- Open, its sliders turn into a cross, so the same button plainly closes settings again. -->
    <button
      id="settings-button"
      type="button"
      class="icon"
      aria-label="Reading settings"
      title={settingsOpen ? 'Close settings' : 'Reading settings'}
      aria-expanded={settingsOpen}
      aria-controls="reading-settings"
      onclick={toggleSettings}
    >
      {#if settingsOpen}
        <Icon shape={CLOSE} size={20} />
      {:else}
        <Icon shape={SLIDERS} size={20} />
      {/if}
    </button>
  </div>
  {#if kind === 'video'}
    <button type="button" class="chip" aria-pressed={pauseAtEnd} onclick={togglePause}>
      <Icon shape={PAUSE} size={16} />
      Pause after each part
    </button>
  {/if}
</header>

<style>
  .modebar {
    position: sticky;
    top: 0;
    z-index: 6;
    display: grid;
    gap: 6px;
    padding: 10px 12px 12px;
    background: var(--u-surface);
    border-bottom: 1px solid var(--u-line);
  }
  .bar-label {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--u-muted);
  }
  .bar-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .bar-row .seg {
    flex: 1;
  }
  /* Only a mode that is on gets the brand outline; Off chosen is a plain raised chip. */
  .bar-row .seg button[aria-pressed='true']:not(.off) {
    color: var(--u-accent);
    box-shadow:
      inset 0 0 0 1.5px var(--u-accent),
      0 1px 2px rgba(0, 0, 0, 0.14);
  }
  .icon {
    width: 32px;
    height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--u-muted);
    cursor: pointer;
  }
  .icon:hover {
    background: var(--u-tint);
  }
  .icon[aria-expanded='true'] {
    background: var(--u-accent-soft);
    color: var(--u-accent);
  }
  /* The settings button matches the mode control's height and trough, so the row reads as one bar. */
  #settings-button {
    flex: none;
    width: 46px;
    height: 46px;
    border-radius: 12px;
    background: var(--u-well);
    box-shadow: inset 0 0 0 1px var(--u-line);
  }
  #settings-button:hover {
    background: var(--u-tint);
    color: var(--u-ink);
  }
  #settings-button[aria-expanded='true'] {
    background: var(--u-accent-soft);
    color: var(--u-accent);
    box-shadow: inset 0 0 0 1.5px var(--u-accent);
  }
</style>
