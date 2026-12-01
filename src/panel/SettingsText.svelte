<script lang="ts">
  // Reading text: the words in Reader view and Read along. The panel and the page keep their own.
  import { READER_FONTS, type Settings } from '../shared/settings';

  interface Props {
    settings: Settings;
    save: (patch: Partial<Settings>) => void;
  }
  let { settings, save }: Props = $props();
</script>

<span class="note">The words in Reader view and Read along.</span>
<div class="field">
  <span class="label" id="font-label">Font</span>
  <div class="seg" role="group" aria-labelledby="font-label">
    {#each READER_FONTS as [value, label] (value)}
      <button
        type="button"
        data-font={value}
        aria-pressed={settings.readerFont === value}
        onclick={() => save({ readerFont: value })}
      >
        {label}
      </button>
    {/each}
  </div>
</div>
<!-- Steps rather than a slider: size is nudged a notch at a time while watching the text. -->
<div class="row" role="group" aria-labelledby="size-label">
  <span class="label" id="size-label">Text size</span>
  <span class="stepper">
    <button
      type="button"
      aria-label="Decrease text size"
      disabled={settings.fontSize <= 16}
      onclick={() => save({ fontSize: Math.max(16, settings.fontSize - 2) })}
    >
      A−
    </button>
    <output aria-live="polite">{settings.fontSize}px</output>
    <button
      type="button"
      class="larger"
      aria-label="Increase text size"
      disabled={settings.fontSize >= 40}
      onclick={() => save({ fontSize: Math.min(40, settings.fontSize + 2) })}
    >
      A+
    </button>
  </span>
</div>
<!-- Off by default: the paragraph being read is marked by its tint, the rest stay full strength. -->
<div class="row">
  <span class="label" id="fade-label">Fade other paragraphs</span>
  <button
    type="button"
    class="switch"
    role="switch"
    aria-labelledby="fade-label"
    aria-checked={settings.fadeOthers}
    onclick={() => save({ fadeOthers: !settings.fadeOthers })}
  ></button>
</div>

<style>
  /* Each font choice is shown in its own face; the labels are plain Latin, so only that file loads. */
  @font-face {
    font-family: PleatAtkinson;
    src: url('/fonts/AtkinsonHyperlegibleNext-latin-normal.woff2') format('woff2');
    font-weight: 200 800;
    font-display: swap;
  }
  @font-face {
    font-family: PleatLiterata;
    src: url('/fonts/Literata-latin-normal.woff2') format('woff2');
    font-weight: 200 900;
    font-display: swap;
  }
  .seg button[data-font='atkinson'] {
    font-family: PleatAtkinson, 'Atkinson Hyperlegible Next', system-ui, sans-serif;
  }
  .seg button[data-font='literata'] {
    font-family: PleatLiterata, Literata, Georgia, serif;
  }
  .stepper {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .stepper button {
    width: 40px;
    height: 40px;
    padding: 0;
    border: 1px solid var(--u-line);
    border-radius: 10px;
    background: var(--u-surface);
    color: var(--u-ink);
    box-shadow: 0 1px 0 var(--u-line);
    cursor: pointer;
  }
  .stepper .larger {
    font-size: 15px;
  }
  .stepper button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .stepper output {
    min-width: 44px;
    text-align: center;
  }
</style>
