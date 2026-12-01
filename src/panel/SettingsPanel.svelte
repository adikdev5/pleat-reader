<script lang="ts">
  // Reading settings, design B: an overview of every group, each named in bold with its current values,
  // and one group open at a time. Theme and dimming are one control each, so they stay on the overview.
  // Saving writes storage; the page and the panel both follow storage changes.
  import { tick } from 'svelte';
  import type { AiSettings } from '../ai';
  import { aiName } from '../shared/ai-name';
  import { READER_FONTS, type Settings } from '../shared/settings';
  import Icon from './Icon.svelte';
  import { CHEVRON_LEFT, CONTRAST, DIM, LIST, MOON, SPEAKER, SUN, TEXT } from './icons';
  import SettingsAi from './SettingsAi.svelte';
  import SettingsGroup from './SettingsGroup.svelte';
  import SettingsText from './SettingsText.svelte';
  import SettingsVoice from './SettingsVoice.svelte';
  import { Voices } from './voices.svelte';
  import './settings.css';

  /** The open group; "main" is the overview, with none open. */
  type View = 'main' | 'text' | 'voice' | 'ai';

  interface Props {
    settings: Settings;
    ai: AiSettings;
    language: string;
    view?: View;
    save: (patch: Partial<Settings>) => void;
    saveAi: (patch: Partial<AiSettings>) => Promise<void>;
    close: () => void;
  }
  let { settings, ai, language, view = $bindable('main'), save, saveAi, close }: Props = $props();

  // Sun, moon, and a half-filled circle for Auto (follows the system), as Reader view drew them.
  const THEMES = [
    {
      value: 'light',
      label: 'Light',
      icon: SUN,
    },
    {
      value: 'dark',
      label: 'Dark',
      icon: MOON,
    },
    {
      value: 'auto',
      label: 'Auto',
      icon: CONTRAST,
    },
  ] as const;
  const AI_SUMMARIES = { device: 'On this device', gemini: 'Your Gemini key', off: 'Off' } as const;

  // Reading text, Read aloud and AI open in place under their headers, one at a time: opening one closes
  // the one that was open, so the list stays short. These are their header buttons.
  let rows = $state<Partial<Record<View, HTMLButtonElement>>>({});
  const voices = new Voices(() => language);

  // What each closed group holds right now, so the overview answers most questions without opening one.
  const fontLabel = $derived(READER_FONTS.find(([value]) => value === settings.readerFont)?.[1] ?? 'Lexend');
  const textSummary = $derived(`${fontLabel} · ${settings.fontSize}px${settings.fadeOthers ? ' · Fade on' : ''}`);
  const voiceSummary = $derived(
    settings.ttsEnabled
      ? `On · ${voices.speaking(settings.voiceURI)?.name ?? 'Automatic'} · ${settings.speechRate.toFixed(1)}×`
      : 'Off',
  );

  function toggle(group: View) {
    view = view === group ? 'main' : group;
  }

  function collapse() {
    const row = rows[view];
    view = 'main';
    row?.focus();
  }

  // Escape closes the open group first, then goes back to Contents.
  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (view === 'main') close();
      else collapse();
    }
  }

  // The opened card scrolls into view, also when the panel opens straight onto a group (AI settings).
  $effect(() => {
    const row = rows[view];
    if (row) void tick().then(() => row.closest('.card')?.scrollIntoView({ block: 'nearest' }));
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section id="reading-settings" class="settings" aria-label="Reading settings" onkeydown={keydown}>
  <!-- Every setting shared across modes lives here and only here. Reader view's own panel keeps
       just its layout and images. Changes save as they're made, so the way out names where it goes
       rather than "Done", which would suggest they wait for it. -->
  <button type="button" class="back" onclick={close}>
    <Icon shape={CHEVRON_LEFT} size={18} />
    Contents
  </button>
  <div class="page-head">
    <h2>Reading settings</h2>
    <span class="note">Changes apply right away.</span>
  </div>

  <div class="card">
    <div class="card-head">
      <span class="tile" aria-hidden="true"><Icon shape={CONTRAST} size={18} /></span>
      <span class="name" id="theme-label">Theme</span>
    </div>
    <div class="seg" role="group" aria-labelledby="theme-label">
      {#each THEMES as theme (theme.value)}
        <button
          type="button"
          aria-pressed={settings.theme === theme.value}
          onclick={() => save({ theme: theme.value })}
        >
          <Icon shape={theme.icon} size={15} />
          {theme.label}
        </button>
      {/each}
    </div>
  </div>

  <SettingsGroup
    id="text-name"
    name="Reading text"
    summary={textSummary}
    open={view === 'text'}
    toggle={() => toggle('text')}
    bind:row={rows.text}
  >
    {#snippet icon()}
      <Icon shape={TEXT} size={18} />
    {/snippet}
    <SettingsText {settings} {save} />
  </SettingsGroup>

  <SettingsGroup
    id="voice-name"
    name="Read aloud"
    summary={voiceSummary}
    open={view === 'voice'}
    toggle={() => toggle('voice')}
    bind:row={rows.voice}
  >
    {#snippet icon()}
      <Icon shape={SPEAKER} size={18} />
    {/snippet}
    <SettingsVoice {settings} {voices} {save} />
  </SettingsGroup>

  <div class="card">
    <div class="card-head">
      <span class="tile" aria-hidden="true"><Icon shape={DIM} size={18} /></span>
      <span class="name" id="dim-label">Dim the rest of the page</span>
      <output>{Math.round(settings.dimOpacity * 100)}%</output>
    </div>
    <input
      aria-labelledby="dim-label"
      type="range"
      min="0"
      max="95"
      step="5"
      value={Math.round(settings.dimOpacity * 100)}
      oninput={event => save({ dimOpacity: Number(event.currentTarget.value) / 100 })}
    />
  </div>

  <SettingsGroup
    id="ai-name"
    name={aiName}
    summary={AI_SUMMARIES[ai.provider]}
    open={view === 'ai'}
    toggle={() => toggle('ai')}
    bind:row={rows.ai}
  >
    {#snippet icon()}
      <Icon shape={LIST} size={18} />
    {/snippet}
    <SettingsAi {ai} {language} {saveAi} />
  </SettingsGroup>
</section>

<style>
  .settings {
    flex: 1;
    display: grid;
    align-content: start;
    gap: 10px;
    padding: 16px 18px 24px;
    color: var(--u-ink);
    font-size: 13.5px;
    line-height: 1.4;
  }
  h2 {
    margin: 0;
    font-size: 17px;
    line-height: 1.3;
    font-weight: 700;
  }
  .card-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .card-head .name {
    flex: 1;
  }
  .card-head output {
    font-weight: 500;
  }
  .back {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 40px;
    margin: -6px 0 -2px -4px;
    padding: 0 12px 0 6px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--u-ink);
    font-size: 13.5px;
    font-weight: 500;
    cursor: pointer;
  }
  .back:hover {
    background: var(--u-tint);
  }
  .page-head {
    display: grid;
    gap: 2px;
    padding: 0 4px 2px;
  }
</style>
