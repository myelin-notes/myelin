import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawableCanvas, Vector2 } from '../drawable-canvas';
import type { ShapeElement } from '../elements/shape-element';
import { catalogs } from '../i18n/messages';
import { testCanvas } from '../test/canvas-document';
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

describe('HighlighterTool shape snapping', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('snaps a held rectangle stroke to a ShapeElement', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);

    feed(tool, canvas, rectStroke(10, 20, 200, 120));
    vi.advanceTimersByTime(600);

    const [shape, ...rest] = store.elements as ShapeElement[];
    expect(rest).toEqual([]);
    expect(shape.shapeType).toBe('rect');
  });

  it('stays uniform width even under a real stylus pressure stream', () => {
    const { store, canvas } = testCanvas();
    const tool = makeTool();
    tool.start(canvas, {} as PointerEvent);
    for (let i = 0; i <= 40; i++) {
      tool.update(
        canvas,
        { pressure: i % 2 === 0 ? 0.2 : 0.9 } as PointerEvent,
        pos(i * 10, 0),
      );
    }
    tool.finish(canvas, {} as PointerEvent);

    const [ink] = store.elements;
    for (let x = 0; x <= 400; x += 20) {
      expect(ink.isOver(x, 17, 0, canvas.ctx)).toBe(true);
      expect(ink.isOver(x, 19, 0, canvas.ctx)).toBe(false);
    }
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
