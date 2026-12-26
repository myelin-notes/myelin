import init from './generated/canvas_wasm.js';
import wasmUrl from './generated/canvas_wasm_bg.wasm?url';

export type * from './change';
export { CanvasDocument, type DocumentHost } from './document';
export { Canvas, mediaDigest } from './generated/canvas_wasm.js';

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
