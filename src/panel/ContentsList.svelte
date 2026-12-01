<script lang="ts">
  // The Contents list: sections, and their parts when a section is open. The reader's place is marked
  // and kept in view; pointing at a row shows that part on the page.
  import type { Snippet } from 'svelte';
  import type { ClassValue } from 'svelte/elements';
  import { SvelteSet } from 'svelte/reactivity';
  import type { MapBlock } from '../map';
  import { clock } from '../map/captions';
  import { rowNumbers } from '../map/rows';
  import { geminiLogo, showLogo } from '../shared/ai-name';
  import type { PageContents } from '../shared/messages';
  import Icon from './Icon.svelte';
  import { CHEVRON_DOWN, CHEVRON_UP } from './icons';

  interface Props {
    blocks: MapBlock[];
    contents: PageContents;
    /** The row the reader is at, on the page or in a reading mode. */
    here?: string;
    /** Suggested parts under review: every section is open, and rows only preview. */
    review: boolean;
    numbered: boolean;
    go: (block: MapBlock) => void;
    /** Shows a part on the page while it is pointed at; nothing ends it. */
    preview: (block?: MapBlock) => void;
    /** Under the list: the offer to split. */
    children?: Snippet;
  }
  let { blocks, contents, here, review, numbered, go, preview, children }: Props = $props();

  // Sections the reader unfolded or folded by hand; the rest stay folded, except the one they are in.
  const opened = new SvelteSet<string>();
  const closed = new SvelteSet<string>();

  const numbers = $derived(rowNumbers(blocks));
  const hereBlock = $derived(blocks.find(block => block.id === here));
  const hereSection = $derived(hereBlock?.parentId ?? hereBlock?.id);
  // Every timestamp (or page) gets the width of the longest one, so the marks before them line up.
  const timeWidth = $derived.by(() => {
    if (contents.times) return clock(contents.times.reduce((most, time) => Math.max(most, time), 0)).length;
    if (contents.kind === 'pdf')
      return pageText(blocks.reduce((most, block) => Math.max(most, block.page ?? 0), 0)).length;
    return 0;
  });

  const isOpen = (id: string) => review || opened.has(id) || (id === hereSection && !closed.has(id));
  // A PDF's rows show the page each starts on.
  const pageText = (page: number) => `p. ${page}`;
  const firstSentence = (block: MapBlock) => contents.map.sentences[block.from]?.text ?? '';

  function toggle(id: string) {
    const open = isOpen(id);
    (open ? closed : opened).add(id);
    (open ? opened : closed).delete(id);
  }

  /** Shows a part on the page; a folded section unfolds on the way. Only its pill folds it again. */
  function goSection(block: MapBlock) {
    if (!review && !isOpen(block.id) && blocks.some(child => child.parentId === block.id)) toggle(block.id);
    go(block);
  }

  /** Keeps the "you are here" row visible in the list as the page scrolls. */
  function keepInView(node: HTMLElement) {
    node.scrollIntoView({ block: 'nearest' });
  }
</script>

