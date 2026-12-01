<script lang="ts">
  // A group of Reading settings that opens in place: its whole header is the button, named in bold with
  // the group's current values, and its controls sit under a rule.
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import { CHEVRON_DOWN } from './icons';

  interface Props {
    /** The id of the group's name, which labels its controls. */
    id: string;
    name: string;
    /** What the group holds now, shown while it's closed too. */
    summary: string;
    open: boolean;
    toggle: () => void;
    /** The header button, so the panel can focus it and scroll to it. */
    row?: HTMLButtonElement;
    icon: Snippet;
    children: Snippet;
  }
  let { id, name, summary, open, toggle, row = $bindable(), icon, children }: Props = $props();
</script>

<div class={['card', 'group', { open }]}>
  <button type="button" class="navrow" bind:this={row} aria-expanded={open} onclick={toggle}>
    <span class="tile" aria-hidden="true">{@render icon()}</span>
    <span class="what"><span class="name hover-underline" {id}>{name}</span><span class="now">{summary}</span></span>
    <Icon class="chev" shape={CHEVRON_DOWN} size={18} />
  </button>
  {#if open}
    <div class="body" role="group" aria-labelledby={id}>
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .card.group {
    gap: 0;
    padding: 0;
    overflow: hidden;
  }
  .card.group:hover,
  .card.group.open {
    border-color: var(--u-control);
  }
  .navrow {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 68px;
    padding: 10px 14px 10px 16px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--u-ink);
    text-align: left;
    cursor: pointer;
  }
  .navrow:focus-visible {
    outline-offset: -3px;
  }
  .now {
    color: var(--u-muted);
    font-size: 12.5px;
  }
  .navrow :global(.chev) {
    flex: none;
    transition: transform 0.15s ease;
  }
  .navrow[aria-expanded='true'] :global(.chev) {
    transform: rotate(180deg);
  }
  .body {
    display: grid;
    gap: 14px;
    padding: 14px 16px 16px;
    border-top: 1px solid var(--u-line);
  }
</style>
