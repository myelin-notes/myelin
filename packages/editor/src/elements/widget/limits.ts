/** Largest widget HTML accepted, in UTF-8 bytes. It lives inline in the note's Yjs doc. */
export const WIDGET_MAX_HTML_BYTES = 256 * 1024;
/** Largest widget state, in UTF-8 bytes of its JSON. */
export const WIDGET_MAX_STATE_BYTES = 64 * 1024;

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}
