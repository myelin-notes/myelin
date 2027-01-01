import { readFileSync } from 'node:fs';
import { initSync } from '../../packages/editor/src/canvas-core/generated/canvas_wasm.js';

/** Node cannot fetch the module by URL the way the webview does. */
export function initCanvasCore(): void {
  const wasm = new URL(
    '../../packages/editor/src/canvas-core/generated/canvas_wasm_bg.wasm',
    import.meta.url,
  );
  initSync({ module: readFileSync(wasm) });
}
