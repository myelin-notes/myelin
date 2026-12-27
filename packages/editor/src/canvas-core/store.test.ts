import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Logger } from '@myelin/shared/logger';
import { ImageElement } from '../elements/image-element';
import type { InkElement } from '../elements/ink-element';
import { applyInkStyle, readInkStyle } from '../elements/ink-style';
import { ShapeElement } from '../elements/shape-element';
import { catalogs } from '../i18n/messages';
import {
  testCanvas,
  testDocument,
  testHost,
  testStore,
} from '../test/canvas-document';
import { EraserTool } from '../tools/eraser-tool';
import { HighlighterTool } from '../tools/highlighter-tool';
import { PenTool } from '../tools/pen-tool';

const media = new Map<string, Uint8Array>();
beforeEach(() => {
  media.clear();
  vi.stubGlobal('createImageBitmap', async () => ({ width: 300, height: 200 }));
});
afterEach(() => vi.unstubAllGlobals());

const open = (bytes: Uint8Array | null = null) =>
  testCanvas(testDocument(bytes, testHost('test', media)));

const event = (x = 0) =>
  ({ pressure: 0.5, clientX: x, clientY: 0, timeStamp: x }) as PointerEvent;

function draw(
  tool: PenTool,
  { canvas, store }: ReturnType<typeof open>,
  points: [number, number][],
) {
  tool.start(canvas, event());
  for (const [x, y] of points) {
    tool.update(canvas, event(), { x, y });
  }
  tool.finish(canvas, event());
  store.endStep();
}

const along = (y: number): [number, number][] =>
  Array.from({ length: 21 }, (_, i) => [i * 10, y]);

it('draws, erases part of a stroke and brings it back with one undo', () => {
  const note = open();
  const { store, canvas } = note;
  draw(new PenTool(() => catalogs.en), note, along(50));
  expect(store.elements).toHaveLength(1);
  const [ink] = store.elements as InkElement[];
  expect(ink.isLive).toBe(false);
  expect(ink.isOver(100, 50, 1, canvas.ctx)).toBe(true);
  expect(ink.isOver(100, 70, 1, canvas.ctx)).toBe(false);

  const eraser = new EraserTool(() => catalogs.en);
  const mode = eraser.getOptions().find((o) => o.key === 'eraserStyle');
  if (mode?.type === 'choice') {
    mode.set('precise');
  }
  eraser.start(canvas, event());
  eraser.update(canvas, event(), { x: 100, y: 50 });
  eraser.finish(canvas, event());
  store.endStep();
  expect(store.elements).toHaveLength(2);
  const hit = () =>
    store.elements.some((e) => e.isOver(100, 50, 1, canvas.ctx));
  expect(hit()).toBe(false);

  store.undo();
  expect(store.elements).toHaveLength(1);
  expect(hit()).toBe(true);

  const reopened = open(note.document.encode());
  expect(
    reopened.store.elements.some((e) => e.isOver(100, 50, 1, canvas.ctx)),
  ).toBe(true);
});

it('replaces a held rectangle by a shape that is all that is stored', () => {
  vi.useFakeTimers();
  try {
    const note = open();
    const tool = new PenTool(() => catalogs.en);
    tool.start(note.canvas, event());
    const corners = [
      [0, 0],
      [200, 0],
      [200, 120],
      [0, 120],
      [0, 0],
    ];
    for (let c = 0; c < 4; c++) {
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        tool.update(note.canvas, event(), {
          x: corners[c][0] * (1 - t) + corners[c + 1][0] * t,
          y: corners[c][1] * (1 - t) + corners[c + 1][1] * t,
        });
      }
    }
    vi.advanceTimersByTime(600);
    tool.finish(note.canvas, event());
    const [shape, ...rest] = open(note.document.encode()).store.elements;
    expect(rest).toEqual([]);
    expect(shape).toBeInstanceOf(ShapeElement);
    expect(shape.boundingBox.width).toBeCloseTo(200, 0);
  } finally {
    vi.useRealTimers();
  }
});

it('restyles a highlight without making it opaque, at its rendered width', () => {
  const note = open();
  draw(new HighlighterTool(() => catalogs.en), note, along(50));
  const [ink] = note.store.elements;
  ink.setScale(2, 2);
  note.store.endStep();
  expect(readInkStyle([ink])).toEqual({
    color: '#facc15',
    thickness: 72,
    highlighter: true,
  });
  applyInkStyle([ink], { color: '#4ade80', thickness: 30 });
  const { elements } = open(note.document.encode()).store;
  expect(readInkStyle(elements)).toEqual({
    color: '#4ade80',
    thickness: 30,
    highlighter: true,
  });
});

it('keeps a stroke in view while it is drawn further', () => {
  const { store } = open();
  const pen = store.startStroke({
    color: '#ff0000',
    size: 2,
    stabilization: 0,
    pressure: false,
    dashed: false,
  });
  // The renderer draws only what intersects the view.
  const inView = (x: number) =>
    store.elements[0].intersectsWorldRect(new DOMRect(x - 5, 45, 10, 10), 0);
  pen.add({ x: 0, y: 50 }, 0.5, 1);
  expect(inView(0)).toBe(true);
  for (let x = 20; x <= 400; x += 20) {
    pen.add({ x, y: 50 }, 0.5, 1);
  }
  expect(inView(380)).toBe(true);
  pen.discard();
});

it('stores an image once its bytes arrive, where it was put meanwhile', () => {
  const note = open();
  const image = note.canvas.addElement((uuid) => new ImageElement(uuid));
  image.setOffset(40, 60);
  expect(note.store.elements).toEqual([image]);
  expect(open(note.document.encode()).store.elements).toEqual([]);

  image.record?.write({
    imageData: new Uint8Array([1, 2, 3]),
    naturalWidth: 300,
    naturalHeight: 200,
    cropW: 300,
    cropH: 200,
  });
  expect(note.store.elements).toEqual([image]);
  const [stored] = open(note.document.encode()).store.elements;
  expect(stored.uuid).toBe(image.uuid);
  expect(stored.offset).toEqual({ x: 40, y: 60 });
});

it('closes every element when one of them fails to close, and reports it', () => {
  const logged = vi
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => {});
  const { store, removed } = testStore();
  const add = () => store.addElement((uuid) => new ImageElement(uuid));
  const elements = [add(), add()];
  const failure = new Error('failed to close');
  vi.spyOn(removed, 'push').mockImplementationOnce(() => {
    throw failure;
  });

  store.destroy();

  expect(removed).toEqual([elements[1]]);
  expect(logged.mock.calls[0]).toContain(failure);
  expect(store.elements).toEqual([]);
  logged.mockRestore();
});