{#snippet row(block: MapBlock, level: number, folds?: { open: boolean; count: number })}
  <!-- You are here: the row filled in the accent. A folded section stands in for the part inside it. -->
  {@const isHere = block.id === here || (folds !== undefined && !folds.open && block.id === hereSection)}
  {@const look = [
    'row',
    `level-${level}`,
    {
      here: isHere,
      holds: !isHere && block.id === hereSection,
      review,
      rough: !block.fromHeading && !block.titleIsGenerated,
    },
  ]}
  {#if folds}
    <!-- A section with parts is two controls in one row: the title goes there, the pill only folds and unfolds. -->
    {@const label = folds.open ? 'Fold' : `${folds.count} ${folds.count === 1 ? 'part' : 'parts'}`}
    <div class={[look, 'split']}>
      {@render goButton(block, level, isHere, 'go', false)}
      <button
        type="button"
        class="fold"
        aria-label={folds.open ? `Fold ${block.title}` : `${label} in ${block.title}`}
        aria-expanded={folds.open}
        aria-controls="parts-{block.id}"
        onclick={() => toggle(block.id)}
      >
        {label}
        <Icon shape={folds.open ? CHEVRON_UP : CHEVRON_DOWN} size={16} />
      </button>
    </div>
  {:else}
    {@render goButton(block, level, isHere, look, true)}
  {/if}
{/snippet}
{#snippet goButton(block: MapBlock, level: number, isHere: boolean, look: ClassValue, timed: boolean)}
  <button
    type="button"
    class={look}
    aria-current={isHere ? 'location' : undefined}
    {@attach isHere ? keepInView : undefined}
    onclick={() => goSection(block)}
    onmouseenter={() => preview(block)}
    onmouseleave={() => preview()}
    onfocus={event => {
      if (event.currentTarget.matches(':focus-visible')) preview(block);
    }}
    onblur={() => preview()}
  >
    {#if numbered}<span class="badge" aria-hidden="true">
        {level === 0 ? numbers.get(block.id)?.padStart(2, '0') : numbers.get(block.id)}
      </span>{/if}
    <span class="text">
      <span class="title hover-underline">{block.title}</span>
      {#if review && block.titleIsGenerated}<span class="first">“{firstSentence(block)}”</span>{/if}
    </span>
    {#if review && block.isNew}<span class="new">New</span>{/if}
    {#if !review && block.titleIsGenerated}
      {#if showLogo}
        <!-- An inline-flex tag, so the line breaks inside it add no space. -->
        <span class="ai-tag logo" title="Name written by Gemini">
          <!-- eslint-disable svelte/no-at-html-tags -- a fixed SVG from ai-name.ts; a block, so it survives reformatting -->
          {@html geminiLogo(12)}
          <!-- eslint-enable svelte/no-at-html-tags -->
          <span class="sr">Name written by Gemini</span>
        </span>
      {:else}
        <span class="ai-tag" title="Name written by AI">AI<span class="sr"> name</span></span>
      {/if}
    {/if}
    {#if isHere}<span class="here-tag" aria-hidden="true">Here</span>{/if}
    <!-- A section with parts shows the fold instead of its time or page; its parts show theirs. -->
    {#if timed && contents.kind === 'video' && contents.times}<span class="time">
        {clock(contents.times[block.from] ?? 0)}
      </span>
    {:else if timed && contents.kind === 'pdf' && block.page}<span class="time">
        <span aria-hidden="true">{pageText(block.page)}</span><span class="sr">page {block.page}</span>
      </span>{/if}
  </button>
{/snippet}

<nav aria-label={review ? 'Suggested contents' : 'Contents'} style:--time-ch={timeWidth}>
  <ol>
    {#each blocks.filter(block => !block.parentId) as block (block.id)}
      {@const parts = blocks.filter(child => child.parentId === block.id)}
      {@const open = parts.length > 0 && isOpen(block.id)}
      <!-- The open section you are in, at its heading or in one of its parts, sits on a darker block. -->
      <li class={['section', { open, zone: open && hereSection === block.id }]}>
        {@render row(block, 0, parts.length && !review ? { open, count: parts.length } : undefined)}
        {#if parts.length}
          <ol class="parts" id="parts-{block.id}" hidden={!open}>
            {#each parts as part (part.id)}<li>
                {@render row(part, 1)}
              </li>{/each}
          </ol>
        {/if}
      </li>
    {/each}
  </ol>
  {@render children?.()}
</nav>

<style>
  nav {
    flex: 1;
    padding: 0 12px 24px;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  /* Few signals, each strong: a fold pill, a darker block for the section you are in, a filled row for here. */
  .section {
    border-radius: 16px;
  }
  .section.zone {
    padding: 4px;
    background: var(--u-zone);
  }
  ol.parts {
    gap: 2px;
    margin: 2px 0 4px;
    padding: 6px;
    border-radius: 12px;
    background: var(--u-well);
  }
  .zone ol.parts {
    background: transparent;
  }
  ol.parts[hidden] {
    display: none;
  }
  /* Number, title, tag, time and fold sit on the title's first baseline, whatever the sizes and script. */
  .row {
    position: relative;
    display: flex;
    align-items: baseline;
    gap: 12px;
    width: 100%;
    border: 0;
    border-radius: 13px;
    background: transparent;
    color: var(--u-ink);
    text-align: left;
    cursor: pointer;
  }
  /* A section with parts: the row is a box holding the go button, which keeps the row's padding, and the pill. */
  .row.level-0.split {
    padding: 0 12px 0 0;
    cursor: default;
  }
  .go {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 12px;
    min-height: 46px;
    box-sizing: border-box;
    padding: 13px 0 13px 14px;
    border: 0;
    border-radius: inherit;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  /* One step below the mode bar: bold enough to scan, so the filled "here" row is the strongest mark. */
  /* Baseline alignment puts the line at the top of the row, so any height past the padding would all land
     below the text. Padding plus the 20px line equals the min-height exactly, so one-line rows sit centred. */
  .row.level-0 {
    min-height: 46px;
    padding: 13px 12px 13px 14px;
    font-size: 14.5px;
    font-weight: 500;
    line-height: 20px;
    --line: 20px;
  }
  .row.level-1 {
    min-height: 44px;
    padding: 12px 10px 12px 34px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
    --line: 20px;
  }
  .row.rough .title {
    font-weight: 400;
  }
  /* Two lines at most: a rough page's row names and the quoted first sentences. */
  .row.rough .title,
  .first {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .row.here {
    background: var(--u-accent);
    color: var(--u-on-accent);
  }
  .title {
    line-height: var(--line);
  }
  .badge {
    flex: none;
    min-width: 28px;
    font-size: 13px;
    line-height: var(--line);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--u-muted);
  }
  .level-0 .badge {
    font-size: 15px;
  }
  .holds .badge {
    color: var(--u-accent);
  }
  .here .badge,
  .here .time,
  .here .ai-tag {
    color: var(--u-on-accent);
  }
  .here-tag {
    flex: none;
    padding: 3px 8px;
    border-radius: 999px;
    background: var(--u-on-accent);
    color: var(--u-accent);
    font-size: 10.5px;
    line-height: 14px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  /* The fold: how many parts a section holds, or Fold once it is open. It only folds and unfolds. */
  .fold {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 28px;
    box-sizing: border-box;
    padding: 0 7px 0 11px;
    border: 1px solid var(--u-control);
    border-radius: 999px;
    background: var(--u-well);
    color: var(--u-ink);
    font-size: 12px;
    font-weight: 600;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
  }
  .fold[aria-expanded='true'] {
    border-color: var(--u-line);
    background: transparent;
    color: var(--u-muted);
  }
  .fold:hover {
    border-color: currentColor;
  }
  .row.here .fold {
    border-color: var(--u-on-accent);
    background: transparent;
    color: var(--u-on-accent);
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .first {
    font-size: 12px;
    font-weight: 400;
    line-height: 1.4;
    color: var(--u-muted);
  }
  .new {
    flex: none;
    padding: 0 8px;
    border-radius: 999px;
    background: var(--u-accent-soft);
    color: var(--u-accent);
    font-size: 11px;
    font-weight: 500;
    line-height: var(--line);
  }
  .ai-tag {
    flex: none;
    padding: 0 6px;
    border-radius: 6px;
    box-shadow: inset 0 0 0 1px var(--u-line);
    color: var(--u-muted);
    font-size: 10.5px;
    font-weight: 400;
    line-height: 18px;
    margin-top: 1px;
  }
  .ai-tag.logo {
    display: inline-flex;
    align-items: center;
    height: var(--line);
    margin-top: 0;
    padding: 0 2px;
    box-shadow: none;
  }
  .time {
    flex: none;
    min-width: calc(var(--time-ch, 4) * 1ch);
    text-align: right;
    font-size: 12px;
    line-height: var(--line);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    color: var(--u-muted);
  }
</style>
