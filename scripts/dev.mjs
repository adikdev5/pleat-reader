// Development build: dist is rebuilt on every change; reload the extension in chrome://extensions to
// see it (and refresh the page for content-script changes). It skips the type checks and bundle check
// of `npm run build`, so run that before committing.
//
// The three builds of vite.config.ts share dist, and Vite's watch mode empties its output folder
// before every rebuild. So dist is cleaned once here, and no build empties it again.
import { rm } from 'node:fs/promises';
import { build } from 'vite';
import { copyPdfAssets } from './copy-pdf-assets.mjs';

await rm('dist', { recursive: true, force: true });

/** Starts one watched build and resolves after its first build, so the next doesn't race it. */
function watch(mode) {
  return new Promise((resolve, reject) => {
    void build({ mode, logLevel: 'warn', build: { watch: {}, emptyOutDir: false } }).then(watcher => {
      const first = event => {
        if (event.code === 'END') resolve();
        else if (event.code === 'ERROR') reject(event.error);
        else return;
        watcher.off('event', first);
      };
      watcher.on('event', first);
      watcher.on('event', event => {
        if (event.code === 'END') console.log(`${new Date().toLocaleTimeString()} built ${mode}`);
      });
    }, reject);
  });
}

await watch('production');
await watch('content');
await watch('youtube-page');
await copyPdfAssets();
console.log('Watching src. Load dist unpacked once; after a change, reload the extension.');
