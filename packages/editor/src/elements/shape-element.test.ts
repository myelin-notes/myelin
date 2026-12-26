import { describe, expect, it, vi } from 'vitest';
import type { DrawableCanvas } from '../drawable-canvas';
import type { PageItem } from '../pdf-export/contract';
import type { PdfHarvestContext } from '../pdf-export/harvest';
import { YElementRecord } from '../y-element-record';
import { YDocManager } from '../ydoc-manager';
import { ElementType } from './element-type';
import { ShapeElement } from './shape-element';
import type { StrokeStyle } from './stroke-element';

const STYLE: StrokeStyle = { color: '#191c1e', size: 8 };

// Simulates the canvas addElement → bind path: write initialFields (with the points Y.Array) into a
// real Y.Map, then bind a fresh element to it.
function persistAndReload(source: ShapeElement): ShapeElement {
  const ydoc = new YDocManager();
  const props = {
    offsetX: source.offset.x,
    offsetY: source.offset.y,
    scaleX: source.scale.x,
    scaleY: source.scale.y,
    ...source.initialFields(),
  };
  const yMap = ydoc.createElementMap(ElementType.SHAPE, source.uuid, props);
  // First bind the source (seeds the empty points Y.Array from initialGeom).
  source.bindRecord(new YElementRecord(yMap));
  // Reload: a brand-new placeholder element binds to the same Y.Map.
  const reloaded = new ShapeElement(source.uuid, 'rect', [0, 0, 0, 0], {
    color: 'x',
    size: 1,
  });
  reloaded.bindRecord(new YElementRecord(yMap));
  return reloaded;
}

describe('ShapeElement persistence', () => {
  it('round-trips a rect through Yjs', () => {
    const src = new ShapeElement('s1', 'rect', [0, 0, 200, 100], STYLE);
    src.setOffset(10, 20);
    const reloaded = persistAndReload(src);

    expect(reloaded.shapeType).toBe('rect');
    expect(reloaded.localBoundingBox.width).toBe(200);
    expect(reloaded.localBoundingBox.height).toBe(100);
    expect(reloaded.boundingBox.x).toBe(10);
    expect(reloaded.boundingBox.y).toBe(20);
  });

  it('round-trips an ellipse', () => {
    const src = new ShapeElement('s2', 'ellipse', [0, 0, 80, 60], STYLE);
    const reloaded = persistAndReload(src);
    expect(reloaded.shapeType).toBe('ellipse');
    expect(reloaded.localBoundingBox.width).toBe(80);
  });

  it('round-trips a line', () => {
    const src = new ShapeElement('s3', 'line', [0, 0, 100, 40], STYLE);
    const reloaded = persistAndReload(src);
    expect(reloaded.shapeType).toBe('line');
    expect(reloaded.localBoundingBox.width).toBe(100);
    expect(reloaded.localBoundingBox.height).toBe(40);
  });

  it('round-trips a triangle', () => {
    const src = new ShapeElement(
      's4',
      'triangle',
      [50, 0, 100, 80, 0, 80],
      STYLE,
    );
    const reloaded = persistAndReload(src);
    expect(reloaded.shapeType).toBe('triangle');
    expect(reloaded.localBoundingBox.width).toBe(100);
    expect(reloaded.localBoundingBox.height).toBe(80);
  });

  it('stores geometry directly as a flat value and survives a re-bind (reload)', () => {
    const ydoc = new YDocManager();
    const src = new ShapeElement('s5', 'rect', [0, 0, 120, 90], STYLE);
    const yMap = ydoc.createElementMap(ElementType.SHAPE, 's5', {
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
      ...src.initialFields(),
    });
    // Geometry is a single flat array value, written at creation (no seeding).
    expect(yMap.get('geom')).toEqual([0, 0, 120, 0, 120, 90, 0, 90]);

    src.bindRecord(new YElementRecord(yMap));

    const reloaded = new ShapeElement('s5', 'rect', [0, 0, 0, 0], STYLE);
    reloaded.bindRecord(new YElementRecord(yMap));
    expect(reloaded.localBoundingBox.width).toBe(120);
    expect(reloaded.localBoundingBox.height).toBe(90);
  });
});

