import {
  CanvasDocument,
  loadCanvasCore,
  type MediaSource,
  mediaDigest,
} from '@myelin/editor/canvas-core';
import type { CanvasViewport } from '@myelin/editor/canvas-viewport';
import {
  loadFormulaFonts,
  measureFormula,
} from '@myelin/editor/elements/latex/measure';

// `myelin-try` still holds canvases in the format from before version 1.
const DB_NAME = 'myelin-try-canvas';
/** The whole canvas under `SNAPSHOT`, and the updates since then under the keys after it. */
const UPDATES_STORE = 'updates';
const SNAPSHOT = 0;
const MEDIA_STORE = 'media';
const VIEW_STORAGE_KEY = 'myelin:try-canvas-view';
const SAVE_DELAY_MS = 300;

// Throttled, not debounced, so continuous edits still save.
function throttledSave(key: string, serialize: () => string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    try {
      localStorage.setItem(key, serialize());
    } catch (error) {
      // Over quota or storage blocked: the canvas keeps working, unsaved.
      console.warn('Could not save the try-it canvas', error);
    }
  };
  return {
    schedule: () => {
      timer ??= setTimeout(save, SAVE_DELAY_MS);
    },
    flush: () => {
      if (timer !== undefined) {
        save();
      }
    },
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(UPDATES_STORE, { autoIncrement: true });
      request.result.createObjectStore(MEDIA_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function settle(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

class TryCanvasMedia implements MediaSource {
  private readonly known = new Map<string, Uint8Array>();
  private readonly unstored = new Map<string, Uint8Array>();

  public constructor(private readonly db: IDBDatabase | null) {}

  public get(digest: string): Uint8Array | undefined {
    return this.known.get(digest);
  }

  public put(bytes: Uint8Array): string {
    const digest = mediaDigest(bytes);
    if (!this.known.has(digest)) {
      this.known.set(digest, bytes);
      this.unstored.set(digest, bytes);
    }
    return digest;
  }

  public async load(digest: string): Promise<Uint8Array | null> {
    const known = this.known.get(digest);
    if (known || !this.db) {
      return known ?? null;
    }
    const transaction = this.db.transaction(MEDIA_STORE);
    const request = transaction.objectStore(MEDIA_STORE).get(digest);
    await settle(transaction);
    const bytes = request.result as Uint8Array | undefined;
    if (bytes) {
      this.known.set(digest, bytes);
    }
    return bytes ?? null;
  }

  // Media is stored with the update that uses it, so nothing arrives later.
  public onArrival(): void {}

  /** Adds what the canvas got since the last call to `transaction`. */
  public store(transaction: IDBTransaction): void {
    for (const [digest, bytes] of this.unstored) {
      transaction.objectStore(MEDIA_STORE).put(bytes, digest);
    }
    this.unstored.clear();
  }
}

// One transaction, so an update another tab appends meanwhile is either merged here or kept after,
// and two new tabs start from the same canvas.
async function loadAndCompact(
  db: IDBDatabase,
  open: (bytes: Uint8Array | null) => CanvasDocument,
): Promise<CanvasDocument> {
  const transaction = db.transaction(UPDATES_STORE, 'readwrite');
  const store = transaction.objectStore(UPDATES_STORE);
  const request = store.getAll();
  let document: CanvasDocument | null = null;
  request.onsuccess = () => {
    const [snapshot, ...updates] = request.result as Uint8Array[];
    document = open(snapshot ?? null);
    for (const update of updates) {
      document.applyRemote(update);
    }
    if (!snapshot || updates.length > 0) {
      store.clear();
      store.put(document.encode(), SNAPSHOT);
    }
  };
  await settle(transaction);
  return document as unknown as CanvasDocument;
}

export interface TryCanvas {
  document: CanvasDocument;
  close(): void;
}

/**
 * Opens the saved try-it canvas and saves every edit as its own record, so tabs never overwrite
 * each other. Edits from other open tabs are applied live. Without storage the canvas starts blank
 * and keeps working, unsaved.
 */
export async function openTryCanvas(): Promise<TryCanvas> {
  await Promise.all([loadCanvasCore(), loadFormulaFonts()]);
  const channel = new BroadcastChannel(DB_NAME);
  let document: CanvasDocument | null = null;
  const early: Uint8Array[] = [];
  channel.onmessage = (event: MessageEvent<Uint8Array>) => {
    if (document) {
      document.applyRemote(event.data);
    } else {
      early.push(event.data);
    }
  };

  let db: IDBDatabase | null = null;
  let media = new TryCanvasMedia(null);
  const open = (bytes: Uint8Array | null) =>
    new CanvasDocument(bytes, { device: 'try', media, measureFormula });
  try {
    db = await openDatabase();
    media = new TryCanvasMedia(db);
    document = await loadAndCompact(db, open);
  } catch (error) {
    console.warn('Could not restore the try-it canvas', error);
    db?.close();
    db = null;
    media = new TryCanvasMedia(null);
    document = open(null);
  }
  const canvas = document;
  for (const update of early) {
    canvas.applyRemote(update);
  }
  // A new canvas reports its first layer, which is in the snapshot already.
  canvas.takeStored();
  let saved: Promise<void> = Promise.resolve();
  const save = (update: Uint8Array | undefined) => {
    if (!update || !db) {
      return;
    }
    const transaction = db.transaction(
      [UPDATES_STORE, MEDIA_STORE],
      'readwrite',
    );
    transaction.objectStore(UPDATES_STORE).add(update);
    media.store(transaction);
    // Posted once it is stored: the other tabs look up its media there.
    saved = settle(transaction).then(
      () => channel.postMessage(update),
      (error) => console.warn('Could not save the try-it canvas', error),
    );
  };
  const stopSaving = canvas.onLocalEdit(() => save(canvas.takeStored()));
  return {
    document: canvas,
    close: () => {
      stopSaving();
      save(canvas.takeUpdate());
      canvas.close();
      // Lets the transactions above commit first.
      db?.close();
      void saved.then(() => channel.close());
    },
  };
}

/** Restores the saved camera, then saves it as it moves, as the app does per note. */
export function persistTryCanvasView(viewport: CanvasViewport): () => void {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_STORAGE_KEY) ?? 'null');
    // setView doesn't validate; a garbled save would leave the canvas blank.
    if (
      Number.isFinite(saved?.zoom) &&
      Number.isFinite(saved?.offset?.x) &&
      Number.isFinite(saved?.offset?.y)
    ) {
      viewport.setView(saved);
    }
  } catch (error) {
    console.warn('Could not read the saved try-it view', error);
  }

  const { schedule, flush } = throttledSave(VIEW_STORAGE_KEY, () =>
    JSON.stringify({ zoom: viewport.zoom, offset: viewport.offset }),
  );
  const unsubscribe = viewport.onViewChange(schedule);
  return () => {
    unsubscribe();
    flush();
  };
}
