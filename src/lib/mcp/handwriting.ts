import { ElementType } from '@myelin/editor/elements/element-type';
import { StrokeElement } from '@myelin/editor/elements/stroke-element';
import { YElementRecord } from '@myelin/editor/y-element-record';
import type { YDocManager } from '@myelin/editor/ydoc-manager';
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
  ydoc: YDocManager,
): Promise<McpInkBlock[] | null> {
  const strokes: StrokeElement[] = [];
  for (let index = 0; index < ydoc.elements.length; index++) {
    const yMap = ydoc.elements.get(index);
    const uuid = yMap.get('uuid');
    if (yMap.get('type') === ElementType.STROKE && typeof uuid === 'string') {
      const stroke = new StrokeElement(uuid, [], false, {
        color: 'black',
        size: 12,
      });
      stroke.bindRecord(new YElementRecord(yMap));
      strokes.push(stroke);
    }
  }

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
