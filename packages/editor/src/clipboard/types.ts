import type * as Y from 'yjs';
import type { ElementType } from '../elements/element-type';
import type { VFSNodeId } from '../sync/types';

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasClipboardSnapshot {
  /** The version of the canvas in `payload`: 1 is a Yjs document, 2 a version 1 canvas. */
  version: 1 | 2;
  sourceNoteId: VFSNodeId;
  selectionBounds: CanvasRect;
  /** Base64. */
  payload: string;
  /** Version 2 only: base64 by digest. */
  media?: Record<string, string>;
}

export interface CanvasClipboardSelectionItem {
  uuid: string;
  type: ElementType;
  bounds: CanvasRect;
  yMap: Y.Map<unknown>;
  offset?: CanvasPoint;
  scale?: CanvasPoint;
  pageFrameFragment?: Y.XmlFragment | null;
}

export interface CanvasClipboardSelection {
  noteId: VFSNodeId;
  bounds: CanvasRect;
  items: CanvasClipboardSelectionItem[];
}

export interface CanvasPasteContext {
  noteId: VFSNodeId;
  viewportCenter: CanvasPoint;
}

export interface CanvasPastePlacement {
  translate: CanvasPoint;
  pasteCount: number;
}

export interface CanvasPasteResult {
  pastedElementUuids: string[];
}

export interface CanvasClipboardPort {
  isEditing(): boolean;
  copySelection(): CanvasClipboardSnapshot | null;
  getPasteContext(): CanvasPasteContext | null;
  deleteSelection(): void;
  pasteText(text: string): boolean;
  pasteSnapshot(
    snapshot: CanvasClipboardSnapshot,
    placement: CanvasPastePlacement,
  ): CanvasPasteResult | null;
}
