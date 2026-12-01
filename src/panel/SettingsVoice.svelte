<script lang="ts">
  // Read aloud: whether a voice reads, which one, how the words being said are marked, and its pace.
  import type { Settings } from '../shared/settings';
  import { highlightFor, noWordTiming } from '../shared/voices';
  import Icon from './Icon.svelte';
  import { SENTENCE_MARK, WARNING, WORD_MARK } from './icons';
  import type { Voices } from './voices.svelte';

  interface Props {
    settings: Settings;
    voices: Voices;
    save: (patch: Partial<Settings>) => void;
  }
  let { settings, voices, save }: Props = $props();

  // One marked word in a line, and a line marked end to end.
  const HIGHLIGHTS = [
    {
      value: 'word',
      label: 'Word by word',
      icon: WORD_MARK,
    },
    {
      value: 'sentence',
      label: 'Sentence',
      icon: SENTENCE_MARK,
    },
  ] as const;

  // Chrome's Google voices send no word timing, so Automatic marks sentences with them. Marking words
  // with one, the highlight can only be estimated.
  const speaking = $derived(voices.speaking(settings.voiceURI));
  const highlight = $derived(highlightFor(settings.highlight, speaking, voices.learned));
  const drifts = $derived(Boolean(speaking && noWordTiming(speaking, voices.learned)) && highlight === 'word');
</script>

<div class="row">
  <span class="what">
    <span class="label" id="tts-label">Read aloud</span><span class="note">A voice reads the paragraph you're on.</span>
  </span>
  <button
    type="button"
    class="switch"
    role="switch"
    aria-labelledby="tts-label"
    aria-checked={settings.ttsEnabled}
    onclick={() => save({ ttsEnabled: !settings.ttsEnabled })}
  ></button>
</div>
<!-- Off, the voice options would only be greyed-out clutter, so they hide until read aloud is on. -->
{#if settings.ttsEnabled}
  <label class="field">
    <span class="label">Voice</span>
    <select
      value={settings.voiceURI}
      onchange={event => save({ voiceURI: event.currentTarget.value })}
      aria-describedby={drifts ? 'voice-timing' : undefined}
    >
      <option value="">Automatic · {voices.list[0]?.name ?? 'best available'}</option>
      {#if settings.voiceURI && !voices.list.some(voice => voice.voiceURI === settings.voiceURI)}<option
          value={settings.voiceURI}
        >
          Saved voice unavailable · using automatic
        </option>{/if}
      {#each voices.list as voice (voice.voiceURI)}<option value={voice.voiceURI}>
          {voice.name} ({voice.lang}){noWordTiming(voice, voices.learned) ? ' · no word timing' : ''}
        </option>{/each}
    </select>
    {#if drifts}<span class="note warn" id="voice-timing">
        <Icon shape={WARNING} size={14} /><span>
          This voice doesn't tell the page which word it's on, so word-by-word highlighting is estimated and can drift
          ahead of or behind the voice. Choose Sentence, or another voice, to keep them in step.
        </span>
      </span>{/if}
  </label>
  <!-- Automatic until picked: sentences for a voice with no word timing, words for the rest. A pick stays for every voice. -->
  <div class="field">
    <span class="label" id="highlight-label">Highlight</span>
    <div class="seg" role="group" aria-labelledby="highlight-label">
      {#each HIGHLIGHTS as option (option.value)}
        <button
          type="button"
          aria-pressed={highlight === option.value}
          onclick={() => save({ highlight: option.value })}
        >
          <Icon shape={option.icon} size={15} />
          {option.label}
        </button>
      {/each}
    </div>
  </div>
  <label class="field">
    <span class="row">
      <span class="label" id="speed-label">Speed</span><output>{settings.speechRate.toFixed(1)}×</output>
    </span>
    <input
      aria-labelledby="speed-label"
      type="range"
      min="0.5"
      max="2"
      step="0.1"
      value={settings.speechRate}
      oninput={event => save({ speechRate: Number(event.currentTarget.value) })}
    />
  </label>
  <label class="field">
    <span class="row">
      <span class="label" id="wait-label">Wait before reading</span><output>
        {(settings.delayMs / 1000).toFixed(1)} s
      </output>
    </span>
    <input
      aria-labelledby="wait-label"
      type="range"
      min="500"
      max="3000"
      step="100"
      value={settings.delayMs}
      oninput={event => save({ delayMs: Number(event.currentTarget.value) })}
    />
  </label>
  <div class="row">
    <span class="label" id="next-label">Auto-next paragraph</span>
    <button
      type="button"
      class="switch"
      role="switch"
      aria-labelledby="next-label"
      aria-checked={settings.autoAdvance}
      onclick={() => save({ autoAdvance: !settings.autoAdvance })}
    ></button>
  </div>
{/if}

<style>
  .note.warn {
    display: flex;
    gap: 6px;
    align-items: flex-start;
    color: var(--u-ink);
  }
  .note.warn :global(svg) {
    flex: none;
    margin-top: 1px;
  }
  select {
    width: 100%;
    min-height: 40px;
    padding: 0 8px;
    border: 1px solid var(--u-control);
    border-radius: 10px;
    background: var(--u-surface);
    color: var(--u-ink);
  }
</style>
