// Words as the rules compare them, to find where the vocabulary changes.
import { segmenter } from './segment';

/** Words for comparing vocabulary, in any language: segmented by Intl (not by spaces), NFKC-normalized and lowercased. */
export function contentWords(text: string, language: string): string[] {
  let lower: string;
  try {
    lower = text.normalize('NFKC').toLocaleLowerCase(language);
  } catch {
    lower = text.normalize('NFKC').toLowerCase();
  }
  const words: string[] = [];
  for (const { segment, isWordLike } of segmenter(language, 'word').segment(lower)) if (isWordLike) words.push(segment);
  return words;
}
