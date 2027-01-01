import type { RefObject } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrawableCanvas } from '@myelin/editor/drawable-canvas';
import {
  getAudioRecordingState,
  startAudioRecording,
  stopAudioRecording,
} from '@myelin/editor/elements/audio/recording';
import type { CanvasUiServices } from '@myelin/editor/elements/canvas-element-context';
import { Logger } from '@myelin/shared/logger';
import type {
  NativeRepository,
  NoteSessionStatus,
  VFSNodeId,
} from '@/lib/sync';
import { CanvasSessionController } from './use-session-controller';

const { drawableCanvasCtor, resolveNoteLinkRefByTitleMock, settleThumbnail } =
  vi.hoisted(() => ({
    drawableCanvasCtor: vi.fn().mockImplementation(function DrawableCanvas() {
      return {
        elements: [],
        viewport: {
          screenToWorld: vi.fn(),
          onViewChange: vi.fn(() => vi.fn()),
        },
        addElement: vi.fn(),
        setBackgroundCanvas: vi.fn(),
        setOverlayCanvas: vi.fn(),
        setDomOverlayHost: vi.fn(),
        setOnPageFrameRenamed: vi.fn(),
        setLivePeers: vi.fn(),
        switchTool: vi.fn(),
        destroy: vi.fn(),
      };
    }),
    resolveNoteLinkRefByTitleMock: vi.fn(),
    settleThumbnail: vi.fn(async () => {}),
  }));

vi.mock('@myelin/editor/drawable-canvas', () => ({
  DrawableCanvas: drawableCanvasCtor,
}));

vi.mock('@myelin/editor/thumbnails', () => ({ settleThumbnail }));

vi.mock('@myelin/editor/page-frame/note-link/resolution', () => ({
  resolveNoteLinkRefByTitle: resolveNoteLinkRefByTitleMock,
}));

type ControllerRepository = NativeRepository;
type ControllerDrawableCanvasRef = RefObject<DrawableCanvas | null>;

interface MockNoteSession {
  id: VFSNodeId;
  document: { id: string };
  subscribeStatus: (
    listener: (status: NoteSessionStatus) => void,
  ) => () => void;
  subscribePeerSnapshot: (listener: (snapshot: unknown) => void) => () => void;
  subscribeReplacement: (listener: () => void) => () => void;
  close: () => Promise<void>;
  save: () => Promise<void>;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createSession(id: VFSNodeId): MockNoteSession {
  return {
    id,
    document: { id },
    subscribeStatus: vi.fn((listener) => {
      listener({
        phase: 'idle',
        remoteRevision: null,
        lastError: null,
      });
      return vi.fn();
    }),
    subscribePeerSnapshot: vi.fn(() => vi.fn()),
    subscribeReplacement: vi.fn(() => vi.fn()),
    close: vi.fn().mockResolvedValue(undefined),
    save: vi.fn().mockResolvedValue(undefined),
  };
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('CanvasSessionController', () => {
  it('reopens an active editor when its native document is replaced', async () => {
    const first = createSession('note');
    const second = createSession('note');
    let replace!: () => void;
    first.subscribeReplacement = vi.fn((listener) => {
      replace = listener;
      return vi.fn();
    });
    const repository = {
      kind: 'local',
      openSession: vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second),
      getNode: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      { current: null },
      { current: [] },
    );
    await controller.open('note');
    replace();
    await vi.waitFor(() =>
      expect(controller.getSnapshot().noteSession).toBe(second),
    );
    expect(first.close).toHaveBeenCalledOnce();
    expect(controller.getSnapshot().ready).toBe(true);
    await controller.dispose();
  });

  it('keeps the canvas alive until an in-flight thumbnail render settles', async () => {
    const session = createSession('note');
    const render = createDeferred<void>();
    settleThumbnail.mockReturnValueOnce(render.promise);
    const repository = {
      kind: 'local',
      openSession: vi.fn().mockResolvedValue(session),
      getNode: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      { current: null },
      { current: [] },
    );
    await controller.open('note');
    const canvas = drawableCanvasCtor.mock.results.at(-1)?.value;

    const disposed = controller.dispose();
    await vi.waitFor(() =>
      expect(settleThumbnail).toHaveBeenCalledWith('note'),
    );
    expect(canvas.destroy).not.toHaveBeenCalled();

    render.resolve();
    await disposed;
    expect(canvas.destroy).toHaveBeenCalledOnce();
  });

  it('closes the session and opens the next note when destroying the canvas throws', async () => {
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const first = createSession('first');
    const second = createSession('second');
    const repository = {
      kind: 'local',
      openSession: vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second),
      getNode: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      { current: null },
      { current: [] },
    );
    await controller.open('first');
    drawableCanvasCtor.mock.results
      .at(-1)
      ?.value.destroy.mockImplementation(() => {
        throw new Error('destroy failed');
      });

    await controller.open('second');

    expect(first.close).toHaveBeenCalledOnce();
    expect(controller.getSnapshot().noteSession).toBe(second);
    await controller.dispose();
    logged.mockRestore();
  });

  it('restores the selected tool when switching notes in a pane', async () => {
    const repository = {
      kind: 'local',
      openSession: vi.fn(async (id: VFSNodeId) => createSession(id)),
      getNode: vi.fn().mockResolvedValue(undefined),
      searchNodes: vi.fn(),
    };
    const drawableCanvasRef: ControllerDrawableCanvasRef = { current: null };
    const selectedToolIndexRef = { current: 0 };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      drawableCanvasRef,
      { current: [] },
      '',
      {
        openChromeMenu: vi.fn(),
        openExportDialog: vi.fn(),
        openPageSetupDialog: vi.fn(),
      },
      selectedToolIndexRef,
    );

    await controller.open('note-a');
    selectedToolIndexRef.current = 1;
    await controller.open('note-b');

    const firstCanvas = drawableCanvasCtor.mock.results[0]?.value;
    const secondCanvas = drawableCanvasCtor.mock.results[1]?.value;
    expect(firstCanvas.switchTool).not.toHaveBeenCalled();
    expect(secondCanvas.switchTool).toHaveBeenCalledWith(1);
    expect(drawableCanvasRef.current).toBe(secondCanvas);

    await controller.dispose();
  });