describe('ShapeElement resize', () => {
  /** Bind a shape to a real Y.Map (seeds the points Y.Array) and return the map. */
  function bind(shape: ShapeElement) {
    const ydoc = new YDocManager();
    const yMap = ydoc.createElementMap(ElementType.SHAPE, shape.uuid, {
      offsetX: shape.offset.x,
      offsetY: shape.offset.y,
      scaleX: shape.scale.x,
      scaleY: shape.scale.y,
      ...shape.initialFields(),
    });
    shape.bindRecord(new YElementRecord(yMap));
    return yMap;
  }

  /** The corner handle whose anchor is the top-left (drag grows right/down). */
  function bottomRightHandle(shape: ShapeElement) {
    const handle = shape
      .getHandles()
      .find(
        (h) => h.scaleX && h.scaleY && h.anchorFx === 0 && h.anchorFy === 0,
      );
    if (!handle) {
      throw new Error('no bottom-right handle');
    }
    return handle;
  }

  it('uses bounding-box handles until point editing begins', () => {
    const shape = new ShapeElement('mode', 'rect', [0, 0, 100, 60], STYLE);

    expect(shape.hasControlPoints).toBe(false);
    expect(shape.getHandles()).toHaveLength(8);
    expect(shape.getHandles().every((handle) => !handle.control)).toBe(true);

    shape.enterEditMode({} as DrawableCanvas);

    expect(shape.hasControlPoints).toBe(true);
    expect(shape.getHandles()).toHaveLength(4);
    expect(shape.getHandles().every((handle) => handle.control)).toBe(true);

    shape.exitEditMode();
    expect(shape.hasControlPoints).toBe(false);
  });

  it('bakes a rect resize into geometry and leaves scale at 1', () => {
    const shape = new ShapeElement('rs', 'rect', [0, 0, 100, 60], {
      color: '#000',
      size: 8,
    });
    const yMap = bind(shape);
    const h = bottomRightHandle(shape);

    shape.beginResize();
    shape.applyResize({
      handle: h,
      originalScale: { x: 1, y: 1 },
      originalOffset: { x: 0, y: 0 },
      ratioX: 2,
      ratioY: 2,
      anchorWorld: h.anchor,
    });
    shape.endResize();

    // Scale is untouched — the points moved instead, so stroke width is constant.
    expect(shape.scale).toEqual({ x: 1, y: 1 });
    expect(shape.localBoundingBox.width).toBeCloseTo(200);
    expect(shape.localBoundingBox.height).toBeCloseTo(120);
    // Top-left anchor stays pinned.
    expect(shape.boundingBox.x).toBeCloseTo(0);
    expect(shape.boundingBox.y).toBeCloseTo(0);

    // The new geometry is persisted to the Y.Array and survives a reload.
    const reloaded = new ShapeElement('rs', 'rect', [0, 0, 0, 0], {
      color: 'x',
      size: 1,
    });
    reloaded.bindRecord(new YElementRecord(yMap));
    expect(reloaded.scale).toEqual({ x: 1, y: 1 });
    expect(reloaded.localBoundingBox.width).toBeCloseTo(200);
    expect(reloaded.localBoundingBox.height).toBeCloseTo(120);
  });

  it('moves line endpoints on resize (no render scale)', () => {
    const shape = new ShapeElement('ls', 'line', [0, 0, 100, 40], {
      color: '#000',
      size: 8,
    });
    bind(shape);
    const h = bottomRightHandle(shape);

    shape.beginResize();
    shape.applyResize({
      handle: h,
      originalScale: { x: 1, y: 1 },
      originalOffset: { x: 0, y: 0 },
      ratioX: 2,
      ratioY: 2,
      anchorWorld: h.anchor,
    });
    shape.endResize();

    expect(shape.scale).toEqual({ x: 1, y: 1 });
    expect(shape.localBoundingBox.width).toBeCloseTo(200);
    expect(shape.localBoundingBox.height).toBeCloseTo(80);
  });

  it('moves one rectangle vertex without moving the others', () => {
    const shape = new ShapeElement('rv', 'rect', [0, 0, 100, 60], STYLE);
    const yMap = bind(shape);
    shape.enterEditMode({} as DrawableCanvas);
    const handle = shape
      .getHandles()
      .find(
        (candidate) =>
          candidate.position.x === 100 && candidate.position.y === 0,
      );
    if (!handle) {
      throw new Error('no top-right vertex');
    }

    shape.beginResize();
    shape.applyResize({
      handle,
      originalScale: { x: 1, y: 1 },
      originalOffset: { x: 0, y: 0 },
      ratioX: 1,
      ratioY: 1,
      anchorWorld: handle.anchor,
      pointerWorld: { x: 130, y: 20 },
    });
    shape.endResize();

    expect(yMap.get('geom')).toEqual([0, 0, 130, 20, 100, 60, 0, 60]);
    expect(shape.getHandles().map((candidate) => candidate.position)).toEqual([
      { x: 0, y: 0 },
      { x: 130, y: 20 },
      { x: 100, y: 60 },
      { x: 0, y: 60 },
    ]);
  });

  it('uses one circle handle to change the radius around a fixed center', () => {
    const shape = new ShapeElement('cr', 'ellipse', [10, 20, 80, 80], STYLE);
    const yMap = bind(shape);
    shape.enterEditMode({} as DrawableCanvas);
    const handles = shape.getHandles();

    expect(handles).toHaveLength(1);
    expect(handles[0].position).toEqual({ x: 90, y: 60 });

    shape.beginResize();
    shape.applyResize({
      handle: handles[0],
      originalScale: { x: 1, y: 1 },
      originalOffset: { x: 0, y: 0 },
      ratioX: 1,
      ratioY: 1,
      anchorWorld: handles[0].anchor,
      pointerWorld: { x: 110, y: 60 },
    });
    shape.endResize();

    expect(yMap.get('geom')).toEqual([-10, 0, 120, 120]);
    expect(shape.getHandles()[0].position).toEqual({ x: 110, y: 60 });
  });
});

