// Questions about Contents rows: their numbers, their parts, the order they are read in, and the
// row a sentence belongs to.
import type { MapBlock } from './types';

/** "1", "1.2", … in Contents order. */
export function rowNumbers(blocks: MapBlock[]): Map<string, string> {
  const numbers = new Map<string, string>();
  let top = 0;
  const child = new Map<string, number>();
  for (const block of blocks) {
    if (!block.parentId) {
      numbers.set(block.id, String(++top));
      continue;
    }
    const n = (child.get(block.parentId) ?? 0) + 1;
    child.set(block.parentId, n);
    numbers.set(block.id, `${numbers.get(block.parentId)}.${n}`);
  }
  return numbers;
}

export const childrenOf = (blocks: MapBlock[], id: string) => blocks.filter(block => block.parentId === id);

/** Rows you read one after another: parts, and sections that have no parts. Previous/Next steps through these. */
export function readingOrder(blocks: MapBlock[]): MapBlock[] {
  return blocks.filter(block => block.parentId || !blocks.some(other => other.parentId === block.id));
}

/** The sentences a row shows by itself: a section with parts shows its heading and intro only. */
export function ownRange(blocks: MapBlock[], block: MapBlock): { from: number; to: number } {
  const first = childrenOf(blocks, block.id)[0];
  return first && first.from > block.from
    ? { from: block.from, to: first.from - 1 }
    : first
      ? { from: block.from, to: block.from - 1 }
      : { from: block.from, to: block.to };
}

/** The leaf row a sentence belongs to. */
export function rowAt(blocks: MapBlock[], order: number): MapBlock | undefined {
  return readingOrder(blocks).find(block => order >= block.from && order <= block.to);
}
