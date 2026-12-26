import { mediaDigest } from '../canvas-core';
import { CanvasDocument, type DocumentHost } from '../canvas-core/document';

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
