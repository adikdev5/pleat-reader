/** Keeps very long paragraphs usable at larger sizes: parts of up to about 550 characters, broken at sentences. */
export function sentenceChunks(text: string, language: string): string[] {
  const chunks: string[] = [];
  let chunk = '';
  for (const { segment } of new Intl.Segmenter(language, { granularity: 'sentence' }).segment(text)) {
    if (chunk && chunk.length + segment.length > 550) {
      chunks.push(chunk.trim());
      chunk = '';
    }
    chunk += segment;
  }
  if (chunk.trim()) chunks.push(chunk.trim());
  return chunks;
}
