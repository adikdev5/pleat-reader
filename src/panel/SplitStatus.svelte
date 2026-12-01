<script lang="ts">
  // Split with AI above the Contents list: where the rows come from (the page or AI), the offer to
  // split, and the split's progress, its proposal for review, or why it failed.
  import type { AiSettings } from '../ai';
  import type { RoughReason } from '../map';
  import { aiName, showLogo } from '../shared/ai-name';
  import type { PageContents } from '../shared/messages';
  import Icon from './Icon.svelte';
  import { SCREEN } from './icons';
  import type { Split } from './split.svelte';
  import SplitIcon from './SplitIcon.svelte';
  import SplitOffer from './SplitOffer.svelte';

  interface Props {
    split: Split;
    ai: AiSettings;
    kind: PageContents['kind'];
    reason?: RoughReason;
    /** AI parts were applied, so the reader can switch between them and the rules' rows. */
    aiParts: boolean;
    view: 'rules' | 'ai';
    /** What the rules' rows are: headings, chapters, paragraphs or transcript rows. */
    rulesName: string;
    /** The rows are rough throughout, so the offer to split shows above them. */
    offer: boolean;
    run: (trigger: 'user' | 'auto') => void;
    apply: () => void;
    keep: () => void;
    useRules: () => void;
    useAi: () => void;
    saveAi: (patch: Partial<AiSettings>) => void;
    openAiSettings: () => void;
    copyDetails: () => void;
  }
  let {
    split,
    ai,
    kind,
    reason,
    aiParts,
    view,
    rulesName,
    offer,
    run,
    apply,
    keep,
    useRules,
    useAi,
    saveAi,
    openAiSettings,
    copyDetails,
  }: Props = $props();

  const working = $derived.by(() => {
    const what = kind === 'video' ? 'chapters' : 'parts';
    const { progress, steps } = split;
    if (progress !== undefined && progress < 1)
      return `Downloading the on-device model… ${Math.round(progress * 100)}%`;
    if (steps && steps.total > 1) return `Finding ${what}… ${Math.min(steps.done + 1, steps.total)} of ${steps.total}`;
    return `Finding ${what}…`;
  });

  /** The review card takes focus as it opens, so a keyboard or screen reader lands on it. */
  const focus = (node: HTMLElement) => node.focus();
</script>

{#if aiParts && split.phase !== 'review' && split.phase !== 'working'}
  <div class="seg small source" role="group" aria-label="Rows from">
    <button type="button" aria-pressed={view === 'rules'} onclick={useRules}>
      {rulesName[0].toUpperCase() + rulesName.slice(1)}
    </button>
    <button type="button" aria-pressed={view === 'ai'} onclick={useAi} aria-label="{aiName} parts">
      <SplitIcon />
      {showLogo ? 'Parts' : 'AI parts'}
    </button>
  </div>
{:else if offer && split.phase === 'idle'}
  <SplitOffer variant="callout" {kind} {reason} provider={ai.provider} split={() => run('user')} />
{/if}

{#if split.phase === 'working'}
  <div class="card" role="status">
    <b>{working}</b>
    <span class="bar" aria-hidden="true"><span></span></span>
    <span class="where">
      <Icon shape={SCREEN} size={13} />
      {ai.provider === 'gemini' ? 'Sent to Google with your Gemini key' : 'On this device · the page text stays here'}
    </span>
    <button type="button" class="pill ghost" onclick={() => split.reset()}>Cancel</button>
  </div>
{:else if split.phase === 'review' && split.proposal}
  <div class="card review">
    <b {@attach focus} tabindex="-1">Review {split.proposal.length} suggested parts</b>
    <span class="muted">
      Names are written by {aiName}; the page text doesn’t change. Point at a part to see it on the page.
    </span>
    <div class="actions">
      <button type="button" class="pill" onclick={apply}>Use these</button>
      <button type="button" class="pill ghost" onclick={keep}>Keep {rulesName}</button>
    </div>
    <label class="check">
      <input
        type="checkbox"
        checked={ai.autoApply}
        onchange={event => saveAi({ autoApply: event.currentTarget.checked })}
      /> Next time, use them without asking
    </label>
  </div>
{:else if split.phase === 'error'}
  <div class="card error" role="alert">
    <b>Couldn’t split this page</b>
    <span class="muted">{split.message}</span>
    <div class="actions">
      <button type="button" class="pill" onclick={() => run('user')}>Try again</button>
      <button type="button" class="pill ghost" onclick={openAiSettings}>{aiName} settings</button>
      <button type="button" class="pill ghost" onclick={() => split.reset()}>Dismiss</button>
      {#if split.trace.length}
        <button type="button" class="pill ghost" onclick={copyDetails}>
          {split.copied ? 'Copied' : 'Copy details'}
        </button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .seg.small {
    flex: none;
    justify-self: start;
    align-self: flex-start;
    margin: 0 18px 8px;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 4px 14px 10px;
    padding: 14px;
    background: var(--u-surface);
    border: 1px solid var(--u-line);
    border-radius: 20px;
    box-shadow: 0 4px 14px rgba(41, 41, 35, 0.07);
    font-size: 12.5px;
  }
  .card b {
    font-size: 14px;
    font-weight: 600;
    outline: none;
  }
  .card.review {
    border-color: color-mix(in srgb, var(--u-accent) 40%, var(--u-line));
  }
  .card.error {
    border-color: color-mix(in srgb, var(--u-accent) 55%, var(--u-line));
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .where {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--u-muted);
    font-size: 12px;
  }
  .bar {
    position: relative;
    display: block;
    height: 4px;
    border-radius: 2px;
    background: var(--u-well);
    overflow: hidden;
  }
  .bar span {
    position: absolute;
    inset: 0;
    width: 40%;
    background: var(--u-accent);
    border-radius: 2px;
    animation: slide 1.1s ease-in-out infinite;
  }
  @keyframes slide {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(250%);
    }
  }
  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--u-muted);
    cursor: pointer;
  }
  .check input {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--u-accent);
  }
  @media (prefers-reduced-motion: reduce) {
    .bar span {
      animation: none;
    }
  }
</style>
