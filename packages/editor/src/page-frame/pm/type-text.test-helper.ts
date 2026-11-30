import type { EditorState, Plugin, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

/**
 * Types `text` at the selection the way the browser would, giving `plugin`'s handleTextInput (an
 * input-rules plugin) the first chance at it. A minimal view stub: rules only read state and dispatch.
 */
export function typeText(
  state: EditorState,
  text: string,
  plugin: Plugin,
): EditorState {
  let next = state;
  const view = {
    get state() {
      return next;
    },
    composing: false,
    dispatch(tr: Transaction) {
      next = next.apply(tr);
    },
  } as unknown as EditorView;
  for (const char of text) {
    const { from, to } = next.selection;
    const handled = plugin.props.handleTextInput?.call(
      plugin,
      view,
      from,
      to,
      char,
      () => next.tr.insertText(char, from, to),
    );
    if (!handled) {
      next = next.apply(next.tr.insertText(char, from, to));
    }
  }
  return next;
}
