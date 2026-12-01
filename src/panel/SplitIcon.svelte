<script lang="ts">
  // Split with AI's mark: Gemini's logo where its name is shown, otherwise a plain spark.
  import { geminiLogo, showLogo } from '../shared/ai-name';
  import Icon from './Icon.svelte';
  import { SPLIT } from './icons';
</script>

<!-- eslint-disable-next-line svelte/no-at-html-tags -- a fixed SVG from ai-name.ts -->
{#if showLogo}{@html geminiLogo(14)}{:else}<Icon shape={SPLIT} size={14} />{/if}
