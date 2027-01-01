import type { ElementRecord } from '../element-record';
import { ElementType } from '../elements/element-type';
import type { InkOutline } from '../elements/ink-element';
import type { Vector2 } from '../geometry';
import type { ResolvedMedia } from '../page-frame/pm/embed/renderer';
import { bytesToBase64 } from '../pdf-export/contract';
import type { PdfPageOrderEntry } from '../pdf-renderer';
import type { StoredNoteLink } from '../sync/repo/types';
import {
  type BlockKind,
  blockOf,
  type FieldContext,
  type Fields,
  type FormulaInk,
  fieldsOf,
  type PdfPage,
  patchBetween,
  pdfPageKey,
  same,
} from './block-fields';
import type {
  CanvasBlock,
  CanvasChange,
  CanvasLook,
  CanvasStroke,
} from './change';
import { cssOf, HIGHLIGHT, type Palette, rgbaOf } from './color';
import {
  Canvas,
  type LiveStroke,
  mediaReferences,
  UndoResult,
} from './generated/canvas_wasm.js';
import { type MediaSource, mediaType } from './media';
import { PageText } from './page/page-text';
import type { TextPlace } from './page/positions';
import {
  compose,
  IDENTITY,
  invert,
  type Matrix,
  matrixOf,
  POSE_KEYS,
  type Pose,
  poseOf,
} from './pose';
import { CoreCanvasStyle } from './style';

const TYPES: Record<BlockKind, ElementType> = {
  text: ElementType.TEXT,
  image: ElementType.IMAGE,
  page: ElementType.PAGE_FRAME,
  pdf: ElementType.PDF,
  shape: ElementType.SHAPE,
  latex: ElementType.LATEX,
  audio: ElementType.AUDIO,
  codeOutput: ElementType.CODE_OUTPUT,
  flag: ElementType.FLAG,
  widget: ElementType.WIDGET,
};
const KINDS = new Map(
  Object.entries(TYPES).map(([kind, type]) => [type, kind as BlockKind]),
);

/** Undo merges edits less than 500 ms apart, so a drag flushed this often stays one step. */
const INK_FLUSH_MS = 300;
/** World units an outline may stray from the true edge. */
const OUTLINE_TOLERANCE = 0.05;

export interface DocumentHost {
  /** Names this installation: it marks recordings as this device's own. */
  device: string;
  media: MediaSource;
  measureFormula(source: string): FormulaInk;
}

export interface PageSlot extends TextPlace {
  id: string;
  /** How far the line is below the top of the node, in page units. */
  drop: number;
  /** The height it keeps free in the text. */
  gap: number | null;
  /** Elements with the same one share a gap. */
  shared: string | null;
  /** What the element's height counts from, in page units, when the layout has told. */
  origin: number | null;
}

export interface DocumentChange {
  origin: 'local' | 'history' | 'remote';
  added: string[];
  removed: string[];
  /** Elements to update, with the fields that changed. Those a local write changed itself are not listed. */
  synced: Map<string, string[]>;
  reordered: boolean;
  /** The text of any page may have changed. */
  pages: boolean;
  style: boolean;
}

/** Elements on their way to another place or canvas. */
export interface CanvasCopy {
  /** A version 1 canvas with just these. */
  canvas: Uint8Array;
  /** By digest, as far as this device has it. */
  media: ReadonlyMap<string, Uint8Array>;
}

/** One element as it is in the document. Fields have the names the element classes bind. */
export type CanvasRecord = ElementRecord & {
  readonly id: string;
  readonly type: ElementType;
  /** Those of a stroke only place it. */
  readonly fields: Readonly<Fields>;
};

/** An open version 1 canvas. Elements read and write their fields through its records. */
export class CanvasDocument {
  public readonly core: Canvas;
  private readonly records = new Map<string, StoredRecord>();
  private readonly orders = new Map<string, string[]>();
  private layers: NonNullable<CanvasChange['layers']> = [];
  private readonly layerOf = new Map<string, string>();
  private locks = new Set<string>();
  private palette = new Map<number, number>();
  private look: CanvasLook | null = null;
  private orderCache: string[] | null = null;
  private readonly listeners = new Set<(change: DocumentChange) => void>();
  private readonly editListeners = new Set<() => void>();
  private unsentEdits = 0;
  private depth = 0;
  private readonly dirty = new Set<StoredRecord>();
  private readonly unsettled = new Set<InkRecord>();
  private inkTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly awaited = new Map<string, Set<string>>();
  private closed = false;
  private readonly pages = new Map<string, PageText>();
  private readonly slotsOf = new Map<string, readonly PageSlot[]>();
  private remoteHolds = 0;
  private readonly heldUpdates: Uint8Array[] = [];
  public readonly fieldContext: FieldContext;
  public readonly canvasStyle = new CoreCanvasStyle(this);

  /** Throws when `bytes` is not a version 1 canvas. Without bytes it starts a new one. */
  public constructor(
    bytes: Uint8Array | null,
    private readonly host: DocumentHost,
  ) {
    this.core = new Canvas(bytes ?? undefined, host.device);
    const document = this;
    this.fieldContext = {
      get palette() {
        return document.palette;
      },
      measureFormula: (source) => host.measureFormula(source),
      media: (digest) => host.media.get(digest),
      storeMedia: (data) => host.media.put(data),
    };
    if (!bytes) {
      this.core.addLayer();
      this.core.undoBoundary();
    }
    this.drain('remote', new Set());
  }

