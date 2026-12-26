import { EditorState, Selection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { ySyncPlugin, yUndoPlugin } from 'y-prosemirror';
import * as Y from 'yjs';
import type { PageBinding } from '../../canvas-core/page/binding';
import type { EnsureCodeOutputCard } from '../../elements/code-output/bridge';
import {
  CODE_BLOCK_CLEAR_SELECTION_EVENT,
  PM_UPDATE_EVENT,
} from '../../events';
import type { ResolveMediaSrc } from './embed/renderer';
import type { ResolveNoteLink } from './markdown/note-links';
import { buildNodeViews } from './node-views';
import type { PageGeometry } from './pagination/core';
import { flushPagination } from './pagination/plugin';
import { buildPlugins } from './plugins';
import { schema } from './schema';

const CODE_BLOCK_NODE_VIEW_SELECTOR = '.pm-code-block';

/**
 * The document behind `_source` is the source of truth for content. The EditorView is created once and kept
 * alive; editing is toggled via `setEditable()` rather than creating/destroying the view.
 */
export class PageFrameEditorState {
  private _view: EditorView | null = null;
  private _editable = false;

  constructor(
    private readonly _source: Y.XmlFragment | PageBinding,
    private readonly _resolveNoteLink?: ResolveNoteLink,
    private readonly _resolveMedia?: ResolveMediaSrc,
    private readonly _ensureCodeOutputCard?: EnsureCodeOutputCard,
  ) {}

  get view(): EditorView | null {
    return this._view;
  }

  get editable(): boolean {
    return this._editable;
  }

  hasFocus(): boolean {
    const activeElement = document.activeElement;
    return (
      activeElement instanceof HTMLElement &&
      this._view?.dom.contains(activeElement) === true
    );
  }

  // Starts non-editable. `onLayout` fires whenever the pagination plugin recomputes layout: page
  // count, plus the natural content height for `continuous` layout (`null` when paginated).
  createView(
    container: HTMLElement,
    onLayout?: (pageCount: number, contentHeight: number | null) => void,
    getGeometry?: () => PageGeometry,
  ): EditorView {
    if (this._view) {
      this.destroyView();
    }

    const source = this._source;
    const state = EditorState.create({
      schema,
      doc: source instanceof Y.XmlFragment ? undefined : source.doc,
      plugins: buildPlugins(
        source instanceof Y.XmlFragment
          ? [ySyncPlugin(source), yUndoPlugin()]
          : [source.plugin()],
        onLayout,
        this._resolveNoteLink,
        getGeometry,
      ),
    });

    this._editable = false;

    // A regular function so ProseMirror binds the EditorView as `this` — ySyncPlugin dispatches a
    // transaction during the EditorView constructor, before `this._view` is assigned.
    const editable = () => this._editable;

    const mount = (dom: HTMLElement) => {
      // Without overflow-anchor support (WebKit), PM preserves ancestor scroll around every update:
      // a forced layout plus elementFromPoint probes per transaction, and the initial Y render of a
      // 40-frame note paid it 40 times. A non-null style.overflowAnchor is what PM checks to skip it.
      dom.style.overflowAnchor = 'none';
      container.appendChild(dom);
    };
    this._view = new EditorView(mount, {
      state,
      editable: (_state) => editable(),
      nodeViews: buildNodeViews(this._ensureCodeOutputCard, this._resolveMedia),
      // Page frames never scroll internally — the canvas follow-cursor pan keeps the caret on screen.
      // PM's default ancestor scroll-walk would scroll the frame's clip boxes and desync the DOM from
      // the canvas-drawn chrome. Nested CodeMirror editors manage their own caret visibility.
      handleScrollToSelection() {
        return true;
      },
      dispatchTransaction(this: EditorView, tr: Transaction) {
        // `this` is the EditorView (bound by ProseMirror via .call())
        const hadNestedFocus =
          document.activeElement instanceof HTMLElement &&
          this.dom.contains(document.activeElement);
        const inNestedEditor = (state: EditorState) =>
          state.selection.$from.parent.type === schema.nodes.codeBlock ||
          state.selection.$from.parent.type === schema.nodes.mathBlock;
        const wasInNestedEditor = inNestedEditor(this.state);
        const newState = this.state.apply(tr);
        this.updateState(newState);
        if (hadNestedFocus && wasInNestedEditor && !inNestedEditor(newState)) {
          this.focus();
        }
        this.dom.dispatchEvent(new Event(PM_UPDATE_EVENT));
      },
    });

    // ySyncPlugin may focus the view during init — blur immediately
    // since the editor starts non-editable.
    if (
      document.activeElement instanceof HTMLElement &&
      this._view.dom.contains(document.activeElement)
    ) {
      (document.activeElement as HTMLElement).blur();
    }

    return this._view;
  }

  flushLayout(): void {
    if (this._view) {
      flushPagination(this._view);
    }
  }

  setEditable(editable: boolean): void {
    this._editable = editable;
    this._view?.setProps({ editable: (_state) => this._editable });
  }

  focus(): void {
    this._view?.focus();
  }

  ensureFocused(): void {
    if (this._editable && !this.hasFocus()) {
      this.focus();
    }
  }

  blur(): void {
    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLElement &&
      this._view?.dom.contains(activeElement)
    ) {
      activeElement.blur();
    }
  }

  clearSelection(): void {
    const view = this._view;
    if (!view) {
      return;
    }

    const { state } = view;
    if (!state.selection.empty) {
      view.dispatch(
        state.tr.setSelection(
          Selection.near(state.doc.resolve(state.selection.head)),
        ),
      );
    }

    view.dom
      .querySelectorAll<HTMLElement>(CODE_BLOCK_NODE_VIEW_SELECTOR)
      .forEach((dom) => {
        dom.dispatchEvent(new CustomEvent(CODE_BLOCK_CLEAR_SELECTION_EVENT));
      });

    const nativeSelection = view.dom.ownerDocument.getSelection();
    const anchorNode = nativeSelection?.anchorNode;
    if (anchorNode && view.dom.contains(anchorNode)) {
      nativeSelection?.removeAllRanges();
    }
  }

  // Only needed when the frame is removed.
  destroyView(): void {
    if (this._view) {
      this._view.destroy();
      this._view = null;
      this._editable = false;
    }
  }
}
