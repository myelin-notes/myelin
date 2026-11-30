import { exitCode } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import type { EnsureCodeOutputCard } from '../../../elements/code-output/bridge';
import {
  CODE_BLOCK_CLEAR_SELECTION_EVENT,
  CODE_BLOCK_EXTERNAL_SELECTION_EVENT,
} from '../../../events';
import { PM_EDITOR_CLASS } from '../constants';
import { isMermaidBlock } from '../mermaid/detect';
import {
  exitBlockDroppingBlankLines,
  shouldExitOnEnter,
} from '../nested-editor/boundary-input';
import type {
  NestedEditorDirection,
  NestedEditorEscapeUnit,
} from '../nested-editor/editor';
import {
  escapeNestedEditor,
  forwardNestedContentUpdate,
  forwardNestedSelectionUpdate,
} from '../nested-editor/pm-sync';
import { PAGE_GEOMETRY_ATTRIBUTE } from '../pagination/invalidation-controller';
import { blockRunLanguage, collectRunSource } from './concat';
import type { CodeBlockEditor, CodeBlockEditorBoundaryInput } from './editor';
import { createLanguageField, setLanguageFieldValue } from './language-field';
import { CodeBlockRunView } from './run-view';
import {
  type CodeBlockExternalSelection,
  type CodeBlockExternalSelectionDetail,
  getCodeBlockExternalSelection,
} from './selection-sync';

export class CodeBlockNodeView implements NodeView {
  public readonly dom: HTMLDivElement;

