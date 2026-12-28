import { describe, expect, it, vi } from 'vitest';
import { CanvasDocument, mediaDigest } from '@myelin/editor/canvas-core';
import { AudioElement } from '@myelin/editor/elements/audio/element';
import { startAudioRecording } from '@myelin/editor/elements/audio/recording';
import { noopTransport } from '@myelin/editor/sync/live/transport';
import {
  preserveCanvasSession,
  registerAudioRecordingShutdownTask,
  releaseCanvasSession,
} from '@/lib/audio-recording-lifecycle';
import { runShutdownTasks } from '@/lib/shutdown-tasks';
import { saveSessionAndCreateVersion } from '@/pages/canvas/hooks/session-version-history';
import {
  canvasWith,
  formulas,
  nativeCanvasTarget,
  writeFormula,
} from '@/test/native-canvas-target';
import { openCanvas } from './open-canvas';
import { NoteSession } from './session';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

vi.mock('@myelin/editor/elements/audio/waveform', () => ({
  decodeAudio: async () => ({ duration: 2, waveform: new Float32Array(4) }),
  drawWaveform: () => {},
}));

describe('native editor sessions', () => {
  it.each([
    'the window closes on a note that is not shown',
    'the note is replaced while it records',
  ])('stores a recording when %s', async (when) => {
    class Recorder {
      static isTypeSupported = () => true;
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
        this.ondataavailable?.({ data: new Blob(['spoken']) });
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    }
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
    });
    vi.stubGlobal('MediaRecorder', Recorder);
    const native = nativeCanvasTarget();
    const files = new Map<string, Uint8Array>();
    native.target.storeMedia = async (bytes: Uint8Array) => {
      const digest = mediaDigest(bytes);
      files.set(digest, bytes);
      return digest;
    };
    const session = await NoteSession.open('note', native.target);
    const element = new AudioElement(crypto.randomUUID(), 'me');
    element.bindRecord(
      session.document.add(element.type, element.uuid, {
        ...element.initialFields(),
      }),
    );
    element.bindDocument(session.document);
    await startAudioRecording(element.uuid, 'tab', 'owner-device', {
      onRecorded: (data, duration, mimeType, waveform) =>
        element.setAudioData(data, 'a.webm', duration, mimeType, waveform),
      onTranscribed: () => {},
      onTranscriptionClaimed: () => {},
      onTranscriptionClaimReleased: () => {},
    });
    let update: Uint8Array | null | undefined;
    if (when === 'the note is replaced while it records') {
      await session.pull();
      native.emit({
        update: null,
        origin: 'repository',
        generation: 'replacement',
        replacement: true,
      });
      element.disposeCanvas();
      await releaseCanvasSession('tab', session);
      await vi.waitFor(() =>
        expect(native.target.createFile).toHaveBeenCalledOnce(),
      );
      update = native.target.createFile.mock.calls[0][3];
    } else {
      // What leaving the note does to its canvas and session.
      element.disposeCanvas();
      preserveCanvasSession('tab', session);
      const unregister = registerAudioRecordingShutdownTask();
      expect(await runShutdownTasks()).toEqual([]);
      unregister();
      ({ update } = await native.target.loadDocument());
    }

    const saved = new CanvasDocument(update!, {
      device: 'check',
      media: {
        get: (digest) => files.get(digest),
        put: mediaDigest,
        load: async (digest) => files.get(digest) ?? null,
        onArrival: () => {},
      },
      measureFormula: () => ({ width: 1, height: 1, top: 0 }),
    });
    expect(saved.elements.map((record) => record.get('audioData'))).toEqual([
      new TextEncoder().encode('spoken'),
    ]);
    saved.close();
    vi.unstubAllGlobals();
  });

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

  it('sends no edit before the native side knows the note is open', async () => {
    const native = nativeCanvasTarget();
    const gate = deferred();
    const subscribe = native.target.subscribeDocument.getMockImplementation()!;
    native.target.subscribeDocument.mockImplementation(async (...args) => {
      await gate.promise;
      return subscribe(...args);
    });
    const session = await NoteSession.open('note', native.target);
    writeFormula(session.document, 'early');
    await new Promise((resolve) => setTimeout(resolve));
    expect(native.persist).not.toHaveBeenCalled();
    gate.resolve();
    await session.close();
    expect(native.formulas()).toEqual(['early']);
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

  it('invalidates replaced sessions and saves their late edits as another note', async () => {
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
    const create = native.target.createFile;
    create.mockRejectedValueOnce(new Error('disk full'));
    await expect(session.save()).rejects.toThrow('disk full');
    expect(await session.save()).toBe(false);
    await session.close();
    expect(native.persist).not.toHaveBeenCalled();
    expect(native.target.flushDocument).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(2);
    const recovered = openCanvas(
      native.target,
      create.mock.lastCall![3] ?? null,
    );
    expect(formulas(recovered.document)).toEqual(['stale editor']);
    recovered.document.close();
  });

  it('keeps edits when the note is replaced while closing', async () => {
    const native = nativeCanvasTarget();
    const session = await NoteSession.open('note', native.target);
    await session.pull();
    const gate = deferred();
    vi.spyOn(session.canvas.media, 'stored').mockReturnValueOnce(gate.promise);
    writeFormula(session.document, 'waiting');
    const closing = session.close();
    await new Promise((resolve) => setTimeout(resolve));
    native.replace();
    native.emit({
      update: null,
      origin: 'local',
      generation: 'replacement',
      replacement: true,
    });
    gate.resolve();
    await closing;
    expect(native.persist).not.toHaveBeenCalled();
    expect(native.target.createFile).toHaveBeenCalledOnce();
  });

  it('makes no other note of edits that were saved before the replacement', async () => {
    const native = nativeCanvasTarget();
    const gate = deferred();
    const persist = native.persist.getMockImplementation()!;
    native.persist.mockImplementationOnce(async (...args) => {
      const saved = await persist(...args);
      await gate.promise;
      return saved;
    });
    const session = await NoteSession.open('note', native.target);
    writeFormula(session.document, 'saved');
    await vi.waitFor(() => expect(native.persist).toHaveBeenCalledOnce());
    native.replace();
    native.emit({
      update: null,
      origin: 'local',
      generation: 'replacement',
      replacement: true,
    });
    const closing = session.close();
    gate.resolve();
    await closing;
    expect(native.target.createFile).not.toHaveBeenCalled();
  });
});
