import { afterEach, describe, expect, it } from 'vitest';
import { codeRunStore } from '../../page-frame/pm/code-block/run-store';
import { reopened, testStore } from '../../test/canvas-document';
import { CodeOutputElement } from './element';

const FRAME = crypto.randomUUID();
const BLOCK = crypto.randomUUID();

function finishRun(text: string): void {
  codeRunStore.start(BLOCK, 'python', () => {});
  codeRunStore.appendItem(BLOCK, { kind: 'line', stream: 'stdout', text });
  codeRunStore.finish(BLOCK, {
    exitCode: 0,
    durationMs: 5,
    error: null,
    cancelled: false,
  });
}

describe('CodeOutputElement detach', () => {
  afterEach(() => codeRunStore.remove(BLOCK));

  it('keeps its output across a re-run and a document reload', () => {
    const { document, store } = testStore();
    const card = store.addElement(
      (uuid) => new CodeOutputElement(uuid, FRAME, BLOCK),
    );
    finishRun('first');
    card.detachFromBlock();
    finishRun('second');

    const [reloaded] = reopened(document) as CodeOutputElement[];

    for (const element of [card, reloaded]) {
      expect(element.blockId).toBe('');
      expect(element.initialFields().savedOutput).toMatchObject({
        language: 'python',
        items: [{ text: 'first' }],
        result: { exitCode: 0 },
      });
    }
  });

  it('relinks to the block when undone', () => {
    const { store } = testStore();
    const card = store.addElement(
      (uuid) => new CodeOutputElement(uuid, FRAME, BLOCK),
    );
    finishRun('first');
    store.endStep();
    store.transact(() => card.detachFromBlock());
    store.undo();

    expect(card.blockId).toBe(BLOCK);
    expect(card.frameUuid).toBe(FRAME);
    expect(card.initialFields().savedOutput).toBeNull();
  });
});
