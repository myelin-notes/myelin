import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PenStyle } from '../canvas-store';
import type { DrawableCanvas, Vector2 } from '../drawable-canvas';
import type { DrawableElement } from '../elements/drawable-element';
import { ShapeElement } from '../elements/shape-element';
import { StrokeElement } from '../elements/stroke-element';
import { catalogs } from '../i18n/messages';
import { Ruler } from '../ruler';
import { YElementRecord, yMapOf } from '../y-element-record';
import { startYStroke } from '../y-pen-stroke';
import { YDocManager } from '../ydoc-manager';
import { HighlighterTool } from './highlighter-tool';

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

function makeCanvas() {
  const ydoc = new YDocManager();
  const created: DrawableElement[] = [];
  let n = 0;

  const removeElement = vi.fn((el: DrawableElement) => {
    const yMap = yMapOf(el.record);
    if (yMap) {
      ydoc.removeElementMap(yMap);
    }
  });
  const transact = vi.fn((fn: () => void) => {
    fn();
  });

  const addElement = vi.fn(
    <T extends DrawableElement>(factory: (uuid: string) => T): T => {
      const el = factory(`test-uuid-${n++}`);
      const props = {
        offsetX: el.offset.x,
        offsetY: el.offset.y,
        scaleX: el.scale.x,
        scaleY: el.scale.y,
        ...el.initialFields(),
      };
      const yMap = ydoc.createElementMap(el.type, el.uuid, props);
      el.bindRecord(new YElementRecord(yMap));
      created.push(el);
      return el;
    },
  );

  const canvas: DrawableCanvas = {
    addElement,
    removeElement,
    startStroke: (style: PenStyle) => startYStroke(canvas, style),
    transact,
    ruler: new Ruler(),
    viewport: { zoom: 1 },
  } as unknown as DrawableCanvas;

  return { canvas, ydoc, created, addElement, removeElement, transact };
}

const PRESSURE_EVENT = { pressure: 0.5 } as PointerEvent;

function pos(x: number, y: number): Vector2 {
  return { x, y };
}

function feed(
  tool: { update: (c: DrawableCanvas, e: PointerEvent, p: Vector2) => void },
  canvas: DrawableCanvas,
  pts: Pt[],
): void {
  for (const [x, y] of pts) {
    tool.update(canvas, PRESSURE_EVENT, pos(x, y));
  }
}

function makeTool(): HighlighterTool {
  return new HighlighterTool(() => catalogs.en);
}

function outlinePoints(stroke: StrokeElement): number[] {
  let points: number[] = [];
  stroke.drawToPdf({
    worldToPagePt: (x, y) => ({ x, y }),
    ptPerWorldY: 1,
    push: (item) => {
      if (item.t === 'path') {
        points = item.pts;
      }
    },
    addImageBase64: () => 0,
    addFontBase64: () => 0,
  });
  return points;
}

describe('HighlighterTool shape snapping', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('snaps a held rectangle stroke to a ShapeElement', () => {
    const { canvas, created, removeElement } = makeCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    const stroke = created[0] as StrokeElement;
    expect(stroke).toBeInstanceOf(StrokeElement);

    feed(tool, canvas, rectStroke(10, 20, 200, 120));
    vi.advanceTimersByTime(600);

    expect(removeElement).toHaveBeenCalledWith(stroke);
    expect(created).toHaveLength(2);
    const shape = created[1] as ShapeElement;
    expect(shape).toBeInstanceOf(ShapeElement);
    expect(shape.shapeType).toBe('rect');
  });

  it('stays uniform width even under a real stylus pressure stream', () => {
    const { canvas, created } = makeCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    const stroke = created[0] as StrokeElement;

    for (let i = 0; i <= 40; i++) {
      tool.update(
        canvas,
        { pressure: i % 2 === 0 ? 0.2 : 0.9 } as PointerEvent,
        pos(i * 10, 0),
      );
    }

    expect(stroke.pressureEnabled).toBe(false);
    expect(stroke.strokeStyle.simulatePressure).toBe(false);

    const outline = outlinePoints(stroke);
    const middleYs = [] as number[];
    for (let i = 0; i + 1 < outline.length; i += 2) {
      if (outline[i] >= 40 && outline[i] <= 360) {
        middleYs.push(outline[i + 1]);
      }
    }
    expect(Math.max(...middleYs) - Math.min(...middleYs)).toBeCloseTo(36, 5);
  });

  it('exposes stabilization in its options', () => {
    const tool = makeTool();
    const option = tool.getOptions().find((o) => o.key === 'stabilization');

    expect(option?.type).toBe('size');
    if (option?.type !== 'size') {
      throw new Error('highlighter has no stabilization slider');
    }
    expect(option.min).toBe(0);
    expect(option.max).toBe(10);
  });
});
