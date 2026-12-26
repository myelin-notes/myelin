import { afterEach, describe, expect, it } from 'vitest';
import { codeRunStore } from '../../page-frame/pm/code-block/run-store';
import { YElementRecord } from '../../y-element-record';
import { YDocManager } from '../../ydoc-manager';
import { ElementType } from '../element-type';
import { CodeOutputElement } from './element';

function finishRun(text: string): void {
  codeRunStore.start('block', 'python', () => {});
  codeRunStore.appendItem('block', { kind: 'line', stream: 'stdout', text });
  codeRunStore.finish('block', {
    exitCode: 0,
    durationMs: 5,
    error: null,
    cancelled: false,
  });
}

function createCard(ydoc: YDocManager): CodeOutputElement {
  const card = new CodeOutputElement('card', 'frame', 'block');
  const { savedOutput: _, ...legacyProps } = card.initialFields();
  card.bindRecord(
    new YElementRecord(
      ydoc.createElementMap(ElementType.CODE_OUTPUT, 'card', legacyProps),
    ),
  );
  return card;
}

describe('CodeOutputElement detach', () => {
  afterEach(() => codeRunStore.remove('block'));

  it('keeps its output across a re-run and a document reload', () => {
    const ydoc = new YDocManager();
    const card = createCard(ydoc);
    finishRun('first');
    card.detachFromBlock();
    finishRun('second');

    const reloadedDoc = new YDocManager();
    reloadedDoc.applyUpdate(ydoc.encodeState());
    const reloaded = new CodeOutputElement('card');
    reloaded.bindRecord(new YElementRecord(reloadedDoc.elements.get(0)));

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
    const ydoc = new YDocManager();
    const card = createCard(ydoc);
    finishRun('first');
    ydoc.undoManager.stopCapturing();
    ydoc.transact(() => card.detachFromBlock());
    ydoc.undoManager.undo();
    card.syncFromRecord(['frameUuid', 'blockId', 'detached', 'savedOutput']);

    expect(card.blockId).toBe('block');
    expect(card.frameUuid).toBe('frame');
    expect(card.initialFields().savedOutput).toBeNull();
  });
});
