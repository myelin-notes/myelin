import { describe, expect, it, vi } from 'vitest';
import { runShutdownTasks } from '@/lib/shutdown-tasks';
import {
  canvasWith,
  nativeCanvasTarget,
  writeFormula,
} from '@/test/native-canvas-target';
import { NoteSession } from './session';

describe('NoteSession', () => {
  it('fires local change listeners for edits and ignores repository updates', async () => {
    const native = nativeCanvasTarget();
    const session = await NoteSession.open('note', native.target);
    const listener = vi.fn();
    const unsubscribe = session.subscribeLocalChanges(listener);
    writeFormula(session.document, 'local');
    session.document.applyRemote(await canvasWith('remote'));
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    writeFormula(session.document, 'unheard');
    expect(listener).toHaveBeenCalledOnce();
    await session.close();
  });

  it('persists delete-only canvas edits and marks them saved after checkpointing', async () => {
    const native = nativeCanvasTarget(await canvasWith('x'));
    const session = await NoteSession.open('note', native.target);
    session.document.remove([...session.document.order]);
    expect(session.hasUnsyncedChanges()).toBe(true);
    expect(await session.save()).toBe(true);
    expect(native.formulas()).toEqual([]);
    expect(session.hasUnsyncedChanges()).toBe(false);
    expect(native.target.flushDocument).toHaveBeenCalledWith('note');
    expect(await session.save()).toBe(false);
    await session.close();
  });

  it('waits for persistence before save and close checkpoint without sending edits twice', async () => {
    const native = nativeCanvasTarget();
    const persist =
      native.target.persistDocumentUpdate.getMockImplementation()!;
    let resolve!: () => void;
    const gate = new Promise<void>((done) => {
      resolve = done;
    });
    native.target.persistDocumentUpdate.mockImplementationOnce(
      async (...args) => {
        await gate;
        return persist(...args);
      },
    );
    const session = await NoteSession.open('note', native.target);
    let saving!: () => void;
    const started = new Promise<void>((done) => {
      saving = done;
    });
    session.subscribeStatus((status) => {
      if (status.phase === 'pushing') {
        saving();
      }
    });
    writeFormula(session.document, 'queued');
    const save = session.save();
    const close = session.close();
    await started;
    expect(native.target.flushDocument).not.toHaveBeenCalled();
    resolve();
    await Promise.all([save, close]);
    expect(native.formulas()).toEqual(['queued']);
    expect(native.target.persistDocumentUpdate).toHaveBeenCalledOnce();
    expect(session.hasUnsyncedChanges()).toBe(false);
    expect(native.target.flushDocument).toHaveBeenCalledTimes(2);
  });

  it('saves an edit whose media is still being stored when the app quits', async () => {
    const native = nativeCanvasTarget();
    let stored!: () => void;
    const storeMedia = () =>
      new Promise<string>((done) => {
        stored = () => done('');
      });
    const session = await NoteSession.open('note', {
      ...native.target,
      storeMedia,
    });
    session.canvas.media.put(new Uint8Array([1, 2, 3]));
    writeFormula(session.document, 'with media');
    const quitting = runShutdownTasks();
    setTimeout(stored, 20);
    await quitting;
    expect(native.formulas()).toEqual(['with media']);
    await session.close();
  });
});
