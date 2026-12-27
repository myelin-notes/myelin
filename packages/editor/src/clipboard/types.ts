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
  /** 1 was a Yjs document. */
  version: 2;
  sourceNoteId: VFSNodeId;
  selectionBounds: CanvasRect;
  /** Base64. */
  payload: string;
  /** Base64 by digest. */
  media?: Record<string, string>;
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
