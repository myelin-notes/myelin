import type { RefObject } from 'react';
import { Logger } from '@myelin/shared/logger';
import type { DrawableCanvas } from '../drawable-canvas';
import { TextElement } from '../elements/text/element';
import type { VFSNodeId } from '../sync/types';
import { copyOfSnapshot, snapshotOfCopy } from './snapshot';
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

/** Nothing when the clipboard held no canvas we can read; anything can write to it. */
function pasteCopy(
  into: DrawableCanvas,
  snapshot: CanvasClipboardSnapshot,
  by: CanvasPoint,
): string[] {
  try {
    return into.pasteElements(copyOfSnapshot(snapshot), by);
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
    const copy = canvas.copyElements(selected);
    const bounds = selected.map((e) => rectFromDomRect(e.boundingBox));
    return copy && snapshotOfCopy(copy, this.noteId, unionRects(bounds));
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

    const pasted = pasteCopy(canvas, snapshot, placement.translate);
    canvas.selectElementsByUuid(pasted);
    return pasted.length > 0 ? { pastedElementUuids: pasted } : null;
  }
}
