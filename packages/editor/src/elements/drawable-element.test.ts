import { describe, expect, it } from 'vitest';
import { reopened, testStore } from '../test/canvas-document';
import { HANDLE_TOUCH_HIT_RADIUS } from './drawable-element';
import { ShapeElement } from './shape-element';
import type { StrokeStyle } from './stroke-style';

const STYLE: StrokeStyle = { color: '#191c1e', size: 8 };

const box = (x: number, y: number, w: number, h: number) =>
  new ShapeElement(crypto.randomUUID(), 'rect', [x, y, w, h], STYLE);

it('stores the lock, and follows it when it is undone', () => {
  const { document, store } = testStore();
  const shape = store.addElement(
    (uuid) => new ShapeElement(uuid, 'rect', [0, 0, 10, 10], STYLE),
  );
  store.endStep();

  shape.setLocked(true);
  expect(reopened(document)[0].locked).toBe(true);

  store.undo();
  expect(shape.locked).toBe(false);
});

describe('hitHandle', () => {
  it('reaches a handle a fingertip away only when touch is requested', () => {
    const shape = box(0, 0, 100, 80);
    const handle = shape.getHandles()[0];
    // 15px out at zoom 1: past the mouse radius, inside the touch one, and far
    // from any neighbouring handle (the box is ~100x80).
    const point = { x: handle.position.x + 15, y: handle.position.y };

    expect(shape.hitHandle(point, 1)).toBeNull();
    expect(shape.hitHandle(point, 1, true)?.position).toEqual(handle.position);
  });

  it('picks the nearest handle when a small element makes several ambiguous', () => {
    const shape = box(0, 0, 8, 8);
    const handles = shape.getHandles();
    // Bottom-right corner: last in the handle order, so first-match-wins would
    // answer with one of the edge handles the radius also covers.
    const corner = handles.reduce((a, b) =>
      b.position.x + b.position.y > a.position.x + a.position.y ? b : a,
    );
    const inRange = handles.filter(
      (h) =>
        Math.hypot(
          h.position.x - corner.position.x,
          h.position.y - corner.position.y,
        ) <= HANDLE_TOUCH_HIT_RADIUS,
    );

    expect(inRange.length).toBeGreaterThan(1);
    expect(shape.hitHandle(corner.position, 1, true)?.position).toEqual(
      corner.position,
    );
  });
});

// The renderer draws only the elements this reports as visible, so anything it answers `false` for
// is invisible that frame no matter what it would paint.
describe('intersectsWorldRect', () => {
  const VIEW = new DOMRect(0, 0, 100, 100);

  const shapeAt = (x: number, y: number) => box(x, y, 8, 4);

  it('keeps an element inside the view', () => {
    expect(shapeAt(40, 40).intersectsWorldRect(VIEW, 0)).toBe(true);
  });

  it('keeps one that only overlaps an edge', () => {
    expect(shapeAt(-4, 50).intersectsWorldRect(VIEW, 0)).toBe(true);
  });

  it('drops one well outside on either axis', () => {
    expect(shapeAt(500, 50).intersectsWorldRect(VIEW, 0)).toBe(false);
    expect(shapeAt(50, -500).intersectsWorldRect(VIEW, 0)).toBe(false);
  });

  it('keeps one just outside when a margin is allowed for', () => {
    const shape = shapeAt(140, 50);
    expect(shape.intersectsWorldRect(VIEW, 0)).toBe(false);
    expect(shape.intersectsWorldRect(VIEW, 128)).toBe(true);
  });

  it('follows the element offset rather than its local geometry', () => {
    // Local coordinates put this one in view; the offset is what actually
    // decides where it lands, and a test that ignored it would cull visible ink.
    const shape = shapeAt(10, 10);
    shape.setOffset(1000, 1000);
    expect(shape.intersectsWorldRect(VIEW, 0)).toBe(false);

    shape.setOffset(0, 0);
    expect(shape.intersectsWorldRect(VIEW, 0)).toBe(true);
  });
});

it('reuses unchanged world bounds and refreshes them for transforms', () => {
  const shape = box(10, 20, 90, 180);
  const original = shape.boundingBox;
  expect(shape.boundingBox).toBe(original);
  shape.offset.x += 30;
  expect(shape.boundingBox.x).toBe(original.x + 30);
  shape.scale.x = -2;
  const local = shape.localBoundingBox;
  expect(shape.boundingBox.x).toBe(local.right * -2 + 30);
  expect(shape.boundingBox.width).toBe(local.width * 2);
});
