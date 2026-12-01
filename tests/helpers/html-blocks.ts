import type { SourceBlock } from '../../src/map';

// Stand-in for the extension's page adapter until extraction yields whole units with
// heading levels. Walks the saved fixture in reading order. Needs a DOM (the jsdom test environment).
const skipped = new Set(['PRE', 'NAV', 'ASIDE', 'FOOTER', 'TABLE', 'FIGURE', 'SCRIPT', 'STYLE']);
const containers = 'p,ul,ol,dl,blockquote,div,section,h1,h2,h3,h4,h5,h6';

export function htmlBlocks(html: string): { title: string; language: string; blocks: SourceBlock[] } {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const language = document.documentElement.lang || 'en';
  const blocks: SourceBlock[] = [];
  const text = (node: Element) => (node.textContent ?? '').replace(/\s+/g, ' ').trim();
  const langOf = (node: Element) => node.closest('[lang]')?.getAttribute('lang') || language;
  const visit = (node: Element) => {
    if (skipped.has(node.tagName)) return;
    const heading = /^H([1-6])$/.exec(node.tagName);
    if (heading) {
      if (text(node))
        blocks.push({ kind: 'heading', level: Number(heading[1]), text: text(node), language: langOf(node) });
      return;
    }
    if (node.tagName === 'LI') {
      const own = node.cloneNode(true) as Element;
      own.querySelectorAll('ul,ol').forEach(list => list.remove());
      if (text(own))
        blocks.push({
          kind: 'list-item',
          ordered: node.parentElement?.tagName === 'OL',
          text: text(own),
          language: langOf(node),
        });
      node.querySelectorAll(':scope > ul, :scope > ol').forEach(visit);
      return;
    }
    if (['P', 'DT', 'DD'].includes(node.tagName) && !node.querySelector(containers)) {
      if (text(node)) blocks.push({ kind: 'paragraph', text: text(node), language: langOf(node) });
      return;
    }
    for (const child of node.children) visit(child);
  };
  visit(document.querySelector('article') ?? document.body);
  return { title: document.title, language, blocks };
}
