import { clockSeconds, type Cue, tidyCaption } from '../../src/map/captions';

export { sentenceTimes, transcriptBlocks, clock } from '../../src/map/captions';

/**
 * Reads a WebVTT caption track, the format of the caption fixtures. The extension itself never sees
 * one: YouTube's player receives JSON (`parseJson3`).
 */
export function parseVtt(vtt: string): { title: string; cues: Cue[] } {
  const title = /^NOTE .*Title: (.+)$/m.exec(vtt)?.[1].trim() ?? '';
  const cues: Cue[] = [];
  for (const block of vtt.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const timing = lines.findIndex(line => line.includes('-->'));
    if (timing < 0) continue;
    const [start, end] = lines[timing].split('-->').map(part => clockSeconds(part.trim().split(/\s+/)[0]));
    const text = tidyCaption(
      lines
        .slice(timing + 1)
        .join(' ')
        .replace(/<[^>]+>/g, ''),
    );
    if (text && text !== cues.at(-1)?.text) cues.push({ start, end, text });
  }
  return { title, cues };
}

/** Lowercase and strip punctuation, like auto-generated captions. */
export function asAutoCaptions(cues: Cue[]): Cue[] {
  return cues.map(cue => ({ ...cue, text: cue.text.toLowerCase().replace(/[.,!?;:"“”]/g, '') }));
}
