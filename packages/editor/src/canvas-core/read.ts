import { loadCanvasCore } from '.';
import { CanvasDocument, type DocumentHost } from './document';

const HOST: DocumentHost = {
  device: 'reader',
  media: {
    get: () => undefined,
    put: () => '',
    load: async () => null,
    onArrival: () => {},
  },
  measureFormula: () => ({ width: 1, height: 1, top: 0 }),
};

/**
 * Opens a stored canvas only for `read`, without its media and the sizes of formulas. Null when there
 * are no bytes.
 */
export async function readCanvas<T>(
  bytes: Uint8Array | null,
  read: (document: CanvasDocument) => T,
): Promise<T | null> {
  if (!bytes?.length) {
    return null;
  }
  await loadCanvasCore();
  const document = new CanvasDocument(bytes, HOST);
  try {
    return read(document);
  } finally {
    document.close();
  }
}
