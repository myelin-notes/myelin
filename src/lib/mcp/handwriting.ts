import { type CanvasDocument, InkRecord } from '@myelin/editor/canvas-core';
import { InkElement } from '@myelin/editor/elements/ink-element';
import type { NativeRepository, VFSNodeId } from '@/lib/sync';
import { HandwritingIndex } from '@/pages/canvas/search/handwriting';
import { roundBounds } from './bounds';
import type { McpInkBlock } from './types';

/**
 * Recognizes a stored note's ink through the same per-device cache as canvas search, so a note
 * already indexed costs no recognition. `null` when this device has no recognizer.
 */
export async function readMcpInk(
  repository: NativeRepository,
  noteId: VFSNodeId,
  document: CanvasDocument,
): Promise<McpInkBlock[] | null> {
  const strokes = document.elements
    .filter((record) => record instanceof InkRecord)
    .map((record) => {
      const stroke = new InkElement(record.id);
      stroke.bindRecord(record);
      return stroke;
    });

  try {
    const blocks = await new HandwritingIndex(repository, noteId).read(strokes);
    return blocks.map(({ rect, text }) => ({
      bounds: roundBounds(rect),
      text,
    }));
  } catch {
    return null;
  }
}
