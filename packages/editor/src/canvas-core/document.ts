import type { ElementRecord } from '../element-record';
import { ElementType } from '../elements/element-type';
import {
  type BlockKind,
  blockOf,
  type FieldContext,
  type Fields,
  type FormulaInk,
  fieldsOf,
  patchBetween,
  same,
} from './block-fields';
import type {
  CanvasBlock,
  CanvasChange,
  CanvasLook,
  CanvasStroke,
} from './change';
import { cssOf, HIGHLIGHT, rgbaOf } from './color';
import {
  Canvas,
  type LiveStroke,
  UndoResult,
} from './generated/canvas_wasm.js';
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

/** Closed polygons to fill together with the nonzero rule. */
export interface InkOutline {
  /** x and y alternating. */
  points: Float32Array;
  /** The index of each polygon's first point. */
  starts: Uint32Array;
  color: string;
  /** The width it is drawn with; 0 for ink that never had one. */
  thickness: number;
}

/** Bytes of images, PDFs and recordings, by SHA-256. The document only stores the digests. */
export interface MediaSource {
  get(digest: string): Uint8Array | undefined;
  /** Returns the digest; the bytes must reach the disk before the document does. */
  put(bytes: Uint8Array): string;
  /** Null when nothing has the bytes. */
  load(digest: string): Promise<Uint8Array | null>;
}

export interface DocumentHost {
  /** Names this installation: it marks recordings as this device's own. */
  device: string;
  media: MediaSource;
  measureFormula(source: string): FormulaInk;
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
  private depth = 0;
  private readonly dirty = new Set<StoredRecord>();
  private readonly unsettled = new Set<InkRecord>();
  private inkTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly awaited = new Map<string, Set<string>>();
  private closed = false;
  public readonly fieldContext: FieldContext;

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
    this.core.free();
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

  public get style(): CanvasLook | null {
    return this.look;
  }

  public record(id: string): (ElementRecord & { type: ElementType }) | null {
    return this.records.get(id) ?? null;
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

  /** Throws when the update is damaged; the document is then unchanged. */
  public applyRemote(update: Uint8Array): void {
    this.flush();
    this.settle();
    this.core.applyRemote(update);
    this.drain('remote', new Set());
  }

