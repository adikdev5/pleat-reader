// @vitest-environment jsdom
// Text from web pages and model replies can hold long runs of spaces, commas or brackets. A pattern
// that backtracks takes time growing with the square of such a run: 100,000 characters took seconds
// before these were fixed. Each one now runs in about a millisecond, so the limit here is generous.
import { describe, expect, it } from 'vitest';
import { withoutCitations } from '../src/ai/points';
import { parseReply } from '../src/ai/reply';
import { imageSource } from '../src/content/extract/images';
import { tidyCaption } from '../src/map/captions';
import { trimTrailing } from '../src/shared/trim';

const LONG = 100_000;

/** Milliseconds `run` takes, whether it returns or throws. */
function timed(run: () => unknown) {
  const start = performance.now();
  try {
    run();
  } catch {
    // Only the time matters here.
  }
  return performance.now() - start;
}

describe('model replies', () => {
  it('reads JSON, also inside a code fence', () => {
    expect(parseReply('{"a":1}')).toEqual({ a: 1 });
    expect(parseReply('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseReply('  ```\n{"a":1}```  ')).toEqual({ a: 1 });
    expect(parseReply({ a: 1 })).toEqual({ a: 1 });
    expect(() => parseReply('not json')).toThrow();
    expect(() => parseReply('```')).toThrow();
  });

  it('gives up on a long reply that is not JSON at once', () => {
    expect(timed(() => parseReply(' '.repeat(LONG) + 'x'))).toBeLessThan(250);
  });
});

describe('trimming the end of a text', () => {
  it('removes only the characters at the end', () => {
    expect(trimTrailing('Term,: ', /[\s,:]/)).toBe('Term');
    expect(trimTrailing('a, b', /,/)).toBe('a, b');
    expect(trimTrailing(',,,', /,/)).toBe('');
    expect(trimTrailing('', /,/)).toBe('');
  });

  it('is quick on a long run that is not at the end', () => {
    expect(timed(() => trimTrailing(','.repeat(LONG) + 'x', /,/))).toBeLessThan(250);
  });
});

describe('patterns on page text', () => {
  it('citations: a long parenthesis that is not one', () => {
    expect(timed(() => withoutCitations(`(A${' '.repeat(LONG)}x)`))).toBeLessThan(250);
    expect(timed(() => withoutCitations(`(see${' '.repeat(LONG)}x)`))).toBeLessThan(250);
  });

  it('captions: many brackets that never close', () => {
    expect(timed(() => tidyCaption('['.repeat(LONG)))).toBeLessThan(250);
    expect(timed(() => tidyCaption('［'.repeat(LONG)))).toBeLessThan(250);
    expect(tidyCaption('so [Music] today')).toBe('so today');
  });

  it('images: a srcset address ending in a long run of commas', () => {
    const image = document.createElement('img');
    image.setAttribute('srcset', `https://example.com/a.jpg${','.repeat(LONG)}x 2x`);
    expect(timed(() => imageSource(image))).toBeLessThan(250);
    image.setAttribute('srcset', 'https://example.com/a.jpg,, 2x');
    expect(imageSource(image)).toBe('https://example.com/a.jpg');
  });
});
