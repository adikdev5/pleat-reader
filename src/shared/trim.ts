/**
 * The text without the characters at its end that `char` matches. `char` tests one character.
 * Faster than `text.replace(/[…]+$/, '')`, which retries from every character of a long run that
 * isn't at the end, and so takes time growing with the square of the run's length.
 */
export function trimTrailing(text: string, char: RegExp): string {
  let end = text.length;
  while (end > 0 && char.test(text[end - 1])) end--;
  return text.slice(0, end);
}
