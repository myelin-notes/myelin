import { type EditorState, Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { positionMathSources } from './node-view';

const mathPreviewKey = new PluginKey<DecorationSet>('math-preview');

const EDITING_CLASS: Record<string, string> = {
  mathBlock: 'pm-math-block--editing',
  mathInline: 'pm-math-inline--editing',
};

// Containment, not overlap: a range that runs past the formula keeps the preview, and containment
// guarantees at most one formula edits at a time — the source editor is one shared CodeMirror.
function buildEditingDecorations(state: EditorState): DecorationSet {
  const { $from, from, to } = state.selection;
  const node = $from.parent;
  const editingClass = EDITING_CLASS[node.type.name];
  if (!editingClass || $from.depth === 0) {
    return DecorationSet.empty;
  }
  const pos = $from.before();
  if (from < pos + 1 || to > pos + node.nodeSize - 1) {
    return DecorationSet.empty;
  }
  return DecorationSet.create(state.doc, [
    Decoration.node(pos, pos + node.nodeSize, { class: editingClass }),
  ]);
}

export function mathPreviewPlugin(): Plugin<DecorationSet> {
  return new Plugin({
    key: mathPreviewKey,
    view(view) {
      positionMathSources(view.dom);
      return {
        update(view) {
          positionMathSources(view.dom);
        },
      };
    },
    state: {
      init: (_, state) => buildEditingDecorations(state),
      apply(tr, prev, oldState, newState) {
        if (!tr.docChanged && oldState.selection.eq(newState.selection)) {
          return prev;
        }
        return buildEditingDecorations(newState);
      },
    },
    props: {
      decorations(state) {
        return mathPreviewKey.getState(state) ?? DecorationSet.empty;
      },
    },
  });
}
