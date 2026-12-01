<script lang="ts">
  // One of the shapes in icons.ts, at the size of the text beside it. Icons are decoration: the control
  // they sit in carries the name.
  interface Props {
    shape: string;
    size?: number;
    class?: string;
  }
  let { shape, size = 16, class: className }: Props = $props();
</script>

<!-- eslint-disable svelte/no-at-html-tags -- fixed SVG shapes from icons.ts; a block, so it survives reformatting -->
<svg
  class={className}
  aria-hidden="true"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
>
  {@html shape}
</svg>
<!-- eslint-enable svelte/no-at-html-tags -->
