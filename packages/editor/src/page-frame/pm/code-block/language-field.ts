import type { EditorView } from 'prosemirror-view';
import type { CodeLanguageOption } from './theme';

let languageOptions: CodeLanguageOption[] = [];

// Width in `ch` of the monospace label: a select otherwise sizes to its widest option.
function fitToContent(field: HTMLSelectElement): void {
  const chars = (field.selectedOptions[0]?.text.length ?? 0) + 1;
  field.style.width = `${chars}ch`;
}

/**
 * Selects the node's language. A value outside the list (an alias like `py`, or an unsupported
 * language) gets its own option so opening a document never rewrites its fence.
 */
export function setLanguageFieldValue(
  field: HTMLSelectElement,
  value: string,
): void {
  const options = [{ value: '', label: 'Plain text' }, ...languageOptions];
  if (!options.some((option) => option.value === value)) {
    options.push({ value, label: value });
  }
  // PDF export clones the DOM, which keeps the `selected` attribute but not the live selection.
  field.replaceChildren(
    ...options.map(
      (option) =>
        new Option(
          option.label,
          option.value,
          option.value === value,
          option.value === value,
        ),
    ),
  );
  fitToContent(field);
}

/** The language dropdown in a code block's corner; the empty value means plain text. */
export function createLanguageField(
  view: EditorView,
  getPos: () => number,
): HTMLSelectElement {
  const field = document.createElement('select');
  field.className = 'pm-code-block__language';
  field.contentEditable = 'false';
  field.setAttribute('aria-label', 'Language');

  field.addEventListener('change', () => {
    const node = view.state.doc.nodeAt(getPos());
    if (!node) {
      return;
    }
    if (!view.editable) {
      setLanguageFieldValue(field, node.attrs.language ?? '');
      return;
    }
    setLanguageFieldValue(field, field.value);
    view.dispatch(
      view.state.tr.setNodeMarkup(getPos(), undefined, {
        ...node.attrs,
        language: field.value || null,
      }),
    );
    view.focus();
  });

  if (languageOptions.length === 0) {
    // Dynamic import keeps CodeMirror out of the main chunk.
    void import('./theme')
      .then(({ codeLanguageOptions }) => {
        languageOptions = codeLanguageOptions;
        setLanguageFieldValue(field, field.value);
      })
      .catch((error) => {
        console.error('Failed to load code block languages', error);
      });
  }
  return field;
}
