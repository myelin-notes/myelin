import type { Node as PMNode } from 'prosemirror-model';
import { TableMap } from 'prosemirror-tables';
import { Mapping, type StepMap } from 'prosemirror-transform';
import { schema } from '../../page-frame/pm/schema';
import { type KeptRange, keptBetween, replacedRanges } from './changed-ranges';
import { inlineEdits } from './inline-edits';
import type { NodeKind, PageEdit, Place } from './page-change';
import {
  blockOf,
  hasSpacing,
  isSource,
  kindOf,
  listHeads,
  type StoreMedia,
  spacingOf,
} from './schema-map';

const { nodes } = schema;

/** Children of a node, with where that node's content starts in the document. */
interface Siblings {
  nodes: readonly PMNode[];
  start: number;
}

/**
 * The edits that turn a page from `old` into `next`, following each block, row and cell through `maps`.
 * A null `old` is a page without any nodes.
 */
export function pageEdits(
  old: PMNode | null,
  next: PMNode,
  maps: readonly StepMap[],
  store: StoreMedia,
): PageEdit[] {
  return new PageDiff(old, next, maps, store).run();
}

class PageDiff {
  private readonly edits: PageEdit[] = [];
  private readonly mapping: Mapping;
  private readonly kept: KeptRange[];

  public constructor(
    private readonly old: PMNode | null,
    private readonly next: PMNode,
    maps: readonly StepMap[],
    private readonly store: StoreMedia,
  ) {
    this.mapping = new Mapping(old ? maps : []);
    const [sizeA, sizeB] = [old?.content.size ?? 0, next.content.size];
    this.kept =
      keptBetween(
        replacedRanges(this.mapping.maps, sizeA, sizeB),
        sizeA,
        sizeB,
      ) ?? [];
  }

  public run(): PageEdit[] {
    const old = { nodes: this.old?.children ?? [], start: 0 };
    const next = { nodes: this.next.children, start: 0 };
    const pairs = this.match(old, next, false);
    this.matchMoved(old, next, pairs);
    const [oldHeads, heads] = [listHeads(old.nodes), listHeads(next.nodes)];

    const used = new Set(pairs);
    const order = old.nodes.map((_, i) => i);
    for (let i = old.nodes.length - 1; i >= 0; i--) {
      if (!used.has(i)) {
        this.edits.push({ op: 'remove', node: i });
        order.splice(i, 1);
      }
    }
    const [startsA, startsB] = [starts(old), starts(next)];
    next.nodes.forEach((node, at) => {
      const from = pairs[at];
      if (from === null) {
        const spacing = spacingOf(node);
        const kind = this.pageKind(node, heads[at]);
        const data = { ...blockOf(node, kind), spacing };
        this.edits.push({ op: 'insert', node: at, data });
        order.splice(at, 0, -1);
        return;
      }
      if (order[at] !== from) {
        const now = order.indexOf(from);
        this.edits.push({ op: 'move', node: now, to: at });
        order.splice(now, 1);
        order.splice(at, 0, from);
      }
      const was = old.nodes[from];
      if (was === node) {
        return;
      }
      const places = [
        { node: was, at: startsA[from] },
        { node, at: startsB[at] },
      ] as const;
      if (was.type === nodes.table && node.type === nodes.table) {
        this.changeTable(at, ...places);
        return;
      }
      this.changeNode(
        at,
        { ...places[0], kind: this.pageKind(was, oldHeads[from]) },
        { ...places[1], kind: this.pageKind(node, heads[at]) },
      );
    });
    return this.edits;
  }

  /** Outside of tables the node itself names a code block. */
  private pageKind(node: PMNode, head: boolean): NodeKind {
    const kind = kindOf(node, head, this.store);
    return kind.type === 'code' ? { ...kind, id: null } : kind;
  }