  /** What was edited here since the last call, for saving and for other devices. */
  public takeUpdate(): Uint8Array | undefined {
    this.flush();
    this.settle();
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

  /** Adds an element on top. Null when it can't be stored, for example because its media is missing. */
  public add(
    type: ElementType,
    id: string,
    fields: Fields,
  ): ElementRecord | null {
    const kind = KINDS.get(type);
    if (!kind) {
      return null;
    }
    const block = blockOf(kind, fields, null, this.fieldContext);
    const added = this.edit(
      (core) => core.addBlock(this.drawingLayer(), id, JSON.stringify(block)),
      [id],
    );
    const record = this.records.get(id);
    if (!added || !(record instanceof BlockRecord)) {
      return null;
    }
    record.hold(fields);
    return record;
  }

  /** Returns the new element's id; null when it can't be stored. */
  public addStroke(stroke: LiveStroke, color: string): string | null {
    const { rgba } = rgbaOf(color);
    return this.edit(
      (core) =>
        core.commitStroke(this.drawingLayer(), stroke, rgba ?? undefined) ??
        null,
    );
  }

  /** Returns what stayed because it is locked. Attached elements go with their page or PDF. */
  public remove(ids: string[]): string[] {
    return this.edit((core) => core.remove(ids));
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
    out.pages = change.blocksRevision !== undefined;
    this.readOrders(change);
    out.reordered = change.orders !== undefined || change.layers !== undefined;

    const shown = new Set(this.order);
    const touched = new Map<string, string[]>();
    for (const block of change.blocks ?? []) {
      const record = this.records.get(block.id);
      if (record instanceof BlockRecord) {
        touched.set(block.id, record.accept(block, own.has(block.id)));
      } else {
        this.records.set(block.id, new BlockRecord(this, block));
      }
      this.awaitMedia(block);
    }
    for (const stroke of change.strokes ?? []) {
      const record = this.records.get(stroke.id);
      if (record instanceof InkRecord) {
        touched.set(stroke.id, record.accept(stroke, own.has(stroke.id)));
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
      }
    }
    if (change.colors) {
      // A palette entry never changes, but its color can arrive after the element that uses it.
      for (const [id, record] of this.records) {
        if (record instanceof BlockRecord && !touched.has(id)) {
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
    void this.host.media.load(digest).then((bytes) => {
      this.awaited.delete(digest);
      if (!bytes || this.closed) {
        return;
      }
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

abstract class StoredRecord implements ElementRecord {
  public deleted = false;
  public locked = false;
  public abstract readonly type: ElementType;
  protected fields: Fields = {};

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
      case 'pageAnchor':
        return this.anchor;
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

  protected abstract get anchor(): unknown;
  protected abstract change(fields: Fields): void;
  /** Writes what changed. False when the document refused it. */
  public abstract store(core: Canvas): boolean;
  /** Goes back to what is stored and names the fields that differ. */
  public abstract reload(): string[];
}

function differing(old: Fields, now: Fields): string[] {
  const keys = new Set([...Object.keys(old), ...Object.keys(now)]);
  return [...keys].filter((key) => !same(old[key], now[key]));
}

class BlockRecord extends StoredRecord {
  public readonly type: ElementType;
  private readonly kind: BlockKind;
  /** The fields as last stored. `fields` can be ahead of them. */
  private base: Fields;

  public constructor(
    document: CanvasDocument,
    private stored: CanvasBlock,
  ) {
    super(document, stored.id);
    this.kind = stored.body.kind;
    this.type = TYPES[this.kind];
    this.base = fieldsOf(stored, document.fieldContext);
    this.fields = { ...this.base };
  }

  protected get anchor(): CanvasBlock['anchor'] {
    return this.stored.anchor;
  }

  /** Keeps the fields of a new element as they were given. */
  public hold(fields: Fields): void {
    this.fields = { ...this.fields, ...fields };
    this.base = { ...this.fields };
  }

  protected change(fields: Fields): void {
    this.fields = { ...this.fields, ...fields };
    this.document.wrote(this);
  }

  public store(core: Canvas): boolean {
    this.storeResults(core);
    const cx = this.document.fieldContext;
    const patch = patchBetween(
      blockOf(this.kind, this.base, this.stored, cx),
      blockOf(this.kind, this.fields, this.stored, cx),
      this.stored,
    );
    if (patch && !core.editBlock(this.id, JSON.stringify(patch))) {
      return false;
    }
    this.base = { ...this.fields };
    return true;
  }

  /** Results of background work have their own writers, which work on locked elements and skip undo. */
  private storeResults(core: Canvas): void {
    const changed = (key: string) => !same(this.base[key], this.fields[key]);
    if (this.kind === 'widget' && changed('state')) {
      const { state } = this.fields;
      core.setWidgetState(
        this.id,
        typeof state === 'string' ? state : undefined,
      );
      this.base.state = state;
    }
    if (this.stored.body.kind !== 'audio') {
      return;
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
    const { blob } = this.stored.body;
    if (changed('transcriptSegments') && blob && segments?.length) {
      const list = segments.map((s) => ({
        start: s.startSeconds,
        end: s.endSeconds,
        text: s.text,
      }));
      core.publishTranscript(this.id, blob, JSON.stringify(list));
    }
  }

  public reload(): string[] {
    const fields = fieldsOf(this.stored, this.document.fieldContext);
    const keys = differing(this.fields, fields);
    this.base = fields;
    this.fields = { ...fields };
    return keys;
  }

  /** Takes over a stored change. Only the fields it touched are read again, unless they place the element. */
  public accept(block: CanvasBlock, own: boolean): string[] {
    const cx = this.document.fieldContext;
    const old = fieldsOf(this.stored, cx);
    const now = fieldsOf(block, cx);
    const anchorChanged = !same(this.stored.anchor, block.anchor);
    this.stored = block;
    const anchored = anchorChanged ? ['pageAnchor', 'makesSpace'] : [];
    if (own) {
      return anchored;
    }
    let keys = differing(old, now);
    if (keys.some((key) => GEOMETRY.has(key))) {
      const geometry = Object.keys(now).filter((key) => GEOMETRY.has(key));
      keys = [...new Set([...keys, ...geometry])];
    }
    for (const key of keys) {
      this.fields[key] = now[key];
      this.base[key] = now[key];
    }
    return [...keys, ...anchored];
  }

  public repaint(): string[] {
    const now = fieldsOf(this.stored, this.document.fieldContext);
    const keys = ['color', 'richText'].filter(
      (key) => key in now && !same(now[key], this.base[key]),
    );
    for (const key of keys) {
      this.fields[key] = now[key];
      this.base[key] = now[key];
    }
    return keys;
  }

  public mediaArrived(): string[] {
    const now = fieldsOf(this.stored, this.document.fieldContext);
    const keys = ['imageData', 'pdfData', 'audioData'].filter(
      (key) => now[key] !== undefined && this.fields[key] === undefined,
    );
    for (const key of keys) {
      this.fields[key] = now[key];
      this.base[key] = now[key];
    }
    return keys;
  }

  public override get(key: string): unknown {
    if (key === 'makesSpace') {
      return this.stored.anchor?.makesSpace;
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

/** A stroke, free or attached. Its pose is relative to the outline it was last read with. */
export class InkRecord extends StoredRecord {
  public readonly type = ElementType.STROKE;
  public frame: string | null;
  private matrix: Matrix;
  /** Where the stored stroke is, in terms of the same outline. */
  private storedPose: Pose;
  private outlineCache: InkOutline | null = null;

  public constructor(document: CanvasDocument, stroke: CanvasStroke) {
    super(document, stroke.id);
    this.frame = stroke.frame ?? null;
    this.matrix = stroke.matrix ?? IDENTITY;
    this.storedPose = poseOf(this.matrix);
    this.fields = { ...this.storedPose };
  }

  protected get anchor(): { frame: string } | null {
    return this.frame ? { frame: this.frame } : null;
  }

  private get pose(): Pose {
    return this.fields as unknown as Pose;
  }

  /** In the coordinates the pose applies to. Read again after a sync of `outline`. */
  public get outline(): InkOutline | null {
    this.outlineCache ??= this.readOutline();
    return this.outlineCache;
  }

  private readOutline(): InkOutline | null {
    const { core, fieldContext } = this.document;
    const outline = core.strokeOutline(this.id, OUTLINE_TOLERANCE);
    if (!outline) {
      return null;
    }
    const color = outline.color | (outline.highlight ? HIGHLIGHT : 0);
    const read = {
      points: outline.takePoints(),
      starts: outline.takeStarts(),
      color: cssOf(color, fieldContext.palette),
      thickness: core.inkThickness(this.id) ?? 0,
    };
    outline.free();
    return read;
  }

  /** The centreline in the outline's coordinates: x, y, radius, and 0 where a run starts. */
  public samples(): Float32Array {
    // Moves stored since the outline was read are in the samples but not in the outline.
    const at = compose(this.matrix, invert(matrixOf(this.storedPose)));
    const samples =
      this.document.core.strokeSamples(this.id) ?? new Float32Array();
    for (let i = 0; i < samples.length; i += 4) {
      const [x, y] = [samples[i], samples[i + 1]];
      samples[i] = at[0] * x + at[2] * y + at[4];
      samples[i + 1] = at[1] * x + at[3] * y + at[5];
    }
    return samples;
  }

  public override get(key: string): unknown {
    switch (key) {
      case 'color':
        return this.outline?.color;
      case 'size':
        return this.outline?.thickness;
      default:
        return super.get(key);
    }
  }

  protected change({ color, size, ...pose }: Fields): void {
    if (typeof color === 'string') {
      const { rgba } = rgbaOf(color);
      this.document.edit((core) =>
        core.recolorInk([this.id], rgba ?? undefined),
      );
    }
    if (typeof size === 'number') {
      const { scaleX, scaleY } = this.pose;
      const scale = Math.max(Math.abs(scaleX), Math.abs(scaleY));
      this.document.edit((core) =>
        core.setInkThickness([this.id], size * scale),
      );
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
    return [from, this.storedPose].flatMap((pose) =>
      POSE_KEYS.map((key) => pose[key]),
    );
  }

  public reload(): string[] {
    this.outlineCache = null;
    this.storedPose = poseOf(this.matrix);
    this.fields = { ...this.storedPose };
    return [...POSE_KEYS, 'outline', 'color', 'size'];
  }

  public accept(stroke: CanvasStroke, own: boolean): string[] {
    const frame = stroke.frame ?? null;
    const anchored = frame !== this.frame ? ['pageAnchor'] : [];
    const matrix = stroke.matrix ?? IDENTITY;
    this.frame = frame;
    if (own) {
      this.matrix = matrix;
      return anchored;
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
