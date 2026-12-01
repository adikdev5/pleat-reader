// Which section each Reader view block belongs to: the blocks under each heading.
import type { ReaderBlock } from './reader-types';

/** A document's sections by heading, as Reader view's rail and folds see them. */
export interface Sections {
  /** Each block's section: the index of its heading, or -1 before the first heading. */
  of: number[];
  /** Each section's blocks other than headings, by the section's heading index (-1 for the text before the first). */
  members: Map<number, number[]>;
}

export function sectionsOf(blocks: readonly ReaderBlock[]): Sections {
  const of: number[] = [];
  const members = new Map<number, number[]>();
  let section = -1;
  blocks.forEach((block, index) => {
    if (block.heading) {
      section = index;
      members.set(index, []);
    } else members.get(section)?.push(index);
    of.push(section);
  });
  if (!members.has(-1))
    members.set(
      -1,
      blocks.flatMap((block, index) => (of[index] === -1 && !block.heading ? [index] : [])),
    );
  return { of, members };
}
