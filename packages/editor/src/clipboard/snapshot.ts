import type { CanvasCopy } from '../canvas-core/document';
import type { VFSNodeId } from '../sync/types';
import type { CanvasClipboardSnapshot, CanvasRect } from './types';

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
      parsed.version !== 2 ||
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
