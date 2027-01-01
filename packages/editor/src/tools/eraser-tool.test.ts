import { describe, expect, it, vi } from 'vitest';
import type { DrawableCanvas } from '../drawable-canvas';
import { ElementType } from '../elements/element-type';
import { InkElement } from '../elements/ink-element';
import { PageFrameElement } from '../elements/page-frame-element';
import { ShapeElement } from '../elements/shape-element';
import { TextElement } from '../elements/text/element';
import { catalogs } from '../i18n/messages';
import { testCanvas } from '../test/canvas-document';
import { EraserTool } from './eraser-tool';
import { setToolOption } from './tool';

/** A page, a text box, a line of ink and a rectangle, all under (10, 20). */
function crowded() {
  const { store, canvas } = testCanvas();
  store.addElement((uuid) => new PageFrameElement(uuid));
  store.addElement((uuid) => new TextElement(uuid)).setOffset(5, 15);
  const pen = store.startStroke({
    color: '#123456',
    size: 2,
    stabilization: 0,
    pressure: false,
    dashed: false,
  });
  for (let x = 0; x <= 100; x += 10) {
    pen.add({ x, y: 20 }, 0.5, 1);
  }
  pen.finish();
  store.addElement(
    (uuid) =>
      new ShapeElement(uuid, 'rect', [0, 20, 100, 60], {
        color: '#123456',
        size: 2,
      }),
  );
  return { store, canvas };
}

describe('EraserTool', () => {
  it('erases only strokes and shapes, and only under the cursor', () => {
    const { store, canvas } = crowded();
    const tool = new EraserTool(() => catalogs.en);

    tool.update(canvas, {} as PointerEvent, { x: 10, y: 200 });
    expect(store.elements).toHaveLength(4);

    tool.update(canvas, {} as PointerEvent, { x: 10, y: 20 });
    expect(store.elements.map((element) => element.type)).toEqual([
      ElementType.PAGE_FRAME,
      ElementType.TEXT,
    ]);
  });

  it('cuts ink and the outline of a shape when it is precise', () => {
    const { store, canvas } = crowded();
    const tool = new EraserTool(() => catalogs.en);
    setToolOption(tool, 'eraserStyle', 'precise');
    setToolOption(tool, 'size', 5);

    tool.update(canvas, {} as PointerEvent, { x: 50, y: 20 });

    const ink = store.elements.filter((e) => e instanceof InkElement);
    const over = (x: number, y: number) =>
      ink.some((element) => element.isOver(x, y, 0.5, canvas.ctx));
    expect(store.elements.some((e) => e instanceof ShapeElement)).toBe(false);
    expect(over(50, 20)).toBe(false);
    expect(over(20, 20)).toBe(true);
    expect(over(50, 80)).toBe(true);
  });

  it('grows while scrubbing fast, unless disabled, and not while moving slowly', () => {
    const pointer = (clientX: number, timeStamp: number) =>
      ({ clientX, clientY: 0, timeStamp }) as PointerEvent;
    const scrub = (msPerPass: number, grow = true) => {
      const erase = vi.fn<DrawableCanvas['erase']>();
      const canvas = { erase } as unknown as DrawableCanvas;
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
      return erase.mock.lastCall?.[1];
    };

    expect(scrub(1000)).toBe(20);
    expect(scrub(20)).toBeGreaterThan(40);
    expect(scrub(20, false)).toBe(20);
  });
});
