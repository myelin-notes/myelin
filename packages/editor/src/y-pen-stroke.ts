import type { PenStroke, PenStyle } from './canvas-store';
import type { DrawableElement } from './elements/drawable-element';
import { StrokeElement } from './elements/stroke-element';
import type { Vector2 } from './geometry';

export function startYStroke(
  canvas: {
    addElement<T extends DrawableElement>(factory: (uuid: string) => T): T;
    removeElement(element: DrawableElement): void;
  },
  style: PenStyle,
): PenStroke {
  const element = canvas.addElement(
    (uuid) =>
      new StrokeElement(uuid, [], false, {
        color: style.color,
        size: style.size,
        stabilization: style.stabilization,
        simulatePressure: style.pressure ? undefined : false,
        ...(style.dashed && { dashed: true }),
      }),
  );
  const points: Vector2[] = [];
  return {
    style,
    points,
    add: (point, pressure) => {
      points.push(point);
      element.addPoint(point.x, point.y, style.pressure ? pressure : undefined);
    },
    finish: () => {
      element.updateBounds();
      element.commit();
      return element;
    },
    discard: () => canvas.removeElement(element),
  };
}
