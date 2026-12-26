import { MediaHash } from './generated/canvas_wasm.js';

const PART = 1 << 20;

/** Bytes of images, PDFs and recordings, by SHA-256. The document only stores the digests. */
export interface MediaSource {
  get(digest: string): Uint8Array | undefined;
  /** Returns the digest; the bytes must reach the disk before the document does. */
  put(bytes: Uint8Array): string;
  /** Null when this device does not have the bytes. */
  load(digest: string): Promise<Uint8Array | null>;
  /** Calls `listener` once if the bytes `load` did not find turn up. */
  onArrival(digest: string, listener: () => void): void;
}

export function mediaDigest(bytes: Uint8Array): string {
  const hash = new MediaHash();
  for (let at = 0; at < bytes.length; at += PART) {
    hash.add(bytes.subarray(at, at + PART));
  }
  return hash.finish();
}
