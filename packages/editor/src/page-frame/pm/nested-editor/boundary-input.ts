import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { NestedEditorSelection } from './editor';

interface BoundaryEditor {
  getSelection: () => NestedEditorSelection;
  getValue: () => string;
}

interface BoundaryInputEvent {
  altKey: boolean;
  ctrlKey: boolean;
  isComposing: boolean;
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
}

const TRAILING_BLANK_LINES = '\n\n';

/**
 * True for a plain Enter with the caret at the end of the source, after two blank lines: the third
 * Enter in a row leaves the block, as in most rich-text editors.
 */
export function shouldExitOnEnter(
  editor: BoundaryEditor,
  event: BoundaryInputEvent,
): boolean {
  if (
    event.key !== 'Enter' ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  ) {
    return false;
  }
  const selection = editor.getSelection();
  const value = editor.getValue();
  return (
    selection.empty &&
    selection.to === value.length &&
    value.endsWith(TRAILING_BLANK_LINES)
  );
}

// Drops the blank lines that triggered the exit, then moves the caret into the following paragraph,
// creating one when the block is last.
export function exitBlockDroppingBlankLines(
  view: EditorView,
  getPos: () => number,
  node: PMNode,
): void {
  const blockEnd = getPos() + node.nodeSize - 1;
  let tr = view.state.tr.delete(
    blockEnd - TRAILING_BLANK_LINES.length,
    blockEnd,
  );
  const insertPos = tr.mapping.map(getPos() + node.nodeSize);
  const paragraphType = view.state.schema.nodes.paragraph;
  if (tr.doc.resolve(insertPos).nodeAfter?.type !== paragraphType) {
    tr = tr.insert(insertPos, paragraphType.create());
  }
  tr = tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
  view.dispatch(tr.scrollIntoView());
  view.focus();
}
