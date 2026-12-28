import { expect, it } from 'vitest';
import type { PdfHarvestContext } from '../pdf-export/harvest';
import { testCanvas, testDocument } from '../test/canvas-document';
import type { InkElement } from './ink-element';

/** The box around what the stroke puts in the file, on a page whose corner is at (-10, -20). */
function exportedBounds(ink: InkElement): DOMRect {
  let pts: number[] = [];
  ink.drawToPdf({
    worldToPagePt: (x, y) => ({ x: x + 10, y: y + 20 }),
    push: (item) => {
      pts = item.t === 'path' ? item.pts : pts;
    },
  } as PdfHarvestContext);
  const xs = pts.filter((_, i) => i % 2 === 0);
  const ys = pts.filter((_, i) => i % 2 === 1);
  const [left, top] = [Math.min(...xs) - 10, Math.min(...ys) - 20];
  return new DOMRect(
    left,
    top,
    Math.max(...xs) - 10 - left,
    Math.max(...ys) - 20 - top,
  );
}

/** Within a unit: ink's stored bounds are a little roomier than its outline. */
function expectBox(actual: DOMRect, { x, y, width, height }: DOMRect) {
  for (const off of [
    actual.x - x,
    actual.y - y,
    actual.width - width,
    actual.height - height,
  ]) {
    expect(Math.abs(off)).toBeLessThan(1);
  }
}

it('exports ink where it is shown after it is moved, resized and turned', () => {
  const { store, document } = testCanvas();
  const pen = store.startStroke({
    color: '#ff0000',
    size: 4,
    stabilization: 0,
    pressure: false,
    dashed: false,
  });
  for (let x = 0; x <= 100; x += 10) {
    pen.add({ x, y: 50 }, 0.5, 1);
  }
  const ink = pen.finish() as InkElement;
  const reopened = () =>
    testCanvas(testDocument(document.encode())).store.elements[0] as InkElement;
  // A 100 by 4 line, with round ends.
  expectBox(exportedBounds(ink), new DOMRect(-2, 48, 104, 4));

  ink.setOffset(ink.offset.x + 200, ink.offset.y + 30);
  expectBox(exportedBounds(ink), new DOMRect(198, 78, 104, 4));
  const moved = reopened();
  expectBox(exportedBounds(moved), new DOMRect(198, 78, 104, 4));

  ink.setScale(ink.scale.x * 2, ink.scale.y * 3);
  const resized = reopened();
  expect(resized.boundingBox.width).toBeGreaterThan(200);
  expectBox(exportedBounds(resized), resized.boundingBox);

  ink.setRotation(Math.PI / 2);
  const turned = reopened();
  expect(turned.boundingBox.height).toBeGreaterThan(200);
  expectBox(exportedBounds(turned), turned.boundingBox);
});

it('shows stretched ink as it will reopen', () => {
  const { store, document } = testCanvas();
  const pen = store.startStroke({
    color: '#ff0000',
    size: 4,
    stabilization: 0,
    pressure: false,
    dashed: false,
  });
  for (let x = 0; x <= 80; x += 10) {
    pen.add({ x, y: 0 }, 0.5, 1);
  }
  for (let y = 10; y <= 60; y += 10) {
    pen.add({ x: 80, y }, 0.5, 1);
  }
  const ink = pen.finish() as InkElement;
  store.endStep();
  // Read before the gesture, as drawing it on screen does.
  exportedBounds(ink);

  ink.setScale(4, 1);
  store.endStep();
  const again = testCanvas(testDocument(document.encode())).store
    .elements[0] as InkElement;
  expectBox(exportedBounds(ink), exportedBounds(again));
  expectBox(ink.boundingBox, again.boundingBox);
});
