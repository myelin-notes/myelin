import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ElementType } from '@myelin/editor/elements/element-type';
import { openTryCanvas, type TryCanvas } from './try-canvas-storage';

vi.mock('@myelin/editor/elements/latex/measure', () => ({
  loadFormulaFonts: async () => {},
  measureFormula: () => ({ width: 10, height: 10, top: 0 }),
}));
vi.mock('@myelin/editor/canvas-core', async (load) => ({
  ...(await load<object>()),
  // The test setup has loaded it; Node can't fetch it by URL.
  loadCanvasCore: async () => {},
}));

function addText({ document }: TryCanvas, text: string): void {
  document.add(ElementType.TEXT, crypto.randomUUID(), {
    offsetX: 0,
    offsetY: 0,
    scaleX: 1,
    scaleY: 1,
    text,
  });
}

const texts = ({ document }: TryCanvas) =>
  document.elements.map((element) => element.get('text')).sort();

describe('openTryCanvas', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('restores the canvas and its media after a reload', async () => {
    const first = await openTryCanvas();
    addText(first, 'hello');
    const bytes = new Uint8Array([1, 2, 3]);
    const digest = first.document.media.put(bytes);
    addText(first, 'with media');
    first.close();

    const second = await openTryCanvas();
    expect(texts(second)).toEqual(['hello', 'with media']);
    expect(await second.document.media.load(digest)).toEqual(bytes);
    second.close();
  });

  it('shares edits between new tabs and keeps both after a reload', async () => {
    const [a, b] = await Promise.all([openTryCanvas(), openTryCanvas()]);
    addText(a, 'from a');
    addText(b, 'from b');
    await vi.waitFor(() => {
      expect(texts(a)).toEqual(['from a', 'from b']);
      expect(texts(b)).toEqual(['from a', 'from b']);
    });
    a.close();
    b.close();

    const reloaded = await openTryCanvas();
    expect(texts(reloaded)).toEqual(['from a', 'from b']);
    reloaded.close();
  });

  it('still opens a canvas when the browser blocks storage', async () => {
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new Error('blocked');
      },
    });
    const canvas = await openTryCanvas();
    addText(canvas, 'unsaved');
    expect(texts(canvas)).toEqual(['unsaved']);
    canvas.close();
  });
});