  /** Releases the document's memory. Nothing may use it afterwards. */
  public close(): void {
    this.closed = true;
    this.clearInkTimer();
    this.listeners.clear();
    this.editListeners.clear();
    this.core.free();
  }

  /** Calls `listener` when an edit made here waits in `takeUpdate`. */
  public onLocalEdit(listener: () => void): () => void {
    this.editListeners.add(listener);
    return () => this.editListeners.delete(listener);
  }

  public onChange(listener: (change: DocumentChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Ids of the elements in shown layers, bottom to top. */
  public get order(): readonly string[] {
    this.orderCache ??= this.layers.flatMap((layer) =>
      layer.visible ? (this.orders.get(layer.id) ?? []) : [],
    );
    return this.orderCache;
  }

  public get media(): MediaSource {
    return this.host.media;
  }

  public get style(): CanvasLook | null {
    return this.look;
  }

  public record(id: string): CanvasRecord | null {
    return this.records.get(id) ?? null;
  }

  /** The elements in shown layers, bottom to top. */
  public get elements(): CanvasRecord[] {
    return this.order.flatMap((id) => this.records.get(id) ?? []);
  }

  /** Writes inside `edit` are stored together when the outermost call returns. */
  public transact(edit: () => void): void {
    this.depth++;
    try {
      edit();
    } finally {
      this.depth--;
      if (this.depth === 0) {
        this.flush();
      }
    }
  }

  /** Ends the current undo step. */
  public endStep(): void {
    this.settle();
    this.core.undoBoundary();
  }

  /** Stores ink that was moved or resized but only shown there so far. */
  public settle(): void {
    this.clearInkTimer();
    if (this.unsettled.size === 0) {
      return;
    }
    const ink = [...this.unsettled];
    this.unsettled.clear();
    const refused = new Set(this.storePoses(ink));
    this.drain('local', new Set(ink.map((record) => record.id)));
    this.revert(ink.filter((record) => refused.has(record.id)));
  }

  public undo(redo = false): 'applied' | 'empty' | 'locked' {
    this.flush();
    this.settle();
    const result = this.core.undo(redo);
    this.drain('history', new Set());
    return result === UndoResult.Applied
      ? 'applied'
      : result === UndoResult.Locked
        ? 'locked'
        : 'empty';
  }

  /** The text of a page. Every caller shares one, which stays current. */
  public page(id: string): PageText {
    let text = this.pages.get(id);
    if (!text) {
      text = new PageText(this.core, id, () => this.palette);
      this.pages.set(id, text);
    }
    return text;
  }

  /** The shown pages of a PDF in order. */
  public pdfPages(id: string): readonly PdfPage[] {
    const record = this.records.get(id);
    return record instanceof BlockRecord ? record.pdfPages : [];
  }

  /** What is attached to a page, by where in its text. */
  public slots(page: string): readonly PageSlot[] {
    let slots = this.slotsOf.get(page);
    if (!slots) {
      slots = JSON.parse(this.core.pageSlots(page)) as PageSlot[];
      this.slotsOf.set(page, slots);
    }
    return slots;
  }

  /** Tells where the layout of `page` puts what the elements' heights count from, by element, in page units. */
  public setOrigins(page: string, origins: ReadonlyMap<string, number>): void {
    if (origins.size === 0) {
      return;
    }
    // Not `edit`, which would store a stroke that is still being resized.
    this.core.setOrigins(
      [...origins.keys()],
      Float32Array.from(origins.values()),
    );
    this.slotsOf.set(
      page,
      this.slots(page).map((slot) => ({
        ...slot,
        origin: origins.get(slot.id) ?? slot.origin,
      })),
    );
    this.drain('local', new Set());
  }

  /** The links to other notes in the text of pages. */
  public noteLinks(): StoredNoteLink[] {
    return JSON.parse(this.core.noteLinks());
  }

  /** Points every link at the note `resolve` gives for its title, or at none. */
  public relinkNotes(resolve: (title: string) => string | null): void {
    const ids = Object.fromEntries(
      this.noteLinks().map(({ title }) => [title, resolve(title)]),
    );
    this.edit((core) => core.relinkNotes(JSON.stringify(ids)));
  }

  /** Stores a file given as a data URL and returns the reference pages use for it. */
  public storeDataUrl(url: string): string {
    const [head, body] = [
      url.slice(0, url.indexOf(',')),
      url.slice(url.indexOf(',') + 1),
    ];
    const bytes = head.endsWith(';base64')
      ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
      : new TextEncoder().encode(decodeURIComponent(body));
    return `blob:${this.host.media.put(bytes)}`;
  }

  /** The stored file a page refers to as `src`, to be shown until it is revoked. */
  public async resolveMedia(
    src: string,
    onArrival?: () => void,
  ): Promise<ResolvedMedia | null> {
    const digest = src.slice('blob:'.length);
    const { media } = this.host;
    const bytes = media.get(digest) ?? (await media.load(digest));
    if (!bytes) {
      if (onArrival) {
        media.onArrival(digest, onArrival);
      }
      return null;
    }
    const type = mediaType(bytes);
    const url = URL.createObjectURL(new Blob([bytes.slice()], { type }));
    return {
      url,
      kind: type.startsWith('video/') ? 'video' : 'image',
      revoke: () => URL.revokeObjectURL(url),
    };
  }

  /** The stored file a page refers to as `src`, for documents that leave the app. */
  public async mediaDataUrl(src: string): Promise<string | null> {
    const digest = src.slice('blob:'.length);
    const { media } = this.host;
    const bytes = media.get(digest) ?? (await media.load(digest));
    return bytes
      ? `data:${mediaType(bytes)};base64,${bytesToBase64(bytes)}`
      : null;
  }

  /** Makes updates from elsewhere wait until the returned function is called. */
  public holdRemote(): () => void {
    this.remoteHolds++;
    let held = true;
    return () => {
      if (!held) {
        return;
      }
      held = false;
      this.remoteHolds--;
      if (this.remoteHolds === 0 && !this.closed) {
        for (const update of this.heldUpdates.splice(0)) {
          this.applyRemote(update);
        }
      }
    };
  }

  /**
   * Takes an update or a whole canvas. Throws when it is damaged or in another format; the document is
   * then unchanged.
   */
  public applyRemote(update: Uint8Array): void {
    if (this.remoteHolds > 0) {
      this.heldUpdates.push(update);
      return;
    }
    this.flush();
    this.settle();
    this.core.applyRemote(update);
    this.drain('remote', new Set());
  }

  /** What was edited here since the last call, for saving and for other devices. */
  public takeUpdate(): Uint8Array | undefined {
    this.flush();
    this.settle();
    return this.takeStored();
  }

  /** Like `takeUpdate`, but leaves out ink that is being moved or resized right now. */
  public takeStored(): Uint8Array | undefined {
    this.unsentEdits = 0;
    return this.core.takeUpdate();
  }

  public encode(): Uint8Array {
    this.flush();
    this.settle();
    return this.core.encode();
  }

  /** Runs an edit made directly on `core` and reports it, treating `own` as already up to date. */
  public edit<T>(edit: (core: Canvas) => T, own: Iterable<string> = []): T {
    this.flush();
    this.settle();
    const result = edit(this.core);
    this.drain('local', new Set(own));
    return result;
  }

  /**
   * Adds an element on top. It stays a draft, not saved and missing from `order`, until its fields can
   * be stored: an image or PDF has to wait for its bytes.
   */
  public add(type: ElementType, id: string, fields: Fields): ElementRecord {
    const kind = KINDS.get(type);
    if (!kind) {
      throw new Error('Strokes are added with addStroke');
    }
    const record = new BlockRecord(this, id, kind);
    this.records.set(id, record);
    record.write(fields);
    return record;
  }

  /** Returns the new element's id; null when it can't be stored. */
  public addStroke(stroke: LiveStroke, rgba: number | null): string | null {
    return this.edit(
      (core) =>
        core.commitStroke(this.drawingLayer(), stroke, rgba ?? undefined) ??
        null,
    );
  }

  /** Returns what stayed because it is locked. Attached elements go with their page or PDF. */
  public remove(ids: string[]): string[] {
    return this.edit((core) => {
      const stored = ids.filter((id) => {
        const record = this.records.get(id);
        if (record instanceof BlockRecord && record.isDraft) {
          record.deleted = true;
          this.records.delete(id);
          return false;
        }
        return true;
      });
      return core.remove(stored);
    });
  }

  /** `circles` is x, y and radius in world units, repeated. */
  public erase(circles: number[], precise: boolean): void {
    this.edit((core) => core.erase(Float32Array.from(circles), precise));
  }

  /** `shown` has the elements that are displayed elsewhere than they are stored. Null when there is nothing to copy. */
  public copy(
    ids: string[],
    shown: ReadonlyMap<string, DOMRect>,
  ): CanvasCopy | null {
    this.flush();
    this.settle();
    const rects = [...shown.values()].flatMap((r) => [
      r.x,
      r.y,
      r.width,
      r.height,
    ]);
    const canvas = this.core.copy(
      ids,
      [...shown.keys()],
      Float32Array.from(rects),
    );
    if (!canvas) {
      return null;
    }
    const media = new Map<string, Uint8Array>();
    for (const digest of mediaReferences(canvas)) {
      const bytes = this.host.media.get(digest);
      if (bytes) {
        media.set(digest, bytes);
      }
    }
    return { canvas, media };
  }

  /** Adds copied elements on top, as one undo step, and returns their ids. Throws when the copy is damaged. */
  public paste({ canvas, media }: CanvasCopy, by: Vector2): string[] {
    for (const bytes of media.values()) {
      this.host.media.put(bytes);
    }
    const ids = this.edit((core) =>
      core.paste(this.drawingLayer(), canvas, by.x, by.y),
    );
    this.endStep();
    return ids;
  }

  public reorder(ids: string[], higher: boolean): void {
    this.edit((core) => core.reorder(ids, higher));
  }

  /** The layer new elements go to. */
  public drawingLayer(): string {
    return this.core.drawingLayer() ?? this.core.addLayer();
  }

  /** @internal */
  public isLocked(id: string): boolean {
    const layer = this.layers.find((l) => l.id === this.layerOf.get(id));
    if (this.locks.has(id) || layer?.locked) {
      return true;
    }
    const record = this.records.get(id);
    return (
      record instanceof InkRecord &&
      record.frame !== null &&
      this.isLocked(record.frame)
    );
  }

  /** @internal */
  public wrote(record: StoredRecord): void {
    this.dirty.add(record);
    if (this.depth === 0) {
      this.flush();
    }
  }

  /** @internal */
  public posed(record: InkRecord): void {
    this.unsettled.add(record);
    this.inkTimer ??= setTimeout(() => {
      this.inkTimer = null;
      const moved = [...this.unsettled].filter((ink) => ink.onlyMoved);
      const rest = [...this.unsettled].filter((ink) => !ink.onlyMoved);
      this.unsettled.clear();
      for (const ink of moved) {
        this.unsettled.add(ink);
      }
      this.settle();
      // Every scaling re-encodes the stroke, so those wait for the end of the gesture.
      for (const ink of rest) {
        this.unsettled.add(ink);
      }
    }, INK_FLUSH_MS);
  }

  private clearInkTimer(): void {
    if (this.inkTimer !== null) {
      clearTimeout(this.inkTimer);
      this.inkTimer = null;
    }
  }

  private flush(): void {
    if (this.dirty.size === 0) {
      return;
    }
    const written = [...this.dirty];
    this.dirty.clear();
    const refused = written.filter(
      (record) => !record.deleted && !record.store(this.core),
    );
    this.drain('local', new Set(written.map((record) => record.id)));
    for (const record of written) {
      if (record instanceof BlockRecord && record.hasNewText) {
        this.dirty.add(record);
      }
    }
    this.flush();
    this.revert(refused);
  }

  /** Shows refused elements as they are stored. */
  private revert(records: StoredRecord[]): void {
    const change = nothing('local');
    for (const record of records) {
      if (!record.deleted) {
        change.synced.set(record.id, record.reload());
      }
    }
    if (change.synced.size > 0) {
      this.emit(change);
    }
  }

  private storePoses(ink: InkRecord[]): string[] {
    const refused: string[] = [];
    const moves = new Map<string, { ids: string[]; by: [number, number] }>();
    const posed: InkRecord[] = [];
    for (const record of ink) {
      if (record.deleted) {
        continue;
      }
      if (!record.onlyMoved) {
        posed.push(record);
        continue;
      }
      const by = record.unstoredMove();
      if (by[0] !== 0 || by[1] !== 0) {
        const key = by.join();
        const move = moves.get(key) ?? { ids: [], by };
        move.ids.push(record.id);
        moves.set(key, move);
        record.moved(by);
      }
    }
    for (const { ids, by } of moves.values()) {
      refused.push(...this.core.moveInk(ids, ...by));
    }
    if (posed.length > 0) {
      const poses = posed.flatMap((record) => record.takePoses());
      refused.push(
        ...this.core.poseInk(
          posed.map((record) => record.id),
          Float32Array.from(poses),
        ),
      );
    }
    return refused;
  }

  private drain(origin: DocumentChange['origin'], own: Set<string>): void {
    this.readChange(origin, own);
    const unsent = this.core.unsentEdits();
    if (unsent > this.unsentEdits) {
      this.unsentEdits = unsent;
      for (const listener of [...this.editListeners]) {
        listener();
      }
    }
  }

  private readChange(origin: DocumentChange['origin'], own: Set<string>): void {
    const json = this.core.takeChange();
    if (!json) {
      return;
    }
    const change: CanvasChange = JSON.parse(json);
    const out = nothing(origin);
    if (change.colors) {
      this.palette = new Map(change.colors);
    }
    if (change.locked) {
      this.locks = new Set(change.locked);
    }
    if (change.style) {
      this.look = change.style;
      out.style = true;
    }
    if (change.blocksRevision !== undefined) {
      this.slotsOf.clear();
    }
    out.pages =
      change.blocksRevision !== undefined || change.colors !== undefined;
    for (const text of this.pages.values()) {
      if (change.colors) {
        text.repaint();
      } else if (out.pages) {
        text.invalidate();
      }
    }
    this.readOrders(change);
    out.reordered = change.orders !== undefined || change.layers !== undefined;

    const shown = new Set(this.order);
    const touched = new Map<string, string[]>();
    for (const block of change.blocks ?? []) {
      const record = this.records.get(block.id);
      if (record instanceof BlockRecord) {
        touched.set(block.id, record.accept(block, own.has(block.id)));
      } else {
        const added = new BlockRecord(this, block.id, block.body.kind);
        added.accept(block, false);
        this.records.set(block.id, added);
      }
      this.awaitMedia(block);
    }
    for (const stroke of change.strokes ?? []) {
      const record = this.records.get(stroke.id);
      if (record instanceof InkRecord) {
        // A stroke that gets loose is listed twice.
        touched.set(stroke.id, [
          ...(touched.get(stroke.id) ?? []),
          ...record.accept(stroke, own.has(stroke.id)),
        ]);
      } else {
        this.records.set(stroke.id, new InkRecord(this, stroke));
      }
    }
    for (const id of change.removed ?? []) {
      const record = this.records.get(id);
      if (record) {
        record.deleted = true;
        this.records.delete(id);
        this.layerOf.delete(id);
        this.pages.delete(id);
        this.core.forgetPage(id);
      }
    }
    if (change.colors) {
      // A palette entry never changes, but its color can arrive after the element that uses it.
      for (const [id, record] of this.records) {
        if (!touched.has(id)) {
          touched.set(id, record.repaint());
        }
      }
    }
    if (change.locked || change.layers) {
      for (const [id, record] of this.records) {
        if (record.locked !== this.isLocked(id)) {
          record.locked = !record.locked;
          touched.set(id, [...(touched.get(id) ?? []), 'locked']);
        }
      }
    }

    if (out.reordered) {
      // An element in a layer that gets hidden counts as removed.
      for (const id of this.visible) {
        if (!shown.has(id)) {
          out.removed.push(id);
        }
      }
      for (const id of this.order) {
        if (!this.visible.has(id) && this.records.has(id)) {
          out.added.push(id);
        }
      }
      this.visible = shown;
    }
    const added = new Set(out.added);
    for (const [id, keys] of touched) {
      if (keys.length > 0 && !added.has(id) && shown.has(id)) {
        out.synced.set(id, keys);
      }
    }
    this.emit(out);
  }

  private visible = new Set<string>();

  private readOrders(change: CanvasChange): void {
    if (change.layers) {
      this.layers = change.layers;
      const kept = new Set(change.layers.map((layer) => layer.id));
      for (const id of [...this.orders.keys()]) {
        if (!kept.has(id)) {
          this.orders.delete(id);
        }
      }
    }
    for (const { layer, at, remove, insert } of change.orders ?? []) {
      const order = this.orders.get(layer) ?? [];
      // Not a spread: a new note can bring more ids than a call takes arguments.
      this.orders.set(
        layer,
        order.slice(0, at).concat(insert, order.slice(at + remove)),
      );
      for (const id of insert) {
        this.layerOf.set(id, layer);
      }
    }
    if (change.layers || change.orders) {
      this.orderCache = null;
    }
  }

  private awaitMedia(block: CanvasBlock): void {
    const digest = 'blob' in block.body ? block.body.blob : null;
    if (!digest || this.host.media.get(digest)) {
      return;
    }
    const waiting = this.awaited.get(digest);
    if (waiting) {
      waiting.add(block.id);
      return;
    }
    const ids = new Set([block.id]);
    this.awaited.set(digest, ids);
    this.loadAwaited(digest, ids);
  }

  private loadAwaited(digest: string, ids: Set<string>): void {
    void this.host.media.load(digest).then((bytes) => {
      if (this.closed) {
        return;
      }
      if (!bytes) {
        this.host.media.onArrival(digest, () => this.loadAwaited(digest, ids));
        return;
      }
      this.awaited.delete(digest);
      const change = nothing('remote');
      for (const id of ids) {
        const record = this.records.get(id);
        if (record instanceof BlockRecord) {
          change.synced.set(id, record.mediaArrived());
        }
      }
      this.emit(change);
    });
  }

  private emit(change: DocumentChange): void {
    for (const listener of [...this.listeners]) {
      listener(change);
    }
  }
}

function nothing(origin: DocumentChange['origin']): DocumentChange {
  return {
    origin,
    added: [],
    removed: [],
    synced: new Map(),
    reordered: false,
    pages: false,
    style: false,
  };
}

interface StoredPlace {
  frame: string;
  pdfPage?: string | null;
}

abstract class StoredRecord implements ElementRecord {
  public deleted = false;
  public locked = false;
  public abstract readonly type: ElementType;
  public fields: Fields = {};

  protected constructor(
    protected readonly document: CanvasDocument,
    public readonly id: string,
  ) {}

  public get(key: string): unknown {
    switch (key) {
      case 'type':
        return this.type;
      case 'uuid':
        return this.id;
      case 'locked':
        return this.locked;
      case 'pageAnchor': {
        const { anchor } = this;
        const pages = anchor?.pdfPage
          ? this.document.pdfPages(anchor.frame)
          : null;
        const page = pages?.find((p) => p.id === anchor?.pdfPage);
        return (
          anchor && {
            frameId: anchor.frame,
            ...(page && { page: pdfPageKey(page) }),
          }
        );
      }
      default:
        return this.fields[key];
    }
  }

  public has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  public write(fields: Record<string, unknown>): void {
    if (this.deleted) {
      return;
    }
    const { locked, ...rest } = fields;
    if (typeof locked === 'boolean') {
      this.document.edit((core) => core.setLocked([this.id], locked));
    }
    this.change(rest);
  }

  protected abstract get anchor(): StoredPlace | null;
  protected abstract change(fields: Fields): void;
  /** Writes what changed. False when the document refused it. */
  public abstract store(core: Canvas): boolean;
  /** Goes back to what is stored and names the fields that differ. */
  public abstract reload(): string[];
  /** Names the fields that show another color now that the palette has changed. */
  public abstract repaint(): string[];
}

function differing(old: Fields, now: Fields): string[] {
  const keys = new Set([...Object.keys(old), ...Object.keys(now)]);
  return [...keys].filter((key) => !same(old[key], now[key]));
}

class BlockRecord extends StoredRecord {
  public readonly type: ElementType;
  /** Null for a draft. */
  private stored: CanvasBlock | null = null;
  /** The fields as last stored. `fields` can be ahead of them. */
  private base: Fields = {};

  public constructor(
    document: CanvasDocument,
    id: string,
    private readonly kind: BlockKind,
  ) {
    super(document, id);
    this.type = TYPES[kind];
  }

  public get isDraft(): boolean {
    return this.stored === null;
  }

  /** The text of a PDF goes by the ids its pages get when it is stored. */
  public get hasNewText(): boolean {
    return !this.isDraft && !same(this.base.pdfText, this.fields.pdfText);
  }

  protected get anchor(): CanvasBlock['anchor'] {
    return this.stored?.anchor ?? null;
  }

  protected change(fields: Fields): void {
    this.fields = { ...this.fields, ...fields };
    this.document.wrote(this);
  }

  public store(core: Canvas): boolean {
    const cx = this.document.fieldContext;
    const next = blockOf(this.kind, this.fields, this.stored, cx);
    if (!this.stored) {
      const layer = this.document.drawingLayer();
      if (core.addBlock(layer, this.id, JSON.stringify(next))) {
        const { pdfText: _, ...stored } = this.fields;
        this.base = stored;
      }
      return true;
    }
    const done = this.storeResults(core, this.stored);
    if (!this.storePdfPages(core)) {
      return false;
    }
    const patch = patchBetween(
      blockOf(this.kind, this.base, this.stored, cx),
      next,
      this.stored,
    );
    if (patch && !core.editBlock(this.id, JSON.stringify(patch))) {
      return false;
    }
    this.base = { ...this.fields };
    return done;
  }

  public get pdfPages(): readonly PdfPage[] {
    const body = this.stored?.body;
    return (body?.kind === 'pdf' && body.pages) || [];
  }

  /** Stores inserted blank pages and deleted pages. False when the document refused one. */
  private storePdfPages(core: Canvas): boolean {
    const order = this.fields.pageOrder as PdfPageOrderEntry[] | undefined;
    if (!order || same(order, this.base.pageOrder)) {
      return true;
    }
    const keys = new Set(
      order.map((page) => (page.kind === 'pdf' ? page.originalIndex : page.id)),
    );
    const stored = new Set(this.pdfPages.map(pdfPageKey));
    const gone = this.pdfPages.filter((page) => !keys.has(pdfPageKey(page)));
    const done =
      gone.every((page) => core.removePdfPage(this.id, page.id)) &&
      order.every(
        (page, at) =>
          page.kind === 'pdf' ||
          stored.has(page.id ?? '') ||
          core.insertPdfBlank(this.id, at, page.size.w, page.size.h),
      );
    this.base.pageOrder = order;
    return done;
  }

  /**
   * Results of background work have their own writers, which work on locked elements and skip undo.
   * False when the document refused a transcript.
   */
  private storeResults(core: Canvas, stored: CanvasBlock): boolean {
    const changed = (key: string) => !same(this.base[key], this.fields[key]);
    if (this.kind === 'widget' && changed('state')) {
      const { state } = this.fields;
      core.setWidgetState(
        this.id,
        typeof state === 'string' ? state : undefined,
      );
      this.base.state = state;
    }
    const texts = this.fields.pdfText;
    if (Array.isArray(texts) && changed('pdfText')) {
      const pages = this.pdfPages.filter((page) => page.sourceIndex !== null);
      core.setPdfText(
        this.id,
        pages.map((page) => page.id),
        pages.map((page) => texts[page.sourceIndex ?? 0] ?? ''),
      );
      this.base.pdfText = texts;
    }
    if (stored.body.kind !== 'audio') {
      return true;
    }
    if (changed('transcribingPeerId')) {
      if (this.fields.transcribingPeerId) {
        core.claimTranscription(this.id);
      } else {
        core.releaseTranscription(this.id);
      }
    }
    const segments = this.fields.transcriptSegments as
      | { startSeconds: number; endSeconds: number; text: string }[]
      | undefined;
    const { blob } = stored.body;
    if (changed('transcriptSegments') && blob && segments?.length) {
      const list = segments.map((s) => ({
        start: s.startSeconds,
        end: s.endSeconds,
        text: s.text,
      }));
      return core.publishTranscript(this.id, blob, JSON.stringify(list));
    }
    return true;
  }

  private read(): Fields {
    return this.stored
      ? fieldsOf(this.stored, this.document.fieldContext)
      : this.fields;
  }

  private take(now: Fields, keys: string[]): string[] {
    for (const key of keys) {
      this.fields[key] = now[key];
      this.base[key] = now[key];
    }
    return keys;
  }

  public reload(): string[] {
    const fields = this.read();
    const keys = differing(this.fields, fields);
    this.base = { ...fields };
    this.fields = { ...fields };
    return keys;
  }

  /** Takes over a stored change. Only the fields it touched are read again, unless they place the element. */
  public accept(block: CanvasBlock, own: boolean): string[] {
    const old = this.stored ? this.read() : {};
    const moved = !same(this.anchor, block.anchor);
    this.stored = block;
    const anchored = moved ? ['pageAnchor', 'makesSpace'] : [];
    const now = this.read();
    if (own) {
      // The document names inserted pages itself.
      const named = this.kind === 'pdf' ? ['pageOrder'] : [];
      const renamed = named.filter((key) => !same(now[key], this.fields[key]));
      this.fields = { ...now, ...this.fields };
      this.base = { ...now, ...this.base };
      return [...this.take(now, renamed), ...anchored];
    }
    let keys = differing(old, now);
    if (keys.some((key) => GEOMETRY.has(key))) {
      const geometry = Object.keys(now).filter((key) => GEOMETRY.has(key));
      keys = [...new Set([...keys, ...geometry])];
    }
    return [...this.take(now, keys), ...anchored];
  }

  public repaint(): string[] {
    const now = this.read();
    const keys = ['color', 'richText'];
    return this.take(
      now,
      keys.filter((key) => key in now && !same(now[key], this.base[key])),
    );
  }

  /** By place in the file. Undefined unless all shown pages have been read. */
  private storedPdfText(): string[] | undefined {
    const texts: string[] = [];
    for (const { id, sourceIndex } of this.pdfPages) {
      if (sourceIndex === null) {
        continue;
      }
      const text = this.document.core.pdfText(this.id, id);
      if (text === undefined) {
        return undefined;
      }
      texts[sourceIndex] = text;
    }
    return Array.from(texts, (text) => text ?? '');
  }

  public mediaArrived(): string[] {
    const now = this.read();
    const keys = ['imageData', 'pdfData', 'audioData'];
    return this.take(
      now,
      keys.filter((key) => now[key] !== undefined && !this.fields[key]),
    );
  }

  public override get(key: string): unknown {
    if (key === 'makesSpace') {
      return this.stored?.anchor?.makesSpace;
    }
    if (key === 'pdfText' && this.kind === 'pdf') {
      return this.fields.pdfText ?? this.storedPdfText();
    }
    return super.get(key);
  }
}

/** Fields that only mean something together. */
const GEOMETRY = new Set<string>([
  ...POSE_KEYS,
  'geom',
  'boxWidth',
  'boxHeight',
  'width',
  'height',
  'pageWidth',
  'cropX',
  'cropY',
  'cropW',
  'cropH',
]);

/**
 * A stroke, free or attached. Elements draw it in local coordinates: the stored ones as they were when
 * it was last read, which its own moves and resizes do not change.
 */
export class InkRecord extends StoredRecord {
  public readonly type = ElementType.STROKE;
  public frame: string | null;
  private makesSpace: boolean | undefined;
  private pdfPage: string | null;
  /** From stored coordinates to the world. */
  private matrix: Matrix;
  /** From local coordinates to where the stored stroke is. `fields` can be ahead of it. */
  private storedPose: Pose;
  private storedBounds: CanvasStroke['bounds'];
  /** Left, top, right, bottom in local coordinates. */
  public bounds: CanvasStroke['bounds'];
  private outlineCache: ReadOutline | null = null;
  private reposed = false;
  private colorCache: { palette: Palette; css: string } | null = null;

  public constructor(document: CanvasDocument, stroke: CanvasStroke) {
    super(document, stroke.id);
    this.frame = stroke.frame ?? null;
    this.makesSpace = stroke.makesSpace;
    this.pdfPage = stroke.pdfPage ?? null;
    this.matrix = stroke.matrix ?? IDENTITY;
    this.storedPose = poseOf(this.matrix);
    this.storedBounds = stroke.bounds;
    this.bounds = stroke.bounds;
    this.fields = { ...this.storedPose };
  }

  protected get anchor(): StoredPlace | null {
    return this.frame ? { frame: this.frame, pdfPage: this.pdfPage } : null;
  }

  private get pose(): Pose {
    return this.fields as unknown as Pose;
  }

  private toLocal(): Matrix {
    return compose(this.matrix, invert(matrixOf(this.storedPose)));
  }

  /** In local coordinates. Null once the stroke is gone. */
  public get outline(): InkOutline | null {
    return this.read();
  }

  private read(): ReadOutline | null {
    if (this.outlineCache || this.deleted) {
      return this.outlineCache;
    }
    const { core } = this.document;
    const outline = core.strokeOutline(this.id, OUTLINE_TOLERANCE);
    if (!outline) {
      return null;
    }
    const points = outline.takePoints();
    transform(points, 2, this.toLocal());
    const [a, b, c, d] = matrixOf(this.storedPose);
    this.outlineCache = {
      points,
      starts: outline.takeStarts(),
      color: outline.color | (outline.highlight ? HIGHLIGHT : 0),
      thickness:
        (core.inkThickness(this.id) ?? 0) / Math.sqrt(Math.abs(a * d - b * c)),
    };
    outline.free();
    return this.outlineCache;
  }

  /** The centreline in local coordinates: x, y, radius, and 0 where a run starts. */
  public samples(): Float32Array {
    const samples =
      this.document.core.strokeSamples(this.id) ?? new Float32Array();
    const toLocal = this.toLocal();
    transform(samples, 4, toLocal);
    const [a, b, c, d] = toLocal;
    const scale = Math.sqrt(Math.abs(a * d - b * c));
    for (let i = 2; i < samples.length; i += 4) {
      samples[i] *= scale;
    }
    return samples;
  }

  private get css(): string {
    const { palette } = this.document.fieldContext;
    if (this.colorCache?.palette !== palette) {
      const css = cssOf(this.read()?.color ?? 0, palette);
      this.colorCache = { palette, css };
    }
    return this.colorCache.css;
  }

  public override get(key: string): unknown {
    switch (key) {
      case 'color':
        return this.css;
      case 'size':
        return this.read()?.thickness ?? 0;
      case 'makesSpace':
        return this.makesSpace;
      default:
        return super.get(key);
    }
  }

  protected change({ color, size, ...pose }: Fields): void {
    if (typeof color === 'string' || typeof size === 'number') {
      // One edit: the first change to reach the document makes this read its pose again.
      const { scaleX, scaleY } = this.pose;
      const scale = Math.sqrt(Math.abs(scaleX * scaleY));
      this.document.edit((core) => {
        if (typeof color === 'string') {
          core.recolorInk([this.id], rgbaOf(color).rgba ?? undefined);
        }
        if (typeof size === 'number') {
          core.setInkThickness([this.id], size * scale);
        }
      });
    }
    this.fields = { ...this.fields, ...pose };
    if (POSE_KEYS.some((key) => !same(this.pose[key], this.storedPose[key]))) {
      this.document.posed(this);
    }
  }

  public store(): boolean {
    return true;
  }

  public get onlyMoved(): boolean {
    return (['scaleX', 'scaleY', 'rotation'] as const).every((key) =>
      same(this.pose[key], this.storedPose[key]),
    );
  }

  /** In the sixteenths strokes move by. What is left over goes into the next move. */
  public unstoredMove(): [number, number] {
    const step = (key: 'offsetX' | 'offsetY') =>
      Math.round((this.pose[key] - this.storedPose[key]) * 16) / 16;
    return [step('offsetX'), step('offsetY')];
  }

  public moved([dx, dy]: [number, number]): void {
    this.storedPose = {
      ...this.storedPose,
      offsetX: this.storedPose.offsetX + dx,
      offsetY: this.storedPose.offsetY + dy,
    };
  }

  /** The stored pose, then the shown one, which counts as stored from here on. */
  public takePoses(): number[] {
    const from = this.storedPose;
    this.storedPose = { ...this.pose };
    this.reposed = true;
    return [from, this.storedPose].flatMap((pose) =>
      POSE_KEYS.map((key) => pose[key]),
    );
  }

  /**
   * Core moves the centreline and keeps the pen round, so a stretched outline shown during the
   * gesture is not what was stored. The pose stays.
   */
  private reoutline(): string[] {
    this.reposed = false;
    this.outlineCache = null;
    this.bounds = this.sampleBounds();
    return ['outline'];
  }

  /** The stored line and its round pen, boxed along the local axes. */
  private sampleBounds(): CanvasStroke['bounds'] {
    const samples =
      this.document.core.strokeSamples(this.id) ?? new Float32Array();
    const toLocal = this.toLocal();
    const [a, b, c, d] = toLocal;
    transform(samples, 4, toLocal);
    const [rx, ry] = [Math.hypot(a, c), Math.hypot(b, d)];
    const bounds: CanvasStroke['bounds'] = [
      Infinity,
      Infinity,
      -Infinity,
      -Infinity,
    ];
    for (let i = 0; i < samples.length; i += 4) {
      const [x, y, r] = [samples[i], samples[i + 1], samples[i + 2]];
      bounds[0] = Math.min(bounds[0], x - r * rx);
      bounds[1] = Math.min(bounds[1], y - r * ry);
      bounds[2] = Math.max(bounds[2], x + r * rx);
      bounds[3] = Math.max(bounds[3], y + r * ry);
    }
    return bounds;
  }

  public reload(): string[] {
    this.reposed = false;
    this.outlineCache = null;
    this.colorCache = null;
    this.bounds = this.storedBounds;
    this.storedPose = poseOf(this.matrix);
    this.fields = { ...this.storedPose };
    return [...POSE_KEYS, 'outline', 'color', 'size'];
  }

  public repaint(): string[] {
    // Not read yet means not drawn yet.
    const before = this.colorCache?.css;
    return before !== undefined && this.css !== before ? ['color'] : [];
  }

  public accept(stroke: CanvasStroke, own: boolean): string[] {
    const frame = stroke.frame ?? null;
    const anchored =
      frame !== this.frame ||
      stroke.makesSpace !== this.makesSpace ||
      (stroke.pdfPage ?? null) !== this.pdfPage
        ? ['pageAnchor', 'makesSpace']
        : [];
    this.makesSpace = stroke.makesSpace;
    this.pdfPage = stroke.pdfPage ?? null;
    const matrix = stroke.matrix ?? IDENTITY;
    this.frame = frame;
    this.storedBounds = stroke.bounds;
    if (own) {
      this.matrix = matrix;
      return this.reposed ? [...anchored, ...this.reoutline()] : anchored;
    }
    if (stroke.moved) {
      const shift = compose(invert(this.matrix), matrix);
      this.matrix = matrix;
      this.storedPose = poseOf(compose(matrixOf(this.storedPose), shift));
      this.fields = { ...poseOf(compose(matrixOf(this.pose), shift)) };
      return [...POSE_KEYS, ...anchored];
    }
    this.matrix = matrix;
    return [...this.reload(), ...anchored];
  }
}

interface ReadOutline extends InkOutline {
  /** A palette index with the highlight bit. */
  color: number;
  thickness: number;
}

/** Maps the x and y that start every `stride` numbers. */
function transform(points: Float32Array, stride: number, by: Matrix): void {
  if (same(by, IDENTITY)) {
    return;
  }
  const [a, b, c, d, dx, dy] = by;
  for (let i = 0; i < points.length; i += stride) {
    const [x, y] = [points[i], points[i + 1]];
    points[i] = a * x + c * y + dx;
    points[i + 1] = b * x + d * y + dy;
  }
}
