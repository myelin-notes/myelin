import type { Node as PMNode } from 'prosemirror-model';
import type { KeptRange } from './changed-ranges';
import type { MarkChange, Run, RunContent, RunMarks } from './page-change';
import { runsOf, wellFormed } from './schema-map';

const OBJECT = '\u0001';

/** A block's inline content by UTF-16 offset, an inline object counting as one. */
class FlatText {
  public readonly text: string;
  private readonly runs: { from: number; to: number; run: Run }[] = [];

  public constructor(
    private readonly node: PMNode,
    private readonly source: boolean,
  ) {
    if (source) {
      this.text = wellFormed(node.textContent);
      return;
    }
    let text = '';
    for (const run of runsOf(node)) {
      const from = text.length;
      text += 'text' in run ? run.text : OBJECT;
      this.runs.push({ from, to: text.length, run });
    }
    this.text = text;
  }

  /** From a position in the node's content. Inside a formula, `side` picks the end to go to. */
  public offsetOf(position: number, side: -1 | 1): number {
    if (this.source) {
      return position;
    }
    let [offset, at] = [0, 0];
    for (const child of this.node.children) {
      const length = child.isText ? child.nodeSize : 1;
      if (position < at + child.nodeSize) {
        if (child.isText) {
          return offset + position - at;
        }
        return position === at || side < 0 ? offset : offset + 1;
      }
      at += child.nodeSize;
      offset += length;
    }
    return offset;
  }

  private runAt(offset: number): Run | null {
    return (
      this.runs.find((r) => offset >= r.from && offset < r.to)?.run ?? null
    );
  }

  /** The inline object at `offset`, as a string to compare. */
  private objectAt(offset: number): string | null {
    if (this.source || this.text[offset] !== OBJECT) {
      return null;
    }
    const { marks: _, ...content } = this.runAt(offset) ?? {};
    return JSON.stringify(content);
  }

  public sameAt(offset: number, other: FlatText, at: number): boolean {
    return (
      this.text[offset] === other.text[at] &&
      this.objectAt(offset) === other.objectAt(at)
    );
  }

  public splitsPair(offset: number): boolean {
    return (
      /[\uD800-\uDBFF]/.test(this.text[offset - 1] ?? '') &&
      /[\uDC00-\uDFFF]/.test(this.text[offset] ?? '')
    );
  }

  public formulaAt(offset: number): string | null {
    const run = this.runAt(offset);
    return run && 'formula' in run ? run.formula : null;
  }

  /** Stretches of `from..to` with the same marks. */
  public *markRuns(
    from: number,
    to: number,
  ): Generator<{ from: number; to: number; marks: RunMarks }> {
    for (const { from: start, to: end, run } of this.runs) {
      const range = { from: Math.max(from, start), to: Math.min(to, end) };
      if (range.from < range.to) {
        yield { ...range, marks: run.marks ?? {} };
      }
    }
  }

  public slice(from: number, to: number): Run[] {
    if (this.source) {
      return to > from ? [{ text: this.text.slice(from, to) }] : [];
    }
    return this.runs.flatMap(({ from: start, to: end, run }): Run[] => {
      const [a, b] = [Math.max(from, start), Math.min(to, end)];
      if (a >= b) {
        return [];
      }
      return 'text' in run
        ? [{ ...run, text: run.text.slice(a - start, b - start) }]
        : [run as RunContent];
    });
  }
}

export type InlineEdit =
  | { op: 'replace'; from: number; to: number; runs: Run[] }
  | { op: 'format'; from: number; to: number; marks: MarkChange[] }
  | { op: 'formula'; from: number; latex: string };

/**
 * What turns the text of `old` into that of `next`: `removals` for before the block changes kind and
 * `rest` for after. `kept` lists what they share, by position in their content.
 */
export function inlineEdits(
  old: { node: PMNode; source: boolean },
  next: { node: PMNode; source: boolean },
  kept: readonly KeptRange[],
): { removals: InlineEdit[]; rest: InlineEdit[] } {
  const a = new FlatText(old.node, old.source);
  const b = new FlatText(next.node, next.source);
  const shared = sharedRanges(a, b, kept);

  const removals: InlineEdit[] = [];
  const rest: InlineEdit[] = [];
  let [atA, atB] = [0, 0];
  const end = { fromA: a.text.length, fromB: b.text.length, size: 0 };
  for (const range of [...shared, end]) {
    const latex = b.formulaAt(atB);
    if (
      range.fromA - atA === 1 &&
      range.fromB - atB === 1 &&
      latex !== null &&
      a.formulaAt(atA) !== null
    ) {
      rest.push({ op: 'formula', from: atB, latex });
      rest.push(...restyle(a, b, { fromA: atA, fromB: atB, size: 1 }));
    } else {
      if (range.fromA > atA) {
        removals.unshift({
          op: 'replace',
          from: atA,
          to: range.fromA,
          runs: [],
        });
      }
      if (range.fromB > atB) {
        const runs = b.slice(atB, range.fromB);
        rest.push({ op: 'replace', from: atB, to: atB, runs });
      }
    }
    if (!old.source && !next.source) {
      rest.push(...restyle(a, b, range));
    }
    [atA, atB] = [range.fromA + range.size, range.fromB + range.size];
  }
  return { removals, rest };
}

