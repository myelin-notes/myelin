import { expect, it } from 'vitest';
import * as Y from 'yjs';
import type { ElementRecord } from '../element-record';
import { ElementType } from '../elements/element-type';
import { PageFrameElement } from '../elements/page-frame-element';
import { testHost } from '../test/canvas-document';
import type { Fields } from './block-fields';
import { CanvasDocument, type DocumentHost, type InkRecord } from './document';
import { LiveStroke, PenOptions } from './generated/canvas_wasm.js';

/** `MYELIN`, the canvas version and the encoding, before the update. */
const HEADER = 8;

function host(device: string): DocumentHost {
  return {
    ...testHost(device),
    // Another app may measure a formula differently, see the formula test.
    measureFormula: (source) => ({
      width: source.length * 10,
      height: 20,
      top: 2,
    }),
  };
}

function pair(edit: (document: CanvasDocument) => void) {
  const a = new CanvasDocument(null, host('a'));
  edit(a);
  a.endStep();
  const b = new CanvasDocument(a.encode(), host('b'));
  a.takeUpdate();
  const exchange = () => {
    const [fromA, fromB] = [a.takeUpdate(), b.takeUpdate()];
    if (fromB) {
      a.applyRemote(fromB);
    }
    if (fromA) {
      b.applyRemote(fromA);
    }
  };
  return { a, b, exchange };
}

const pose = { offsetX: 10, offsetY: 20, scaleX: 1, scaleY: 1, rotation: 0 };
const box: Fields = {
  ...pose,
  boxWidth: 200,
  boxHeight: 80,
  text: 'hello',
  fontSize: 24,
  color: '#1a1a1a',
};
const shape: Fields = {
  ...pose,
  shapeType: 'triangle',
  geom: [5, 0, 25, 30, -15, 30],
  color: '#ef4444',
  size: 4,
};

function line(document: CanvasDocument, y: number): InkRecord {
  const stroke = new LiveStroke(new PenOptions(8, false, 0, false, false), 0.5);
  for (let x = 0; x <= 200; x += 10) {
    stroke.point(x, y, 0.5, 1, false);
  }
  const id = document.addStroke(stroke, 0xef4444ff) ?? '';
  return document.record(id) as InkRecord;
}

it('stores a slow drag of ink without drifting, as one undo step', () => {
  const { a, b, exchange } = pair((document) => line(document, 50));
  const id = a.order[0];
  const ink = a.record(id) as InkRecord;
  for (let step = 1; step <= 200; step++) {
    ink.write({ offsetX: step * 0.03, offsetY: step * -0.01 });
    if (step % 20 === 0) {
      a.settle();
    }
  }
  a.endStep();
  exchange();
  const moved = (b.record(id) as InkRecord).samples();
  expect(Math.abs(moved[0] - 6)).toBeLessThan(0.05);
  expect(Math.abs(moved[1] - 48)).toBeLessThan(0.05);
  expect(Math.abs(ink.samples()[0])).toBeLessThan(0.05);

  expect(a.undo()).toBe('applied');
  expect(ink.get('offsetX')).toBe(0);
  expect(ink.samples()[1]).toBeCloseTo(50, 1);
  expect(a.undo()).toBe('applied');
  expect(a.order).toEqual([]);
});

it('keeps both devices’ edits of different fields of one element', () => {
  const { a, b, exchange } = pair((document) =>
    document.add(ElementType.SHAPE, crypto.randomUUID(), shape),
  );
  const [id] = a.order;
  const synced: string[][] = [];
  b.onChange((change) => synced.push(...change.synced.values()));
  a.record(id)?.write({ color: '#3b82f6' });
  // Shapes read back with another local origin than they were added with, so move by a distance.
  const from = b.record(id)?.get('offsetX') as number;
  b.record(id)?.write({ offsetX: from + 100 });
  exchange();
  for (const document of [a, b]) {
    const record = document.record(id);
    expect(record?.get('color')).toBe('#3b82f6');
    expect(
      (record?.get('offsetX') as number) + (record?.get('geom') as number[])[0],
    ).toBeCloseTo(115, 3);
  }
  // The color change must not reset where the element is being dragged.
  expect(synced).toEqual([['color']]);
});

it('shows a locked element as it is stored after a refused edit', () => {
  const { a, b, exchange } = pair((document) =>
    document.add(ElementType.TEXT, crypto.randomUUID(), box),
  );
  const [id] = a.order;
  b.record(id)?.write({ locked: true });
  const synced: string[][] = [];
  a.onChange((change) => synced.push(...change.synced.values()));
  exchange();
  expect(a.record(id)?.get('locked')).toBe(true);
  a.record(id)?.write({ offsetX: 500 });
  expect(a.record(id)?.get('offsetX')).toBe(10);
  expect(synced).toEqual([['locked'], ['offsetX']]);
});

