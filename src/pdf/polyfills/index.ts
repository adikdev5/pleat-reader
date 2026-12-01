/**
 * Readable stand-ins for the built-ins PDF.js's modern build calls directly.
 *
 * PDF.js's `legacy` build bundles core-js for these instead; the Chrome Web Store
 * rejected that webpack output as obfuscated. Each polyfill is installed only
 * when the browser lacks it (Chrome 120 is the oldest supported).
 * Import this module before PDF.js, in both the page and the worker.
 */
import { base64Polyfills } from './base64';
import { collectionPolyfills } from './collections';
import { iteratorPolyfills } from './iterator';
import type { Polyfill } from './shared';
import { sumPolyfills } from './sum-precise';
import { webPolyfills } from './web';

/**
 * Installation order matters: `Iterator` must exist before its prototype methods.
 * @internal Exported for tests.
 */
export const polyfills: Polyfill[] = [
  ...iteratorPolyfills,
  ...collectionPolyfills,
  ...sumPolyfills,
  ...base64Polyfills,
  ...webPolyfills,
];

/**
 * Defines each missing built-in like a native method: writable, configurable, not enumerable.
 * @internal Exported for tests.
 */
export function installPolyfills(scope: object = globalThis) {
  for (const { owner, key, value } of polyfills) {
    const target = resolveOwner(scope, owner);
    // Not every global exists everywhere (Response in older worker scopes, for example).
    if (target && !(key in target))
      Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: false });
  }
}

function resolveOwner(scope: any, owner: string) {
  return owner === 'globalThis' ? scope : owner.split('.').reduce((object, name) => object?.[name], scope);
}

installPolyfills();
