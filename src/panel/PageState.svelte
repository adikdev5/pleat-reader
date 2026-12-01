<script lang="ts">
  // What the panel shows while there are no Contents: loading, or why this tab can't be read and what to do.
  import type { Connection } from './connection';

  interface Props {
    /** Ready shows nothing here: the Contents take this place. */
    connection: Connection;
    loading?: 'captions' | 'contents' | 'pdf';
    refreshPage: () => void;
    openPdf: () => void;
    retry: () => void;
  }
  let { connection, loading, refreshPage, openPdf, retry }: Props = $props();

  /** What is being loaded, in the panel's words. */
  const LOADING = {
    captions: 'Loading the video’s captions…',
    contents: 'Building the contents…',
    pdf: 'Reading the PDF…',
  };
</script>

<div class="state">
  {#if connection === 'checking' || connection === 'loading'}
    <p class="muted" role="status">{loading ? LOADING[loading] : 'Reading the page…'}</p>
    <ol class="skeleton" aria-hidden="true">
      {#each [78, 62, 70, 54, 66, 58] as width, i (i)}<li style:width="{width}%"></li>{/each}
    </ol>
  {:else if connection === 'restricted'}
    <h2>Pleat Reader can’t read this page</h2>
    <p class="muted">Browser stores block extensions. Open an article, a website or a PDF.</p>
  {:else if connection === 'unavailable'}
    <h2>Nothing to read here</h2>
    <p class="muted">Open an article, a website, a video or a PDF.</p>
  {:else if connection === 'stale'}
    <h2>Refresh to start reading</h2>
    <p class="muted">
      This page was open before Pleat Reader was installed or updated. Save anything you’re typing first.
    </p>
    <button type="button" class="pill" onclick={refreshPage}>Refresh page</button>
  {:else if connection === 'pdf'}
    <h2>This is a PDF</h2>
    <p class="muted">Open it in Pleat Reader to read it with focus and read-aloud.</p>
    <button type="button" class="pill" onclick={openPdf}>Read this PDF in Pleat Reader</button>
  {:else if connection === 'no-pdf'}
    <h2>Choose a PDF to read</h2>
    <p class="muted">Open a file or a web address on this tab, and its contents show here.</p>
  {:else if connection === 'no-text'}
    <h2>No readable text here</h2>
    <p class="muted">Pleat Reader couldn’t find paragraphs on this page.</p>
    <button type="button" class="pill ghost" onclick={retry}>Try again</button>
  {:else if connection === 'no-captions'}
    <h2>No captions to read</h2>
    <p class="muted">This video has no captions Pleat Reader can read, so there are no parts to show.</p>
    <button type="button" class="pill ghost" onclick={retry}>Try again</button>
  {:else if connection === 'video-feed'}
    <h2>Open a video to read along</h2>
    <p class="muted">Pleat Reader shows a video’s parts from its captions. This page is a list of videos.</p>
  {:else if connection === 'not-ready'}
    <h2>The video isn’t ready yet</h2>
    <p class="muted">Try again once the video has loaded.</p>
    <button type="button" class="pill ghost" onclick={retry}>Try again</button>
  {/if}
</div>

<style>
  .state {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 28px 20px;
  }
  .state h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  .state p {
    margin: 0;
    font-size: 13px;
  }
  .skeleton {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .skeleton li {
    height: 14px;
    border-radius: 7px;
    background: var(--u-well);
    animation: pulse 1.4s ease-in-out infinite;
  }
  .skeleton li:nth-child(even) {
    animation-delay: 0.2s;
  }
  @keyframes pulse {
    50% {
      opacity: 0.45;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .skeleton li {
      animation: none;
    }
  }
</style>