  private changeNode(node: number, old: Block, next: Block): void {
    const { kind } = next;
    let was = old.kind;
    if (
      kind.type === 'figure' &&
      kind.aspect !== null &&
      was.type === 'figure' &&
      was.aspect !== kind.aspect
    ) {
      this.edits.push({ op: 'aspect', node, value: kind.aspect });
      was = { ...was, aspect: kind.aspect };
    }
    this.changeBlock({ node }, { ...old, kind: was }, next);
    const spacing = spacingOf(next.node);
    if (spacing !== spacingOf(old.node)) {
      this.edits.push({ op: 'spacing', node, value: spacing });
    }
  }

  private changeBlock(place: Place, old: Block, next: Block): void {
    const text = ({ node, kind }: Block) => ({
      // A caption goes with its figure, and other kinds without text have none to compare.
      node: node.isTextblock && kind.type !== 'figure' ? node : EMPTY,
      source: isSource(kind),
    });
    const [a, b] = [text(old), text(next)];
    const { removals, rest } =
      a.node === b.node
        ? { removals: [], rest: [] }
        : inlineEdits(a, b, this.keptIn(old, next));
    this.edits.push(...removals.map((edit) => ({ ...edit, ...place })));
    if (!sameKind(old.kind, next.kind)) {
      this.edits.push({ op: 'kind', kind: next.kind, ...place });
    }
    this.edits.push(...rest.map((edit) => ({ ...edit, ...place })));
  }

  /** What two blocks share of their content, by position in it. */
  private keptIn(old: Block, next: Block): KeptRange[] {
    const [startA, startB] = [old.at + 1, next.at + 1];
    const endA = startA + old.node.content.size;
    const endB = startB + next.node.content.size;
    return this.kept.flatMap(({ fromA, fromB, size }) => {
      const shift = fromB - fromA;
      const from = Math.max(fromA, startA, startB - shift);
      const to = Math.min(fromA + size, endA, endB - shift);
      return to > from
        ? [
            {
              fromA: from - startA,
              fromB: from + shift - startB,
              size: to - from,
            },
          ]
        : [];
    });
  }

  private changeTable(node: number, old: Placed, next: Placed): void {
    const rowsA = { nodes: old.node.children, start: old.at + 1 };
    const rowsB = { nodes: next.node.children, start: next.at + 1 };
    const [mapA, mapB] = [TableMap.get(old.node), TableMap.get(next.node)];
    const rows = this.match(rowsA, rowsB, true);
    const columns = this.matchColumns(rowsA, rowsB, rows, [mapA, mapB]);
    this.changeAxis(node, 'Row', rows, mapA.height);
    this.changeAxis(node, 'Column', columns, mapA.width);
    const ratios: number[] | null = next.node.attrs.colRatios;
    if (
      ratios?.length === mapB.width &&
      ratios.join() !== old.node.attrs.colRatios?.join()
    ) {
      this.edits.push({ op: 'ratios', node, ratios });
    }

    // The cell to start from is the one stored at that row and column, whichever ProseMirror kept.
    const stored = (row: number | null, column: number | null) => {
      if (row === null || column === null) {
        return null;
      }
      const pos = mapA.map[row * mapA.width + column];
      const cell = old.node.nodeAt(pos);
      const { left, top } = cell ? mapA.findCell(pos) : { left: -1, top: -1 };
      return cell && left === column && top === row
        ? { node: cell, at: rowsA.start + pos }
        : null;
    };
    // Zero marks a cell that is missing.
    for (const pos of new Set(mapB.map.filter(Boolean))) {
      const { left, top } = mapB.findCell(pos);
      const cell = next.node.nodeAt(pos);
      const from = stored(rows[top] ?? null, columns[left]);
      if (cell && from?.node !== cell) {
        const to = { node: cell, at: rowsB.start + pos };
        this.changeCell(node, [top, left], from, to);
      }
    }
  }

