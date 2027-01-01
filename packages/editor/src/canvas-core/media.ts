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

const MEDIA_TYPES: [RegExp, string][] = [
  [/^\x89PNG/, 'image/png'],
  [/^\xff\xd8\xff/, 'image/jpeg'],
  [/^GIF8/, 'image/gif'],
  [/^RIFF....WEBP/s, 'image/webp'],
  [/^BM/, 'image/bmp'],
  // AVIF and HEIC images come in the same container as MP4.
  [/^....ftypavi/s, 'image/avif'],
  [/^....ftyp(hei|mif)/s, 'image/heic'],
  [/^....ftyp/s, 'video/mp4'],
  [/^\s*</, 'image/svg+xml'],
];

/** Read from the first bytes, since stored media has no type of its own. */
export function mediaType(bytes: Uint8Array): string {
  const head = String.fromCharCode(...bytes.subarray(0, 64));
  if (head.startsWith('\x1aE\xdf\xa3')) {
    return 'video/webm';
  }
  return (
    MEDIA_TYPES.find(([pattern]) => pattern.test(head))?.[1] ??
    'application/octet-stream'
  );
}
