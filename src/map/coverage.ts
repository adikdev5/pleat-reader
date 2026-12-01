// The check every Contents map must pass: each sentence belongs to exactly one row.
import type { MapBlock } from './types';

export interface CoverageProblem {
  kind: 'gap' | 'overlap' | 'out-of-range' | 'inverted' | 'bad-parent' | 'empty';
  from: number;
  to: number;
  blockId?: string;
}

/**
 * Every sentence must be reachable from exactly one row. Top-level rows tile
 * 0..n-1. A parent's children are contiguous and end where the parent ends;
 * sentences before the first child are the parent's intro. Two levels at most.
 */
export function checkCoverage(blocks: MapBlock[], sentenceCount: number): CoverageProblem[] {
  const problems: CoverageProblem[] = [];
  const byId = new Map(blocks.map(block => [block.id, block]));
  const top: MapBlock[] = [];
  const children = new Map<string, MapBlock[]>();
  for (const block of blocks) {
    if (block.from > block.to) problems.push({ kind: 'inverted', from: block.from, to: block.to, blockId: block.id });
    if (block.from < 0 || block.to >= sentenceCount)
      problems.push({ kind: 'out-of-range', from: block.from, to: block.to, blockId: block.id });
    if (block.parentId === undefined) {
      top.push(block);
      continue;
    }
    const parent = byId.get(block.parentId);
    if (!parent || parent.parentId !== undefined) {
      problems.push({ kind: 'bad-parent', from: block.from, to: block.to, blockId: block.id });
      continue;
    }
    children.set(parent.id, [...(children.get(parent.id) ?? []), block]);
  }
  if (sentenceCount > 0 && !top.length) return [...problems, { kind: 'empty', from: 0, to: sentenceCount - 1 }];
  tile(top, 0, sentenceCount - 1, true, problems);
  for (const [id, list] of children) {
    const parent = byId.get(id)!;
    const sorted = [...list].sort((a, b) => a.from - b.from);
    if (sorted[0].from < parent.from)
      problems.push({ kind: 'out-of-range', from: sorted[0].from, to: sorted[0].to, blockId: sorted[0].id });
    tile(sorted, sorted[0].from, parent.to, false, problems);
  }
  return problems;
}

function tile(blocks: MapBlock[], start: number, end: number, sort: boolean, problems: CoverageProblem[]) {
  const sorted = sort ? [...blocks].sort((a, b) => a.from - b.from) : blocks;
  let cursor = start;
  for (const block of sorted) {
    if (block.from > cursor) problems.push({ kind: 'gap', from: cursor, to: block.from - 1 });
    else if (block.from < cursor)
      problems.push({ kind: 'overlap', from: block.from, to: Math.min(block.to, cursor - 1), blockId: block.id });
    cursor = Math.max(cursor, block.to + 1);
  }
  if (cursor <= end) problems.push({ kind: 'gap', from: cursor, to: end });
  else if (cursor > end + 1) problems.push({ kind: 'overlap', from: end + 1, to: cursor - 1 });
}
