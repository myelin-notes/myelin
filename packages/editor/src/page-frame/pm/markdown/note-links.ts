import { InputRule, inputRules } from 'prosemirror-inputrules';
import type { Node as PMNode, Schema } from 'prosemirror-model';
import { EditorState, Plugin, type Transaction } from 'prosemirror-state';
import { NOTE_LINK_OPEN_REQUEST_EVENT } from '../../../events';
import {
  escapeNoteLinkSegment,
  joinNoteLinkTitle,
  splitNoteLinkTargetFrame,
} from '../../../note/link-syntax';
import type { VFSNodeId } from '../../../sync/types';
import { UserPrefs } from '../../../user-prefs';
import { PM_ADD_TO_HISTORY } from '../constants';
import {
  buildResolvedTitleLookup,
  createTitleResolverView,
  type NoteLinkRef,
  type ResolveNoteLink,
} from './note-id-resolver';

export type { NoteLinkRef, ResolveNoteLink };

interface NoteLinkTarget {
  pos: number;
  node: PMNode;
  title: string;
  noteId: VFSNodeId | null;
  pageFrameId: string | null;
}

export interface RenameNoteLinkReferencesResult {
  doc: PMNode;
  count: number;
}

export const NOTE_LINK_SELECTOR = '[data-note-link-title]';

export interface NoteLinkOpenRequestDetail {
  title: string;
  noteId: VFSNodeId | null;
  pageFrameId: string | null;
}

type NoteLinkElementLike = {
  closest(selector: string): NoteLinkElementLike | null;
  getAttribute(name: string): string | null;
};

function hasClosest(value: unknown): value is NoteLinkElementLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'closest' in value &&
    typeof (value as { closest?: unknown }).closest === 'function' &&
    'getAttribute' in value &&
    typeof (value as { getAttribute?: unknown }).getAttribute === 'function'
  );
}

function findNoteLinkElement(
  target: EventTarget | null,
): NoteLinkElementLike | null {
  if (hasClosest(target)) {
    return target.closest(NOTE_LINK_SELECTOR);
  }

  const parentElement =
    typeof target === 'object' && target !== null && 'parentElement' in target
      ? (target as { parentElement?: unknown }).parentElement
      : null;
  if (hasClosest(parentElement)) {
    return parentElement.closest(NOTE_LINK_SELECTOR);
  }

  return null;
}

function collectDocumentNoteLinks(
  doc: PMNode,
  schema: Schema,
): NoteLinkTarget[] {
  const targets: NoteLinkTarget[] = [];
  doc.descendants((node, pos) => {
    if (node.type !== schema.nodes.noteLink) {
      return true;
    }
    targets.push({
      pos,
      node,
      title: node.attrs.title as string,
      noteId: (node.attrs.noteId as VFSNodeId | null) ?? null,
      pageFrameId: (node.attrs.pageFrameId as string | null) ?? null,
    });
    return false;
  });
  return targets;
}

function collectNoteLinkTitles(doc: PMNode, schema: Schema): string[] {
  return collectDocumentNoteLinks(doc, schema).map((target) => target.title);
}

/** Fills in the ids of note links that don't have them yet; stored ids are never overwritten. */
export async function resolveNoteLinksInDoc(
  doc: PMNode,
  schema: Schema,
  resolveNoteLink?: ResolveNoteLink,
): Promise<PMNode> {
  if (!resolveNoteLink) {
    return doc;
  }
  const state = EditorState.create({ schema, doc });
  const refsByTitle = await buildResolvedTitleLookup(
    doc,
    schema,
    collectNoteLinkTitles,
    resolveNoteLink,
  );
  const tr = buildResolvedNoteLinkTransaction(state, schema, refsByTitle);
  return tr ? state.apply(tr).doc : doc;
}

export function buildResolvedNoteLinkTransaction(
  state: EditorState,
  schema: Schema,
  refsByTitle: ReadonlyMap<string, NoteLinkRef>,
) {
  const tr = state.tr;
  for (const target of collectDocumentNoteLinks(state.doc, schema)) {
    const ref = refsByTitle.get(target.title);
    if (!ref) {
      continue;
    }

    // Stored uuids are treated as stable: once a pageFrameId is set on a link it is never
    // overwritten from a fresh resolution. A delete+recreate of the target frame leaves a dead uuid
    // here, but canvas/index.tsx falls back to focusPageFrameByName.
    const noteId = target.noteId ?? ref.noteId;
    const pageFrameId = target.pageFrameId ?? ref.pageFrameId;
    if (noteId === target.noteId && pageFrameId === target.pageFrameId) {
      continue;
    }
    tr.setNodeMarkup(target.pos, undefined, {
      ...target.node.attrs,
      noteId,
      pageFrameId,
    });
  }

  if (!tr.docChanged) {
    return null;
  }

  tr.setMeta(PM_ADD_TO_HISTORY, false);
  return tr;
}

export function renameNoteLinkReferenceTitle(
  title: string,
  newName: string,
): string {
  const { noteTarget, frame } = splitNoteLinkTargetFrame(title);
  const pathSegments = noteTarget.split('/');
  pathSegments[pathSegments.length - 1] = escapeNoteLinkSegment(newName);
  return joinNoteLinkTitle(pathSegments.join('/'), frame);
}

