import type { CanvasDocument } from '@myelin/editor/canvas-core';
import {
  noopTransport,
  type Transport,
} from '@myelin/editor/sync/live/transport';
import { NOTE_FILE_TYPE } from '@myelin/editor/sync/repo/file-types';
import type { NoteSessionStatus, VFSNodeId } from '@myelin/editor/sync/types';
import { Logger } from '@myelin/shared/logger';
import { registerShutdownTask } from '@/lib/shutdown-tasks';
import { createEphemeralPeerId, getOrCreatePeerId } from './identity';
import { type PeerSnapshot, PeerState } from './live/peer-state';
import {
  decodeMessage,
  encodeMessage,
  type PeerControlMessage,
  type PeerMessageKind,
  type PeerMode,
} from './live/protocol';
import type {
  NativeDocumentSnapshot,
  NativeDocumentTarget,
} from './native-document-target';
import { type OpenCanvas, openCanvas, prepareCanvasCore } from './open-canvas';

const HEARTBEAT_INTERVAL_MS = 5_000;
const PEER_TIMEOUT_MS = 15_000;
const CLOSE_RETRY_MS = 10_000;
const logger = new Logger('NoteSession');
type HeartbeatTimer = number | NodeJS.Timeout;

export class NoteSession {
  private closed = false;
  private closing: Promise<void> | null = null;
  private closeRetry: HeartbeatTimer | undefined;
  private changeEpoch = 0;
  private flushedEpoch = 0;
  private transport: Transport = noopTransport;
  private readonly localPeer: {
    peerId: string;
    mode: PeerMode;
  };
  private readonly peerState: PeerState;
  private readonly peerSnapshotListeners = new Set<
    (snapshot: PeerSnapshot) => void
  >();
  private readonly localChangeListeners = new Set<() => void>();
  private readonly statusListeners = new Set<
    (status: NoteSessionStatus) => void
  >();
  // NoteSession is exercised in a Node test environment as well as the
  // browser/Tauri runtime, so timers intentionally go through globalThis.
  private heartbeatTimer: HeartbeatTimer | null = null;
  private operationQueue: Promise<void> = Promise.resolve();
  // The engine keeps an open note's media for undo, so no edit may reach it before this settles.
  private readonly subscribed: Promise<void>;
  private status: NoteSessionStatus;
  /** Taken from the document, but not known to be saved. */
  private nativeQueue: Uint8Array[] = [];
  private readonly nativeGeneration: string;
  private readonly nativeSessionId = createEphemeralPeerId();
  private replaced = false;
  private readonly replacementListeners = new Set<() => void>();
  private nativeSaving: Promise<void> | null = null;
  private unsubscribeNative: (() => Promise<void>) | null = null;
  private readonly unsubscribeData: () => void;
  private readonly unregisterShutdownTask: () => void;

  private constructor(
    public readonly id: VFSNodeId,
    public readonly canvas: OpenCanvas,
    private readonly syncTarget: NativeDocumentTarget,
    initial: NativeDocumentSnapshot,
  ) {
    this.localPeer = {
      peerId: getOrCreatePeerId(),
      mode: 'owner-device',
    };
    this.peerState = new PeerState(this.localPeer.peerId, this.localPeer.mode);
    this.status = {
      phase: 'idle',
      lastError: null,
      lastSyncedAt: Date.now(),
      remoteRevision: initial.revision,
    };
    this.nativeGeneration = initial.generation;

    this.document.onLocalEdit(() => {
      if (this.closed || this.replaced) {
        return;
      }
      this.changeEpoch += 1;
      void this.drainNative().catch((error) =>
        this.setStatus({
          lastError: error instanceof Error ? error : new Error(String(error)),
        }),
      );
      for (const listener of this.localChangeListeners) {
        listener();
      }
    });
    // Not only for this note's id: media can arrive alone, named by its hash.
    this.unsubscribeData = this.syncTarget.subscribeData(() => {
      void canvas.media.retryMissing().catch((error) => {
        logger.error('Could not look for missing media', error);
      });
    });
    this.subscribed = this.subscribeNative();
    // An edit waits for its media to be stored, which a large file can still be doing at quit.
    this.unregisterShutdownTask = registerShutdownTask(async () => {
      await this.save();
    });
  }

