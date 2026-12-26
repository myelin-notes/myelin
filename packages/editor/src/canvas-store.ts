import type { CanvasCopy } from './canvas-core/document';
import type { Vector2 } from './drawable-canvas';
import type { ElementReorderDirection } from './element-ordering';
import type { AnchorableElement } from './elements/anchorable-element';
import type { DrawableElement } from './elements/drawable-element';

export interface PenStyle {
  /** Opaque, or with the highlighter's alpha. */
  color: string;
  /** World units. */
  size: number;
  /** 0 is raw input, 1 the smoothest. */
  stabilization: number;
  /** False gives an even width whatever the pen reports. */
  pressure: boolean;
  dashed: boolean;
}

/** A stroke being drawn. It ends with one of `finish` and `discard`. */
export interface PenStroke {
  readonly style: PenStyle;
  /** The samples so far in world units, as they came in. */
  readonly points: readonly Vector2[];
  add(point: Vector2, pressure: number, zoom: number): void;
  /** Null when nothing was drawn or it can't be stored. */
  finish(): AnchorableElement | null;
  discard(): void;
}

/** What the canvas needs from an open document. */
export interface CanvasStore {
  /** Bottom to top; a new array whenever it changes. */
  readonly elements: DrawableElement[];
  getElementByUuid(uuid: string): DrawableElement | null;
  hydrate(): void;
  destroy(): void;
  transact(edit: () => void): void;
  addElement<T extends DrawableElement>(
    factory: (uuid: string) => T,
    position?: number,
  ): T;
  startStroke(style: PenStyle): PenStroke;
  deleteElements(elements: readonly DrawableElement[]): void;
  /** Absent where the eraser tool edits the elements itself. */
  erase?(center: Vector2, radius: number, precise: boolean): void;
  /** Null when there is nothing to copy. Absent where the clipboard reads the elements itself. */
  copy?(elements: readonly DrawableElement[]): CanvasCopy | null;
  /** Returns the ids of the new elements. Throws when the copy is damaged. */
  paste?(copy: CanvasCopy, by: Vector2): string[];
  canReorder(
    uuids: Iterable<string>,
    direction: ElementReorderDirection,
  ): boolean;
  reorder(uuids: Iterable<string>, direction: ElementReorderDirection): boolean;
  undo(): void;
  redo(): void;
  /** Ends the current undo step. */
  endStep(): void;
  /** Called after every change to the document, local or not. */
  onUpdate(listener: () => void): () => void;
}
