import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import type { StepMap } from 'prosemirror-transform';
import type { EditorView } from 'prosemirror-view';
import { codeRunStore } from '../../page-frame/pm/code-block/run-store';
import {
  isExternal,
  markExternal,
  type PageSource,
  pageSourceKey,
} from '../../page-frame/pm/page-source';
import { schema } from '../../page-frame/pm/schema';
import type { CanvasDocument, DocumentChange } from '../document';
import type { PageEdit } from './page-change';
import { pageEdits } from './page-edits';
import type { PageText } from './page-text';
import { patchPage, type Shown } from './patch';
import { kindOf } from './schema-map';

/** ProseMirror reads the text of a finished composition this long after the event, at most. */
export const COMPOSITION_END_MS = 50;

// Ids that have named a code block outside tables. Only a paste of one of these takes its output card
// along: a block pasted out of a table cell leaves the card behind (D107).
const pageCodeIds = new Set<string>();

/** Keeps the editor of a page and its text in the document the same. Edits are stored as they are made. */
export class PageBinding {
  private readonly text: PageText;
  private view: EditorView | null = null;
  /** The editor's document when it was last the same as what is stored, and its nodes' ids. */
  private base: PMNode;
  private ids: readonly string[];
  private writing = false;
  private releaseRemote: (() => void) | null = null;

  public constructor(
    private readonly document: CanvasDocument,
    private readonly page: string,
  ) {
    this.text = document.page(page);
    this.base = this.text.doc;
    this.ids = this.text.ids;
    this.notePageCode();
  }

  /** What to start the editor with. */
  public get doc(): PMNode {
    return this.base;
  }

  public plugin(): Plugin<PageSource> {
    return new Plugin<PageSource>({
      key: pageSourceKey,
      state: {
        init: () => ({
          maps: [],
          edits: 0,
          undo: () => this.document.undo(),
          redo: () => this.document.undo(true),
        }),
        apply: (tr, value, old) =>
          tr.docChanged
            ? {
                ...value,
                maps: this.mapsAfter(tr, value.maps, old.doc),
                edits: value.edits + (isExternal(tr) ? 0 : 1),
              }
            : value,
      },
      props: {
        handleDOMEvents: {
          compositionstart: () => {
            this.releaseRemote ??= this.document.holdRemote();
          },
          compositionend: () => {
            setTimeout(() => this.composed(), COMPOSITION_END_MS);
          },
        },
      },
      view: (view) => {
        this.view = view;
        const stop = this.document.onChange((change) => this.pull(change));
        return {
          update: ({ state }) => {
            if (state.doc !== this.base) {
              const maps = pageSourceKey.getState(state)?.maps ?? [];
              this.push(state.doc, maps);
            }
          },
          destroy: () => {
            stop();
            this.view = null;
            this.composed();
          },
        };
      },
    });
  }

  private mapsAfter(
    tr: Transaction,
    maps: readonly StepMap[],
    old: PMNode,
  ): readonly StepMap[] {
    if (tr.doc === this.base) {
      return [];
    }
    return old === this.base ? tr.mapping.maps : [...maps, ...tr.mapping.maps];
  }

  private composed(): void {
    if (this.view?.composing) {
      setTimeout(() => this.composed(), COMPOSITION_END_MS);
      return;
    }
    this.releaseRemote?.();
    this.releaseRemote = null;
    this.show('local');
  }

  /** Stores a new text for the page, without an editor. `maps` lead from `doc` to `next`. */
  public write(next: PMNode, maps: readonly StepMap[]): void {
    this.push(next, maps);
  }

  /** Stores what was edited here. */
  private push(now: PMNode, maps: readonly StepMap[]): void {
    this.writing = true;
    try {
      const store = (url: string) => this.document.storeDataUrl(url);
      const old = this.text.ids.length > 0 ? this.base : null;
      if (old || !now.eq(this.base)) {
        if (this.edit(pageEdits(old, now, maps, store))) {
          this.relinkOutputs(now);
          this.edit(this.corrections(now));
        }
      }
    } finally {
      this.writing = false;
    }
    this.base = now;
    this.ids = this.text.ids.length === now.childCount ? this.text.ids : [];
    this.notePageCode();
    // Changing text under an input method would end its composition.
    if (!this.view?.composing) {
      this.show('local');
    }
  }