export function renamePageFrameLinkReferenceTitle(
  title: string,
  newName: string,
): string {
  const { noteTarget, frame } = splitNoteLinkTargetFrame(title);
  if (frame === null) {
    return title;
  }
  return joinNoteLinkTitle(noteTarget, escapeNoteLinkSegment(newName));
}

export interface RenamePageFrameLinkTransactionResult {
  tr: Transaction;
  count: number;
}

/**
 * Shared core for note-link rename rewriters. The caller's `rewriteTitle` returns the new title, or
 * `null` to leave the link alone; same-title returns are filtered out so callers needn't compare.
 */
function buildNoteLinkRewriteTransaction(
  state: EditorState,
  schema: Schema,
  rewriteTitle: (target: NoteLinkTarget) => string | null,
): { tr: Transaction; count: number } | null {
  const tr = state.tr;
  let count = 0;
  for (const target of collectDocumentNoteLinks(state.doc, schema)) {
    const title = rewriteTitle(target);
    if (title === null || title === target.title) {
      continue;
    }
    tr.setNodeMarkup(target.pos, undefined, { ...target.node.attrs, title });
    count++;
  }
  return count > 0 ? { tr, count } : null;
}

export function buildRenamePageFrameLinkReferencesTransaction(
  state: EditorState,
  schema: Schema,
  pageFrameId: string,
  newName: string,
): RenamePageFrameLinkTransactionResult | null {
  const result = buildNoteLinkRewriteTransaction(state, schema, (target) =>
    target.pageFrameId === pageFrameId
      ? renamePageFrameLinkReferenceTitle(target.title, newName)
      : null,
  );
  if (!result) {
    return null;
  }
  // The frame rename itself is a Y.Map mutation (syncToYMap), not PM history, so undo would revert
  // the link title while the frame stays renamed. Same fix as buildResolvedNoteLinkTransaction.
  result.tr.setMeta(PM_ADD_TO_HISTORY, false);
  return result;
}

export function renamePageFrameLinkReferencesDoc(
  doc: PMNode,
  schema: Schema,
  pageFrameId: string,
  newName: string,
): RenameNoteLinkReferencesResult {
  const state = EditorState.create({ schema, doc });
  const result = buildRenamePageFrameLinkReferencesTransaction(
    state,
    schema,
    pageFrameId,
    newName,
  );
  if (!result) {
    return { doc, count: 0 };
  }
  return { doc: state.apply(result.tr).doc, count: result.count };
}

export function renameNoteLinkReferencesDoc(
  doc: PMNode,
  schema: Schema,
  noteId: VFSNodeId,
  newName: string,
): RenameNoteLinkReferencesResult {
  const state = EditorState.create({ schema, doc });
  const result = buildNoteLinkRewriteTransaction(state, schema, (target) =>
    target.noteId === noteId
      ? renameNoteLinkReferenceTitle(target.title, newName)
      : null,
  );
  if (!result) {
    return { doc, count: 0 };
  }
  return { doc: state.apply(result.tr).doc, count: result.count };
}

// `[[` can't be escaped and `]]` always closes, so the target is everything between them.
const NOTE_LINK_INPUT_RE = /\[\[((?:[^\n[\]]|\[(?!\[)|\](?!\]))+)\]\]$/;

/** Typing the closing `]]` of `[[Note Title]]` turns it into a note link. */
export function noteLinkInputRules(schema: Schema): Plugin {
  return inputRules({
    rules: [
      new InputRule(NOTE_LINK_INPUT_RE, (state, match, start, end) => {
        const $start = state.doc.resolve(start);
        if (
          $start.parent.type.spec.code ||
          schema.marks.code.isInSet(state.storedMarks ?? $start.marks()) ||
          match[1].trim().length === 0
        ) {
          return null;
        }
        return state.tr.replaceWith(
          start,
          end,
          schema.nodes.noteLink.create({ title: match[1] }),
        );
      }),
    ],
  });
}

export function noteLinkPlugin(
  schema: Schema,
  resolveNoteLink?: ResolveNoteLink,
): Plugin {
  return new Plugin({
    props: {
      handleClick(view, _pos, event) {
        if (
          UserPrefs.get('linkRequireModifier') &&
          !event.metaKey &&
          !event.ctrlKey
        ) {
          return false;
        }

        const noteLinkElement = findNoteLinkElement(event.target);
        if (!noteLinkElement) {
          return false;
        }

        const title = noteLinkElement.getAttribute('data-note-link-title');
        if (title === null) {
          return false;
        }

        event.preventDefault();
        view.dom.dispatchEvent(
          new CustomEvent<NoteLinkOpenRequestDetail>(
            NOTE_LINK_OPEN_REQUEST_EVENT,
            {
              bubbles: true,
              detail: {
                title,
                noteId: noteLinkElement.getAttribute('data-note-id') || null,
                pageFrameId:
                  noteLinkElement.getAttribute('data-page-frame-id') || null,
              },
            },
          ),
        );
        return true;
      },
    },
    view(view) {
      return createTitleResolverView(view, {
        schema,
        collectTitles: collectNoteLinkTitles,
        buildResolveTransaction: buildResolvedNoteLinkTransaction,
        resolveNoteLink,
      });
    },
  });
}
