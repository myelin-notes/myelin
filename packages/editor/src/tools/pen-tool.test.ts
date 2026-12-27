import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawableCanvas, Vector2 } from '../drawable-canvas';
import { InkElement } from '../elements/ink-element';
import { ShapeElement } from '../elements/shape-element';
import { catalogs } from '../i18n/messages';
import { testCanvas } from '../test/canvas-document';
import { PenTool } from './pen-tool';
import { setToolOption } from './tool';

type Pt = [number, number];

/** Dense closed rectangle perimeter polyline. */
function rectStroke(
  x: number,
  y: number,
  w: number,
  h: number,
  per = 20,
): Pt[] {
  const corners: Pt[] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ];
  const out: Pt[] = [];
  for (let c = 0; c < corners.length - 1; c++) {
    const [ax, ay] = corners[c];
    const [bx, by] = corners[c + 1];
    for (let i = 0; i < per; i++) {
      const t = i / per;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
  }
  out.push([x, y]);
  return out;
}

function ellipseStroke(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  n = 80,
): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

function lineStroke(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  n = 40,
): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
  }
  return out;
}

function triangleStroke(per = 20): Pt[] {
  const corners: Pt[] = [
    [100, 0],
    [200, 180],
    [0, 180],
    [100, 0],
  ];
  const out: Pt[] = [];
  for (let c = 0; c < corners.length - 1; c++) {
    const [ax, ay] = corners[c];
    const [bx, by] = corners[c + 1];
    for (let i = 0; i < per; i++) {
      const t = i / per;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
  }
  out.push([100, 0]);
  return out;
}

function squiggleStroke(): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 60; i++) {
    out.push([
      Math.sin(i * 0.7) * 50 + i,
      Math.cos(i * 1.3) * 40 + Math.sin(i * 0.3) * 20,
    ]);
  }
  return out;
}

const PRESSURE_EVENT = { pressure: 0.5 } as PointerEvent;

function pos(x: number, y: number): Vector2 {
  return { x, y };
}

/** Feed a point stream through the tool one update() per point. */
function feed(
  tool: { update: (c: DrawableCanvas, e: PointerEvent, p: Vector2) => void },
  canvas: DrawableCanvas,
  pts: Pt[],
): void {
  for (const [x, y] of pts) {
    tool.update(canvas, PRESSURE_EVENT, pos(x, y));
  }
}

function worldVertices(shape: ShapeElement): Pt[] {
  const geom = shape.initialFields().geom as number[];
  const out: Pt[] = [];
  for (let i = 0; i + 1 < geom.length; i += 2) {
    out.push([geom[i] + shape.offset.x, geom[i + 1] + shape.offset.y]);
  }
  return out;
}

function makeTool(): PenTool {
  return new PenTool(() => catalogs.en);
}

