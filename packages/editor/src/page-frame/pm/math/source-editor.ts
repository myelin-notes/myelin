import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { type Diagnostic, linter } from '@codemirror/lint';
import { type Extension, Prec } from '@codemirror/state';
import { EditorView, type KeyBinding, keymap } from '@codemirror/view';
import { codeBlockHighlightStyle } from '../code-block/theme';
import {
  NestedEditor,
  type NestedEditorKeyCallbacks,
  nestedEditorKeyBindings,
} from '../nested-editor/editor';
import { mathParseError } from './render';

/**
 * The object's identity doubles as the ownership token for attach/release, so each node view must
 * keep one stable instance.
 */
export interface MathSourceEditorOwner extends NestedEditorKeyCallbacks {
  onContentChange: () => void;
  onDeleteEmptyBlock: () => boolean;
  onEnter: () => boolean;
  onSelectAll: () => boolean;
  onSelectionChange: () => void;
}

interface MathSourceEditorOwnerRef {
  current: MathSourceEditorOwner | null;
}

// Popup chrome (border, shadow, background) lives on .pm-math-block-source; the editor stays
// transparent and owns the monospace font, wrapping and the height cap.
const mathSourceEditorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--text-primary)',
    maxHeight: '300px',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.5',
    overflow: 'auto',
  },
  '.cm-content': {
    padding: '2px 4px',
    caretColor: 'var(--text-primary)',
  },
  '::selection': {
    backgroundColor: 'var(--editor-selection)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  // Restyled from CodeMirror's defaults to match components/ui/tooltip.tsx. The lint ul nests
  // inside the generic .cm-tooltip wrapper, and lint hovers are the only tooltips here, so style
  // the wrapper directly.
  '.cm-tooltip': {
    border: 'none',
    borderRadius: 'var(--radius-md)',
    backgroundColor: 'var(--foreground)',
    maxWidth: '320px',
    overflow: 'hidden',
  },
  '.cm-diagnostic': {
    padding: '6px 12px',
    fontFamily: 'var(--font-sans)',
    fontSize: '12px',
    lineHeight: '1.4',
    color: 'var(--background)',
  },
  // Severity already lives in the squiggle; CodeMirror's default 5px #d11
  // side stripe is exactly the accent-bar pattern the app avoids.
  '.cm-diagnostic-error': {
    borderLeft: 'none',
  },
});

function mathDiagnostics(view: EditorView): Diagnostic[] {
  const text = view.state.doc.toString();
  const error = mathParseError(text);
  if (!error) {
    return [];
  }
  // katex's types declare position/length as required, but ParseError leaves them undefined when
  // thrown without a token/lexer. Underline the whole source rather than emit a NaN range.
  if (error.position === undefined) {
    return [
      {
        from: 0,
        to: text.length,
        severity: 'error',
        message: error.rawMessage,
      },
    ];
  }
  const from = Math.min(error.position, text.length);
  const to = Math.min(from + Math.max(error.length ?? 1, 1), text.length);
  return [{ from, to, severity: 'error', message: error.rawMessage }];
}

/**
 * The floating LaTeX source editor for math nodes. One instance is shared by all of them and
 * re-parented into the active node's panel; `owner` is the node view borrowing it. Keys and
 * update events dispatch to the owner, which forwards into ProseMirror — the PM document stays
 * the source of truth, like CodeBlockEditor.
 */
export class MathSourceEditor extends NestedEditor {
  private readonly ownerRef: MathSourceEditorOwnerRef;

  constructor(language: Extension) {
    // The owner is swappable, but extensions are fixed at construction —
    // route them through a ref (built before super, so no `this` access).
    const ownerRef: MathSourceEditorOwnerRef = { current: null };
    const mathBindings: KeyBinding[] = [
      // Enter at the end of the source finishes the formula (owner decides); anywhere else falls
      // through to the default newline.
      { key: 'Enter', run: () => ownerRef.current?.onEnter() ?? false },
      // Falls through to the default whole-document selectAll when the owner declines.
      { key: 'Mod-a', run: () => ownerRef.current?.onSelectAll() ?? false },
      // Backspace once the source is empty removes the formula itself.
      {
        key: 'Backspace',
        run: (view) =>
          view.state.doc.length === 0
            ? (ownerRef.current?.onDeleteEmptyBlock() ?? false)
            : false,
      },
    ];

    super({
      extensions: [
        EditorView.lineWrapping,
        language,
        syntaxHighlighting(codeBlockHighlightStyle),
        mathSourceEditorTheme,
        linter(mathDiagnostics, { delay: 250 }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            ownerRef.current?.onContentChange();
          }
          if (update.selectionSet) {
            ownerRef.current?.onSelectionChange();
          }
        }),
        Prec.highest(
          keymap.of([
            ...mathBindings,
            ...nestedEditorKeyBindings(() => ownerRef.current),
          ]),
        ),
        keymap.of([...defaultKeymap, indentWithTab]),
      ],
    });

    this.ownerRef = ownerRef;
    this.view.dom.addEventListener('wheel', this.handleWheel);
  }

  // Steals the editor from any previous owner. The caller must suppress the resulting
  // change/selection events (its `updating` guard).
  attach(host: HTMLElement, owner: MathSourceEditorOwner, value: string): void {
    this.ownerRef.current = owner;
    if (this.view.dom.parentElement !== host) {
      host.appendChild(this.view.dom);
    }
    this.setValue(value);
  }

  /** Detach, but only if `owner` still holds the editor. */
  release(owner: MathSourceEditorOwner): void {
    if (this.ownerRef.current !== owner) {
      return;
    }
    this.ownerRef.current = null;
    this.view.dom.remove();
  }

  ownedBy(owner: MathSourceEditorOwner): boolean {
    return this.ownerRef.current === owner;
  }
}

let sharedEditor: Promise<MathSourceEditor> | null = null;

// At most one math node is editing at a time — the preview plugin only marks one editing while the
// selection is inside it — so they all share one CodeMirror instance.
export function getSharedMathSourceEditor(): Promise<MathSourceEditor> {
  // Don't cache a rejection: clear the slot so the next caller retries instead of re-awaiting the
  // same failed promise for the lifetime of the app.
  sharedEditor ??= createSharedMathSourceEditor().catch((error) => {
    sharedEditor = null;
    throw error;
  });
  return sharedEditor;
}

async function createSharedMathSourceEditor(): Promise<MathSourceEditor> {
  // language-data lazily resolves LaTeX to the legacy stex stream mode —
  // the same registry code blocks use for fence info strings.
  const latex = await LanguageDescription.matchLanguageName(
    languages,
    'latex',
  )?.load();
  return new MathSourceEditor(latex ?? []);
}
