import { mediaDigest } from '../canvas-core';
import { CanvasDocument, type DocumentHost } from '../canvas-core/document';
import { CoreCanvasStore } from '../canvas-core/store';
import type { PenStroke, PenStyle } from '../canvas-store';
import type { DrawableCanvas } from '../drawable-canvas';
import type { ElementRecord } from '../element-record';
import type { DrawableElement } from '../elements/drawable-element';
import { getElementDescriptor } from '../elements/element-descriptors';
import { Ruler } from '../ruler';

/** Keeps media in `files`; every formula measures the same. */
export function testHost(
  device = 'test',
  files = new Map<string, Uint8Array>(),
): DocumentHost {
  return {
    device,
    media: {
      get: (digest) => files.get(digest),
      put: (data) => {
        const digest = mediaDigest(data);
        files.set(digest, data);
        return digest;
      },
      load: async (digest) => files.get(digest) ?? null,
      onArrival: () => {},
    },
    measureFormula: () => ({ width: 10, height: 10, top: 0 }),
  };
}

export function testDocument(
  bytes: Uint8Array | null = null,
  host = testHost(),
): CanvasDocument {
  return new CanvasDocument(bytes, host);
}

/** The elements of `document`, each bound to its record like on a canvas. */
export function testStore(document = testDocument()) {
  const removed: DrawableElement[] = [];
  const bind = (element: DrawableElement, record: ElementRecord) => {
    element.bindRecord(record);
    element.bindDocument(document);
  };
  const store = new CoreCanvasStore({
    document,
    createElement: (record, uuid) => {
      const element = getElementDescriptor(record.type)?.create(uuid) ?? null;
      if (element) {
        bind(element, record);
      }
      return element;
    },
    initializeElement: bind,
    onChange: () => {},
    onRemoteChange: () => {},
    onElementRemoved: (element) => removed.push(element),
  });
  store.hydrate();
  return { document, store, removed };
}

/** Enough of a canvas for the tools, over a real document. */
export function testCanvas(document = testDocument(), zoom = 1) {
  const { store, removed } = testStore(document);
  const strokes: PenStroke[] = [];
  const canvas = {
    get elements() {
      return store.elements;
    },
    addElement: store.addElement.bind(store),
    removeElement: (element: DrawableElement) =>
      store.deleteElements([element]),
    startStroke: (style: PenStyle) => {
      const stroke = store.startStroke(style);
      strokes.push(stroke);
      return stroke;
    },
    transact: store.transact.bind(store),
    endStep: store.endStep.bind(store),
    erase: store.erase.bind(store),
    ruler: new Ruler(),
    viewport: { zoom },
  } as unknown as DrawableCanvas;
  return { document, store, canvas, removed, strokes };
}

/** What `document` holds, as another device would read it. */
export function reopened(document: CanvasDocument): DrawableElement[] {
  return testStore(testDocument(document.encode())).store.elements;
}
