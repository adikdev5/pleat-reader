import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Links docs/FEATURES.md to the tests that cover each feature. Tests declare
// coverage with a comment like `// @feature PAGE-01 PAGE-02`.
const report = process.argv.includes('--report');
const marker = new RegExp(String.raw`@` + String.raw`feature((?:\s+[A-Z]+-\d{2})+)`, 'g');

const spec = await readFile('docs/FEATURES.md', 'utf8');
const features = new Map();
let current;
for (const line of spec.split(/\r?\n/)) {
  const heading = line.match(/^### ([A-Z]+-\d{2}) (.+)$/);
  if (heading) {
    if (features.has(heading[1])) throw new Error(`docs/FEATURES.md defines ${heading[1]} twice.`);
    current = { title: heading[2], unit: 0, browser: 0, note: '' };
    features.set(heading[1], current);
  } else if (/^#{1,3} /.test(line)) current = undefined;
  else if (current && /^(Untested|Manual):/.test(line)) current.note = line;
}

const sources = [
  ...(await readdir('tests')).filter(file => /\.(ts|mjs)$/.test(file)).map(file => join('tests', file)),
  join('scripts', 'browser-check.mjs'),
];
const errors = [];
for (const file of sources) {
  const kind = file.startsWith('tests') ? 'unit' : 'browser';
  for (const [, ids] of (await readFile(file, 'utf8')).matchAll(marker)) {
    for (const id of ids.trim().split(/\s+/)) {
      const feature = features.get(id);
      if (feature) feature[kind]++;
      else errors.push(`${file} names ${id}, which docs/FEATURES.md does not define.`);
    }
  }
}

const uncovered = [...features].filter(([, f]) => !f.unit && !f.browser);
for (const [id] of uncovered.filter(([, f]) => !f.note)) {
  errors.push(
    `${id} has no tests. Add a @feature marker to a test, or an "Untested:" or "Manual:" note in docs/FEATURES.md.`,
  );
}

if (report) {
  console.log('ID         Unit  Browser  Feature');
  for (const [id, f] of features) {
    console.log(
      `${id.padEnd(10)} ${String(f.unit).padStart(4)}  ${String(f.browser).padStart(7)}  ${f.title}${f.note ? `  (${f.note.split(':')[0]})` : ''}`,
    );
  }
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
const gaps = [...features].filter(([, f]) => f.note.startsWith('Untested:')).map(([id]) => id);
console.log(
  `Features: ${features.size} documented, ${features.size - uncovered.length} with tests. Known gaps: ${gaps.join(', ') || 'none'}.`,
);
