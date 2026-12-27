import type { Vector2 } from './drawable-canvas';
import type { AnchorableElement } from './elements/anchorable-element';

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
