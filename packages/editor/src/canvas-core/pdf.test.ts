import { beforeEach, expect, it, vi } from 'vitest';
import {
  getCanvasStyle,
  hasCanvasStyleOverride,
  setCanvasStyle,
} from '../canvas-style';
import {
  copyOfSnapshot,
  parseCanvasClipboardSnapshot,
  serializeCanvasClipboardSnapshot,
  snapshotOfCopy,
} from '../clipboard/snapshot';
import type { AnchorableElement } from '../elements/anchorable-element';
import { getElementDescriptor } from '../elements/element-descriptors';
import { ElementType } from '../elements/element-type';
import { InkElement } from '../elements/ink-element';
import { PdfElement } from '../elements/pdf';
import { ShapeElement } from '../elements/shape-element';
import { getPdfDocumentPageSizes, openPdfDocument } from '../pdf-renderer';
import { testDocument, testHost } from '../test/canvas-document';
import { CoreAnchoring } from './anchoring';
import { CoreCanvasStore } from './store';

vi.mock('../pdf-renderer', async () => ({
  ...(await vi.importActual<typeof import('../pdf-renderer')>(
    '../pdf-renderer',
  )),
  getPdfDocumentPageSizes: vi.fn(),
  getPdfPageTexts: vi.fn(async () => ['first', 'second', 'third']),
  openPdfDocument: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(openPdfDocument).mockResolvedValue({
    numPages: 3,
    loadingTask: { destroy: async () => {} },
  } as never);
  vi.mocked(getPdfDocumentPageSizes).mockImplementation(async () => SIZES);
});

const FILE = new Uint8Array([1, 2, 3]);
const SIZES = [100, 200, 300].map((h) => ({ w: 400, h }));

function open(bytes: Uint8Array | null, files = new Map<string, Uint8Array>()) {
  const document = testDocument(bytes, testHost(crypto.randomUUID(), files));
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
    onElementRemoved: () => {},
  });
  store.hydrate();
  return { document, store, files };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

/** A three-page PDF at the origin with a shape on its second page. */
async function withPdf() {
  const canvas = open(null);
  const { document, store } = canvas;
  const pdf = store.addElement((uuid) => new PdfElement(uuid));
  pdf.setInitialPdfData(FILE, 'deck.pdf', SIZES);
  const shape = store.addElement((uuid) => {
    const style = { color: '#ff0000', size: 2 };
    const element = new ShapeElement(uuid, 'rect', [0, 0, 20, 10], style);
    element.setOffset(50, 150);
    return element;
  });
  const [, second] = document.pdfPages(pdf.uuid);
  document.edit((core) => core.anchorToPdf(shape.uuid, pdf.uuid, second.id));
  document.endStep();
  await settled();
  return { ...canvas, pdf, shape };
}

const page = (pdf: PdfElement) =>
  pdf as unknown as {
    insertBlankPage(at: number): void;
    deletePage(at: number): void;
  };
const heights = (pdf: PdfElement) =>
  Array.from({ length: pdf.pageCount }, (_, i) => pdf.getPageBounds(i)?.height);

it('inserts and deletes PDF pages, with what is on them, and undoes each in one step', async () => {
  const { document, store, pdf, shape, files } = await withPdf();
  expect(shape.pageAnchor).toMatchObject({ frameId: pdf.uuid, page: 1 });
  const top = shape.boundingBox.top;

  page(pdf).insertBlankPage(1);
  document.endStep();
  expect(heights(pdf)).toEqual([100, 100, 200, 300]);
  expect(shape.boundingBox.top).toBeGreaterThan(top + 100);

  const other = open(document.encode(), files);
  const there = other.store.getElementByUuid(pdf.uuid) as PdfElement;
  expect(heights(there)).toEqual([100, 100, 200, 300]);
  // The inserted page has the document's own id by now.
  page(there).deletePage(1);
  document.applyRemote(other.document.takeUpdate() as Uint8Array);
  expect(heights(pdf)).toEqual([100, 200, 300]);

  page(pdf).deletePage(1);
  document.endStep();
  expect(heights(pdf)).toEqual([100, 300]);
  expect(store.getElementByUuid(shape.uuid)).toBeNull();
  store.undo();
  expect(heights(pdf)).toEqual([100, 200, 300]);
  expect(store.getElementByUuid(shape.uuid)?.boundingBox.top).toBeCloseTo(top);
});

it('keeps ink in the margin of a PDF page with that page', async () => {
  const { document, store, pdf } = await withPdf();
  const anchoring = new CoreAnchoring(
    { elements: store.elements, transact: store.transact.bind(store) } as never,
    document,
  );
  const draw = (x: number, y: number) => {
    const pen = store.startStroke({
      color: '#ff0000',
      size: 2,
      stabilization: 0,
      pressure: false,
      dashed: false,
    });
    const points = [0, 10, 20].map((d) => ({ x: x + d, y: y + d }));
    for (const point of points) {
      pen.add(point, 0.5, 1);
    }
    const ink = pen.finish() as InkElement;
    anchoring.autoAnchorStroke(ink, points);
    return ink;
  };
  const second = pdf.getPageBounds(1) as DOMRect;
  const margin = draw(second.right + 20, second.top + 50);
  expect(margin.pageAnchor).toMatchObject({ frameId: pdf.uuid, page: 1 });
  expect(draw(second.right + 1000, second.top).pageAnchor).toBeNull();

  const start = margin.boundingBox;
  pdf.setOffset(50, 10);
  pdf.setScale(2, 2);
  document.settle();
  const box = margin.boundingBox;
  expect(box.x).toBeCloseTo(50 + start.x * 2, 0);
  expect(box.y).toBeCloseTo(10 + start.y * 2, 0);
  expect(box.width).toBeCloseTo(start.width * 2, 0);

  const first = pdf.getPageBounds(0) as DOMRect;
  margin.translate(0, first.top + 20 - box.top);
  anchoring.finishTransform([margin]);
  expect(margin.pageAnchor).toMatchObject({ page: 0 });
  margin.translate(2000, 0);
  anchoring.finishTransform([margin]);
  expect(margin.pageAnchor).toBeNull();
});

