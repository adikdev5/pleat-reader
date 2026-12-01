import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Guards the Chrome Web Store "obfuscated code" rejection: PDF.js's legacy build shipped
// core-js inside webpack's numbered-module wrapper. The modern build plus
// src/pdf/polyfills/ replaces it; this fails the build if either regresses.
const problems = [];
const files = (await readdir(resolve('dist'), { recursive: true })).filter(file => /\.m?js$/.test(file));
let pdfjsBundles = 0;
for (const file of files) {
  const code = await readFile(resolve('dist', file), 'utf8');
  if (code.includes('__webpack_require__')) problems.push(`dist/${file} contains webpack module wrappers`);
  if (/core-js/.test(code)) problems.push(`dist/${file} contains core-js`);
  // Polyfills must run before PDF.js first touches Iterator (at load time). The bundler
  // keeps module order, and this error message survives minification.
  const pdfjsStart = code.indexOf('typeof Iterator.prototype.join');
  if (pdfjsStart === -1) continue;
  pdfjsBundles++;
  const polyfills = code.indexOf('Iterator cannot be constructed directly');
  if (polyfills === -1 || polyfills > pdfjsStart) problems.push(`dist/${file} loads PDF.js before its polyfills`);
}
if (pdfjsBundles !== 2) problems.push('dist should contain PDF.js exactly twice (page and worker)');
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Bundle check passed: no webpack/core-js code, and polyfills load before PDF.js.');
