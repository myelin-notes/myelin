import { describe, expect, it, vi } from 'vitest';
import { noopTransport } from '@myelin/editor/sync/live/transport';
import { saveSessionAndCreateVersion } from '@/pages/canvas/hooks/session-version-history';
import {
  canvasWith,
  formulas,
  nativeCanvasTarget,
  writeFormula,
} from '@/test/native-canvas-target';
import { NoteSession } from './session';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('native editor sessions', () => {
  it('renders edits before acknowledgement, coalesces queued deltas, and keeps history epochs separate', async () => {
    const native = nativeCanvasTarget();
    const gate = deferred();
    const persist = native.persist.getMockImplementation()!;
    native.persist.mockImplementationOnce(async (...args) => {
      await gate.promise;
      return persist(...args);
    });
    const session = await NoteSession.open('note', native.target);
    const send = vi.fn(async (_bytes: Uint8Array) => {});
    const transport = {
      ...noopTransport,
      connected: true,
      send,
      bindRepository: vi.fn(),
    };
    session.setTransport(transport);
    writeFormula(session.document, 'a');
    writeFormula(session.document, 'b');
    writeFormula(session.document, 'c');
    expect(formulas(session.document)).toEqual(['a', 'b', 'c']);
    expect(native.formulas()).toEqual([]);
    await vi.waitFor(() => expect(native.persist).toHaveBeenCalledTimes(1));
    gate.resolve();
    await vi.waitFor(() => expect(native.formulas()).toEqual(['a', 'b', 'c']));
    expect(native.persist).toHaveBeenCalledTimes(2);
    const sessionId = vi.mocked(native.target.subscribeDocument).mock
      .calls[0][2];
    expect(sessionId).toBeTruthy();
    expect(
      native.persist.mock.calls.every((call) => call[3] === sessionId),
    ).toBe(true);
    expect(
      native.persist.mock.calls.every((call) => call[2] === 'original'),
    ).toBe(true);
    expect(transport.bindRepository).toHaveBeenCalledWith('native-handle');
    expect(send.mock.calls.some(([bytes]) => bytes[0] === 1)).toBe(false);
    const versions = { createFileVersionIfDue: vi.fn(async () => null) };
    expect(await saveSessionAndCreateVersion(session, versions)).toBe(true);
    expect(versions.createFileVersionIfDue).toHaveBeenCalledOnce();
    expect(await saveSessionAndCreateVersion(session, versions)).toBe(false);
    expect(versions.createFileVersionIfDue).toHaveBeenCalledOnce();
    await session.close();
  });

  it('retains failed deltas for retry and does not echo incoming peer/cloud updates', async () => {
    const native = nativeCanvasTarget();
    const session = await NoteSession.open('note', native.target);
    // Queued behind the background subscribe, so the session is listening once this resolves.
    await session.pull();
    native.persist.mockRejectedValueOnce(new Error('disk unavailable'));
    let lastError: Error | null = null;
    session.subscribeStatus((status) => {
      lastError = status.lastError;
    });
    writeFormula(session.document, 'first');
    await vi.waitFor(() => expect(lastError?.message).toBe('disk unavailable'));
    writeFormula(session.document, 'second');
    await vi.waitFor(() =>
      expect(native.formulas()).toEqual(['first', 'second']),
    );
    await session.save();
    const update = await canvasWith('peer');
    const calls = native.persist.mock.calls.length;
    native.emit({
      update,
      origin: 'peer',
      generation: 'original',
      replacement: false,
    });
    native.emit({
      update,
      origin: 'repository',
      generation: 'original',
      replacement: false,
    });
    expect(formulas(session.document)).toContain('peer');
    expect(native.persist).toHaveBeenCalledTimes(calls);
    expect(await session.save()).toBe(false);
    await session.close();
  });

  it('opens with the loaded document before the subscription settles', async () => {
    const native = nativeCanvasTarget(await canvasWith('loaded'));
    const gate = deferred();
    const subscribe = native.target.subscribeDocument.getMockImplementation()!;
    native.target.subscribeDocument.mockImplementation(async (...args) => {
      await gate.promise;
      return subscribe(...args);
    });
    const session = await NoteSession.open('note', native.target);
    expect(formulas(session.document)).toEqual(['loaded']);
    gate.resolve();
    await session.close();
  });

  it('catches updates and replacements between initial load and subscription', async () => {
    const native = nativeCanvasTarget();
    const subscribe = native.target.subscribeDocument.getMockImplementation()!;
    const update = await canvasWith('gap update');
    native.target.subscribeDocument.mockImplementation(async (...args) => {
      const off = await subscribe(...args);
      native.receive(update);
      return off;
    });
    const session = await NoteSession.open('note', native.target);
    await vi.waitFor(() =>
      expect(formulas(session.document)).toEqual(['gap update']),
    );
    await session.close();
    native.target.subscribeDocument.mockImplementation(async (...args) => {
      const off = await subscribe(...args);
      native.replace();
      return off;
    });
    const replaced = await NoteSession.open('note', native.target);
    await vi.waitFor(() => expect(replaced.documentReplaced).toBe(true));
    await replaced.close();
  });

  it('invalidates replaced sessions and prevents old edits from being saved on close', async () => {
    const native = nativeCanvasTarget();
    const session = await NoteSession.open('note', native.target);
    await session.pull();
    const replaced = vi.fn();
    session.subscribeReplacement(replaced);
    native.replace();
    native.emit({
      update: null,
      origin: 'local',
      generation: 'replacement',
      replacement: true,
    });
    writeFormula(session.document, 'stale editor');
    expect(replaced).toHaveBeenCalledOnce();
    expect(session.documentReplaced).toBe(true);
    expect(await session.save()).toBe(false);
    await session.close();
    expect(native.persist).not.toHaveBeenCalled();
    expect(native.target.flushDocument).not.toHaveBeenCalled();
  });
});
