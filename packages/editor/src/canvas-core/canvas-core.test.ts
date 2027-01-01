import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import type { CanvasChange } from './change';
import {
  Canvas,
  initSync,
  LiveStroke,
  PenOptions,
  UndoResult,
} from './generated/canvas_wasm.js';

beforeAll(() => {
  const wasm = new URL('./generated/canvas_wasm_bg.wasm', import.meta.url);
  initSync({ module: readFileSync(wasm) });
});

function take(canvas: Canvas): Uint8Array {
  const update = canvas.takeUpdate();
  if (!update) {
    throw new Error('expected an update');
  }
  return update;
}

it('restores a reloaded webview from the updates sent before it died', () => {
  const webview = new Canvas(undefined, 'device');
  const saved = new Canvas(webview.encode(), 'device');

  webview.addLayer();
  webview.addLayer();
  saved.applyRemote(take(webview));
  expect(webview.takeUpdate()).toBeUndefined();

  webview.undoBoundary();
  webview.addLayer();
  expect(webview.undo(false)).toBe(UndoResult.Applied);
  saved.applyRemote(take(webview));

  const reloaded = new Canvas(saved.encode(), 'device');
  expect(reloaded.layerIds()).toEqual(webview.layerIds());
  expect(reloaded.layerIds()).toHaveLength(2);
  expect(reloaded.takeUpdate()).toBeUndefined();
});

it('leaves a peer’s edit out of the outgoing updates and of undo', () => {
  const local = new Canvas(undefined, 'a');
  const peer = new Canvas(local.encode(), 'b');
  peer.addLayer();
  local.applyRemote(take(peer));

  expect(local.takeUpdate()).toBeUndefined();
  expect(local.undo(false)).toBe(UndoResult.Empty);
  expect(local.layerIds()).toHaveLength(1);
});

it('refuses a legacy document and keeps working', () => {
  const open = new Canvas(undefined, 'a');
  expect(() => new Canvas(new Uint8Array([0, 0]), 'a')).toThrow();
  open.addLayer();
  expect(open.layerIds()).toHaveLength(1);
});

it('stores the line that was under the pen', () => {
  const canvas = new Canvas(undefined, 'a');
  const layer = canvas.addLayer();
  const stroke = new LiveStroke(new PenOptions(8, true, 5, false, false), 0.5);
  for (let i = 0; i <= 80; i++) {
    stroke.point(i * 3, 40 * Math.sin(i / 6), 0.6, 1, false);
  }
  const live = stroke.outline(0.05).takePoints();
  const id = canvas.commitStroke(layer, stroke, 0xef4444ff);
  const change: CanvasChange = JSON.parse(canvas.takeChange() ?? '');
  const copy = new Canvas(canvas.encode(), 'b');
  const stored = copy
    .strokeOutline(id ?? '', 0.05)
    ?.takePoints() as Float32Array;

  // The end may still catch up with the pointer when it lifts; nothing before it may move.
  const distance = (x: number, y: number) => {
    let nearest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < stored.length; i += 2) {
      const j = (i + 2) % stored.length;
      const [ax, ay] = [stored[i], stored[i + 1]];
      const [dx, dy] = [stored[j] - ax, stored[j + 1] - ay];
      const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
      const t = Math.min(1, Math.max(0, along));
      nearest = Math.min(nearest, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return nearest;
  };
  let moved = 0;
  for (let i = 0; i < live.length; i += 2) {
    if (live[i] < 225) {
      moved = Math.max(moved, distance(live[i], live[i + 1]));
    }
  }
  expect(change.orders).toEqual([{ layer, at: 0, remove: 0, insert: [id] }]);
  expect(change.colors).toEqual([[expect.any(Number), 0xef4444ff]]);
  expect(canvas.takeChange()).toBeUndefined();
  expect(live.length).toBeGreaterThan(40);
  expect(moved).toBeLessThan(0.3);
});
