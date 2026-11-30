import type { EditorView } from 'prosemirror-view';

/**
 * The editable language label in a code block's corner. Commits on Enter or blur; an empty value
 * means plain text. Escape abandons the edit.
 */
export function createLanguageField(
  view: EditorView,
  getPos: () => number,
): HTMLInputElement {
  const field = document.createElement('input');
  field.type = 'text';
  field.className = 'pm-code-block__language';
  field.spellcheck = false;
  field.autocomplete = 'off';
  field.placeholder = 'Plain text';
  field.setAttribute('aria-label', 'Language');

  const current = () => view.state.doc.nodeAt(getPos());
  const commit = () => {
    const node = current();
    if (!node || !view.editable) {
      return;
    }
    const language = field.value.trim() || null;
    if (language !== (node.attrs.language ?? null)) {
      view.dispatch(
        view.state.tr.setNodeMarkup(getPos(), undefined, {
          ...node.attrs,
          language,
        }),
      );
    }
  };

  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
      view.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      field.value = current()?.attrs.language ?? '';
      view.focus();
    }
  });
  field.addEventListener('blur', commit);
  return field;
}