it('does not rewrite another app’s formula size when it is only moved', () => {
  const { a } = pair((document) => {
    document.add(ElementType.LATEX, crypto.randomUUID(), {
      ...pose,
      latex: 'x^2',
    });
  });
  const [id] = a.order;
  a.edit((core) => core.editBlock(id, '{"rect":[10,22,31.5,19.25]}'));
  a.record(id)?.write({ offsetX: 15 });
  const reopened = new CanvasDocument(a.encode(), host('c')).record(id);
  expect(reopened?.get('scaleX')).toBeCloseTo(31.5 / 30, 5);
  expect(reopened?.get('scaleY')).toBeCloseTo(19.25 / 20, 5);
  expect(reopened?.get('offsetX')).toBe(15);
});

it('brings back the text of a deleted page with undo', () => {
  const document = new CanvasDocument(null, host('a'));
  const id = crypto.randomUUID();
  document.add(ElementType.PAGE_FRAME, id, {
    ...pose,
    ...new PageFrameElement(id).initialFields(),
  });
  const node = { kind: { type: 'paragraph' }, runs: [{ text: 'kept' }] };
  const insert = [{ op: 'insert', node: 0, data: { ...node, spacing: null } }];
  document.edit((core) => core.editPage(id, JSON.stringify(insert)));
  document.endStep();
  expect(document.page(id).doc.textContent).toBe('kept');

  document.remove([id]);
  document.endStep();
  expect(document.order).toEqual([]);
  document.undo();

  expect(document.order).toEqual([id]);
  expect(document.page(id).doc.textContent).toBe('kept');
});

it('keeps what background work stores out of undo', () => {
  const document = new CanvasDocument(null, host('a'));
  const add = (type: ElementType, fields: Fields) =>
    document.add(type, crypto.randomUUID(), { ...pose, ...fields });
  const audio = add(ElementType.AUDIO, {
    audioData: new Uint8Array([1, 2, 3]),
    fileName: 'talk.m4a',
    mimeType: 'audio/mp4',
    duration: 1,
  });
  const widget = add(ElementType.WIDGET, { html: '<p></p>' });
  document.endStep();
  widget.write({ offsetX: 500 });
  document.endStep();

  const saved = (record: ElementRecord) =>
    new CanvasDocument(document.encode(), host('b')).record(
      record.get('uuid') as string,
    );
  audio.write({ transcribingPeerId: 'a' });
  widget.write({ state: '{"count":1}' });
  document.undo();
  expect(widget.get('offsetX')).toBe(10);
  expect(saved(widget)?.get('state')).toBe('{"count":1}');
  expect(saved(audio)?.get('transcribingPeerId')).toBe('a');

  const transcript = [{ startSeconds: 0, endSeconds: 1, text: 'hello' }];
  audio.write({ transcriptSegments: transcript });
  document.undo(true);
  document.undo();
  expect(saved(audio)?.get('transcriptSegments')).toEqual(transcript);
});

it('keeps a recording that was locked before it ended, and its transcript', () => {
  const document = new CanvasDocument(null, host('a'));
  const audio = document.add(ElementType.AUDIO, crypto.randomUUID(), pose);
  document.endStep();
  audio.write({ locked: true });
  document.endStep();

  audio.write({
    audioData: new Uint8Array([1, 2, 3]),
    fileName: 'talk.webm',
    mimeType: 'audio/webm',
    duration: 1,
  });
  document.endStep();
  const transcript = [{ startSeconds: 0, endSeconds: 1, text: 'hello' }];
  audio.write({ transcriptSegments: transcript });
  document.endStep();

  // Already transcribed: the first transcript stays, and is what shows.
  audio.write({
    transcriptSegments: [{ startSeconds: 0, endSeconds: 1, text: 'later' }],
  });
  document.endStep();
  expect(audio.get('transcriptSegments')).toEqual(transcript);

  const id = audio.get('uuid') as string;
  const saved = new CanvasDocument(document.encode(), host('b')).record(id);
  expect(saved?.get('fileName')).toBe('talk.webm');
  expect(saved?.get('transcriptSegments')).toEqual(transcript);
});

it('leaves elements out while their layer is hidden', () => {
  const { a, b } = pair((document) =>
    document.add(ElementType.TEXT, crypto.randomUUID(), box),
  );
  const [id] = a.order;
  const changes: string[][] = [];
  b.onChange((change) => changes.push(change.removed, change.added));
  const show = (visible: boolean) => {
    // The native app has layer controls, this one does not.
    const native = new Y.Doc();
    Y.applyUpdate(native, a.encode().subarray(HEADER));
    const before = Y.encodeStateVector(native);
    const layers = native.getMap<Y.Map<unknown>>('layers');
    layers.get(a.core.layerIds()[0])?.set('visible', visible);
    const header = a.encode().subarray(0, HEADER);
    const update = Y.encodeStateAsUpdate(native, before);
    a.applyRemote(Uint8Array.from([...header, ...update]));
    b.applyRemote(Uint8Array.from([...header, ...update]));
  };
  show(false);
  expect(b.order).toEqual([]);
  show(true);
  expect(b.order).toEqual([id]);
  expect(changes).toEqual([[id], [], [], [id]]);
});
