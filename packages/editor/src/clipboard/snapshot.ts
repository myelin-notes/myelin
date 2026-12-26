import * as Y from 'yjs';
import type { CanvasCopy } from '../canvas-core/document';
import type { VFSNodeId } from '../sync/types';
import { YDocManager } from '../ydoc-manager';
import type {
  CanvasClipboardSelection,
  CanvasClipboardSnapshot,
  CanvasRect,
} from './types';

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

type XmlNode = Y.XmlElement | Y.XmlText;

function cloneXmlText(source: Y.XmlText): Y.XmlText {
  const target = new Y.XmlText();
  (
    target as unknown as {
      applyDelta(delta: Array<unknown>): void;
    }
  ).applyDelta(source.toDelta());
  return target;
}

function cloneXmlElement(source: Y.XmlElement): Y.XmlElement {
  const target = new Y.XmlElement(source.nodeName);
  for (const [key, value] of Object.entries(source.getAttributes())) {
    if (value !== undefined) {
      target.setAttribute(key, value);
    }
  }

  const children = (source.toArray() as XmlNode[]).map(cloneXmlNode);
  if (children.length > 0) {
    target.insert(0, children);
  }
  return target;
}

function cloneXmlNode(node: XmlNode): XmlNode {
  return node instanceof Y.XmlText ? cloneXmlText(node) : cloneXmlElement(node);
}

export function copyXmlFragmentInto(
  target: Y.XmlFragment,
  source: Y.XmlFragment,
): void {
  const children = (source.toArray() as XmlNode[]).map(cloneXmlNode);
  if (children.length > 0) {
    target.insert(0, children);
  }
}

function cloneYArray(source: Y.Array<unknown>): Y.Array<unknown> {
  const target = new Y.Array<unknown>();
  const values = source.toArray().map(cloneYValue);
  if (values.length > 0) {
    target.push(values);
  }
  return target;
}

export function cloneYMap(source: Y.Map<unknown>): Y.Map<unknown> {
  const target = new Y.Map<unknown>();
  for (const [key, value] of source.entries()) {
    target.set(key, cloneYValue(value));
  }
  return target;
}

function cloneYValue(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  if (value instanceof ArrayBuffer) {
    return value.slice(0);
  }
  if (value instanceof Y.Map) {
    return cloneYMap(value);
  }
  if (value instanceof Y.Array) {
    return cloneYArray(value);
  }
  if (value instanceof Y.XmlText) {
    return cloneXmlText(value);
  }
  if (value instanceof Y.XmlElement) {
    return cloneXmlElement(value);
  }
  if (value instanceof Y.XmlFragment) {
    const target = new Y.XmlFragment();
    copyXmlFragmentInto(target, value);
    return target;
  }
  if (value !== null && typeof value === 'object') {
    return structuredClone(value);
  }
  return value;
}

export function buildCanvasClipboardSnapshot(
  selection: CanvasClipboardSelection,
): CanvasClipboardSnapshot {
  const clipboardDoc = new YDocManager();

  clipboardDoc.transact(() => {
    for (const item of selection.items) {
      const map = cloneYMap(item.yMap);
      if (item.offset) {
        map.set('offsetX', item.offset.x);
        map.set('offsetY', item.offset.y);
      }
      if (item.scale) {
        map.set('scaleX', item.scale.x);
        map.set('scaleY', item.scale.y);
      }
      clipboardDoc.elements.push([map]);
      if (item.pageFrameFragment) {
        copyXmlFragmentInto(
          clipboardDoc.getXmlFragment(item.uuid),
          item.pageFrameFragment,
        );
      }
    }
  });

  return {
    version: 1,
    sourceNoteId: selection.noteId,
    selectionBounds: selection.bounds,
    payload: bytesToBase64(clipboardDoc.encodeState()),
  };
}

export function snapshotOfCopy(
  { canvas, media }: CanvasCopy,
  sourceNoteId: VFSNodeId,
  selectionBounds: CanvasRect,
): CanvasClipboardSnapshot {
  const files = [...media].map(([digest, bytes]) => [
    digest,
    bytesToBase64(bytes),
  ]);
  return {
    version: 2,
    sourceNoteId,
    selectionBounds,
    payload: bytesToBase64(canvas),
    media: Object.fromEntries(files),
  };
}

export function copyOfSnapshot(snapshot: CanvasClipboardSnapshot): CanvasCopy {
  const files = Object.entries(snapshot.media ?? {});
  return {
    canvas: base64ToBytes(snapshot.payload),
    media: new Map(
      files.map(([digest, data]) => [digest, base64ToBytes(data)]),
    ),
  };
}

export function serializeCanvasClipboardSnapshot(
  snapshot: CanvasClipboardSnapshot,
): string {
  return JSON.stringify(snapshot);
}

export function parseCanvasClipboardSnapshot(
  value: string,
): CanvasClipboardSnapshot | null {
  try {
    const parsed = JSON.parse(value) as Partial<CanvasClipboardSnapshot>;
    if (
      (parsed.version !== 1 && parsed.version !== 2) ||
      typeof parsed.sourceNoteId !== 'string' ||
      typeof parsed.payload !== 'string' ||
      !parsed.selectionBounds ||
      typeof parsed.selectionBounds.x !== 'number' ||
      typeof parsed.selectionBounds.y !== 'number' ||
      typeof parsed.selectionBounds.width !== 'number' ||
      typeof parsed.selectionBounds.height !== 'number'
    ) {
      return null;
    }

    return {
      version: parsed.version,
      sourceNoteId: parsed.sourceNoteId,
      selectionBounds: parsed.selectionBounds,
      payload: parsed.payload,
      media: parsed.media,
    };
  } catch {
    return null;
  }
}

export function openCanvasClipboardDocument(
  snapshot: CanvasClipboardSnapshot,
): YDocManager {
  return YDocManager.fromUpdate(base64ToBytes(snapshot.payload));
}
