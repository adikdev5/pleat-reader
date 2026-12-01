// Saves a freely licensed web page as a trimmed test fixture for tests/pages.test.ts.
// Developer tool only: tests never touch the network. Record the source and license in
// tests/fixtures/pages/SOURCES.md after saving.
//
//   node scripts/save-page.mjs <url> <name> [content-root selector] [--stop "See also,References"]
//
// MediaWiki pages can be fetched through the parse API, e.g.
//   https://en.wikinews.org/w/api.php?action=parse&format=json&formatversion=2&prop=text&page=Some_title
import { JSDOM } from 'jsdom';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const stopAt = args.includes('--stop')
  ? args
      .splice(args.indexOf('--stop'), 2)[1]
      .split(',')
      .map(s => s.trim().toLowerCase())
  : [];
const [url, name, selector] = args;
if (!url || !name || !/^[a-z0-9-]+$/.test(name)) {
  console.error(
    'Usage: node scripts/save-page.mjs <url> <name: lowercase-with-dashes> [selector] [--stop "Heading A,Heading B"]',
  );
  process.exit(1);
}

const response = await fetch(url, {
  headers: { 'User-Agent': 'PleatFixtures/0.1 (https://github.com/adikdev5/pleat-reader; hello@adik.dev)' },
});
if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
let html = await response.text();
let title = '';
let language = '';
if (url.includes('/w/api.php')) {
  const data = JSON.parse(html);
  if (data.error) throw new Error(data.error.info);
  title = data.parse.title;
  html = `<h1>${title}</h1>${data.parse.text}`;
  language = new URL(url).hostname.split('.')[0];
}

const { document } = new JSDOM(html, { url }).window;
language ||= document.documentElement.lang || 'en';
title ||= document.querySelector('h1')?.textContent?.trim() || document.title;
const root =
  (selector && document.querySelector(selector)) ||
  document.querySelector('article, main, [role="main"], .mw-parser-output') ||
  document.body;
if (!root) throw new Error('No content root found');

const removed = [
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'svg',
  'math',
  'form',
  'button',
  'input',
  'select',
  'textarea',
  'nav',
  'aside',
  'footer',
  'figure',
  'img',
  'picture',
  'video',
  'audio',
  'canvas',
  'table',
  'link',
  'meta',
  '[hidden]',
  '[aria-hidden="true"]',
  '.mw-editsection',
  'sup.reference',
  '.reference',
  '.navbox',
  '.infobox',
  '.reflist',
  '.references',
  '.mw-references-wrap',
  '#toc',
  '.toc',
  '.noprint',
  '.thumb',
  '.hatnote',
  '.metadata',
  '.ambox',
  '.sistersitebox',
  '.mw-empty-elt',
  '.catlinks',
  '.printfooter',
  '.gem-c-print-link',
  '.gem-c-contextual-sidebar',
  '.gem-c-share-links',
  '.gem-c-related-navigation',
];
root.querySelectorAll(removed.join(',')).forEach(node => node.remove());

// Drop trailing apparatus such as "See also" or "Sources" and everything after it.
if (stopAt.length) {
  const stop = [...root.querySelectorAll('h2,h3,.mw-heading')].find(node =>
    stopAt.includes(node.textContent.trim().toLowerCase()),
  );
  const start = stop?.closest('.mw-heading') ?? stop;
  if (start) {
    let node = start;
    while (node) {
      const next = node.nextSibling ?? climb(node);
      node.remove?.();
      node = next;
    }
  }
}
function climb(node) {
  for (let parent = node.parentNode; parent && parent !== root; parent = parent.parentNode)
    if (parent.nextSibling) return parent.nextSibling;
}

const keep = new Set(['lang', 'start']);
for (const element of root.querySelectorAll('*')) {
  for (const attribute of [...element.attributes])
    if (!keep.has(attribute.name)) element.removeAttribute(attribute.name);
}
// Unwrap layout-only elements so the fixture is small and readable.
for (const element of [...root.querySelectorAll('div,span,section,header,a,font,center')].reverse())
  element.replaceWith(...element.childNodes);
for (const element of [...root.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,dt,dd,blockquote')])
  if (!element.textContent.trim()) element.remove();

const body = root.innerHTML
  .replace(/>\s+</g, '>\n<')
  .replace(/\n{2,}/g, '\n')
  .trim();
const hasTitle = Boolean(root.querySelector('h1'));
const output = `<!doctype html>
<!-- Source: ${url} -->
<html lang="${language}">
<head><meta charset="utf-8"><title>${escape(title)}</title></head>
<body><article>
${hasTitle ? '' : `<h1>${escape(title)}</h1>\n`}${body}
</article></body>
</html>
`;
const path = resolve('tests/fixtures/pages', `${name}.html`);
await writeFile(path, output);
const words = root.textContent.trim().split(/\s+/).length;
console.log(`Saved ${path} (${words} words, lang ${language}). Add it to tests/fixtures/pages/SOURCES.md.`);

function escape(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
