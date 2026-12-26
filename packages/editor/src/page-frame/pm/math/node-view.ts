import { exitCode, joinBackward } from 'prosemirror-commands';
import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import type {
  NestedEditorDirection,
  NestedEditorEscapeUnit,
} from '../nested-editor/editor';
import {
  escapeNestedEditor,
  forwardNestedContentUpdate,
  forwardNestedSelectionUpdate,
} from '../nested-editor/pm-sync';
import {
  makePreviewMouseDownHandler,
  makePreviewWheelHandler,
} from '../nested-editor/preview-events';
import { positionBlockSourcePanels } from '../nested-editor/source-panel';
import { redo, undo } from '../page-source';
import { renderKatex } from './render';
import type { MathSourceEditor, MathSourceEditorOwner } from './source-editor';

/**
 * A math block or inline formula as a KaTeX preview plus a floating raw-source editor. The math
 * preview plugin toggles `--editing` on the wrapper while the selection is inside the node; CSS
 * shows the source panel only then, and only once the shared CodeMirror editor is attached.
 *
 * That editor is one shared instance re-parented into the active node's panel, not one per node.
 * The ProseMirror document stays the source of truth: CodeMirror edits and selection moves are
 * forwarded as transactions, mirroring CodeBlockNodeView.
 */
export class MathNodeView implements NodeView {
  dom: HTMLElement;
  private preview: HTMLElement;
  private source: HTMLElement;
  private node: PMNode;
  private editor: MathSourceEditor | null = null;
  private destroyed = false;
  private updating = false;
  private initializing = false;

  private readonly owner: MathSourceEditorOwner = {
    onContentChange: () => this.forwardContentUpdate(),
    onDeleteEmptyBlock: () => this.deleteEmptyBlock(),
    onEnter: () => this.handleEnter(),
    onEscapeRequest: (unit, dir) => this.maybeEscape(unit, dir),
    onExitBlock: () => this.exitBlock(),
    onRedo: () => {
      redo(this.view.state);
    },
    onSelectAll: () => this.selectAllContent(),
    onSelectionChange: () => this.forwardSelectionUpdate(),
    onUndo: () => {
      undo(this.view.state);
    },
  };

  private readonly handleWheel: (event: WheelEvent) => void;
  private readonly handlePreviewMouseDown: (event: MouseEvent) => void;

  constructor(
    node: PMNode,
    private readonly view: EditorView,
    private readonly getPos: () => number,
    private readonly display: boolean,
  ) {
    this.node = node;
    const tag = display ? 'div' : 'span';
    const base = display ? 'pm-math-block' : 'pm-math-inline';

    this.dom = document.createElement(tag);
    this.dom.className = base;

    this.preview = document.createElement(tag);
    this.preview.className = display
      ? `${base}-preview pm-page-capped`
      : `${base}-preview`;
    this.preview.contentEditable = 'false';
    this.handleWheel = makePreviewWheelHandler(
      this.dom,
      this.preview,
      `${base}--editing`,
    );
    this.handlePreviewMouseDown = makePreviewMouseDownHandler(
      this.view,
      this.getPos,
      () => this.node,
      () => this.openEditor(),
    );
    this.preview.addEventListener('wheel', this.handleWheel);
    this.preview.addEventListener('mousedown', this.handlePreviewMouseDown);

    this.source = document.createElement(tag);
    this.source.className = `${base}-source`;

    this.dom.append(this.preview, this.source);
    this.renderPreview();
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }

    const changed = node.textContent !== this.node.textContent;
    this.node = node;
    if (changed) {
      this.renderPreview();
      if (!this.updating && this.editor?.ownedBy(this.owner)) {
        this.updating = true;
        try {
          this.editor.setValue(node.textContent);
        } finally {
          this.updating = false;
        }
      }
    }
    return true;
  }

  setSelection(anchor: number, head: number): void {
    if (this.editor) {
      this.attachAndSelect(anchor, head);
      return;
    }
    this.openEditor();
  }

  stopEvent(event: Event): boolean {
    return this.source.contains(event.target as Node);
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.destroyed = true;
    this.preview.removeEventListener('wheel', this.handleWheel);
    this.preview.removeEventListener('mousedown', this.handlePreviewMouseDown);
    this.editor?.release(this.owner);
    this.editor = null;
  }

  private openEditor(): void {
    if (this.editor) {
      this.syncSelectionFromView();
      return;
    }
    if (this.initializing) {
      return;
    }
    this.initializing = true;
    // Dynamic import keeps the CodeMirror runtime out of the main chunk; the module resolves to one
    // shared instance.
    void import('./source-editor')
      .then((module) => module.getSharedMathSourceEditor())
      .then((editor) => {
        this.initializing = false;
        if (this.destroyed) {
          return;
        }
        this.editor = editor;
        this.syncSelectionFromView();
      })
      .catch((error) => {
        // A transient chunk-load failure must not lock the block: clearing the flag lets a later click
        // retry rather than early-returning at the guard forever.
        this.initializing = false;
        console.error('Failed to load math source editor', error);
      });
  }

  // Uses the current PM selection — the request that triggered loading may be stale by the time the
  // editor module resolves.
  private syncSelectionFromView(): void {
    const start = this.getPos() + 1;
    const end = start + this.node.content.size;
    const { anchor, head, from, to } = this.view.state.selection;
    if (from < start || to > end) {
      return;
    }
    this.attachAndSelect(anchor - start, head - start);
  }

  private attachAndSelect(anchor: number, head: number): void {
    if (!this.editor) {
      return;
    }
    this.updating = true;
    try {
      this.editor.attach(this.source, this.owner, this.node.textContent);
      this.editor.setSelection(anchor, head);
    } finally {
      this.updating = false;
    }
    // The panel just became visible (or changed owner/height); the preview
    // plugin's view-update hook won't run again until the next transaction.
    positionMathSources(this.view.dom);
  }

  private forwardContentUpdate(): void {
    if (this.updating || !this.editor?.ownedBy(this.owner)) {
      return;
    }

    forwardNestedContentUpdate(
      this.view,
      this.getPos() + 1,
      this.node.textContent,
      this.editor,
    );
  }

  private forwardSelectionUpdate(): void {
    if (this.updating || !this.editor?.ownedBy(this.owner)) {
      return;
    }

    if (this.editor.getValue() !== this.node.textContent) {
      this.forwardContentUpdate();
      return;
    }

    forwardNestedSelectionUpdate(this.view, this.getPos() + 1, this.editor);
  }

  private maybeEscape(
    unit: NestedEditorEscapeUnit,
    dir: NestedEditorDirection,
  ): boolean {
    if (!this.editor?.isCursorAtBoundary(unit, dir)) {
      return false;
    }

    escapeNestedEditor(this.view, this.getPos(), this.node.nodeSize, dir);
    return true;
  }

  /** Enter at the end of the source finishes the formula; elsewhere it inserts a line break. */
  private handleEnter(): boolean {
    const selection = this.editor?.getSelection();
    if (!selection?.empty || selection.to !== this.node.textContent.length) {
      return false;
    }
    this.exitBlock();
    return true;
  }

  private exitBlock(): void {
    if (!this.display) {
      escapeNestedEditor(this.view, this.getPos(), this.node.nodeSize, 1);
      return;
    }
    if (exitCode(this.view.state, this.view.dispatch)) {
      this.view.focus();
    }
  }

  /** Backspace once the source is empty removes the formula itself. */
  private deleteEmptyBlock(): boolean {
    if (!this.display) {
      const pos = this.getPos();
      const tr = this.view.state.tr.delete(pos, pos + this.node.nodeSize);
      this.view.dispatch(
        tr.setSelection(TextSelection.create(tr.doc, pos)).scrollIntoView(),
      );
      this.view.focus();
      return true;
    }
    if (!joinBackward(this.view.state, this.view.dispatch)) {
      return false;
    }
    this.view.focus();
    return true;
  }

  private selectAllContent(): boolean {
    if (!this.editor?.ownedBy(this.owner)) {
      return false;
    }
    this.editor.setSelection(0, this.node.textContent.length);
    return true;
  }

  private renderPreview(): void {
    this.preview.replaceChildren(
      renderKatex(this.node.textContent, this.display),
    );
  }
}

/** Clamp editing math nodes' source panels (see positionBlockSourcePanels). */
export function positionMathSources(viewDom: HTMLElement): void {
  positionBlockSourcePanels(
    viewDom,
    '.pm-math-block--editing .pm-math-block-source, .pm-math-inline--editing .pm-math-inline-source',
  );
}
