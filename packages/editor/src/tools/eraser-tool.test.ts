import { describe, expect, it, vi } from 'vitest';
import type { DrawableCanvas } from '../drawable-canvas';
import type { PageFrameAnchor } from '../elements/anchorable-element';
import type { DrawableElement } from '../elements/drawable-element';
import { ElementType } from '../elements/element-type';
import { PageFrameElement } from '../elements/page-frame-element';
import { ShapeElement } from '../elements/shape-element';
import { StrokeElement } from '../elements/stroke-element';
import { catalogs } from '../i18n/messages';
import { EraserTool } from './eraser-tool';

function makeElement(type: ElementType, over = true) {
  const isOver = vi.fn(() => over);
  const element = { type, isOver } as unknown as DrawableElement;
  return { element, isOver };
}

function makeCanvas(elements: DrawableElement[]) {
  let nextUuid = 1;
  const removeElement = vi.fn((element: DrawableElement) => {
    const index = elements.indexOf(element);
    if (index >= 0) {
      elements.splice(index, 1);
    }
  });
  const addElement = vi.fn(
    (
      factory: (uuid: string) => DrawableElement,
      position = elements.length,
    ) => {
      const element = factory(`new-${nextUuid++}`);
      elements.splice(position, 0, element);
      return element;
    },
  );
  const transact = vi.fn((fn: () => void) => fn());
  const ctx = {} as CanvasRenderingContext2D;
  const canvas = {
    elements,
    ctx,
    addElement,
    removeElement,
    transact,
    erase: () => false,
  } as unknown as DrawableCanvas;

  return { canvas, ctx, addElement, removeElement, transact };
}

function usePreciseMode(tool: EraserTool, radius = 5): void {
  for (const option of tool.getOptions()) {
    if (option.type === 'choice' && option.key === 'eraserStyle') {
      option.set('precise');
    }
    if (option.type === 'size' && option.key === 'size') {
      option.set(radius);
    }
  }
}