  private notePageCode(): void {
    for (const id of this.text.ids) {
      if (this.text.stored(id).kind.type === 'code') {
        pageCodeIds.add(id);
      }
    }
  }

  /** Takes output cards along to where pasted code blocks landed. */
  private relinkOutputs(now: PMNode): void {
    const { ids, nodes } = this.text;
    if (ids.length !== now.childCount) {
      return;
    }
    const relink = (from: string, to: string) => {
      if (
        this.document.edit((core) => core.relinkOutput(from, this.page, to))
      ) {
        codeRunStore.copy(from, to);
      }
    };
    nodes.forEach((stored, i) => {
      if (stored.type === schema.nodes.codeBlock) {
        const { blockId } = now.child(i).attrs;
        if (blockId !== ids[i] && pageCodeIds.has(blockId)) {
          relink(blockId, ids[i]);
        }
      } else if (stored.type === schema.nodes.table) {
        stored.descendants(({ type, attrs }) => {
          // From here on it is a cell's id.
          if (
            type === schema.nodes.codeBlock &&
            pageCodeIds.delete(attrs.blockId)
          ) {
            relink(attrs.blockId, attrs.blockId);
          }
        });
      }
    });
  }

  /** False when the document refused one, as it does on a locked page. */
  private edit(edits: PageEdit[]): boolean {
    return (
      edits.length === 0 ||
      this.document.edit((core) =>
        core.editPage(this.page, JSON.stringify(edits)),
      )
    );
  }

  /** What the edits alone don't settle: where a list starts counting, and merged table cells. */
  private corrections(now: PMNode): PageEdit[] {
    const { ids, nodes } = this.text;
    if (ids.length !== now.childCount) {
      return [];
    }
    return ids.flatMap((id, node): PageEdit[] => {
      const child = now.child(node);
      const { kind } = this.text.stored(id);
      if (
        kind.type === 'ordered' &&
        this.text.startsList(id) &&
        child.attrs.order !== kind.start
      ) {
        const start: number = child.attrs.order;
        return [{ op: 'kind', node, kind: { ...kind, start } }];
      }
      if (kind.type === 'table' && grid(child) !== grid(nodes[node])) {
        const table = kindOf(child, true, (url) => url);
        return table.type === 'table'
          ? [{ op: 'pasteCells', node, table }]
          : [];
      }
      return [];
    });
  }

  private pull(change: DocumentChange): void {
    if (change.pages && !this.writing) {
      this.show(change.origin);
      this.notePageCode();
    }
  }

  /** Brings the editor in line with the document. */
  private show(origin: DocumentChange['origin']): void {
    const { view, text } = this;
    if (!view) {
      return;
    }
    const { tr } = view.state;
    const was = this.base.children.map(
      (node, i): Shown => ({ id: this.ids[i] ?? null, node }),
    );
    const nodes = text.ids.length > 0 ? text.nodes : text.doc.children;
    patchPage(
      tr,
      was,
      nodes.map((node, i) => ({ id: text.ids[i] ?? null, node })),
    );
    this.base = tr.doc;
    this.ids = text.ids;
    this.ids.forEach((id, i) => {
      text.adopt(id, tr.doc.child(i));
    });
    if (!tr.docChanged) {
      return;
    }
    if (origin === 'history' && view.hasFocus()) {
      let end = 0;
      tr.mapping.maps.at(-1)?.forEach((_oldStart, _oldEnd, _start, to) => {
        end = to;
      });
      tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1));
    }
    view.dispatch(markExternal(tr));
  }
}

/** The cells of a table without what they hold. */
function grid(table: PMNode): string {
  return JSON.stringify(
    table.children.map((row) =>
      row.children.map((cell) => [cell.type.name, cell.attrs]),
    ),
  );
}
