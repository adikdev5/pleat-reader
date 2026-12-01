// Sentences: the document split by Intl.Segmenter, and rejoined where it breaks at an abbreviation.
import type { Sentence, SourceBlock } from './types';

const cache = new Map<string, Intl.Segmenter>();

// Intl.Segmenter has no abbreviation list, so "Alphabet Inc. said" or "D. John Sauer" would split.
// Rejoin after a single capital initial, a common title or company abbreviation, or a citation's
// page or comparison ("see Vender, 2017, p. 12", "pp. 3–9", "cf. Ramus").
const ABBREVIATIONS = [
  ...['Inc', 'Ltd', 'Co', 'Corp'],
  ...['Mr', 'Mrs', 'Ms', 'Dr', 'Prof', 'St', 'Jr', 'Sr', 'Mt'],
  ...['vs', 'etc', 'approx', String.raw`e\.g`, String.raw`i\.e`, 'cf'],
  ...['Fig', 'No', 'Vol', 'p', 'pp', 'ch', 'ca'],
];
const ABBREVIATION = new RegExp(String.raw`(?:^|[\s(])(?:\p{Lu}|${ABBREVIATIONS.join('|')})\.\s*$`, 'u');

/** A cached segmenter, falling back to English for invalid language tags. */
export function segmenter(language: string, granularity: 'sentence' | 'word'): Intl.Segmenter {
  const key = `${language}|${granularity}`;
  let found = cache.get(key);
  if (!found) {
    try {
      found = new Intl.Segmenter(language, { granularity });
    } catch {
      found = new Intl.Segmenter('en', { granularity });
    }
    cache.set(key, found);
  }
  return found;
}

/** Every sentence of the document, numbered up front. A heading is always one sentence. */
export function segmentSentences(blocks: SourceBlock[]): Sentence[] {
  const sentences: Sentence[] = [];
  blocks.forEach((block, source) => {
    const push = (text: string) => {
      if (text.trim()) sentences.push({ order: sentences.length, text: text.trim(), source, language: block.language });
    };
    if (block.kind === 'heading') {
      push(block.text);
      return;
    }
    let pending = '';
    for (const { segment } of segmenter(block.language, 'sentence').segment(block.text)) {
      pending += segment;
      if (!ABBREVIATION.test(pending)) {
        push(pending);
        pending = '';
      }
    }
    push(pending);
  });
  return sentences;
}
