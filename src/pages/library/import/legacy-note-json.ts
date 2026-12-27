import * as Y from 'yjs';
import { readCanvasStyle } from '@myelin/editor/canvas-style';
import { ElementType } from '@myelin/editor/elements/element-type';
import { Logger } from '@myelin/shared/logger';
import {
  BYTES_MARKER,
  base64DecodeBytes,
  isEncodedBytes,
  type LegacyNoteJson,
} from '@/pages/library/export/workspace-json-format';
import type { NoteIdResolver } from './note-json';

const logger = new Logger('LegacyNoteJson');

/** Convert a base64-marked binary back to bytes; otherwise recurse structurally. */
function decodeJsonValue(value: unknown): unknown {
  if (isEncodedBytes(value)) {
    return base64DecodeBytes(value[BYTES_MARKER]);
  }
  if (Array.isArray(value)) {
    return value.map(decodeJsonValue);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = decodeJsonValue(inner);
    }
    return out;
  }
  return value;
}

/**
 * Rewrite the `noteId` on every note link in a page frame's ProseMirror JSON to the id of the
 * same-named note in *this* import. Links are nodes, or marks in exports older than format 3.
 *
 * Exported ids are meaningless in the destination workspace, so baked-in ids would dangle: the
 * graph drops links whose target id is unknown, and the editor treats a set id as authoritative.
 * An unresolved link is cleared to null so live title resolution can reconnect it later; its stale
 * `pageFrameId` is dropped for the same reason.
 */
function remapNoteLinkIds(
  content: unknown,
  resolveNoteId: NoteIdResolver,
): void {
  if (Array.isArray(content)) {
    for (const child of content) {
      remapNoteLinkIds(child, resolveNoteId);
    }
    return;
  }
  if (!content || typeof content !== 'object') {
    return;
  }

  const node = content as { marks?: unknown; content?: unknown };
  for (const link of [node, ...(Array.isArray(node.marks) ? node.marks : [])]) {
    if (!link || typeof link !== 'object') {
      continue;
    }
    const { type, attrs } = link as {
      type?: unknown;
      attrs?: Record<string, unknown>;
    };
    if (type !== 'noteLink' || !attrs || typeof attrs.title !== 'string') {
      continue;
    }
    const noteId = resolveNoteId(attrs.title);
    attrs.noteId = noteId;
    if (noteId === null) {
      attrs.pageFrameId = null;
    }
  }

  remapNoteLinkIds(node.content, resolveNoteId);
}

interface JsonNode {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: JsonNode[];
  text?: string;
  content?: JsonNode[];
}

/** As y-prosemirror stored it, whatever content format the page had. */
function xmlElement(node: JsonNode): Y.XmlElement {
  const element = new Y.XmlElement(node.type);
  for (const [name, value] of Object.entries(node.attrs ?? {})) {
    if (value !== null) {
      element.setAttribute(name, value as string);
    }
  }
  const children: (Y.XmlElement | Y.XmlText)[] = [];
  let text: Y.XmlText | null = null;
  // `text.length` stays 0 until the element is in the document.
  let end = 0;
  for (const child of node.content ?? []) {
    if (typeof child.text !== 'string') {
      children.push(xmlElement(child));
      text = null;
      continue;
    }
    if (!text) {
      text = new Y.XmlText();
      end = 0;
      children.push(text);
    }
    const marks = (child.marks ?? []).map((mark) => [
      mark.type,
      mark.attrs ?? {},
    ]);
    text.insert(end, child.text, Object.fromEntries(marks));
    end += child.text.length;
  }
  element.insert(0, children);
  return element;
}

/**
 * A note from before version 1 of the canvas format, as the Yjs document it was. `resolveNoteId`
 * remaps note-link ids to the imported notes.
 */
export function legacyCanvas(
  note: LegacyNoteJson,
  resolveNoteId?: NoteIdResolver,
): Uint8Array {
  const doc = new Y.Doc();
  const elements = doc.getArray<Y.Map<unknown>>('elements');
  const style = doc.getMap('canvasStyle');
  for (const [field, value] of Object.entries(
    readCanvasStyle(note.canvasStyle),
  )) {
    style.set(field, value);
  }
  for (const element of note.elements) {
    const { type, uuid, content, ...rest } = element;
    if (typeof type !== 'number' || typeof uuid !== 'string') {
      logger.warn('Skipping element with missing type/uuid', { type, uuid });
      continue;
    }
    const props = decodeJsonValue(rest) as Record<string, unknown>;
    elements.push([new Y.Map(Object.entries({ type, uuid, ...props }))]);
    // `content` has the text of a page, which had a place of its own in the document.
    if (type === ElementType.PAGE_FRAME && content) {
      if (resolveNoteId) {
        remapNoteLinkIds(content, resolveNoteId);
      }
      const blocks = (content as JsonNode).content ?? [];
      doc.getXmlFragment(`pf-${uuid}`).push(blocks.map(xmlElement));
    }
  }
  return Y.encodeStateAsUpdate(doc);
}