  /** For each new column the old one most of its cells were in. */
  private matchColumns(
    old: Siblings,
    next: Siblings,
    rows: readonly (number | null)[],
    [mapA, mapB]: readonly [TableMap, TableMap],
  ): (number | null)[] {
    const [startsA, startsB] = [starts(old), starts(next)];
    const votes = Array.from({ length: mapB.width }, (): number[] => []);
    rows.forEach((from, r) => {
      if (from === null) {
        return;
      }
      const before = {
        nodes: old.nodes[from].children,
        start: startsA[from] + 1,
      };
      const after = { nodes: next.nodes[r].children, start: startsB[r] + 1 };
      const [cellsA, cellsB] = [starts(before), starts(after)];
      this.match(before, after, false).forEach((pair, c) => {
        const { colspan } = after.nodes[c].attrs;
        if (pair === null || before.nodes[pair].attrs.colspan !== colspan) {
          return;
        }
        const was = mapA.findCell(cellsA[pair] - old.start).left;
        const { left } = mapB.findCell(cellsB[c] - next.start);
        for (let i = 0; i < colspan; i++) {
          votes[left + i].push(was + i);
        }
      });
    });
    return ascending(votes.map(mostCommon));
  }

  private changeAxis(
    node: number,
    axis: 'Row' | 'Column',
    pairs: readonly (number | null)[],
    count: number,
  ): void {
    const change = (op: 'insert' | 'remove', at: number) =>
      this.edits.push(
        axis === 'Row'
          ? { op: `${op}Row`, node, row: at }
          : { op: `${op}Column`, node, column: at },
      );
    const used = new Set(pairs);
    // Core keeps the last one, so what replaces it goes in first.
    const first = pairs.every((pair) => pair === null) ? 1 : 0;
    for (let i = count - 1; i >= first; i--) {
      if (!used.has(i)) {
        change('remove', i);
      }
    }
    pairs.forEach((pair, at) => {
      if (pair === null) {
        change('insert', at);
      }
    });
    if (first === 1) {
      change('remove', pairs.length);
    }
  }

  private changeCell(
    node: number,
    cell: [number, number],
    old: Placed | null,
    next: Placed,
  ): void {
    const before: Siblings = old
      ? { nodes: old.node.children, start: old.at + 1 }
      : { nodes: [EMPTY], start: Number.NEGATIVE_INFINITY };
    const after = { nodes: next.node.children, start: next.at + 1 };
    const pairs = this.match(before, after, true);
    const oldHeads = listHeads(before.nodes);
    const heads = listHeads(after.nodes);
    const used = new Set(pairs);
    for (let block = before.nodes.length - 1; block >= 0; block--) {
      if (!used.has(block)) {
        this.edits.push({ op: 'removeBlock', node, cell, block });
      }
    }
    const [startsA, startsB] = [starts(before), starts(after)];
    let spacing: string | null | undefined;
    after.nodes.forEach((child, block) => {
      const from = pairs[block];
      const kind = kindOf(child, heads[block], this.store);
      const was = from === null ? EMPTY : before.nodes[from];
      if (hasSpacing(child) && spacingOf(child) !== spacingOf(was)) {
        spacing = spacingOf(child);
      }
      if (from === null) {
        const data = blockOf(child, kind);
        this.edits.push({ op: 'insertBlock', node, cell, block, data });
        return;
      }
      const oldKind = kindOf(was, oldHeads[from], this.store);
      if (was !== child || !sameKind(oldKind, kind)) {
        this.changeBlock(
          { node, cell, block },
          { node: was, at: startsA[from], kind: oldKind },
          { node: child, at: startsB[block], kind },
        );
      }
    });
    if (spacing !== undefined) {
      this.edits.push({ op: 'cellSpacing', node, cell, value: spacing });
    }
  }

  /**
   * For each of `next` the one of `old` it continues, in order, or null. With `fill`, leftovers are
   * paired up even when there are more of one than of the other.
   */
  private match(
    old: Siblings,
    next: Siblings,
    fill: boolean,
  ): (number | null)[] {
    const [a, b] = [old.nodes, next.nodes];
    const pairs = Array<number | null>(b.length).fill(null);
    let head = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) {
      pairs[head] = head;
      head++;
    }
    let tail = 0;
    while (
      tail < Math.min(a.length, b.length) - head &&
      a[a.length - tail - 1] === b[b.length - tail - 1]
    ) {
      tail++;
      pairs[b.length - tail] = a.length - tail;
    }

