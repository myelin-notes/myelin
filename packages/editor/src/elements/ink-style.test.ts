import { describe, expect, it } from 'vitest';
import type { PenStyle } from '../canvas-store';
import { testStore } from '../test/canvas-document';
import type { InkElement } from './ink-element';
import { applyInkStyle, readInkStyle } from './ink-style';
import { ShapeElement } from './shape-element';

const INK = '#191c1e';

function addStroke(
  { store }: ReturnType<typeof testStore>,
  style: Partial<PenStyle> = {},
): InkElement {
  const pen = store.startStroke({
    color: INK,
    size: 8,
    stabilization: 0,
    pressure: false,
    dashed: false,
    ...style,
  });
  for (const x of [0, 100, 200]) {
    pen.add({ x, y: 0 }, 0.5, 1);
  }
  return pen.finish() as InkElement;
}

const addLine = ({ store }: ReturnType<typeof testStore>) =>
  store.addElement(
    (uuid) =>
      new ShapeElement(uuid, 'line', [0, 0, 200, 0], { color: INK, size: 8 }),
  );

describe('ink style', () => {
  it.each([
    { name: 'stroke', add: addStroke },
    { name: 'shape', add: addLine },
  ])('regrows a restyled $name, and undoes it', ({ add }) => {
    const canvas = testStore();
    const element = add(canvas);
    const height = element.localBoundingBox.height;
    canvas.store.endStep();

    applyInkStyle([element], { color: '#ef4444', thickness: 24 });
    expect(element.localBoundingBox.height).toBeGreaterThan(height * 2);

    canvas.store.undo();
    expect(element.strokeStyle).toMatchObject({ color: INK, size: 8 });
    expect(element.localBoundingBox.height).toBe(height);
  });

  it('reads a mix of highlighter and pen as pen', () => {
    const canvas = testStore();
    const highlight = addStroke(canvas, { color: 'rgba(250,204,21,0.3)' });
    const pen = addStroke(canvas);

    expect(readInkStyle([highlight])?.highlighter).toBe(true);
    expect(readInkStyle([highlight, pen])?.highlighter).toBe(false);
  });

  it('leaves locked ink alone', () => {
    const locked = addStroke(testStore());
    locked.setLocked(true);

    expect(readInkStyle([locked])).toBeNull();
    applyInkStyle([locked], { color: '#ef4444', thickness: 24 });
    expect(locked.strokeStyle).toMatchObject({ color: INK, size: 8 });
  });
});
