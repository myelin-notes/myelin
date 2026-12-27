import { vi } from 'vitest';
import { Canvas, type CanvasDocument } from '@myelin/editor/canvas-core';
import { ElementType } from '@myelin/editor/elements/element-type';
import type { FileType } from '@myelin/editor/sync/repo/file-types';
import type {
  NativeDocumentChange,
  NativeDocumentSnapshot,
  NativeDocumentTarget,
  NativeDocumentWriteResult,
} from '@/lib/sync/native-document-target';
import { buildCanvas, openCanvas } from '@/lib/sync/open-canvas';
import type { MediaTarget } from '@/lib/sync/repository-media';

const noMedia: MediaTarget = {
  storeMedia: async () => '',
  loadMedia: async () => null,
};

export function writeFormula(document: CanvasDocument, latex: string): string {
  const id = crypto.randomUUID();
  document.add(ElementType.LATEX, id, { latex });
  return id;
}

export function formulas(document: CanvasDocument): unknown[] {
  return document.elements.map((element) => element.get('latex'));
}

export function canvasWith(...latex: string[]): Promise<Uint8Array> {
  return buildCanvas(noMedia, (document) => {
    for (const formula of latex) {
      writeFormula(document, formula);
    }
  });
}

/** The native side of one note, holding a real canvas. */
export function nativeCanvasTarget(bytes?: Uint8Array) {
  const canvas = new Canvas(bytes, 'native');
  let listener: ((change: NativeDocumentChange) => void) | undefined;
  let generation = 'original';
  const snapshot = (): NativeDocumentSnapshot => ({
    update: canvas.encode(),
    stateVector: canvas.stateVector(),
    revision: 'native',
    generation,
  });
  const persist = vi.fn(
    async (
      _id: string,
      update: Uint8Array,
      expected?: string,
      _sourceSession?: string,
    ): Promise<NativeDocumentWriteResult> => {
      if (expected && expected !== generation) {
        throw new Error('Native document replaced');
      }
      canvas.applyRemote(update);
      return { ...snapshot(), accepted: true, changed: true };
    },
  );
  const target = {
    ...noMedia,
    nativeRepositoryHandle: 'native-handle',
    loadDocument: async () => snapshot(),
    pullUpdates: async () => snapshot(),
    persistDocumentUpdate: persist,
    flushDocument: vi.fn(async () => {}),
    subscribeDocument: vi.fn(
      async (
        _id: string,
        callback: (change: NativeDocumentChange) => void,
        _sessionId: string,
      ) => {
        listener = callback;
        return async () => {
          listener = undefined;
        };
      },
    ),
    subscribeData: () => () => {},
    getNode: async () => null,
    createFile: vi.fn(
      async (
        _name: string,
        _fileType: FileType,
        _parentId: string | null,
        _bytes?: Uint8Array,
      ) => 'recovered',
    ),
  } satisfies NativeDocumentTarget;
  return {
    target,
    persist,
    receive: (update: Uint8Array) => canvas.applyRemote(update),
    emit: (change: NativeDocumentChange) => listener?.(change),
    replace: () => {
      generation = 'replacement';
    },
    formulas: () => {
      const { document } = openCanvas(noMedia, canvas.encode());
      try {
        return formulas(document);
      } finally {
        document.close();
      }
    },
  };
}