describe('ShapeElement fill', () => {
  it('persists, survives undo of the first fill, and hits the interior only when filled', () => {
    const ydoc = new YDocManager();
    const shape = new ShapeElement('f', 'rect', [0, 0, 100, 60], STYLE);
    const yMap = ydoc.createElementMap(ElementType.SHAPE, shape.uuid, {
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
      ...shape.initialFields(),
    });
    shape.bindRecord(new YElementRecord(yMap));
    yMap.observe((event) => shape.syncFromRecord(event.keysChanged));
    const ctx = {} as CanvasRenderingContext2D;

    expect(shape.isOver(50, 30, 1, ctx)).toBe(false);
    ydoc.undoManager.stopCapturing();
    shape.setFilled(true);
    expect(shape.isOver(50, 30, 1, ctx)).toBe(true);

    const reloaded = new ShapeElement('f', 'rect', [0, 0, 0, 0], STYLE);
    reloaded.bindRecord(new YElementRecord(yMap));
    expect(reloaded.isFilled).toBe(true);

    ydoc.undoManager.undo();
    expect(shape.isFilled).toBe(false);
  });

  it('fills the PDF path only for filled closed shapes', () => {
    const outline = makePdfCtx();
    new ShapeElement('o', 'ellipse', [0, 0, 80, 60], STYLE).drawToPdf(
      outline.ctx,
    );
    expect(outline.items[0]).not.toHaveProperty('fill');

    const filled = makePdfCtx();
    const shape = new ShapeElement('e', 'ellipse', [0, 0, 80, 60], STYLE);
    shape.setFilled(true);
    shape.drawToPdf(filled.ctx);
    expect(filled.items[0]).toMatchObject({
      fill: [25, 28, 30],
      stroke: [25, 28, 30],
    });
  });
});

