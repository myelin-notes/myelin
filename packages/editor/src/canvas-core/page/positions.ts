import type { Node as PMNode } from 'prosemirror-model';
import { TableMap } from 'prosemirror-tables';
import { isMermaidBlock } from '../../page-frame/pm/mermaid/detect';
import { schema } from '../../page-frame/pm/schema';
import type { Place } from './page-change';

const { nodes } = schema;

/** A place in a page's text. `node` is the number of nodes at the end of the page. */
export interface TextPlace extends Place {
  /** UTF-16 offset in the block, an inline object counting as one. Missing before a whole node. */
  at?: number;
}

/** From a position in a block's content. Inside a formula, `side` picks the end to go to. */
export function inlineOffset(
  block: PMNode,
  position: number,
  side: -1 | 1,
): number {
  let [offset, at] = [0, 0];
  for (const child of block.children) {
    if (position < at + child.nodeSize) {
      if (child.isText) {
        return offset + position - at;
      }
      return position === at || side < 0 ? offset : offset + 1;
    }
    at += child.nodeSize;
    offset += child.isText ? child.nodeSize : 1;
  }
  return offset;
}

function inlinePosition(block: PMNode, offset: number): number {
  let [left, at] = [offset, 0];
  for (const child of block.children) {
    const length = child.isText ? child.nodeSize : 1;
    if (left < length) {
      return at + left;
    }
    left -= length;
    at += child.nodeSize;
  }
  return at;
}

/** Whether a block's text is laid out as lines of the page. */
export function hasLines(block: PMNode): boolean {
  return (
    block.isTextblock &&
    block.type !== nodes.figure &&
    block.type !== nodes.mathBlock &&
    !isMermaidBlock(block)
  );
}

export function placeAt(doc: PMNode, pos: number): TextPlace {
  const $pos = doc.resolve(pos);
  const node = $pos.index(0);
  if ($pos.depth === 0) {
    return { node };
  }
  let depth = 1;
  let place: TextPlace = { node };
  if ($pos.node(1).type === nodes.table) {
    if ($pos.depth < 4) {
      return { node };
    }
    const map = TableMap.get($pos.node(1));
    const { left, top } = map.findCell($pos.before(3) - $pos.start(1));
    place = { node, cell: [top, left], block: $pos.index(3) };
    depth = 4;
  }
  const block = $pos.node(depth);
  return hasLines(block)
    ? { ...place, at: inlineOffset(block, pos - $pos.start(depth), -1) }
    : { node };
}

/** Before the node when `place` has no `at` or its text is gone; at most the end of the page. */
export function positionOf(doc: PMNode, place: TextPlace): number {
  if (place.node >= doc.childCount) {
    return doc.content.size;
  }
  const node = doc.child(place.node);
  const start = startOf(doc, place.node);
  if (place.at === undefined) {
    return start;
  }
  if (!place.cell) {
    return node.isTextblock
      ? start + 1 + inlinePosition(node, place.at)
      : start;
  }
  if (node.type !== nodes.table) {
    return start;
  }
  const [row, column] = place.cell;
  const map = TableMap.get(node);
  if (row >= map.height || column >= map.width) {
    return start;
  }
  const at = map.map[row * map.width + column];
  const cell = node.nodeAt(at);
  const index = place.block ?? 0;
  if (!cell || index >= cell.childCount) {
    return start;
  }
  const block = cell.child(index);
  const before = start + 1 + at + 1 + startOf(cell, index);
  return before + 1 + inlinePosition(block, place.at);
}

/** Position in `parent`'s content of its child `index`. */
export function startOf(parent: PMNode, index: number): number {
  let at = 0;
  for (let i = 0; i < index; i++) {
    at += parent.child(i).nodeSize;
  }
  return at;
}
