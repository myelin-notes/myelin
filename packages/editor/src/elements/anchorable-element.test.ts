import { expect, it } from 'vitest';
import { InkElement } from './ink-element';
import { ShapeElement } from './shape-element';

it('starts unanchored, and makes space unless it is ink', () => {
  const shape = new ShapeElement('shape', 'rect', [0, 0, 30, 40], {
    color: 'black',
    size: 2,
  });
  const ink = new InkElement('ink');
  expect(shape.pageAnchor).toBeNull();
  expect(ink.pageAnchor).toBeNull();
  expect(shape.makesSpace).toBe(true);
  expect(ink.makesSpace).toBe(false);
});