describe('PenTool draw-and-hold recognition', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The width of a line drawn with one even pressure. */
  function widthAt(tool: PenTool, pressure: number): number {
    const { store, canvas } = testCanvas();
    tool.start(canvas, {} as PointerEvent);
    for (let x = 0; x <= 100; x += 10) {
      tool.update(canvas, { pressure } as PointerEvent, pos(x, 0));
    }
    tool.finish(canvas, {} as PointerEvent);
    return store.elements[0].boundingBox.height;
  }

  it('widens with stylus pressure, until the pressure option is off', () => {
    const tool = makeTool();
    expect(widthAt(tool, 1)).toBeGreaterThan(widthAt(tool, 0.2) * 1.5);

    const option = tool.getOptions().find((o) => o.key === 'pressure');
    if (option?.type !== 'toggle') {
      throw new Error('pen has no pressure toggle');
    }
    option.set(false);
    expect(widthAt(tool, 1)).toBeCloseTo(widthAt(tool, 0.2));
  });

  it('draws with the stabilization of the slider, as 0 to 1', () => {
    const { canvas, strokes } = testCanvas();
    const tool = makeTool();
    setToolOption(tool, 'stabilization', 0);
    tool.start(canvas, {} as PointerEvent);
    tool.finish(canvas, {} as PointerEvent);
    setToolOption(tool, 'stabilization', 10);
    tool.start(canvas, {} as PointerEvent);

    expect(strokes.map(({ style }) => style.stabilization)).toEqual([0, 1]);
  });

  it('snaps a clean rectangle to a rect ShapeElement after dwell', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);

    feed(tool, canvas, rectStroke(10, 20, 200, 120));
    // Last update re-armed the timer; hold still.
    vi.advanceTimersByTime(600);

    expect(store.elements).toHaveLength(1);
    const shape = store.elements[0] as ShapeElement;
    expect(shape).toBeInstanceOf(ShapeElement);
    expect(shape.shapeType).toBe('rect');
    // Offset is the world bbox-min; local geom shifted to [0,0,w,h].
    expect(shape.offset.x).toBeCloseTo(10, 0);
    expect(shape.offset.y).toBeCloseTo(20, 0);
    expect(shape.localBoundingBox.width).toBeCloseTo(200, 0);
    expect(shape.localBoundingBox.height).toBeCloseTo(120, 0);
  });

  it('one-way locks after snap: further update() adds no points', () => {
    const { store, canvas, strokes } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, rectStroke(10, 20, 200, 120));
    vi.advanceTimersByTime(600);

    const ptsAfterSnap = strokes[0].points.length;
    // Post-snap moves steer the shape; they must not extend the stroke or add elements.
    tool.update(canvas, PRESSURE_EVENT, pos(900, 900));
    expect(strokes[0].points).toHaveLength(ptsAfterSnap);
    expect(store.elements).toHaveLength(1);
  });

  describe('dragging after the snap without releasing', () => {
    it('line: the endpoint under the pen follows it, the start stays put', () => {
      const { store, canvas } = testCanvas();
      const tool = makeTool();
      tool.start(canvas, {} as PointerEvent);
      feed(tool, canvas, lineStroke(20, 30, 220, 80));
      vi.advanceTimersByTime(600);
      const shape = store.elements[0] as ShapeElement;
      expect(shape.shapeType).toBe('line');

      tool.update(canvas, PRESSURE_EVENT, pos(300, 100));
      const bbox = shape.boundingBox;
      expect(bbox.x).toBeCloseTo(20, 0);
      expect(bbox.y).toBeCloseTo(30, 0);
      expect(bbox.width).toBeCloseTo(280, 0);
      expect(bbox.height).toBeCloseTo(70, 0);
      expect(store.elements).toEqual([shape]);
    });

    it('triangle: only the vertex nearest the pen moves', () => {
      const { store, canvas } = testCanvas();
      const tool = makeTool();
      tool.start(canvas, {} as PointerEvent);
      feed(tool, canvas, triangleStroke()); // ends on the (100, 0) apex
      vi.advanceTimersByTime(600);
      const shape = store.elements[0] as ShapeElement;
      expect(shape.shapeType).toBe('triangle');

      const before = worldVertices(shape);
      tool.update(canvas, PRESSURE_EVENT, pos(100, -50));
      const after = worldVertices(shape);
      const apex = before.findIndex(([, y]) => y < 10);
      expect(after[apex]).toEqual([100, -50]);
      for (let i = 0; i < 3; i++) {
        if (i !== apex) {
          expect(after[i][0]).toBeCloseTo(before[i][0], 6);
          expect(after[i][1]).toBeCloseTo(before[i][1], 6);
        }
      }
    });

    it('rect: the corner under the pen follows it, the opposite corner is pinned', () => {
      const { store, canvas } = testCanvas();
      const tool = makeTool();
      tool.start(canvas, {} as PointerEvent);
      feed(tool, canvas, rectStroke(10, 20, 200, 120)); // ends on the (10, 20) corner
      vi.advanceTimersByTime(600);
      const shape = store.elements[0] as ShapeElement;
      expect(shape.shapeType).toBe('rect');

      tool.update(canvas, PRESSURE_EVENT, pos(0, 0));
      expect(shape.offset.x).toBeCloseTo(0, 0);
      expect(shape.offset.y).toBeCloseTo(0, 0);
      expect(shape.localBoundingBox.width).toBeCloseTo(210, 0);
      expect(shape.localBoundingBox.height).toBeCloseTo(140, 0);

      // Crossing the pinned corner flips the box instead of going negative.
      tool.update(canvas, PRESSURE_EVENT, pos(260, 200));
      expect(shape.offset.x).toBeCloseTo(210, 0);
      expect(shape.offset.y).toBeCloseTo(140, 0);
      expect(shape.localBoundingBox.width).toBeCloseTo(50, 0);
      expect(shape.localBoundingBox.height).toBeCloseTo(60, 0);
    });

    it('ellipse: resizes from the bbox corner nearest the pen', () => {
      const { store, canvas } = testCanvas();
      const tool = makeTool();
      tool.start(canvas, {} as PointerEvent);
      // bbox [40,60,120,80]; finish nearer the top-right corner than the bottom-right.
      feed(tool, canvas, [...ellipseStroke(100, 100, 60, 40), [158, 96]]);
      vi.advanceTimersByTime(600);
      const shape = store.elements[0] as ShapeElement;
      expect(shape.shapeType).toBe('ellipse');

      tool.update(canvas, PRESSURE_EVENT, pos(200, 20));
      expect(shape.offset.x).toBeCloseTo(40, 0);
      expect(shape.offset.y).toBeCloseTo(20, 0);
      expect(shape.localBoundingBox.width).toBeCloseTo(160, 0);
      expect(shape.localBoundingBox.height).toBeCloseTo(120, 0);
    });

    it('finish() keeps the dragged geometry', () => {
      const { store, canvas } = testCanvas();
      const tool = makeTool();
      tool.start(canvas, {} as PointerEvent);
      feed(tool, canvas, lineStroke(20, 30, 220, 80));
      vi.advanceTimersByTime(600);
      const shape = store.elements[0] as ShapeElement;
      tool.update(canvas, PRESSURE_EVENT, pos(300, 100));
      tool.finish(canvas, {} as PointerEvent);
      expect(shape.boundingBox.width).toBeCloseTo(280, 0);
      expect(shape.record?.get('geom')).toEqual([0, 0, 280, 70]);
    });
  });

  it('snaps an ellipse', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, ellipseStroke(100, 100, 60, 40));
    vi.advanceTimersByTime(600);
    const shape = store.elements[0] as ShapeElement;
    expect(shape).toBeInstanceOf(ShapeElement);
    expect(shape.shapeType).toBe('ellipse');
  });

  it('snaps a line and preserves endpoints via offset', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, lineStroke(20, 30, 220, 80));
    vi.advanceTimersByTime(600);
    const shape = store.elements[0] as ShapeElement;
    expect(shape.shapeType).toBe('line');
    // World endpoints reconstruct from offset + local geom.
    const bbox = shape.boundingBox;
    expect(bbox.x).toBeCloseTo(20, 0);
    expect(bbox.y).toBeCloseTo(30, 0);
    expect(bbox.width).toBeCloseTo(200, 0);
    expect(bbox.height).toBeCloseTo(50, 0);
  });

  it('snaps a triangle', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, triangleStroke());
    vi.advanceTimersByTime(600);
    const shape = store.elements[0] as ShapeElement;
    expect(shape.shapeType).toBe('triangle');
  });

  it('does not snap a random squiggle and keeps drawing', () => {
    const { store, canvas, strokes } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, squiggleStroke());
    vi.advanceTimersByTime(600);

    expect(store.elements).toEqual([expect.any(InkElement)]); // still just the stroke

    // Stroke keeps accepting points.
    const before = strokes[0].points.length;
    tool.update(canvas, PRESSURE_EVENT, pos(500, 500));
    expect(strokes[0].points.length).toBe(before + 1);

    tool.finish(canvas, {} as PointerEvent);
  });

  it('re-arms the dwell timer when the pen moves > DWELL_MOVE_PX', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, rectStroke(10, 20, 200, 120));

    // Wait 400ms (< 600) then move far: the pending timer is cleared and re-armed.
    vi.advanceTimersByTime(400);
    tool.update(canvas, PRESSURE_EVENT, pos(800, 800));
    vi.advanceTimersByTime(400); // only 400ms since the re-arm → no fire yet

    // Complete the new dwell window.
    vi.advanceTimersByTime(200);
    // The 800,800 jump makes the stroke no longer a rectangle, so no snap, but
    // the timer DID fire (recognizeShape attempted). Assert no crash + still stroke.
    expect(store.elements).toEqual([expect.any(InkElement)]);
  });

  it('keeps one pending dwell timer while the pen moves', () => {
    const { canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    const setTimer = vi.spyOn(globalThis, 'setTimeout');

    feed(
      tool,
      canvas,
      Array.from({ length: 40 }, (_, i) => [i * 5, 0]),
    );

    expect(
      setTimer.mock.calls.filter(([, delay]) => delay === 600),
    ).toHaveLength(1);
    tool.finish(canvas, {} as PointerEvent);
    setTimer.mockRestore();
  });

  it('uses screen-space movement for the dwell slop when zoomed', () => {
    const { store, canvas } = testCanvas(undefined, 5);
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, rectStroke(10, 20, 200, 120));

    vi.advanceTimersByTime(400);
    tool.update(canvas, PRESSURE_EVENT, pos(213, 23));
    vi.advanceTimersByTime(400);
    expect(store.elements).toEqual([expect.any(InkElement)]);
  });

  it('waits for a true dwell before snapping a smallest-size pen stroke', () => {
    const { store, canvas, strokes } = testCanvas();
    const tool = makeTool();
    const option = tool.getOptions().find((o) => o.key === 'size');
    if (option?.type !== 'size') {
      throw new Error('pen has no stroke size option');
    }
    option.set(1);

    tool.start(canvas, {} as PointerEvent);
    expect(strokes[0].style.size).toBe(1);
    feed(tool, canvas, lineStroke(0, 0, 40, 0));

    vi.advanceTimersByTime(599);
    tool.update(canvas, PRESSURE_EVENT, pos(44, 0));
    vi.advanceTimersByTime(1);

    expect(store.elements).toEqual([expect.any(InkElement)]);

    vi.advanceTimersByTime(600);
    expect(store.elements).toHaveLength(1);
    expect((store.elements[0] as ShapeElement).shapeType).toBe('line');
  });

  it('fires recognition exactly once per anchor even with a late tiny move', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, rectStroke(10, 20, 200, 120));

    // A sub-threshold move just before the timer fires does NOT clear it and does
    // NOT reset recognitionAttemptedForAnchor; the single armed timer fires once.
    vi.advanceTimersByTime(599);
    const rectPts = rectStroke(10, 20, 200, 120);
    const last = rectPts[rectPts.length - 1];
    tool.update(canvas, PRESSURE_EVENT, pos(last[0] + 2, last[1])); // < 3px
    vi.advanceTimersByTime(1); // original timer fires

    const [shape, ...rest] = store.elements;
    expect(shape).toBeInstanceOf(ShapeElement);
    expect(rest).toEqual([]);

    vi.runAllTimers();
    expect(store.elements).toEqual([shape]);
  });

  it('does not fire a stale recognition when released before dwell', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, rectStroke(10, 20, 200, 120));

    vi.advanceTimersByTime(300); // before 600
    tool.finish(canvas, {} as PointerEvent); // interrupt → clearDwellTimer
    vi.runAllTimers();

    expect(store.elements).toEqual([expect.any(InkElement)]); // committed as a stroke
  });

  it('abort() discards the nascent stroke instead of committing it', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);

    // The pen-hold that opens the tool wheel: a couple of points, then gone.
    feed(tool, canvas, [
      [0, 0],
      [2, 2],
    ]);
    tool.abort(canvas);

    // Dwell timer went with it — no stale recognition once the wheel is up.
    vi.runAllTimers();
    expect(store.elements).toEqual([]);
  });

  it('abort() removes the snapped shape when recognition already ran', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, rectStroke(10, 20, 200, 120));
    vi.advanceTimersByTime(600);

    const shape = store.elements[0] as ShapeElement;
    expect(shape).toBeInstanceOf(ShapeElement);

    tool.abort(canvas);
    expect(store.elements).toEqual([]);
  });

  it('silently rejects a sub-MIN_POINTS hold without crashing', () => {
    const { store, canvas, strokes } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);

    // Only 5 points, barely moving (< 12px apart) so no re-arm churn.
    feed(tool, canvas, [
      [0, 0],
      [2, 1],
      [4, 2],
      [6, 1],
      [8, 0],
    ]);
    vi.advanceTimersByTime(600);

    expect(store.elements).toEqual([expect.any(InkElement)]);
    // Stroke still alive and growing.
    const before = strokes[0].points.length;
    tool.update(canvas, PRESSURE_EVENT, pos(100, 100));
    expect(strokes[0].points.length).toBe(before + 1);
  });

  it('brings back the stroke when a snap is undone, then removes that too', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, rectStroke(10, 20, 200, 120));
    vi.advanceTimersByTime(600);
    tool.finish(canvas, {} as PointerEvent);
    expect(store.elements).toEqual([expect.any(ShapeElement)]);

    store.undo();
    expect(store.elements).toEqual([expect.any(InkElement)]);
    store.undo();
    expect(store.elements).toEqual([]);
  });
});

describe('PenTool against the ruler', () => {
  it('lays a stroke started at the edge straight along it, and only that stroke', () => {
    const { canvas, strokes } = testCanvas();
    canvas.ruler.show(new DOMRect(0, 0, 1000, 500));
    // Unrotated 2 cm ruler centred at y=250: top edge at 250 - 1 cm.
    const topEdge = 250 - 96 / 2.54;
    const tool = makeTool();

    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, [
      [300, topEdge - 6],
      [350, topEdge - 15],
      [400, topEdge - 2],
      [450, topEdge - 20],
    ]);
    tool.finish(canvas, {} as PointerEvent);
    const ruled = strokes[0].points;
    expect(ruled.length).toBeGreaterThan(1);
    for (const { y } of ruled) {
      // Pen size 8: the ink's centreline sits half a width outside the edge.
      expect(y).toBeCloseTo(topEdge - 4);
    }

    tool.start(canvas, {} as PointerEvent);
    feed(tool, canvas, [
      [300, 50],
      [350, 80],
    ]);
    tool.finish(canvas, {} as PointerEvent);
    expect(strokes[1].points.map(({ y }) => y)).toEqual([50, 80]);
  });
});