  it('does not add elements when opening an empty canvas', async () => {
    const session = createSession('note-1');
    const repository = {
      kind: 'local',
      openSession: vi.fn().mockResolvedValue(session),
      getNode: vi.fn().mockResolvedValue({
        type: 'file',
        name: 'Empty Canvas',
      }),
      searchNodes: vi.fn(),
    };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      { current: null },
      { current: [] },
    );

    await controller.open('note-1');

    const canvas = drawableCanvasCtor.mock.results[0]?.value;
    expect(canvas.addElement).not.toHaveBeenCalled();
    expect(session.save).not.toHaveBeenCalled();

    await controller.dispose();
  });

  it('opens the latest note without waiting for a stale open to finish', async () => {
    const noteAOpen = createDeferred<MockNoteSession>();
    const noteBOpen = createDeferred<MockNoteSession>();
    const noteASession = createSession('note-a');
    const noteBSession = createSession('note-b');
    const repository = {
      kind: 'local',
      openSession: vi.fn((noteId: VFSNodeId) => {
        if (noteId === 'note-a') {
          return noteAOpen.promise;
        }
        if (noteId === 'note-b') {
          return noteBOpen.promise;
        }
        throw new Error(`Unexpected note id: ${noteId}`);
      }),
      getNode: vi.fn(async (noteId: VFSNodeId) => ({
        type: 'file',
        name: `${noteId}.mcanvas`,
      })),
      searchNodes: vi.fn(),
    };
    const drawableCanvasRef: ControllerDrawableCanvasRef = { current: null };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      drawableCanvasRef,
      { current: [] },
    );

    const openAPromise = controller.open('note-a');
    await vi.waitFor(() =>
      expect(repository.openSession).toHaveBeenCalledWith('note-a'),
    );

    const openBPromise = controller.open('note-b');
    await vi.waitFor(() =>
      expect(repository.openSession).toHaveBeenCalledWith('note-b'),
    );

    expect(repository.openSession).toHaveBeenNthCalledWith(2, 'note-b');

    noteBOpen.resolve(noteBSession);
    await openBPromise;

    expect(controller.getSnapshot().noteSession).toBe(noteBSession);
    expect(controller.getSnapshot().fileName).toBe('note-b.mcanvas');
    expect(drawableCanvasCtor).toHaveBeenCalledTimes(1);
    expect(drawableCanvasRef.current).toBe(
      drawableCanvasCtor.mock.results[0]?.value,
    );

    noteAOpen.resolve(noteASession);
    await openAPromise;

    expect(noteASession.close).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().noteSession).toBe(noteBSession);
    expect(controller.getSnapshot().fileName).toBe('note-b.mcanvas');
    expect(drawableCanvasCtor).toHaveBeenCalledTimes(1);
  });

  it('passes the note link resolver into DrawableCanvas', async () => {
    const repository = {
      kind: 'local',
      openSession: vi.fn().mockResolvedValue(createSession('note-1')),
      getNode: vi.fn().mockResolvedValue(undefined),
      searchNodes: vi.fn(),
    };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      { current: null },
      { current: [] },
      'tab-1',
    );

    resolveNoteLinkRefByTitleMock.mockResolvedValue({
      noteId: 'resolved-note-id',
      pageFrameId: 'resolved-frame-id',
    });

    await controller.open('note-1');

    expect(drawableCanvasCtor).toHaveBeenCalledTimes(1);
    const resolveNoteLink = drawableCanvasCtor.mock.calls[0]?.[3];
    expect(drawableCanvasCtor.mock.calls[0]?.[6]).toBe('tab-1');
    expect(resolveNoteLink).toEqual(expect.any(Function));

    const resolved = await resolveNoteLink('Alpha Note');
    expect(resolved).toEqual({
      noteId: 'resolved-note-id',
      pageFrameId: 'resolved-frame-id',
    });
    expect(resolveNoteLinkRefByTitleMock).toHaveBeenCalledWith(
      repository,
      'Alpha Note',
      expect.any(Map),
    );

    await controller.dispose();
  });

  it('passes UI services scoped to this controller into DrawableCanvas', async () => {
    const repository = {
      kind: 'local',
      openSession: vi.fn().mockResolvedValue(createSession('note-1')),
      getNode: vi.fn().mockResolvedValue(undefined),
      searchNodes: vi.fn(),
    };
    const uiServices: CanvasUiServices = {
      openChromeMenu: vi.fn(),
      openExportDialog: vi.fn(),
      openPageSetupDialog: vi.fn(),
    };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      { current: null },
      { current: [] },
      'tab-1',
      uiServices,
    );

    await controller.open('note-1');

    expect(drawableCanvasCtor.mock.calls[0]?.[8]).toMatchObject(uiServices);
    expect(drawableCanvasCtor.mock.calls[0]?.[8]).toMatchObject({
      ensureCodeOutputCard: expect.any(Function),
    });

    await controller.dispose();
  });

  describe('while its tab records', () => {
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

    async function record(onRecorded = vi.fn()) {
      vi.stubGlobal('navigator', {
        mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
      });
      vi.stubGlobal('MediaRecorder', Recorder);
      await startAudioRecording('audio', 'tab-1', 'owner-device', {
        onRecorded,
        onTranscribed: () => {},
        onTranscriptionClaimed: () => {},
        onTranscriptionClaimReleased: () => {},
      });
      return onRecorded;
    }

    async function open(session: MockNoteSession, getNode = vi.fn()) {
      const repository = {
        kind: 'local',
        openSession: vi.fn().mockResolvedValue(session),
        getNode,
      };
      const controller = new CanvasSessionController(
        repository as unknown as ControllerRepository,
        { current: {} as HTMLCanvasElement },
        { current: null },
        { current: null },
        { current: null },
        { current: null },
        { current: [] },
        'tab-1',
      );
      return { controller, opening: controller.open('note'), repository };
    }

    it('keeps the session when the person comes back and leaves again at once', async () => {
      const session = createSession('note');
      const first = await open(session);
      await first.opening;
      await record();
      await first.controller.dispose();

      const node = createDeferred<undefined>();
      const getNode = vi.fn(() => node.promise);
      const back = await open(session, getNode);
      await vi.waitFor(() => expect(getNode).toHaveBeenCalled());
      const left = back.controller.dispose();
      node.resolve(undefined);
      await Promise.all([back.opening, left]);

      expect(back.repository.openSession).not.toHaveBeenCalled();
      expect(session.close).not.toHaveBeenCalled();
      expect(getAudioRecordingState('audio')).toBe('recording');

      await stopAudioRecording('audio');
      await vi.waitFor(() => expect(session.close).toHaveBeenCalledOnce());
    });

    it('stops into a replaced note before closing it', async () => {
      vi.stubGlobal(
        'AudioContext',
        class {
          decodeAudioData = () => Promise.reject(new Error('no decoder'));
          close = async () => {};
        },
      );
      const session = Object.assign(createSession('note'), {
        documentReplaced: false,
      });
      const { controller, opening } = await open(session);
      await opening;
      const steps: string[] = [];
      session.close = vi.fn(async () => {
        steps.push('closed');
      });
      await record(vi.fn(() => steps.push('recorded')));
      // Long enough that an undecodable blob is still kept.
      const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2_000);
      session.documentReplaced = true;

      await controller.dispose();

      await vi.waitFor(() => expect(steps).toEqual(['recorded', 'closed']));
      expect(getAudioRecordingState('audio')).toBe('idle');
      later.mockRestore();
    });
  });

  it('does not attach a late session after dispose', async () => {
    const pendingOpen = createDeferred<MockNoteSession>();
    const noteSession = createSession('note-1');
    const repository = {
      kind: 'local',
      openSession: vi.fn().mockReturnValue(pendingOpen.promise),
      getNode: vi.fn(),
      searchNodes: vi.fn(),
    };
    const drawableCanvasRef: ControllerDrawableCanvasRef = { current: null };
    const controller = new CanvasSessionController(
      repository as unknown as ControllerRepository,
      { current: {} as HTMLCanvasElement },
      { current: null },
      { current: null },
      { current: null },
      drawableCanvasRef,
      { current: [] },
    );

    const openPromise = controller.open('note-1');
    await vi.waitFor(() =>
      expect(repository.openSession).toHaveBeenCalledWith('note-1'),
    );
    const disposePromise = controller.dispose();

    pendingOpen.resolve(noteSession);
    await openPromise;
    await disposePromise;

    expect(noteSession.close).toHaveBeenCalledTimes(1);
    expect(repository.getNode).not.toHaveBeenCalled();
    expect(drawableCanvasCtor).not.toHaveBeenCalled();
    expect(drawableCanvasRef.current).toBeNull();
    expect(controller.getSnapshot()).toMatchObject({
      noteSession: null,
      ready: false,
    });
  });
});
