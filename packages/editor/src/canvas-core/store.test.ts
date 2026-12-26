import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { DrawableCanvas } from '../drawable-canvas';
import type { DrawableElement } from '../elements/drawable-element';
import { getElementDescriptor } from '../elements/element-descriptors';
import { ElementType } from '../elements/element-type';
import { ImageElement } from '../elements/image-element';
import { InkElement } from '../elements/ink-element';
import { applyInkStyle, readInkStyle } from '../elements/ink-style';
import { ShapeElement } from '../elements/shape-element';
import { catalogs } from '../i18n/messages';
import { Ruler } from '../ruler';
import { EraserTool } from '../tools/eraser-tool';
import { HighlighterTool } from '../tools/highlighter-tool';
import { PenTool } from '../tools/pen-tool';
import { CanvasDocument } from './document';
import { initSync, mediaDigest } from './generated/canvas_wasm.js';
import { CoreCanvasStore } from './store';

beforeAll(() => {
  const wasm = new URL('./generated/canvas_wasm_bg.wasm', import.meta.url);
  initSync({ module: readFileSync(wasm) });
});

const media = new Map<string, Uint8Array>();
beforeEach(() => {
  media.clear();
  vi.stubGlobal('createImageBitmap', async () => ({ width: 300, height: 200 }));
});
afterEach(() => vi.unstubAllGlobals());

function open(bytes: Uint8Array | null = null) {
  const document = new CanvasDocument(bytes, {
    device: 'test',
    media: {
      get: (digest) => media.get(digest),
      put: (data) => {
        const digest = mediaDigest(data);
        media.set(digest, data);
        return digest;
      },
      load: async () => null,
    },
    measureFormula: () => ({ width: 10, height: 10, top: 0 }),
  });
  const removed: DrawableElement[] = [];
  const store = new CoreCanvasStore({
    document,
    createElement: (record, uuid) => {
      const element =
        record.type === ElementType.STROKE
          ? new InkElement(uuid)
          : (getElementDescriptor(record.type)?.create(uuid) ?? null);
      element?.bindRecord(record);
      return element;
    },
    initializeElement: (element, record) => element.bindRecord(record),
    onChange: () => {},
    onRemoteChange: () => {},
    onElementRemoved: (element) => removed.push(element),
  });
  store.hydrate();
  const canvas = {
    get elements() {
      return store.elements;
    },
    addElement: store.addElement.bind(store),
    removeElement: (element: DrawableElement) =>
      store.deleteElements([element]),
    startStroke: store.startStroke.bind(store),
    transact: store.transact.bind(store),
    erase: (at: { x: number; y: number }, radius: number, precise: boolean) => {
      store.erase(at, radius, precise);
      return true;
    },
    ruler: new Ruler(),
    viewport: { zoom: 1 },
  } as unknown as DrawableCanvas;
  return { document, store, canvas, removed };
}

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
