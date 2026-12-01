// When a paragraph is too short for Points. The page and Reader view use it to hide the Points tab,
// and the AI side to refuse without asking, so the two always agree.
import { segmentSentences } from '../map';

/** Below this many letters, a single sentence is already one point. */
const SHORT = 140;

/** Letters and digits only, so punctuation and spacing don't count. */
export const size = (text: string) => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').length;

export function paragraphSentences(text: string, language: string): string[] {
  return segmentSentences([{ kind: 'paragraph', text, language }]).map(sentence => sentence.text);
}

/** No text, or one sentence under about 140 letters: it stays as written. */
export function tooShortForPoints(text: string, language: string, sentences = paragraphSentences(text, language)) {
  return !sentences.length || (sentences.length < 2 && size(text) < SHORT);
}