    const [startsA, startsB] = [starts(old), starts(next)];
    if (this.mapping.maps.length > 0 && Number.isFinite(old.start)) {
      for (let i = head; i < a.length - tail; i++) {
        // Just inside the block, so that it goes with its content when it is split at the start.
        const inside = startsA[i] + (a[i].isLeaf ? 0 : 1);
        const to = this.mapping.mapResult(inside, 1);
        if (a[i].isLeaf ? to.deletedAfter : to.deletedAcross) {
          continue;
        }
        const j = startsB.findIndex(
          (start, k) =>
            k >= head &&
            k < b.length - tail &&
            (b[k].isLeaf
              ? to.pos === start
              : to.pos > start && to.pos < start + b[k].nodeSize),
        );
        const taken = pairs[j];
        // Joined blocks go on as the first one that had anything in it.
        if (
          j >= 0 &&
          (taken === null ||
            (a[taken].content.size === 0 && a[i].content.size > 0))
        ) {
          pairs[j] = i;
        }
      }
    }
    this.pairLeftovers(a, b, pairs, fill);
    return pairs;
  }

  /** Pairs what lies between two pairs: equal nodes first, then the rest if they add up. */
  private pairLeftovers(
    a: readonly PMNode[],
    b: readonly PMNode[],
    pairs: (number | null)[],
    fill: boolean,
  ): void {
    let [fromA, fromB] = [0, 0];
    for (let end = 0; end <= b.length; end++) {
      const pair = end < b.length ? pairs[end] : a.length;
      if (pair === null) {
        continue;
      }
      let at = fromA;
      for (let j = fromB; j < end; j++) {
        const i = a.findIndex(
          (node, k) => k >= at && k < pair && node.eq(b[j]),
        );
        if (i >= 0) {
          pairs[j] = i;
          at = i + 1;
        }
      }
      let from = fromA;
      let open: number[] = [];
      for (let j = fromB; j <= end; j++) {
        const stop = j < end ? pairs[j] : pair;
        if (stop === null) {
          open.push(j);
          continue;
        }
        const free = stop - from;
        if (free === open.length || fill) {
          open.slice(0, free).forEach((next, i) => {
            if (canContinue(a[from + i], b[next])) {
              pairs[next] = from + i;
            }
          });
        }
        from = stop + 1;
        open = [];
      }
      [fromA, fromB] = [pair + 1, end + 1];
    }
  }

  /** ProseMirror moves a block by deleting it and inserting an equal one. */
  private matchMoved(
    old: Siblings,
    next: Siblings,
    pairs: (number | null)[],
  ): void {
    const free = new Set(old.nodes.keys());
    for (const pair of pairs) {
      free.delete(pair ?? -1);
    }
    next.nodes.forEach((node, j) => {
      if (pairs[j] !== null || node.content.size === 0) {
        return;
      }
      for (const i of free) {
        if (old.nodes[i].eq(node)) {
          pairs[j] = i;
          free.delete(i);
          return;
        }
      }
    });
  }
}

interface Placed {
  node: PMNode;
  /** Position of the node in its document. */
  at: number;
}

interface Block extends Placed {
  kind: NodeKind;
}

const EMPTY = nodes.paragraph.create();

function starts({ nodes, start }: Siblings): number[] {
  let at = start;
  return nodes.map((node) => {
    const from = at;
    at += node.nodeSize;
    return from;
  });
}

function canContinue(old: PMNode, next: PMNode): boolean {
  return old.type === next.type || (old.isTextblock && next.isTextblock);
}

function sameKind(a: NodeKind, b: NodeKind): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mostCommon(values: readonly number[]): number | null {
  const count = (value: number) => values.filter((v) => v === value).length;
  let best: number | null = null;
  for (const value of values) {
    if (best === null || count(value) > count(best)) {
      best = value;
    }
  }
  return best;
}

/** Leaves out pairs that would need a column to move, which no edit here does. */
function ascending(pairs: (number | null)[]): (number | null)[] {
  let last = -1;
  return pairs.map((pair) => {
    if (pair === null || pair <= last) {
      return null;
    }
    last = pair;
    return pair;
  });
}
