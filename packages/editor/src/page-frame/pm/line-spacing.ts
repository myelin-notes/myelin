import type {
  Attrs,
  NodeType,
  Node as ProseMirrorNode,
} from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { type LineSpacing, normalizeLineSpacing } from '../line-spacing';

// Code and math blocks keep their own fixed line heights, so their specs omit the attr.
function supportsLineSpacing(type: NodeType): boolean {
  return type.spec.attrs?.lineSpacing !== undefined;
}

/** `attrs` plus `from`'s spacing override, for commands that turn a block into `type`. */
export function withLineSpacing(
  from: ProseMirrorNode,
  type: NodeType,
  attrs?: Attrs | null,
): Attrs | null {
  const spacing = from.attrs.lineSpacing as LineSpacing | null | undefined;
  if (!spacing || !supportsLineSpacing(type)) {
    return attrs ?? null;
  }
  return { ...attrs, lineSpacing: spacing };
}

function selectedSpacingBlocks(
  state: EditorState,
): { node: ProseMirrorNode; pos: number }[] {
  const blocks: { node: ProseMirrorNode; pos: number }[] = [];
  // A CellSelection holds one range per cell.
  for (const { $from, $to } of state.selection.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isTextblock) {
        return true;
      }
      if (supportsLineSpacing(node.type)) {
        blocks.push({ node, pos });
      }
      return false;
    });
  }
  return blocks;
}

/** The spacing every selected block renders at; `null` when they differ or none take spacing. */
export function selectionLineSpacing(
  state: EditorState,
  documentDefault: LineSpacing,
): LineSpacing | null {
  let shared: LineSpacing | null = null;
  for (const { node } of selectedSpacingBlocks(state)) {
    const spacing =
      normalizeLineSpacing(node.attrs.lineSpacing) ?? documentDefault;
    if (shared !== null && shared !== spacing) {
      return null;
    }
    shared = spacing;
  }
  return shared;
}

/**
 * Picking the document default clears the override rather than pinning it, so those blocks follow
 * later changes to the default.
 */
export function setSelectionLineSpacing(
  state: EditorState,
  spacing: LineSpacing,
  documentDefault: LineSpacing,
): Transaction {
  const value = spacing === documentDefault ? null : spacing;
  const tr = state.tr;
  for (const { node, pos } of selectedSpacingBlocks(state)) {
    if (node.attrs.lineSpacing !== value) {
      tr.setNodeAttribute(pos, 'lineSpacing', value);
    }
  }
  return tr;
}