it('keeps a PDF page when something locked is on it', async () => {
  const { store, pdf, shape } = await withPdf();
  shape.setLocked(true);
  page(pdf).deletePage(1);
  expect(heights(pdf)).toEqual([100, 200, 300]);
  expect(store.getElementByUuid(shape.uuid)).toBe(shape);
});

it('stores the text of a PDF once, for search on any device', async () => {
  const { document, pdf, files } = await withPdf();
  const texts = (element: PdfElement) =>
    element.getCanvasSearchContent()?.kind === 'pdf'
      ? (
          element.getCanvasSearchContent() as { pages: { text: string }[] }
        ).pages.map(({ text }) => text)
      : [];
  expect(texts(pdf)).toEqual(['first', 'second', 'third']);
  const other = open(document.encode(), files);
  const there = other.store.getElementByUuid(pdf.uuid) as PdfElement;
  expect(texts(there)).toEqual(['first', 'second', 'third']);
  await settled();
  expect(other.document.takeUpdate()).toBeUndefined();
});

it('leaves a deleted page deleted, and writes nothing, when the PDF is opened again', async () => {
  const { document, pdf, files } = await withPdf();
  page(pdf).deletePage(1);
  document.endStep();
  vi.mocked(openPdfDocument).mockClear();

  const other = open(document.encode(), files);
  await settled();

  expect(openPdfDocument).toHaveBeenCalledOnce();
  const there = other.store.getElementByUuid(pdf.uuid) as PdfElement;
  expect(heights(there)).toEqual([100, 300]);
  expect(other.document.takeUpdate()).toBeUndefined();
});

const found = (pdf: PdfElement) => {
  const content = pdf.getCanvasSearchContent();
  return content?.kind === 'pdf'
    ? content.pages.map((p) => [p.position, p.bounds.height, p.text])
    : [];
};

it('searches the pages of a PDF where they are now, without the deleted ones', async () => {
  const { document, pdf, files } = await withPdf();
  page(pdf).insertBlankPage(0);
  page(pdf).deletePage(2);
  document.endStep();
  const left = [
    [1, 100, 'first'],
    [2, 300, 'third'],
  ];
  expect(found(pdf)).toEqual(left);

  const other = open(document.encode(), files);
  const there = other.store.getElementByUuid(pdf.uuid) as PdfElement;
  expect(found(there)).toEqual(left);

  document.undo();
  other.document.applyRemote(document.takeUpdate() as Uint8Array);
  expect(found(there).map(([, , text]) => text)).toEqual([
    'first',
    'second',
    'third',
  ]);
});

it('pastes a copy with its files into another canvas, as one undo step', async () => {
  const { store, pdf, shape } = await withPdf();
  const copy = store.copy([pdf, shape]);
  const box = { x: 0, y: 0, width: 400, height: 600 };
  const payload = serializeCanvasClipboardSnapshot(
    snapshotOfCopy(copy as NonNullable<typeof copy>, 'note', box),
  );
  const target = open(null);
  const snapshot = parseCanvasClipboardSnapshot(payload);
  const ids = target.store.paste(
    copyOfSnapshot(snapshot as NonNullable<typeof snapshot>),
    { x: 1000, y: 0 },
  );
  const [first, second] = ids.map(
    (id) => target.store.getElementByUuid(id) as AnchorableElement,
  );
  expect(first).toBeInstanceOf(PdfElement);
  expect(first.boundingBox.x).toBe(1000);
  expect(second.boundingBox.x).toBeCloseTo(shape.boundingBox.x + 1000);
  expect(second.pageAnchor).toBeNull();
  expect([...target.files.values()]).toEqual([FILE]);
  expect(ids).not.toContain(pdf.uuid);
  target.store.undo();
  expect(target.store.elements).toEqual([]);
});

it('keeps the look of a canvas, with its picture, for other devices', async () => {
  const { document, files } = open(null);
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);
  const image = {
    src: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
    width: 64,
    height: 32,
  };
  const style = document.canvasStyle;
  setCanvasStyle(style, { pattern: 'image', image });
  setCanvasStyle(style, {
    backgroundColorMode: 'custom',
    backgroundColor: '#fafafa',
  });

  const other = open(document.encode(), files).document.canvasStyle;
  expect(getCanvasStyle(other)).toEqual({
    ...getCanvasStyle(null),
    pattern: 'image',
    image,
    backgroundColorMode: 'custom',
    backgroundColor: '#fafafa',
  });
  other.clear();
  expect(hasCanvasStyleOverride(other)).toBe(false);

  const src = 'data:image/svg+xml;base64,PHN2Zy8+';
  setCanvasStyle(style, { image: { ...image, src } });
  const unsafe = open(document.encode(), files).document.canvasStyle;
  expect(getCanvasStyle(unsafe).image).toBeNull();
});
