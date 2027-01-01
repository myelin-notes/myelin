import { describe, expect, it } from 'vitest';
import type { CanvasDocument } from '../canvas-core/document';
import type { DrawableCanvas } from '../drawable-canvas';
import type { DrawableElement } from '../elements/drawable-element';
import { FlagElement, resolveFlagType } from '../elements/flag-element';
import { PdfElement } from '../elements/pdf';
import { catalogs } from '../i18n/messages';
import { reopened, testStore } from '../test/canvas-document';
import { FlagTool } from './flag-tool';
import { setToolOption } from './tool';

function makeCanvas() {
  const { document, store } = testStore();
  const canvas = {
    get elements() {
      return store.elements;
    },
    addElement: (factory: (uuid: string) => DrawableElement) =>
      store.addElement(factory),
    transact: (fn: () => void) => store.transact(fn),
    viewport: {
      zoom: 1,
      getPoint: (event: PointerEvent) => ({
        x: event.clientX,
        y: event.clientY,
      }),
    },
    anchoring: { findFrame: () => null },
    resolveFlagType: (id: string) =>
      resolveFlagType(
        [
          { id: 'todo', name: 'To-do', color: '#ef4444' },
          { id: 'review', name: 'Review', color: '#eab308' },
        ],
        id,
      ),
  } as unknown as DrawableCanvas;
  return { canvas, document, store };
}

function click(tool: FlagTool, canvas: DrawableCanvas, x: number, y: number) {
  tool.start(canvas, { clientX: x, clientY: y } as PointerEvent);
  tool.finish(canvas, { clientX: x + 1, clientY: y } as PointerEvent);
}

function savedFlags(document: CanvasDocument) {
  return reopened(document)
    .filter((element) => element instanceof FlagElement)
    .map(({ offset, label, flagTypeId }) => ({ offset, label, flagTypeId }));
}

describe('FlagTool', () => {
  it('saves a clicked flag with its place, page and type', () => {
    const { canvas, document, store } = makeCanvas();
    const pdf = store.addElement((uuid) => new PdfElement(uuid));
    const page = pdf.getPageBounds(0)!;
    const tool = new FlagTool(() => catalogs.en);
    setToolOption(tool, 'flagType', 'review');

    click(tool, canvas, page.x + 10, page.y + 10);
    click(tool, canvas, page.right + 500, page.bottom + 500);
    tool.start(canvas, { clientX: 0, clientY: 0 } as PointerEvent);
    tool.finish(canvas, { clientX: 80, clientY: 80 } as PointerEvent);

    expect(savedFlags(document)).toEqual([
      {
        offset: { x: page.x + 10, y: page.y + 10 },
        label: `${pdf.fileName} · p.1`,
        flagTypeId: 'review',
      },
      expect.objectContaining({ label: '' }),
    ]);
  });

  it('places a deleted active type as the first remaining type', () => {
    const { canvas, document } = makeCanvas();
    const tool = new FlagTool(() => catalogs.en);
    setToolOption(tool, 'flagType', 'deleted');

    click(tool, canvas, 0, 0);

    expect(savedFlags(document)).toEqual([
      expect.objectContaining({ flagTypeId: 'todo' }),
    ]);
  });
});