describe('EraserTool', () => {
  it('erases only strokes and shapes under the cursor', () => {
    const stroke = makeElement(ElementType.STROKE);
    const shape = makeElement(ElementType.SHAPE);
    const text = makeElement(ElementType.TEXT);
    const image = makeElement(ElementType.IMAGE);
    const pageFrame = makeElement(ElementType.PAGE_FRAME);
    const pdf = makeElement(ElementType.PDF);
    const { canvas, ctx, removeElement } = makeCanvas([
      pageFrame.element,
      pdf.element,
      text.element,
      image.element,
      stroke.element,
      shape.element,
    ]);

    new EraserTool(() => catalogs.en).update(canvas, {} as PointerEvent, {
      x: 10,
      y: 20,
    });

    expect(removeElement).toHaveBeenCalledTimes(2);
    expect(removeElement).toHaveBeenCalledWith(stroke.element);
    expect(removeElement).toHaveBeenCalledWith(shape.element);
    expect(stroke.isOver).toHaveBeenCalledWith(10, 20, 20, ctx);
    expect(shape.isOver).toHaveBeenCalledWith(10, 20, 20, ctx);
    expect(text.isOver).not.toHaveBeenCalled();
    expect(image.isOver).not.toHaveBeenCalled();
    expect(pageFrame.isOver).not.toHaveBeenCalled();
    expect(pdf.isOver).not.toHaveBeenCalled();
  });

  it('grows while scrubbing fast, unless disabled, and not while moving slowly', () => {
    const pointer = (clientX: number, timeStamp: number) =>
      ({ clientX, clientY: 0, timeStamp }) as PointerEvent;
    const scrub = (msPerPass: number, grow = true) => {
      const stroke = makeElement(ElementType.STROKE, false);
      const { canvas } = makeCanvas([stroke.element]);
      const tool = new EraserTool(() => catalogs.en);
      for (const option of tool.getOptions()) {
        if (option.type === 'toggle' && option.key === 'growWhenScrubbing') {
          option.set(grow);
        }
      }
      tool.start(canvas, pointer(0, 0));
      for (let pass = 1; pass <= 10; pass++) {
        tool.update(canvas, pointer(pass % 2 ? 200 : 0, pass * msPerPass), {
          x: 0,
          y: 0,
        });
      }
      return (stroke.isOver.mock.lastCall as unknown[] | undefined)?.[2];
    };

    expect(scrub(1000)).toBe(20);
    expect(scrub(20)).toBeGreaterThan(40);
    expect(scrub(20, false)).toBe(20);
  });

  it('leaves strokes and shapes outside the cursor untouched', () => {
    const stroke = makeElement(ElementType.STROKE, false);
    const shape = makeElement(ElementType.SHAPE, false);
    const { canvas, removeElement } = makeCanvas([
      stroke.element,
      shape.element,
    ]);

    new EraserTool(() => catalogs.en).update(canvas, {} as PointerEvent, {
      x: 10,
      y: 20,
    });

    expect(removeElement).not.toHaveBeenCalled();
  });

  it('splits a stroke at erased points and keeps the first run as the original', () => {
    const stroke = new StrokeElement(
      'original',
      [0, 0, 0.1, 10, 0, 0.2, 20, 0, 0.3, 30, 0, 0.4, 40, 0, 0.5],
      true,
      { color: '#123456', size: 2 },
    );
    stroke.setOffset(100, 50);
    stroke.setScale(2, 2);
    const elements: DrawableElement[] = [stroke];
    const { canvas, addElement, removeElement, transact } =
      makeCanvas(elements);
    const tool = new EraserTool(() => catalogs.en);
    usePreciseMode(tool);

    tool.update(canvas, {} as PointerEvent, { x: 120, y: 50 });

    expect(elements).toHaveLength(2);
    expect(elements[0]).toBe(stroke);
    expect(stroke.uuid).toBe('original');
    expect(stroke.xyPoints).toEqual([[0, 0]]);

    const second = elements[1] as StrokeElement;
    expect(second.uuid).toBe('new-1');
    expect(second.xyPoints).toEqual([
      [20, 0],
      [30, 0],
      [40, 0],
    ]);
    expect(second.strokeStyle).toEqual(stroke.strokeStyle);
    expect(second.pressureEnabled).toBe(true);
    expect(second.offset).toEqual({ x: 100, y: 50 });
    expect(second.scale).toEqual({ x: 2, y: 2 });
    expect(addElement).toHaveBeenCalledWith(expect.any(Function), 1);
    expect(removeElement).not.toHaveBeenCalled();
    expect(transact).toHaveBeenCalledTimes(1);
  });

  it.each([
    'stroke',
    'shape',
  ])('shares one reservation when splitting an anchored %s', (kind) => {
    const frame = new PageFrameElement('frame');
    frame.setScale(2, 2);
    const style = { color: '#123456', size: 2 };
    const element =
      kind === 'stroke'
        ? new StrokeElement(
            'original',
            [0, 0, 0.5, 10, 0, 0.5, 20, 0, 0.5, 30, 0, 0.5, 40, 0, 0.5],
            false,
            style,
          )
        : new ShapeElement('original', 'rect', [0, 0, 100, 60], style);
    element.updateBounds();
    element.setScale(2, 2);
    element.setMakesSpace(true);
    element.anchorOrigin = () => ({ x: 100, y: 200 });
    element.setPageAnchor({
      frameId: frame.uuid,
      position: [],
      blockPosition: [],
      spaceBefore: 8,
      x: 20,
      y: 30,
    });
    const offset = { ...element.offset };
    const height = element.boundingBox.height / frame.scale.y + 8;
    const elements: DrawableElement[] = [frame, element];
    const { canvas } = makeCanvas(elements);
    const tool = new EraserTool(() => catalogs.en);
    usePreciseMode(tool);

    tool.update(canvas, {} as PointerEvent, {
      x: offset.x + (kind === 'stroke' ? 20 : 100),
      y: offset.y,
    });

    const fragments = elements.filter((item) => item instanceof StrokeElement);
    expect(fragments.length).toBeGreaterThan(1);
    const gap = (fragments[0].pageAnchor as PageFrameAnchor).sharedGap;
    expect(gap).toEqual({ id: expect.any(String), height });
    expect(gap!.id).not.toBe(element.uuid);
    for (const fragment of fragments) {
      expect((fragment.pageAnchor as PageFrameAnchor).sharedGap).toEqual(gap);
      expect(fragment.makesSpace).toBe(true);
      expect(fragment.offset).toEqual(offset);
    }
    tool.update(canvas, {} as PointerEvent, { x: offset.x, y: offset.y });
    for (const fragment of elements.filter(
      (item) => item instanceof StrokeElement,
    )) {
      expect((fragment.pageAnchor as PageFrameAnchor).sharedGap).toEqual(gap);
    }
  });

  it('keeps the only surviving run on the original stroke', () => {
    const stroke = new StrokeElement(
      'original',
      [0, 0, 0.5, 10, 0, 0.5, 20, 0, 0.5],
      false,
      { color: '#123456', size: 2 },
    );
    const elements: DrawableElement[] = [stroke];
    const { canvas, addElement, removeElement } = makeCanvas(elements);
    const tool = new EraserTool(() => catalogs.en);
    usePreciseMode(tool);

    tool.update(canvas, {} as PointerEvent, { x: 0, y: 0 });

    expect(elements).toEqual([stroke]);
    expect(stroke.xyPoints).toEqual([
      [10, 0],
      [20, 0],
    ]);
    expect(addElement).not.toHaveBeenCalled();
    expect(removeElement).not.toHaveBeenCalled();
  });

  it('removes a stroke when precise erasing leaves no points', () => {
    const stroke = new StrokeElement('original', [0, 0, 0.5], false, {
      color: '#123456',
      size: 2,
    });
    const elements: DrawableElement[] = [stroke];
    const { canvas, addElement, removeElement } = makeCanvas(elements);
    const tool = new EraserTool(() => catalogs.en);
    usePreciseMode(tool);

    tool.update(canvas, {} as PointerEvent, { x: 0, y: 0 });

    expect(elements).toEqual([]);
    expect(removeElement).toHaveBeenCalledWith(stroke);
    expect(addElement).not.toHaveBeenCalled();
  });

  it('converts a shape to strokes before precisely erasing it', () => {
    const shape = new ShapeElement('shape', 'rect', [0, 0, 100, 60], {
      color: '#123456',
      size: 2,
    });
    shape.setOffset(20, 30);
    shape.setScale(2, 2);
    const elements: DrawableElement[] = [shape];
    const { canvas, removeElement, transact } = makeCanvas(elements);
    const tool = new EraserTool(() => catalogs.en);
    usePreciseMode(tool);

    tool.update(canvas, {} as PointerEvent, { x: 120, y: 30 });

    expect(elements).not.toContain(shape);
    expect(elements).toHaveLength(5);
    expect(elements.every((element) => element instanceof StrokeElement)).toBe(
      true,
    );
    expect(removeElement).toHaveBeenCalledWith(shape);
    expect(transact).toHaveBeenCalled();

    for (const element of elements) {
      const stroke = element as StrokeElement;
      expect(stroke.strokeStyle).toEqual({
        color: '#123456',
        size: 2,
        stabilization: 0,
        simulatePressure: false,
      });
      expect(stroke.pressureEnabled).toBe(false);
      expect(stroke.offset).toEqual({ x: 20, y: 30 });
      expect(stroke.scale).toEqual({ x: 2, y: 2 });
      expect(
        stroke.xyPoints.every(
          ([x, y]) => Math.hypot(x * 2 + 20 - 120, y * 2 + 30 - 30) > 6,
        ),
      ).toBe(true);
    }
  });
});
