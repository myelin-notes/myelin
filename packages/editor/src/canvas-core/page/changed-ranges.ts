import type { StepMap } from 'prosemirror-transform';

/** A stretch of the old document (A) that a stretch of the new one (B) took the place of. */
export interface ReplacedRange {
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
}

/** A stretch both documents share. */
export interface KeptRange {
  fromA: number;
  fromB: number;
  size: number;
}

/** What a series of steps replaced, in document order. Everything else is the same in both documents. */
export function replacedRanges(
  maps: readonly StepMap[],
  sizeA: number,
  sizeB: number,
): ReplacedRange[] {
  const ranges: ReplacedRange[] = [];
  maps.forEach((map, i) => {
    map.forEach((oldStart, oldEnd, newStart, newEnd) => {
      let [fromA, toA, fromB, toB] = [oldStart, oldEnd, newStart, newEnd];
      for (let k = i - 1; k >= 0; k--) {
        const back = maps[k].invert();
        fromA = back.map(fromA, -1);
        toA = back.map(toA, 1);
      }
      for (let k = i + 1; k < maps.length; k++) {
        fromB = maps[k].map(fromB, -1);
        toB = maps[k].map(toB, 1);
      }
      ranges.push({ fromA, toA, fromB, toB });
    });
  });
  ranges.sort((a, b) => a.fromA - b.fromA || a.fromB - b.fromB);
  const merged: ReplacedRange[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && (range.fromA <= last.toA || range.fromB <= last.toB)) {
      last.toA = Math.max(last.toA, range.toA);
      last.fromB = Math.min(last.fromB, range.fromB);
      last.toB = Math.max(last.toB, range.toB);
    } else {
      merged.push({ ...range });
    }
  }
  return keptBetween(merged, sizeA, sizeB) === null
    ? [{ fromA: 0, toA: sizeA, fromB: 0, toB: sizeB }]
    : merged;
}

/** The stretches between `ranges`. Null when they don't line up. */
export function keptBetween(
  ranges: readonly ReplacedRange[],
  sizeA: number,
  sizeB: number,
): KeptRange[] | null {
  const kept: KeptRange[] = [];
  let [fromA, fromB] = [0, 0];
  const end = { fromA: sizeA, toA: sizeA, fromB: sizeB, toB: sizeB };
  for (const range of [...ranges, end]) {
    const size = range.fromA - fromA;
    if (size < 0 || size !== range.fromB - fromB) {
      return null;
    }
    if (size > 0) {
      kept.push({ fromA, fromB, size });
    }
    [fromA, fromB] = [range.toA, range.toB];
  }
  return kept;
}