describe('ShapeElement bounding box', () => {
  it('gives a horizontal line a selectable box', () => {
    // The recognizer levels near-horizontal lines, so both endpoints share a y. A zero-height box is
    // unhittable: inBox uses strict inequalities and marquee selection compares against the box area.
    const shape = new ShapeElement('hl', 'line', [0, 0, 200, 0], STYLE);
    shape.setOffset(50, 100);

    const box = shape.boundingBox;
    expect(box.height).toBe(STYLE.size);
    expect(box.width).toBe(200);
    // Centered on the geometry, so the drawn stroke sits inside the box.
    expect(box.y).toBe(100 - STYLE.size / 2);
    // A click on the line lands strictly inside.
    expect(box.y < 100 && 100 < box.bottom).toBe(true);
  });

  it('leaves a box wider than the stroke untouched', () => {
    const shape = new ShapeElement('r', 'rect', [0, 0, 200, 100], STYLE);
    expect(shape.localBoundingBox).toEqual(new DOMRect(0, 0, 200, 100));
  });
});

function makePdfCtx(): { ctx: PdfHarvestContext; items: PageItem[] } {
  const items: PageItem[] = [];
  const ctx: PdfHarvestContext = {
    worldToPagePt: (wx, wy) => ({ x: wx * 2, y: wy * 2 }),
    ptPerWorldY: 2,
    push: (item) => items.push(item),
    addImageBase64: vi.fn(() => 0),
    addFontBase64: vi.fn(() => 0),
  };
  return { ctx, items };
}

describe('ShapeElement drawToPdf', () => {
  it('scales line thickness with a group-scaled shape', () => {
    const shape = new ShapeElement('scaled', 'line', [0, 0, 100, 50], STYLE);
    shape.setScale(2, 2);
    const { ctx, items } = makePdfCtx();
    shape.drawToPdf(ctx);

    expect(items[0]).toMatchObject({ t: 'path', lineWidth: 32 });
  });

  it('emits one open stroked path for a line shape', () => {
    const shape = new ShapeElement('l', 'line', [0, 0, 100, 50], STYLE);
    shape.setOffset(0, 0);
    const { ctx, items } = makePdfCtx();
    shape.drawToPdf(ctx);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      t: 'path',
      closed: false,
      lineWidth: 16, // ptPerWorldY(2) * size(8)
      pts: [0, 0, 200, 100], // worldToPagePt scales by 2
    });
  });

  it('dashes only dashed shapes, in page points', () => {
    const solid = makePdfCtx();
    new ShapeElement('s', 'line', [0, 0, 100, 0], STYLE).drawToPdf(solid.ctx);
    expect(solid.items[0]).not.toHaveProperty('dash');

    const dashed = makePdfCtx();
    new ShapeElement('d', 'line', [0, 0, 100, 0], {
      ...STYLE,
      dashed: true,
    }).drawToPdf(dashed.ctx);
    const item = dashed.items[0] as { dash: number[]; lineWidth: number };
    expect(item.dash).toHaveLength(2);
    // Round caps grow each dash by lineWidth, so the gap must outlast it to stay visible.
    expect(item.dash[1]).toBeGreaterThan(item.lineWidth);
  });

  it('emits one closed path per closed shape', () => {
    const shapes = [
      new ShapeElement('r', 'rect', [0, 0, 100, 60], STYLE),
      new ShapeElement('t', 'triangle', [50, 0, 100, 80, 0, 80], STYLE),
      new ShapeElement('e', 'ellipse', [0, 0, 80, 60], STYLE),
    ];
    for (const shape of shapes) {
      const { ctx, items } = makePdfCtx();
      shape.drawToPdf(ctx);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ t: 'path', closed: true });
    }
  });

  it('keeps the stroke color alpha (highlighter shapes)', () => {
    const shape = new ShapeElement('h', 'rect', [0, 0, 100, 60], {
      ...STYLE,
      color: 'rgba(250,204,21,0.3)',
    });
    const { ctx, items } = makePdfCtx();
    shape.drawToPdf(ctx);
    expect(items[0]).toMatchObject({ stroke: [250, 204, 21], opacity: 0.3 });
  });

  it('skips degenerate (sub-pixel) shapes', () => {
    const shape = new ShapeElement('d', 'rect', [0, 0, 0.5, 0.5], STYLE);
    const { ctx, items } = makePdfCtx();
    shape.drawToPdf(ctx);
    expect(items).toHaveLength(0);
  });
});
