import type { RefObject } from 'react';
import type * as Y from 'yjs';
import { Logger } from '@myelin/shared/logger';
import type { DrawableCanvas } from '../drawable-canvas';
import { ElementType, isBackgroundElement } from '../elements/element-type';
import { PageFrameElement } from '../elements/page-frame-element';
import { TextElement } from '../elements/text/element';
import type { VFSNodeId } from '../sync/types';
import { yMapOf } from '../y-element-record';
import {
  buildCanvasClipboardSnapshot,
  cloneYMap,
  copyOfSnapshot,
  copyXmlFragmentInto,
  openCanvasClipboardDocument,
  snapshotOfCopy,
} from './snapshot';
import type {
  CanvasClipboardPort,
  CanvasClipboardSnapshot,
  CanvasPasteContext,
  CanvasPastePlacement,
  CanvasPasteResult,
  CanvasPoint,
  CanvasRect,
} from './types';

const logger = new Logger('CanvasClipboard');

function rectFromDomRect(rect: DOMRect): CanvasRect {
  return {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  };
}

function unionRects(rects: CanvasRect[]): CanvasRect {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' ? value : fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

/** Nothing when the clipboard held no canvas we can read; anything can write to it. */
function pasteCopy(
  into: NonNullable<DrawableCanvas['clipboard']>,
  snapshot: CanvasClipboardSnapshot,
  by: CanvasPoint,
): string[] {
  try {
    return into.paste(copyOfSnapshot(snapshot), by);
  } catch (error) {
    logger.warn('Could not paste canvas elements', error);
    return [];
  }
}

export class DrawableCanvasClipboardAdapter implements CanvasClipboardPort {
  public constructor(
    private readonly drawableCanvasRef: RefObject<DrawableCanvas | null>,
    private readonly noteId: VFSNodeId,
  ) {}

  private get canvas(): DrawableCanvas | null {
    return this.drawableCanvasRef.current;
  }

  public isEditing(): boolean {
    return Boolean(this.canvas?.editingElement);
  }

  public copySelection(): CanvasClipboardSnapshot | null {
    const canvas = this.canvas;
    const selected = canvas?.getSelectedElements() ?? [];
    if (!canvas || selected.length === 0) {
      return null;
    }
    if (canvas.clipboard) {
      const copy = canvas.clipboard.copy(selected);
      const bounds = selected.map((e) => rectFromDomRect(e.boundingBox));
      return copy && snapshotOfCopy(copy, this.noteId, unionRects(bounds));
    }

    const items = selected.flatMap((element) => {
      const yMap = yMapOf(element.record);
      if (!yMap) {
        return [];
      }

      return [
        {
          uuid: element.uuid,
          type: element.type,
          bounds: rectFromDomRect(element.boundingBox),
          yMap,
          offset: { ...element.offset },
          scale: { ...element.scale },
          pageFrameFragment:
            element instanceof PageFrameElement ? element.yXmlFragment : null,
        },
      ];
    });

    if (items.length === 0) {
      return null;
    }

    return buildCanvasClipboardSnapshot({
      noteId: this.noteId,
      bounds: unionRects(items.map((item) => item.bounds)),
      items,
    });
  }

  public getPasteContext(): CanvasPasteContext | null {
    const canvas = this.canvas;
    if (!canvas) {
      return null;
    }

    const dpr = window.devicePixelRatio || 1;
    return {
      noteId: this.noteId,
      viewportCenter: canvas.viewport.screenToWorld({
        x: canvas.ctx.canvas.width / dpr / 2,
        y: canvas.ctx.canvas.height / dpr / 2,
      }),
    };
  }

  public deleteSelection(): void {
    this.canvas?.deleteSelected();
  }

  public pasteText(text: string): boolean {
    const canvas = this.canvas;
    const context = this.getPasteContext();
    if (!canvas || !context) {
      return false;
    }

    const element = canvas.addElement((uuid) => new TextElement(uuid, text));
    element.setOffset(
      context.viewportCenter.x - element.boxWidth / 2,
      context.viewportCenter.y - element.boxHeight / 2,
    );
    element.updateBounds();
    canvas.selectElementsByUuid([element.uuid]);
    return true;
  }

  public pasteSnapshot(
    snapshot: CanvasClipboardSnapshot,
    placement: CanvasPastePlacement,
  ): CanvasPasteResult | null {
    const canvas = this.canvas;
    if (!canvas) {
      return null;
    }

    if ((snapshot.version === 2) !== (canvas.clipboard !== null)) {
      return null;
    }
    if (canvas.clipboard) {
      const pasted = pasteCopy(canvas.clipboard, snapshot, placement.translate);
      canvas.selectElementsByUuid(pasted);
      return pasted.length > 0 ? { pastedElementUuids: pasted } : null;
    }

    const clipboardDoc = openCanvasClipboardDocument(snapshot);
    const sourceMaps: Y.Map<unknown>[] = [];
    for (let i = 0; i < clipboardDoc.elements.length; i++) {
      sourceMaps.push(clipboardDoc.elements.get(i));
    }

    if (sourceMaps.length === 0) {
      return null;
    }

    const insertedUuids: string[] = [];
    let backgroundCursor = canvas.elements.filter((element) =>
      isBackgroundElement(element.type),
    ).length;

    canvas.ydoc.transact(() => {
      for (const sourceMap of sourceMaps) {
        const originalUuid = asString(sourceMap.get('uuid'));
        const nextMap = cloneYMap(sourceMap);
        const newUuid = crypto.randomUUID();

        nextMap.set('uuid', newUuid);
        nextMap.set('pageAnchor', null);
        nextMap.set(
          'offsetX',
          asNumber(sourceMap.get('offsetX')) + placement.translate.x,
        );
        nextMap.set(
          'offsetY',
          asNumber(sourceMap.get('offsetY')) + placement.translate.y,
        );

        const typeValue = sourceMap.get('type');
        const type =
          typeof typeValue === 'number'
            ? (typeValue as ElementType)
            : ElementType.STROKE;
        if (type === ElementType.AUDIO) {
          // A paste creates a new element, so the paster owns any empty recording slot.
          nextMap.set('creatorPeerId', canvas.localPeerId);
          // The source's transcription job (if any) writes only to the
          // original element; an inherited claim would leave the copy showing
          // "transcribing" that never completes.
          nextMap.set('transcribingPeerId', '');
        }
        const background = isBackgroundElement(type);
        const element = canvas.insertElementMap(nextMap, {
          background,
          position: background ? backgroundCursor : undefined,
        });
        if (!element) {
          continue;
        }

        if (background) {
          backgroundCursor += 1;
        }

        if (type === ElementType.PAGE_FRAME && originalUuid) {
          copyXmlFragmentInto(
            canvas.ydoc.getXmlFragment(newUuid),
            clipboardDoc.getXmlFragment(originalUuid),
          );
        }

        insertedUuids.push(newUuid);
      }
    });

    if (insertedUuids.length === 0) {
      return null;
    }

    canvas.selectElementsByUuid(insertedUuids);
    return { pastedElementUuids: insertedUuids };
  }
}