  get document(): CanvasDocument {
    return this.canvas.document;
  }

  static async open(
    nodeId: VFSNodeId,
    syncTarget: NativeDocumentTarget,
  ): Promise<NoteSession> {
    const [initial] = await Promise.all([
      syncTarget.loadDocument(nodeId),
      prepareCanvasCore(),
    ]);
    const canvas = openCanvas(syncTarget, initial.update);
    const session = new NoteSession(nodeId, canvas, syncTarget, initial);
    // Two IPC round trips the loaded document doesn't need to render; queued so save() and
    // close() still wait for them. The pull catches updates landed between the load and the subscription.
    void session
      .enqueueOperation(async () => {
        await session.subscribed;
        await session.pullInternal();
      })
      .catch((error) => {
        logger.error('Failed to subscribe note session', error, { nodeId });
      });
    logger.info('Opened note session', {
      nodeId,
      revision: initial.revision,
      updateByteLength: initial.update?.byteLength ?? 0,
      stateVectorByteLength: initial.stateVector.byteLength,
      elementCount: canvas.document.order.length,
    });
    return session;
  }

  get documentReplaced(): boolean {
    return this.replaced;
  }

  private invalidateNativeDocument(): void {
    this.replaced = true;
    for (const listener of this.replacementListeners) {
      listener();
    }
  }

  subscribeReplacement(listener: () => void): () => void {
    this.replacementListeners.add(listener);
    return () => {
      this.replacementListeners.delete(listener);
    };
  }

  get transportConnected(): boolean {
    return this.transport.connected;
  }

  get localPeerId(): string {
    return this.localPeer.peerId;
  }

  hasUnsyncedChanges(): boolean {
    return this.changeEpoch !== this.flushedEpoch;
  }

  getPeerSnapshot(): PeerSnapshot {
    return this.peerState.getSnapshot();
  }

  subscribePeerSnapshot(
    listener: (snapshot: PeerSnapshot) => void,
  ): () => void {
    this.peerSnapshotListeners.add(listener);
    listener(this.getPeerSnapshot());

    return () => {
      this.peerSnapshotListeners.delete(listener);
    };
  }

  subscribeLocalChanges(listener: () => void): () => void {
    this.localChangeListeners.add(listener);
    return () => {
      this.localChangeListeners.delete(listener);
    };
  }

  subscribeStatus(listener: (status: NoteSessionStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);

    return () => {
      this.statusListeners.delete(listener);
    };
  }

  setTransport(transport: Transport): void {
    if (this.closed || this.transport === transport) {
      return;
    }

    const previousTransport = this.transport;

    if (previousTransport.connected) {
      this.sendPeerPresence('left', previousTransport);
    }

    previousTransport.off('message', this.onTransportMessage);
    previousTransport.off('disconnected', this.onTransportDisconnected);
    previousTransport.off('connected', this.onTransportConnected);
    this.stopHeartbeat();
    this.updatePeerSnapshot(this.peerState.resetRemotePeers());

    this.transport = transport;
    if (
      'bindRepository' in transport &&
      typeof transport.bindRepository === 'function'
    ) {
      transport.bindRepository(this.syncTarget.nativeRepositoryHandle);
    }

    transport.on('message', this.onTransportMessage);
    transport.on('disconnected', this.onTransportDisconnected);
    transport.on('connected', this.onTransportConnected);

    if (transport.connected) {
      this.onTransportConnected();
    }
  }

  clearTransport(): void {
    this.setTransport(noopTransport);
  }

  async pull(): Promise<void> {
    await this.enqueueOperation(() => this.pullInternal());
  }

  async save(): Promise<boolean> {
    return this.enqueueOperation(() => this.saveInternal());
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }

    if (!this.closing) {
      this.closing = this.enqueueOperation(() => this.closeInternal());
    }

