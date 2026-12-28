import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasDocument } from '../../canvas-core/document';
import { CoreCanvasStore } from '../../canvas-core/store';
import { CanvasElementFactory } from '../../canvas-element-factory';
import type { CanvasViewport } from '../../canvas-viewport';
import type { ElementRecord } from '../../element-record';
import type { Vector2 } from '../../geometry';
import { testDocument, testHost, testStore } from '../../test/canvas-document';
import { AudioElement } from './element';
import {
  discardAudioRecording,
  getAudioRecordingState,
  startAudioRecording,
  stopAudioRecording,
} from './recording';

const render = vi.hoisted(() => vi.fn());
vi.mock('react-dom/client', () => ({
  createRoot: () => ({ render, unmount: vi.fn() }),
}));
vi.mock('./waveform', () => ({
  decodeAudio: async () => ({ duration: 2, waveform: new Float32Array(4) }),
  drawWaveform: () => {},
}));

afterEach(() => {
  vi.unstubAllGlobals();
  render.mockClear();
});

it('passes long recordings to React without enumerable byte properties', () => {
  vi.stubGlobal('document', {
    createElement: () => ({
      dataset: {},
      style: { getPropertyValue: () => '', setProperty: vi.fn() },
    }),
  });
  const host = {
    closest: () => null,
    appendChild: vi.fn(),
  } as unknown as HTMLElement;
  const viewport = {
    zoom: 1,
    worldToScreen: (point: Vector2) => point,
  } as CanvasViewport;
  const element = new AudioElement('long-audio', 'peer-a');
  element.syncDOM(viewport, host);
  const bytes = new Uint8Array(20 * 1024 * 1024);
  bytes[0] = 123;
  bytes[bytes.length - 1] = 234;

  element.setAudioData(
    bytes,
    'recording.webm',
    1200,
    'audio/webm',
    new Float32Array(80),
  );

  const view = render.mock.lastCall![0] as ReactElement<{
    children: ReactElement<{ audioBuffer: ArrayBuffer }>;
  }>;
  const buffer = view.props.children.props.audioBuffer;
  expect(buffer).toBeInstanceOf(ArrayBuffer);
  expect(Object.keys(buffer)).toEqual([]);
  expect(buffer.byteLength).toBe(bytes.byteLength);
  expect(new Uint8Array(buffer)[0]).toBe(123);
  expect(new Uint8Array(buffer)[bytes.length - 1]).toBe(234);
  expect(buffer).toBe(element.audioData!.buffer);
});

describe('AudioElement peers', () => {
  /** A finished recording by peer-a, on the canvas of `peer`. */
  function openAs(peer: string, claimedBy = '') {
    const { document, store } = testStore();
    const recording = store.addElement(
      (uuid) => new AudioElement(uuid, 'peer-a'),
    );
    recording.record?.write({
      audioData: new Uint8Array([1]),
      mimeType: 'audio/webm',
      transcribingPeerId: claimedBy,
    });
    const element = new AudioElement(recording.uuid, peer);
    element.bindRecord(document.record(recording.uuid) as ElementRecord);
    return element;
  }

  it('keeps who made the recording', () => {
    expect(openAs('peer-b').creatorPeerId).toBe('peer-a');
  });

  it('claims a transcription, and releases only its own claim', () => {
    const other = openAs('peer-b', 'peer-a');
    expect(other.transcribingPeerId).toBe('peer-a');
    other.releaseTranscriptionClaim();
    expect(other.record?.get('transcribingPeerId')).toBe('peer-a');

    other.claimTranscription();
    expect(other.record?.get('transcribingPeerId')).toBe('peer-b');
    other.releaseTranscriptionClaim();
    expect(other.record?.get('transcribingPeerId')).toBe('');
  });
});

describe('a recording and its canvas', () => {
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
  const spoken = new TextEncoder().encode('spoken');
  let id = '';
  const media = new Map<string, Uint8Array>();
  const open = (bytes: Uint8Array | null = null) =>
    testDocument(bytes, testHost('me', media));

  afterEach(async () => {
    await discardAudioRecording(id);
  });

  /** Wired like `DrawableCanvas`. */
  function openOn(document: CanvasDocument) {
    const factory = new CanvasElementFactory({
      document,
      getElements: () => store.elements,
      onChange: () => {},
      invalidateContentBounds: () => {},
      requestRedraw: () => {},
      localPeerId: 'me',
      audioRecordingOwnerId: 'tab-1',
    });
    const store: CoreCanvasStore = new CoreCanvasStore({
      document,
      createElement: (record, uuid) => factory.createFromRecord(record, uuid),
      initializeElement: (element, record) => factory.bind(element, record),
      onChange: () => {},
      onRemoteChange: () => {},
      onElementRemoved: (element) => factory.dispose(element),
    });
    store.hydrate();
    return store;
  }

  /** Records with the callbacks the player view is given. */
  async function record() {
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
    });
    vi.stubGlobal('MediaRecorder', Recorder);
    vi.stubGlobal('document', {
      createElement: () => ({
        dataset: {},
        style: { getPropertyValue: () => '', setProperty: vi.fn() },
        remove: () => {},
      }),
    });
    const canvas = open();
    const store = openOn(canvas);
    const element = store.addElement((uuid) => new AudioElement(uuid, 'me'));
    store.endStep();
    id = element.uuid;
    element.syncDOM(
      { zoom: 1, worldToScreen: (point: Vector2) => point } as CanvasViewport,
      { appendChild: () => {} } as unknown as HTMLElement,
    );
    const view = render.mock.lastCall![0] as ReactElement<{
      children: ReactElement<Parameters<typeof startAudioRecording>[3]>;
    }>;
    await startAudioRecording(
      id,
      'tab-1',
      'owner-device',
      view.props.children.props,
    );
    return { canvas, store, element };
  }

  const savedAudio = (canvas: CanvasDocument) =>
    (testStore(open(canvas.encode())).store.elements as AudioElement[]).map(
      (element) => element.audioData,
    );

  it('carries on after the canvas closes, and reaches the document', async () => {
    const { canvas, store } = await record();

    store.destroy();
    expect(getAudioRecordingState(id)).toBe('recording');
    await stopAudioRecording(id);

    expect(savedAudio(canvas)).toEqual([spoken]);
  });

  it('shows on the canvas that reopens the note while it records', async () => {
    const { canvas, store } = await record();
    store.destroy();

    const [reopenedElement] = openOn(canvas).elements as AudioElement[];
    expect(getAudioRecordingState(id)).toBe('recording');
    await stopAudioRecording(id);

    expect(reopenedElement.audioData).toEqual(spoken);
    expect(savedAudio(canvas)).toEqual([spoken]);
  });

  it.each([
    'deleted',
    'undone',
    'deleted elsewhere',
    'deleted elsewhere while closed',
  ])('is discarded when its element is %s', async (how) => {
    const { canvas, store, element } = await record();

    if (how === 'deleted') {
      store.deleteElements([element]);
    } else if (how === 'undone') {
      store.undo();
    } else {
      if (how === 'deleted elsewhere while closed') {
        store.destroy();
      }
      const other = open(canvas.encode());
      other.remove([id]);
      canvas.applyRemote(other.takeUpdate()!);
    }

    await vi.waitFor(() => expect(getAudioRecordingState(id)).toBe('idle'));
    expect(canvas.order).not.toContain(id);
  });
});
