<script lang="ts">
  // The offer to Split with AI: a callout saying why the rows are rough (above the list, or under it
  // when only some sections are long), or a quieter offer of finer parts under a list with headings.
  import type { AiSettings } from '../ai';
  import type { RoughReason } from '../map';
  import { aiName } from '../shared/ai-name';
  import type { PageContents } from '../shared/messages';
  import SplitIcon from './SplitIcon.svelte';

  interface Props {
    variant: 'callout' | 'list' | 'more';
    kind: PageContents['kind'];
    reason?: RoughReason;
    provider: AiSettings['provider'];
    split: () => void;
  }
  let { variant, kind, reason, provider, split }: Props = $props();

  const video = $derived(kind === 'video');
  const where = $derived(provider === 'gemini' ? 'with your Gemini key' : 'on this device');
  const hint = $derived.by(() => {
    if (video) return `This video has no chapters.`;
    if (reason === 'long-sections') return `Some sections are long, with no headings inside.`;
    if (reason === 'no-punctuation') return `These captions have no punctuation, so the rows are rough.`;
    if (kind === 'pdf') return `No bookmarks or headings in this PDF, so these rows are paragraphs.`;
    return `No headings on this page, so these rows are paragraphs.`;
  });
</script>

{#snippet splitButton()}
  <button
    type="button"
    class="chip ai"
    onclick={split}
    disabled={provider === 'off'}
    title={provider === 'off' ? `Turn on ${aiName} in Reading settings` : undefined}
  >
    <SplitIcon /> Split with {aiName}
  </button>
{/snippet}

{#if variant === 'more'}
  <div class="more-ai">
    {@render splitButton()}
    <span class="muted">Finds finer parts inside long sections and names them.</span>
  </div>
{:else}
  <div class={['callout', { 'in-list': variant === 'list' }]}>
    <p>
      {hint}
      {#if provider === 'off'}Turn on <b>{aiName}</b> in Reading settings to find and name the parts.{:else}{aiName} can find
        where the topic changes and name
        {video ? 'chapters' : 'the parts'}, {where}.{/if}
    </p>
    {@render splitButton()}
  </div>
{/if}

<style>
  .callout {
    display: grid;
    gap: 10px;
    margin: 0 14px 10px;
    padding: 12px 14px;
    border-radius: 16px;
    background: var(--u-surface);
    border: 1px solid var(--u-line);
  }
  .callout.in-list {
    margin: 18px 6px 0;
    padding: 14px 0 0;
    border: 0;
    border-top: 1px solid var(--u-line);
    border-radius: 0;
    background: transparent;
  }
  .callout p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--u-muted);
  }
  .callout b {
    font-weight: 600;
  }
  .chip.ai {
    border: 1px dashed color-mix(in srgb, var(--u-accent) 60%, transparent);
    color: var(--u-accent);
    box-shadow: none;
  }
  .more-ai {
    display: grid;
    gap: 6px;
    margin: 18px 6px 0;
    padding-top: 14px;
    border-top: 1px solid var(--u-line);
    font-size: 12px;
  }
</style>
