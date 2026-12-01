import { cp, mkdir } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// PDF.js loads its character maps, standard fonts and image decoders at run time, from dist/pdf-assets.
// Emscripten JS fallbacks are minified (the store rejects them); quickjs only runs PDF form scripts, which we never enable.
const excluded = new Set([
  'jbig2_nowasm_fallback.js',
  'openjpeg_nowasm_fallback.js',
  'quickjs-eval.js',
  'quickjs-eval.wasm',
]);

export async function copyPdfAssets(dist = resolve('dist')) {
  await mkdir(resolve(dist, 'pdf-assets'), { recursive: true });
  for (const folder of ['cmaps', 'standard_fonts', 'wasm'])
    await cp(resolve('node_modules/pdfjs-dist', folder), resolve(dist, 'pdf-assets', folder), {
      recursive: true,
      filter: source => !excluded.has(basename(source)),
    });
  await cp(resolve('node_modules/pdfjs-dist/LICENSE'), resolve(dist, 'pdf-assets/LICENSE'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await copyPdfAssets();
  console.log('Copied PDF.js assets to dist.');
}
