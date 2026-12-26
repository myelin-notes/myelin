import { CanvasDocument, loadCanvasCore } from '@myelin/editor/canvas-core';
import {
  loadFormulaFonts,
  measureFormula,
} from '@myelin/editor/elements/latex/measure';
import type { DocumentSource, VFSNodeId } from '@myelin/editor/sync/types';
import { getOrCreatePeerId } from './identity';
import { type MediaTarget, RepositoryMedia } from './repository-media';

export interface OpenCanvas {
  document: CanvasDocument;
  media: RepositoryMedia;
}

/** Must resolve before `openCanvas`. */
export async function prepareCanvasCore(): Promise<void> {
  await Promise.all([loadCanvasCore(), loadFormulaFonts()]);
}

/**
 * Throws when `bytes` is not a version 1 canvas; without bytes the canvas is new. The caller closes
 * the document, and waits for `media.stored()` before it saves the document.
 */
export function openCanvas(
  target: MediaTarget,
  bytes: Uint8Array | null,
): OpenCanvas {
  const media = new RepositoryMedia(target);
  const document = new CanvasDocument(bytes?.length ? bytes : null, {
    device: getOrCreatePeerId(),
    media,
    measureFormula,
  });
  return { document, media };
}

/** Makes a canvas and returns it as a file, once its media is on disk. */
export async function buildCanvas(
  target: MediaTarget,
  build: (document: CanvasDocument) => void | Promise<void>,
): Promise<Uint8Array> {
  await prepareCanvasCore();
  const { document, media } = openCanvas(target, null);
  try {
    await build(document);
    const bytes = document.encode();
    await media.stored();
    return bytes;
  } finally {
    document.close();
  }
}

/** Opens a saved canvas while `use` runs. A file that is still empty opens as a new canvas. */
export async function withSavedCanvas<T>(
  repository: MediaTarget & DocumentSource,
  nodeId: VFSNodeId,
  use: (canvas: OpenCanvas) => T | Promise<T>,
): Promise<T> {
  const [{ update }] = await Promise.all([
    repository.loadDocument(nodeId),
    prepareCanvasCore(),
  ]);
  const canvas = openCanvas(repository, update);
  try {
    return await use(canvas);
  } finally {
    canvas.document.close();
  }
}