    await this.closing;
  }

  private async subscribeNative(): Promise<void> {
    try {
      this.unsubscribeNative = await this.syncTarget.subscribeDocument(
        this.id,
        (change) => {
          if (this.closed || this.replaced) {
            return;
          }
          if (
            change.replacement ||
            change.generation !== this.nativeGeneration
          ) {
            this.invalidateNativeDocument();
            return;
          }
          if (change.update) {
            this.document.applyRemote(change.update);
          }
        },
        this.nativeSessionId,
      );
    } catch (error) {
      this.setStatus({
        lastError: error instanceof Error ? error : new Error(String(error)),
      });
      throw error;
    }
  }

  private async pullInternal(): Promise<void> {
    if (this.closed) {
      return;
    }

    await this.runWithPhase('pulling', async () => {
      const result = await this.syncTarget.pullUpdates(
        this.id,
        this.document.core.stateVector(),
      );

      if (result.generation !== this.nativeGeneration) {
        this.invalidateNativeDocument();
        return;
      }

      if (result.update && result.update.byteLength > 0) {
        this.document.applyRemote(result.update);
      }

      this.setStatus({ remoteRevision: result.revision });
      logger.debug('Pulled note session updates', {
        nodeId: this.id,
        remoteRevision: result.revision,
        updateByteLength: result.update?.byteLength ?? 0,
      });
    });
  }

  private async saveInternal(): Promise<boolean> {
    if (this.closed) {
      return false;
    }
    if (this.replaced) {
      await this.keepUnsaved();
      return false;
    }

    this.document.settle();
    const targetChangeEpoch = this.changeEpoch;
    await this.runWithPhase('pushing', () => this.drainNative());
    // Replaced while its edits waited, which ends the drain without saving them.
    if (this.replaced) {
      await this.keepUnsaved();
      return false;
    }
    await this.syncTarget.flushDocument(this.id);
    const changed = targetChangeEpoch !== this.flushedEpoch;
    this.flushedEpoch = Math.max(this.flushedEpoch, targetChangeEpoch);
    return changed;
  }

  private onTransportMessage = (data: Uint8Array) => {
    const message = decodeMessage(data);
    if (message) {
      this.updatePeerSnapshot(this.peerState.applyMessage(message, Date.now()));
    }
  };

  private onTransportConnected = () => {
    this.sendPeerPresence('hello');
    this.startHeartbeat();
  };

  private onTransportDisconnected = () => {
    this.clearTransport();
  };

  private async closeInternal(): Promise<void> {
    let closeError: unknown = null;
    logger.debug('Closing note session', {
      nodeId: this.id,
      changeEpoch: this.changeEpoch,
      flushedEpoch: this.flushedEpoch,
      hasUnsyncedChanges: this.hasUnsyncedChanges(),
      remoteRevision: this.status.remoteRevision,
    });

    try {
      await this.saveInternal();
    } catch (error) {
      closeError = error;
      if (this.nativeQueue.length > 0) {
        // Stays open, and a shutdown task, until its queue is saved.
        this.closing = null;
        this.clearTransport();
        globalThis.clearTimeout(this.closeRetry);
        this.closeRetry = globalThis.setTimeout(() => {
          void this.close().catch((retryError) => {
            logger.error('Still could not save a closed note', retryError, {
              nodeId: this.id,
            });
          });
        }, CLOSE_RETRY_MS);
        throw error;
      }
    }

    globalThis.clearTimeout(this.closeRetry);
    this.clearTransport();
    await this.unsubscribeNative?.();
    this.unsubscribeNative = null;
    this.unsubscribeData();
    this.unregisterShutdownTask();
    this.stopHeartbeat();
    this.closed = true;
    this.document.close();
    this.setStatus({ phase: 'closed' });
    logger.info('Closed note session', {
      nodeId: this.id,
      changeEpoch: this.changeEpoch,
      flushedEpoch: this.flushedEpoch,
      hadCloseError: closeError !== null,
      remoteRevision: this.status.remoteRevision,
    });

    if (closeError) {
      throw closeError;
    }
  }

  private async runWithPhase(
    phase: Exclude<NoteSessionStatus['phase'], 'idle' | 'closed'>,
    action: () => Promise<void>,
  ): Promise<void> {
    if (this.closed) {
      return;
    }

    this.setStatus({ phase });
    try {
      await action();
      this.setStatus({
        lastError: null,
        lastSyncedAt: Date.now(),
        phase: 'idle',
      });
    } catch (error) {
      const statusError =
        error instanceof Error ? error : new Error(String(error));
      this.setStatus({
        lastError: statusError,
        phase: this.closed ? 'closed' : 'idle',
      });
      throw statusError;
    }
  }

  private drainNative(): Promise<void> {
    if (this.nativeSaving) {
      return this.nativeSaving;
    }
    if (!this.queueEdits()) {
      return Promise.resolve();
    }
    this.nativeSaving = this.saveQueued();
    return this.nativeSaving;
  }

  private async saveQueued(): Promise<void> {
    try {
      do {
        await this.canvas.media.stored();
        // A failed subscription must not keep edits from being saved.
        await this.subscribed.catch(() => {});
        if (this.replaced) {
          return;
        }
        const result = await this.syncTarget.persistDocumentUpdate(
          this.id,
          this.nativeQueue[0],
          this.nativeGeneration,
          this.nativeSessionId,
        );
        this.nativeQueue.shift();
        this.setStatus({
          remoteRevision: result.revision,
          lastError: null,
          lastSyncedAt: Date.now(),
        });
      } while (this.queueEdits());
    } finally {
      this.nativeSaving = null;
    }
  }

  /** Edits to a note that has been replaced fit no other document, so they become a note of their own. */
  private async keepUnsaved(): Promise<void> {
    // Fails if the replacement came first. Whatever was saved before it has left the queue.
    await this.nativeSaving?.catch(() => {});
    this.document.settle();
    if (this.takeEdits()) {
      await this.canvas.media.stored();
      const node = await this.syncTarget.getNode(this.id);
      await this.syncTarget.createFile(
        `${node?.name ?? 'Untitled'} (Recovered edits)`,
        NOTE_FILE_TYPE,
        node?.parentId ?? null,
        this.document.encode(),
      );
      this.nativeQueue = [];
    }
    this.flushedEpoch = this.changeEpoch;
  }

  /** Takes what was edited since the last call and tells whether anything waits to be saved. */
  private queueEdits(): boolean {
    return !this.closed && !this.replaced && this.takeEdits();
  }

  private takeEdits(): boolean {
    const update = this.document.takeStored();
    if (update) {
      this.nativeQueue.push(update);
    }
    return this.nativeQueue.length > 0;
  }

  private enqueueOperation<T>(operation: () => Promise<T>): Promise<T> {
    const scheduled = this.operationQueue
      .catch(() => undefined)
      .then(operation);

    this.operationQueue = scheduled.then(
      () => undefined,
      () => undefined,
    );

    return scheduled;
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      return;
    }

    this.heartbeatTimer = globalThis.setInterval(() => {
      this.sendPeerPresence('heartbeat');
      this.updatePeerSnapshot(
        this.peerState.pruneStalePeers(Date.now(), PEER_TIMEOUT_MS),
      );
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer === null) {
      return;
    }

    globalThis.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private sendMessage(
    message: PeerControlMessage,
    transport: Transport = this.transport,
  ): void {
    if (!transport.connected) {
      return;
    }

    transport.send(encodeMessage(message)).catch((err) => {
      logger.error('Transport send error', err);
    });
  }

  private sendPeerPresence(
    kind: PeerMessageKind,
    transport: Transport = this.transport,
  ): void {
    this.sendMessage(
      {
        peerId: this.localPeer.peerId,
        kind,
        mode: this.localPeer.mode,
      },
      transport,
    );
  }

  private updatePeerSnapshot(changed: boolean): void {
    if (!changed) {
      return;
    }

    const snapshot = this.getPeerSnapshot();
    for (const listener of this.peerSnapshotListeners) {
      listener(snapshot);
    }
  }

  private setStatus(patch: Partial<NoteSessionStatus>): void {
    this.status = {
      ...this.status,
      ...patch,
    };

    for (const listener of this.statusListeners) {
      listener(this.status);
    }
  }
}