  private readonly editorEl: HTMLDivElement;
  private readonly languageField: HTMLInputElement;
  private readonly runView: CodeBlockRunView;
  private editor: CodeBlockEditor | null = null;
  private layoutObserver: MutationObserver | null = null;
  private destroyed = false;
  private selectionDragStartedOutside = false;
  private updating = false;
  private readonly handleViewMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0) {
      return;
    }

    this.selectionDragStartedOutside = !this.dom.contains(event.target as Node);
    if (this.selectionDragStartedOutside) {
      this.clearEditorSelection();
    }
  };
  private readonly handleCodeBlockMouseUp = (event: MouseEvent): void => {
    if (!this.selectionDragStartedOutside || event.button !== 0) {
      return;
    }

    this.selectionDragStartedOutside = false;
    if (!this.selectThroughMousePoint(event.clientX, event.clientY)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
  };
  private readonly handleCodeBlockMouseMove = (event: MouseEvent): void => {
    if (!this.selectionDragStartedOutside) {
      return;
    }

    if ((event.buttons & 1) === 0) {
      this.selectionDragStartedOutside = false;
      return;
    }

    if (!this.selectThroughMousePoint(event.clientX, event.clientY)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
  };
  private readonly handleExternalSelection = (event: Event): void => {
    const { detail } = event as CustomEvent<CodeBlockExternalSelectionDetail>;
    this.setExternalSelection(detail);
  };
  private readonly handleClearSelection = (): void => {
    this.clearEditorSelection();
  };

  constructor(
    private node: PMNode,
    private view: EditorView,
    private getPos: () => number,
    ensureCodeOutputCard?: EnsureCodeOutputCard,
  ) {
    this.dom = document.createElement('div');
    this.dom.className = 'pm-code-block';
    this.dom.addEventListener(
      CODE_BLOCK_EXTERNAL_SELECTION_EVENT,
      this.handleExternalSelection,
    );
    this.dom.addEventListener(
      CODE_BLOCK_CLEAR_SELECTION_EVENT,
      this.handleClearSelection,
    );
    this.dom.addEventListener('mouseup', this.handleCodeBlockMouseUp, true);
    this.dom.addEventListener('mousemove', this.handleCodeBlockMouseMove, true);
    this.view.dom.addEventListener('mousedown', this.handleViewMouseDown, true);

    this.languageField = createLanguageField(this.view, this.getPos);
    setLanguageFieldValue(this.languageField, this.node.attrs.language ?? '');
    this.dom.appendChild(this.languageField);

    this.editorEl = document.createElement('div');
    this.editorEl.className = 'pm-code-block__editor';
    this.dom.appendChild(this.editorEl);

    this.runView = new CodeBlockRunView({
      view: this.view,
      blockDom: this.dom,
      getPos: this.getPos,
      collectSource: () => collectRunSource(this.view.state.doc, this.getPos()),
      ensureCodeOutputCard,
    });
    this.dom.appendChild(this.runView.button);
    this.runView.setLanguage(blockRunLanguage(this.node));
    this.syncBlockId();

    // The .pm-page-capped max-height tracks data-page-layout and the page geometry, which the
    // frame can change after this view mounts (switching to continuous, or new page size or
    // margins) — re-measure the outer height when they do.
    const layoutHost = this.view.dom.closest(`.${PM_EDITOR_CLASS}`);
    if (layoutHost) {
      this.layoutObserver = new MutationObserver(() => this.syncHeight());
      this.layoutObserver.observe(layoutHost, {
        attributes: true,
        attributeFilter: ['data-page-layout', PAGE_GEOMETRY_ATTRIBUTE],
      });
    }

    void this.initEditor();
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    if (isMermaidBlock(node)) {
      // Language changed to mermaid — rebuild through the node-view factory
      // as a diagram (MermaidBlockNodeView).
      return false;
    }

    this.node = node;
    this.runView.setLanguage(blockRunLanguage(node));
    this.syncBlockId();
    const language = node.attrs.language ?? '';
    if (
      this.languageField.value !== language &&
      document.activeElement !== this.languageField
    ) {
      setLanguageFieldValue(this.languageField, language);
    }

    if (!this.editor) {
      return true;
    }

    this.editor.setLanguage(node.attrs.language);
    if (this.editor.getValue() !== node.textContent) {
      this.updating = true;
      this.editor.setValue(node.textContent);
      this.updating = false;
    }

    this.syncHeight();
    return true;
  }

  setSelection(anchor: number, head: number): void {
    if (!this.editor) {
      return;
    }

    this.updating = true;
    this.editor.setSelection(anchor, head);
    this.updating = false;
  }

  selectNode(): void {
    this.editor?.focus();
  }

  stopEvent(event: Event): boolean {
    return this.dom.contains(event.target as Node);
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.destroyed = true;
    this.runView.dispose();
    this.layoutObserver?.disconnect();
    this.layoutObserver = null;
    this.dom.removeEventListener(
      CODE_BLOCK_EXTERNAL_SELECTION_EVENT,
      this.handleExternalSelection,
    );
    this.dom.removeEventListener(
      CODE_BLOCK_CLEAR_SELECTION_EVENT,
      this.handleClearSelection,
    );
    this.dom.removeEventListener('mouseup', this.handleCodeBlockMouseUp, true);
    this.dom.removeEventListener(
      'mousemove',
      this.handleCodeBlockMouseMove,
      true,
    );
    this.view.dom.removeEventListener(
      'mousedown',
      this.handleViewMouseDown,
      true,
    );
    this.editor?.dispose();
    this.editor = null;
  }

  private async initEditor(): Promise<void> {
    // Dynamic import keeps the CodeMirror runtime out of the main chunk; it
    // only loads when the first code block renders.
    const { CodeBlockEditor } = await import('./editor');
    const editor = new CodeBlockEditor(this.editorEl, {
      callbacks: {
        onBoundaryInput: (event) => this.handleBoundaryKeyDown(event),
        onContentChange: () => this.forwardContentUpdate(),
        onContentSizeChange: () => this.syncHeight(),
        onEscapeRequest: (unit, dir) => this.maybeEscape(unit, dir),
        onExitBlock: () => this.exitCodeBlock(),
        onRedo: () => redo(this.view.state, this.view.dispatch),
        onSelectionChange: () => this.forwardSelectionUpdate(),
        onUndo: () => undo(this.view.state, this.view.dispatch),
      },
      initialValue: this.node.textContent,
      language: this.node.attrs.language,
    });

    if (this.destroyed) {
      editor.dispose();
      return;
    }

    this.editor = editor;
    this.editor.setLanguage(this.node.attrs.language);
    if (this.editor.getValue() !== this.node.textContent) {
      this.updating = true;
      this.editor.setValue(this.node.textContent);
      this.updating = false;
    }
    this.syncHeight();
    this.syncSelectionFromView();
    this.syncExternalSelectionFromView();
  }

  private forwardContentUpdate(): void {
    if (this.updating || !this.editor) {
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
    if (this.updating || !this.editor) {
      return;
    }

    if (this.editor.getValue() !== this.node.textContent) {
      this.forwardContentUpdate();
      return;
    }

    forwardNestedSelectionUpdate(this.view, this.getPos() + 1, this.editor);
  }

  private selectThroughMousePoint(clientX: number, clientY: number): boolean {
    const offset = this.editor?.getOffsetAtClientPoint(clientX, clientY);
    if (offset == null) {
      return false;
    }

    const endPos = this.getPos() + 1 + offset;
    const anchor = this.view.state.selection.anchor;
    this.view.dispatch(
      this.view.state.tr.setSelection(
        TextSelection.create(this.view.state.doc, anchor, endPos),
      ),
    );
    return true;
  }

  private clearEditorSelection(): void {
    this.updating = true;
    try {
      this.editor?.clearSelection();
    } finally {
      this.updating = false;
    }
  }

  private handleBoundaryKeyDown(event: CodeBlockEditorBoundaryInput): void {
    if (!this.editor) {
      return;
    }
    if (event.key === 'Backspace' && this.editor.getValue() === '') {
      event.preventDefault();
      event.stopPropagation();
      this.replaceWithParagraph();
      return;
    }
    if (!shouldExitOnEnter(this.editor, event)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    exitBlockDroppingBlankLines(this.view, this.getPos, this.node);
  }

  // Backspace in an empty block turns it back into the paragraph it was typed from.
  private replaceWithParagraph(): void {
    const pos = this.getPos();
    const tr = this.view.state.tr.replaceWith(
      pos,
      pos + this.node.nodeSize,
      this.view.state.schema.nodes.paragraph.create(),
    );
    this.view.dispatch(
      tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView(),
    );
    this.view.focus();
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

  private exitCodeBlock(): void {
    if (exitCode(this.view.state, this.view.dispatch)) {
      this.view.focus();
    }
  }

  private syncSelectionFromView(): void {
    const start = this.getPos() + 1;
    const end = start + this.node.content.size;
    const { from, to } = this.view.state.selection;
    if (from < start || to > end) {
      return;
    }
    this.setSelection(from - start, to - start);
  }

  private setExternalSelection(
    selection: CodeBlockExternalSelection | null,
  ): void {
    const visibleSelection = this.isEditorOwnedSelection(selection)
      ? null
      : selection;
    this.editor?.setExternalSelection(visibleSelection);
  }

  private isEditorOwnedSelection(
    selection: CodeBlockExternalSelection | null,
  ): boolean {
    if (!selection || !this.editor?.hasTextFocus()) {
      return false;
    }

    const editorSelection = this.editor.getSelection();
    return (
      editorSelection.from === selection.from &&
      editorSelection.to === selection.to
    );
  }

  private syncExternalSelectionFromView(): void {
    if (!this.editor) {
      return;
    }

    const start = this.getPos() + 1;
    const end = start + this.node.content.size;
    const { from, to } = this.view.state.selection;
    this.setExternalSelection(
      getCodeBlockExternalSelection(from, to, start, end),
    );
  }

  // Mirrored onto the DOM so the output card can resolve its anchor block by id.
  private syncBlockId(): void {
    const blockId = this.node.attrs.blockId;
    if (typeof blockId === 'string' && blockId.length > 0) {
      this.dom.dataset.blockId = blockId;
    } else {
      delete this.dom.dataset.blockId;
    }
  }

  private syncHeight(): void {
    if (!this.editor) {
      return;
    }

    const layout = this.editor.syncLayout();
    this.dom.style.height = `${layout.outerHeightPx}px`;
  }
}