/** The stretches to leave alone: `kept`, and what is equal at the ends of each stretch in between. */
function sharedRanges(
  a: FlatText,
  b: FlatText,
  kept: readonly KeptRange[],
): KeptRange[] {
  const shared: KeptRange[] = [];
  const push = (fromA: number, fromB: number, size: number) => {
    const last = shared.at(-1);
    if (
      last &&
      last.fromA + last.size === fromA &&
      last.fromB + last.size === fromB
    ) {
      last.size += size;
    } else if (size > 0) {
      shared.push({ fromA, fromB, size });
    }
  };
  /** Pushes the part of a kept stretch that is equal, which is all of it but for changed objects. */
  const pushEqual = (fromA: number, fromB: number, size: number) => {
    let start = 0;
    for (let i = 0; i <= size; i++) {
      if (i === size || !a.sameAt(fromA + i, b, fromB + i)) {
        push(fromA + start, fromB + start, i - start);
        start = i + 1;
      }
    }
  };

  let [atA, atB] = [0, 0];
  const end = { fromA: a.text.length, fromB: b.text.length, size: 0 };
  const flat = kept.map(({ fromA, fromB, size }) => {
    const from = a.offsetOf(fromA, 1);
    return {
      fromA: from,
      fromB: b.offsetOf(fromB, 1),
      size: a.offsetOf(fromA + size, -1) - from,
    };
  });
  for (const range of [...flat.filter((r) => r.size > 0), end]) {
    const room = Math.min(range.fromA - atA, range.fromB - atB);
    let head = 0;
    while (head < room && a.sameAt(atA + head, b, atB + head)) {
      head++;
    }
    let tail = 0;
    while (
      tail < room - head &&
      a.sameAt(range.fromA - tail - 1, b, range.fromB - tail - 1)
    ) {
      tail++;
    }
    push(atA, atB, head);
    push(range.fromA - tail, range.fromB - tail, tail);
    pushEqual(range.fromA, range.fromB, range.size);
    [atA, atB] = [range.fromA + range.size, range.fromB + range.size];
  }

  // A surrogate pair is one character to core, so it is replaced whole.
  for (const range of shared) {
    if (a.splitsPair(range.fromA) || b.splitsPair(range.fromB)) {
      range.fromA++;
      range.fromB++;
      range.size--;
    }
    if (
      a.splitsPair(range.fromA + range.size) ||
      b.splitsPair(range.fromB + range.size)
    ) {
      range.size--;
    }
  }
  return shared.filter((range) => range.size > 0);
}

/** Marks that differ within a stretch both have. Offsets are in `b`. */
function restyle(a: FlatText, b: FlatText, range: KeptRange): InlineEdit[] {
  const edits: InlineEdit[] = [];
  const shift = range.fromB - range.fromA;
  for (const old of a.markRuns(range.fromA, range.fromA + range.size)) {
    for (const now of b.markRuns(old.from + shift, old.to + shift)) {
      const { from, to } = now;
      if (now.marks.link !== undefined && now.marks.title !== old.marks.title) {
        // Core sets a link's title only on new text.
        edits.push({ op: 'replace', from, to, runs: b.slice(from, to) });
        continue;
      }
      const marks = markChanges(old.marks, now.marks);
      if (marks.length > 0) {
        edits.push({ op: 'format', from, to, marks });
      }
    }
  }
  return edits;
}

function markChanges(old: RunMarks, now: RunMarks): MarkChange[] {
  const changes: MarkChange[] = [];
  // Code comes off before marks go on, and going on takes the others off by itself.
  if (Boolean(old.code) !== Boolean(now.code)) {
    changes.push({ code: Boolean(now.code) });
    if (now.code) {
      return changes;
    }
  }
  for (const key of ['bold', 'italic', 'underline', 'strike'] as const) {
    if (Boolean(old[key]) !== Boolean(now[key])) {
      changes.push({ [key]: Boolean(now[key]) } as MarkChange);
    }
  }
  for (const key of ['link', 'size', 'family', 'rgba'] as const) {
    if (old[key] !== now[key]) {
      changes.push({ [key]: now[key] ?? null } as MarkChange);
    }
  }
  return changes;
}
