import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveStroke, PenOptions } from '@myelin/editor/canvas-core';
import type { DrawableCanvas } from '@myelin/editor/drawable-canvas';
import { InkElement } from '@myelin/editor/elements/ink-element';
import { testDocument } from '@myelin/editor/test/canvas-document';
import { UserPrefs } from '@myelin/editor/user-prefs';
import type { HandwritingStroke } from '@/platform/tauri/handwriting';
import { HandwritingIndex } from './handwriting';

// isPro() short-circuits to true in dev, which is what vitest runs as.
vi.mock('@myelin/shared/env', () => ({ IS_DEV: false }));

const recognizeHandwriting =
  vi.fn<(blocks: HandwritingStroke[][]) => Promise<string[]>>();
vi.mock('@/platform/tauri/handwriting', () => ({
  recognizeHandwriting: (blocks: HandwritingStroke[][]) =>
    recognizeHandwriting(blocks),
}));

const document = testDocument();

// A 20-unit-tall vertical stroke, like one letter.
function letter(x: number, y: number): InkElement {
  const pen = new PenOptions(2, false, 0, false, false);
  const stroke = new LiveStroke(pen, 0.5);
  stroke.point(x, y, 0.5, 1, false);
  stroke.point(x, y + 20, 0.5, 1, false);
  const id = document.addStroke(stroke, 0x000000ff)!;
  const element = new InkElement(id);
  element.bindRecord(document.record(id)!);
  return element;
}

function canvasOf(...elements: InkElement[]): DrawableCanvas {
  return { elements, document } as unknown as DrawableCanvas;
}

function storeWith(saved: Record<string, string> = {}) {
  return {
    loadHandwritingText: vi.fn(async () => saved),
    saveHandwritingText: vi.fn(
      async (_id: string, _texts: Record<string, string>) => {},
    ),
  };
}

describe('HandwritingIndex', () => {
  beforeEach(() => {
    recognizeHandwriting.mockReset();
    UserPrefs.set('plan', 'pro');
  });

  it('recognizes nothing without Pro', async () => {
    UserPrefs.set('plan', 'free');

    await expect(
      new HandwritingIndex(storeWith(), 'note').collect(canvasOf(letter(0, 0))),
    ).resolves.toEqual([]);
    expect(recognizeHandwriting).not.toHaveBeenCalled();
  });

  it('recognizes a paragraph as one block and only re-sends new ink', async () => {
    const paragraph = [
      letter(0, 0),
      letter(10, 0),
      // Next word, then next line.
      letter(28, 0),
      letter(0, 35),
    ];
    const farNote = letter(500, 0);
    recognizeHandwriting
      .mockResolvedValueOnce(['first para'])
      .mockResolvedValueOnce(['far note']);
    const index = new HandwritingIndex(storeWith(), 'note');

    const first = await index.collect(canvasOf(...paragraph, farNote));

    expect(recognizeHandwriting.mock.calls[0][0][0]).toHaveLength(4);
    expect(
      first.map(({ text, selectUuids }) => ({ text, selectUuids })),
    ).toEqual([
      {
        text: 'first para',
        selectUuids: paragraph.map((stroke) => stroke.uuid),
      },
      { text: 'far note', selectUuids: [farNote.uuid] },
    ]);

    const added = letter(0, 500);
    recognizeHandwriting.mockResolvedValueOnce(['new ink']);
    const second = await index.collect(canvasOf(...paragraph, farNote, added));

    const [sentBlocks] = recognizeHandwriting.mock.calls[2];
    expect(sentBlocks).toEqual([[{ points: [0, 500, 0, 520], width: 2 }]]);
    expect(second.map((source) => source.text)).toEqual([
      'first para',
      'far note',
      'new ink',
    ]);
  });

  it('reuses text saved by an earlier launch and drops erased blocks', async () => {
    const kept = letter(0, 0);
    const erased = letter(500, 0);
    const firstLaunch = storeWith();
    recognizeHandwriting
      .mockResolvedValueOnce(['kept'])
      .mockResolvedValueOnce(['erased']);
    await new HandwritingIndex(firstLaunch, 'note').collect(
      canvasOf(kept, erased),
    );
    const [[, saved]] = firstLaunch.saveHandwritingText.mock.calls;

    const relaunch = storeWith(saved);
    const sources = await new HandwritingIndex(relaunch, 'note').collect(
      canvasOf(kept),
    );

    expect(recognizeHandwriting).toHaveBeenCalledTimes(2);
    expect(sources.map((source) => source.text)).toEqual(['kept']);
    expect(
      Object.values(relaunch.saveHandwritingText.mock.calls[0][1]),
    ).toEqual(['kept']);
  });

  it('streams each block as it arrives and shares calls between passes', async () => {
    let finishSecond = (_texts: string[]) => {};
    recognizeHandwriting.mockResolvedValueOnce(['first']).mockReturnValueOnce(
      new Promise((resolve) => {
        finishSecond = resolve;
      }),
    );
    const canvas = canvasOf(letter(0, 0), letter(500, 0));
    const index = new HandwritingIndex(storeWith(), 'note');
    const streamed: string[] = [];

    const find = index.collect(canvas, (found) =>
      streamed.push(...found.map((source) => source.text ?? '')),
    );
    await vi.waitFor(() => expect(streamed).toEqual(['first']));
    const background = index.collect(canvas);
    finishSecond(['second']);

    await Promise.all([find, background]);
    expect(streamed).toEqual(['first', 'second']);
    expect(recognizeHandwriting).toHaveBeenCalledTimes(2);
  });

  it('returns no sources when the platform has no recognizer', async () => {
    recognizeHandwriting.mockRejectedValueOnce(new Error('unavailable'));

    await expect(
      new HandwritingIndex(storeWith(), 'note').collect(canvasOf(letter(0, 0))),
    ).resolves.toEqual([]);
  });
});
