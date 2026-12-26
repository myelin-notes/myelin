import {
  type Command,
  type EditorState,
  PluginKey,
  type Transaction,
} from 'prosemirror-state';
import type { StepMap } from 'prosemirror-transform';
import { redo as yRedo, ySyncPluginKey, undo as yUndo } from 'y-prosemirror';

/** The document a page editor shows and writes to. */
export interface PageSource {
  undo(): void;
  redo(): void;
  /** The steps since the editor and the document were last the same. */
  maps: readonly StepMap[];
  /** How many changes this editor made itself. */
  edits: number;
}

export const pageSourceKey = new PluginKey<PageSource>('page-source');

const EXTERNAL = 'external';

/** Marks a transaction that brings the editor in line with its document. */
export function markExternal(tr: Transaction): Transaction {
  return tr.setMeta(pageSourceKey, EXTERNAL).setMeta('addToHistory', false);
}

/** Whether a transaction shows a change made elsewhere, or undo, instead of an edit in this editor. */
export function isExternal(tr: Transaction): boolean {
  return (
    tr.getMeta(pageSourceKey) === EXTERNAL ||
    tr.getMeta(ySyncPluginKey)?.isChangeOrigin === true
  );
}

function step(redo: boolean): Command {
  return (state: EditorState) => {
    const source = pageSourceKey.getState(state);
    if (source) {
      source[redo ? 'redo' : 'undo']();
      return true;
    }
    return redo ? yRedo(state) : yUndo(state);
  };
}

export const undo = step(false);
export const redo = step(true);
