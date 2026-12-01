/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Manifest content scripts are classic scripts: each is bundled into one IIFE. youtube-page.js runs
// in YouTube's own page, where the IIFE also keeps its names out of the page's globals.
const contentScripts: Record<string, { entry: string; file: string }> = {
  content: { entry: 'src/content/index.ts', file: 'content.js' },
  'youtube-page': { entry: 'src/content/youtube-page-entry.ts', file: 'youtube-page.js' },
};

export default defineConfig(({ mode }) =>
  mode in contentScripts
    ? {
        publicDir: false,
        build: {
          emptyOutDir: false,
          target: 'chrome120',
          lib: {
            entry: resolve(contentScripts[mode].entry),
            name: 'Pleat',
            formats: ['iife'],
            fileName: () => contentScripts[mode].file,
          },
        },
      }
    : {
        plugins: [svelte()],
        base: './',
        // PDF.js starts its worker with { type: 'module' }.
        worker: { format: 'es' },
        // Only the committed tests: scratch files under test-results/ are not part of the suite.
        test: { include: ['tests/**/*.test.ts'] },
        build: {
          target: 'chrome120',
          // The PDF page bundles PDF.js, about 600 kB; it loads from disk, not the network.
          chunkSizeWarningLimit: 700,
          rolldownOptions: {
            input: {
              sidepanel: resolve('sidepanel.html'),
              pdf: resolve('pdf.html'),
              background: resolve('src/background.ts'),
            },
            output: { entryFileNames: '[name].js', chunkFileNames: 'assets/[name]-[hash].js' },
          },
        },
      },
);
