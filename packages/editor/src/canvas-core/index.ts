import init from './generated/canvas_wasm.js';
import wasmUrl from './generated/canvas_wasm_bg.wasm?url';

export type * from './change';
export {
  CanvasDocument,
  type CanvasRecord,
  type DocumentHost,
  InkRecord,
} from './document';
export {
  Canvas,
  LiveStroke,
  mediaReferences,
  PenOptions,
} from './generated/canvas_wasm.js';
export { type MediaSource, mediaDigest } from './media';

let loading: Promise<void> | null = null;

/** Must resolve before the first `new Canvas`. Every canvas shares the one instance. */
export function loadCanvasCore(): Promise<void> {
  loading ??= init({ module_or_path: wasmUrl }).then(
    () => undefined,
    (error) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}
