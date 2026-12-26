import type { Node as PMNode } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';

/** One top-level node of a page. The id is null when it isn't stored. */
export interface Shown {
  id: string | null;
  node: PMNode;
}

/** Turns the document, now made of `old`, into `next` while touching as little of it as possible. */
export function patchPage(
  tr: Transaction,
  old: readonly Shown[],
  next: readonly Shown[],
): void {
  const same = (a: Shown, b: Shown) => a.id === b.id && a.node === b.node;
  const room = Math.min(old.length, next.length);
  let head = 0;
  while (head < room && same(old[head], next[head])) {
    head++;
  }
  let tail = 0;
  while (tail < room - head && same(old.at(-tail - 1)!, next.at(-tail - 1)!)) {
    tail++;
  }
  const start = old.slice(0, head).reduce(add, 0);
  patchItems(
    tr,
    start,
    old.slice(head, old.length - tail),
    next.slice(head, next.length - tail),
  );
}

function patchItems(
  tr: Transaction,
  start: number,
  old: readonly Shown[],
  next: readonly Shown[],
): void {
  const items = [...old];
  const wanted = new Set(next.map((item) => item.id));
  let pos = start;
  next.forEach((item, i) => {
    let here = items.at(i);
    const at = items.findIndex((other, k) => k >= i && other.id === item.id);
    if (at > i) {
      // It moved here, or what stood before it is gone.
      while (items.length > i && !wanted.has(items[i].id)) {
        tr.delete(pos, pos + items[i].node.nodeSize);
        items.splice(i, 1);
      }
      const from = items.findIndex(
        (other, k) => k >= i && other.id === item.id,
      );
      if (from > i) {
        const start = items.slice(i, from).reduce(add, pos);
        const [moved] = items.splice(from, 1);
        tr.delete(start, start + moved.node.nodeSize);
        tr.insert(pos, moved.node);
        items.splice(i, 0, moved);
      }
      here = items[i];
    }
    if (here && here.id === item.id) {
      patchNode(tr, pos, here.node, item.node);
    } else if (here && !wanted.has(here.id)) {
      tr.replaceWith(pos, pos + here.node.nodeSize, item.node);
    } else {
      tr.insert(pos, item.node);
      items.splice(i, 0, item);
    }
    items[i] = item;
    pos += item.node.nodeSize;
  });
  const end = items.slice(next.length).reduce(add, pos);
  if (end > pos) {
    tr.delete(pos, end);
  }
}

function add(size: number, item: Shown): number {
  return size + item.node.nodeSize;
}

function patchNode(
  tr: Transaction,
  pos: number,
  old: PMNode,
  next: PMNode,
): void {
  if (old.eq(next)) {
    return;
  }
  if (old.isTextblock === next.isTextblock && !next.isLeaf && !old.isLeaf) {
    if (next.isTextblock) {
      patchText(tr, pos, old, next);
      return;
    }
    if (old.type === next.type && old.childCount === next.childCount) {
      if (!old.hasMarkup(next.type, next.attrs)) {
        tr.setNodeMarkup(pos, null, next.attrs);
      }
      let at = pos + 1 + old.content.size;
      for (let i = old.childCount - 1; i >= 0; i--) {
        at -= old.child(i).nodeSize;
        patchNode(tr, at, old.child(i), next.child(i));
      }
      return;
    }
  }
  tr.replaceWith(pos, pos + old.nodeSize, next);
}

function patchText(
  tr: Transaction,
  pos: number,
  old: PMNode,
  next: PMNode,
): void {
  const whole = () => tr.replaceWith(pos, pos + old.nodeSize, next);
  if (!old.hasMarkup(next.type, next.attrs)) {
    if (old.type !== next.type && !next.type.validContent(old.content)) {
      whole();
      return;
    }
    tr.setNodeMarkup(pos, next.type, next.attrs);
  }
  const start = old.content.findDiffStart(next.content);
  const end = old.content.findDiffEnd(next.content);
  if (start === null || !end) {
    return;
  }
  // Repeated text can be counted from both ends.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  const [endA, endB] = [end.a + overlap, end.b + overlap];
  const inside = pos + 1;
  tr.replace(inside + start, inside + endA, next.slice(start, endB));
  if (!tr.doc.nodeAt(pos)?.eq(next)) {
    const size = tr.doc.nodeAt(pos)?.nodeSize ?? 0;
    tr.replaceWith(pos, pos + size, next);
  }
}
