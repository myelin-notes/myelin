/* tslint:disable */
/* eslint-disable */

/**
 * The webview's copy of an open canvas. The native process holds the saved one.
 */
export class Canvas {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Adds a block on top of `layer` under the id it already has. False when it cannot be stored.
     */
    addBlock(layer: string, id: string, block: string): boolean;
    addLayer(): string;
    /**
     * Hangs an element in a page's text. `origin` is what its height counts from, in page units: the top
     * of its gap when it makes space, else the top of the node. False when it or the page is locked.
     */
    anchorToPage(id: string, page: string, spot: string, origin: number, makes_space: boolean): boolean;
    /**
     * Attaches an element to a page of a PDF. False when it or the PDF is locked.
     */
    anchorToPdf(id: string, pdf: string, page: string): boolean;
    /**
     * Takes an update or a whole canvas. Fails when it has another format or is damaged.
     */
    applyRemote(update: Uint8Array): void;
    /**
     * False when another device made the block, or it is already being transcribed elsewhere.
     */
    claimTranscription(id: string): boolean;
    /**
     * Adds the stroke in the colour `rgba` (0xRRGGBBAA), or in the theme's ink without one.
     * Returns its id, or nothing when the layer is locked or missing.
     */
    commitStroke(layer: string, stroke: LiveStroke, rgba?: number | null): string | undefined;
    /**
     * `cards` are the ids of blocks shown elsewhere than they are stored, and `rects` where, as x, y,
     * width and height each. Nothing when there is nothing to copy.
     */
    copy(ids: string[], cards: string[], rects: Float32Array): Uint8Array | undefined;
    /**
     * The top layer that is shown and not locked, where new elements go.
     */
    drawingLayer(): string | undefined;
    /**
     * False when the block is locked or gone, or a value is not valid; then nothing changed.
     */
    editBlock(id: string, patch: string): boolean;
    /**
     * Makes `edits` in order, stopping at the first one refused. False then.
     */
    editPage(page: string, edits: string): boolean;
    encode(): Uint8Array;
    /**
     * `circles` is x, y and radius in world units, repeated. `precise` cuts strokes and shapes at the
     * circles' edges instead of deleting whatever they touch.
     */
    erase(circles: Float32Array, precise: boolean): void;
    /**
     * Makes the next `takePageChange` describe the whole page again.
     */
    forgetPage(page: string): void;
    /**
     * The rendered width in world units; nothing for ink without a pen's width.
     */
    inkThickness(id: string): number | undefined;
    /**
     * Returns the new page's id.
     */
    insertPdfBlank(id: string, at: number, w: number, h: number): string | undefined;
    isLocked(id: string): boolean;
    layerIds(): string[];
    /**
     * Moves strokes and attached ink. Strokes only move by whole sixteenths; the caller has to round.
     */
    moveInk(ids: string[], dx: number, dy: number): string[];
    movePdfPage(id: string, page: string, at: number): boolean;
    /**
     * `peer` is this device's stored id. A missing `snapshot` starts an empty canvas.
     */
    constructor(snapshot: Uint8Array | null | undefined, peer: string);
    /**
     * The note links in pages as JSON; see `StoredNoteLink` in the editor package.
     */
    noteLinks(): string;
    /**
     * What is attached to a page, as JSON. See `PageSlot` in the editor package.
     */
    pageSlots(page: string): string;
    /**
     * Adds what `copy` returned on top of a layer, moved by `dx` and `dy`, as one undo step. Returns
     * the new ids; ink that came with its page is not among them.
     */
    paste(layer: string, copy: Uint8Array, dx: number, dy: number): string[];
    pdfText(id: string, page: string): string | undefined;
    /**
     * Takes each stroke or attached ink from one pose to another, given as ten numbers per id: x, y,
     * scale x, scale y and radians of the first, then of the second.
     */
    poseInk(ids: string[], poses: Float32Array): string[];
    /**
     * `segments` is `[{ start, end, text }]` for the recording `blob`. Refused once there is a transcript.
     */
    publishTranscript(id: string, blob: string, segments: string): boolean;
    /**
     * `rgba` is 0xRRGGBBAA; without one the ink takes the theme's colour.
     */
    recolorInk(ids: string[], rgba?: number | null): string[];
    releaseTranscription(id: string): boolean;
    /**
     * Points links at other notes. `ids` is JSON with the new note id by link title, null for none.
     */
    relinkNotes(ids: string): void;
    /**
     * Points the output cards of the code block `old` at `node` on `page`, unless another block still
     * has the id `old`. False when no card moved, as when it is locked.
     */
    relinkOutput(old: string, page: string, node: string): boolean;
    /**
     * Deleting a page or PDF deletes what is attached to it. If any of that is locked, all of it stays.
     */
    remove(ids: string[]): string[];
    /**
     * Takes a page out of a PDF and deletes what is attached to it. False when any of that is locked.
     */
    removePdfPage(id: string, page: string): boolean;
    /**
     * One step up or down within each layer.
     */
    reorder(ids: string[], higher: boolean): void;
    /**
     * Gives the ink one rendered width, in world units.
     */
    setInkThickness(ids: string[], thickness: number): void;
    /**
     * The height layout gives a page or text box. Outside undo.
     */
    setLayoutHeight(id: string, height: number): boolean;
    setLocked(ids: string[], locked: boolean): string[];
    /**
     * Tells where the layout puts what the elements' heights count from, in page units. Not stored.
     */
    setOrigins(ids: string[], origins: Float32Array): void;
    /**
     * Extracted text by page id; `texts` runs parallel to `pages`. Outside undo.
     */
    setPdfText(id: string, pages: string[], texts: string[]): boolean;
    /**
     * One field of the canvas's look, named as in `CanvasChange.style`. A null value goes back to this
     * device's setting. Outside undo.
     */
    setStyle(field: string, value: string): boolean;
    /**
     * Saves what a running widget handed over. Works while it is locked, and is outside undo.
     */
    setWidgetState(id: string, state?: string | null): boolean;
    stateVector(): Uint8Array;
    /**
     * Ink attached to a page comes back relative to its anchor point, all other ink in world units.
     */
    strokeOutline(id: string, tolerance: number): StrokeOutline | undefined;
    /**
     * The centreline in the outline's coordinates: x, y, radius, and 1 where the point continues a run
     * or 0 where it starts one.
     */
    strokeSamples(id: string): Float32Array | undefined;
    /**
     * What changed since the last call as JSON, or nothing. The first call describes the whole canvas.
     * See `CanvasChange` in the editor package.
     */
    takeChange(): string | undefined;
    /**
     * What changed in the text of a page since the last call, as JSON, or nothing. The first call
     * describes the whole page. See `PageChange` in the editor package.
     */
    takePageChange(page: string): string | undefined;
    /**
     * Local edits since the last call as one update, so a command reaches disk and peers whole.
     * Updates carry the header of the format, like whole canvases do.
     */
    takeUpdate(): Uint8Array | undefined;
    /**
     * Returns the ids that stay attached because they are locked.
     */
    unanchor(ids: string[]): string[];
    undo(redo: boolean): UndoResult;
    /**
     * Ends the current undo step.
     */
    undoBoundary(): void;
    /**
     * How many local edits `takeUpdate` would return.
     */
    unsentEdits(): number;
}

/**
 * A stroke being drawn. Nothing reaches the canvas until `Canvas.commitStroke`.
 */
export class LiveStroke {
    free(): void;
    [Symbol.dispose](): void;
    constructor(options: PenOptions, first_pressure: number);
    outline(tolerance: number): StrokeOutline;
    /**
     * World coordinates. Predicted points are dropped again when the next real one arrives.
     */
    point(x: number, y: number, pressure: number, zoom: number, predicted: boolean): void;
}

/**
 * The name media is stored under. Takes the bytes in parts, because this module's memory never
 * shrinks again.
 */
export class MediaHash {
    free(): void;
    [Symbol.dispose](): void;
    add(part: Uint8Array): void;
    finish(): string;
    constructor();
}

export class PenOptions {
    free(): void;
    [Symbol.dispose](): void;
    constructor(width: number, pressure: boolean, stabilization: number, dashed: boolean, highlight: boolean);
    dashed: boolean;
    highlight: boolean;
    pressure: boolean;
    /**
     * 0 is raw input, 10 the smoothest.
     */
    stabilization: number;
    /**
     * World units.
     */
    width: number;
}

/**
 * Closed polygons, to be filled together with the nonzero rule.
 */
export class StrokeOutline {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * x and y alternating, in world units.
     */
    takePoints(): Float32Array;
    /**
     * The index of each polygon's first point.
     */
    takeStarts(): Uint32Array;
    /**
     * The palette index; 0 is the theme's ink.
     */
    readonly color: number;
    readonly highlight: boolean;
}

export enum UndoResult {
    Applied = 0,
    Empty = 1,
    /**
     * The step would change something that is locked now, so nothing happened.
     */
    Locked = 2,
}

/**
 * SHA-256 names of the media a canvas refers to.
 */
export function mediaReferences(canvas: Uint8Array): string[];

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_canvas_free: (a: number, b: number) => void;
    readonly __wbg_get_penoptions_dashed: (a: number) => number;
    readonly __wbg_get_penoptions_highlight: (a: number) => number;
    readonly __wbg_get_penoptions_pressure: (a: number) => number;
    readonly __wbg_get_penoptions_stabilization: (a: number) => number;
    readonly __wbg_get_penoptions_width: (a: number) => number;
    readonly __wbg_livestroke_free: (a: number, b: number) => void;
    readonly __wbg_mediahash_free: (a: number, b: number) => void;
    readonly __wbg_penoptions_free: (a: number, b: number) => void;
    readonly __wbg_set_penoptions_dashed: (a: number, b: number) => void;
    readonly __wbg_set_penoptions_highlight: (a: number, b: number) => void;
    readonly __wbg_set_penoptions_pressure: (a: number, b: number) => void;
    readonly __wbg_set_penoptions_stabilization: (a: number, b: number) => void;
    readonly __wbg_set_penoptions_width: (a: number, b: number) => void;
    readonly __wbg_strokeoutline_free: (a: number, b: number) => void;
    readonly canvas_addBlock: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
    readonly canvas_addLayer: (a: number) => [number, number];
    readonly canvas_anchorToPage: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number];
    readonly canvas_anchorToPdf: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
    readonly canvas_applyRemote: (a: number, b: number, c: number) => [number, number];
    readonly canvas_claimTranscription: (a: number, b: number, c: number) => number;
    readonly canvas_commitStroke: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly canvas_copy: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly canvas_drawingLayer: (a: number) => [number, number];
    readonly canvas_editBlock: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly canvas_editPage: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly canvas_encode: (a: number) => [number, number];
    readonly canvas_erase: (a: number, b: number, c: number, d: number) => void;
    readonly canvas_forgetPage: (a: number, b: number, c: number) => void;
    readonly canvas_inkThickness: (a: number, b: number, c: number) => number;
    readonly canvas_insertPdfBlank: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly canvas_isLocked: (a: number, b: number, c: number) => number;
    readonly canvas_layerIds: (a: number) => [number, number];
    readonly canvas_moveInk: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly canvas_movePdfPage: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly canvas_new: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly canvas_noteLinks: (a: number) => [number, number];
    readonly canvas_pageSlots: (a: number, b: number, c: number) => [number, number, number, number];
    readonly canvas_paste: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly canvas_pdfText: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly canvas_poseInk: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly canvas_publishTranscript: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
    readonly canvas_recolorInk: (a: number, b: number, c: number, d: number) => [number, number];
    readonly canvas_releaseTranscription: (a: number, b: number, c: number) => number;
    readonly canvas_relinkNotes: (a: number, b: number, c: number) => [number, number];
    readonly canvas_relinkOutput: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
    readonly canvas_remove: (a: number, b: number, c: number) => [number, number];
    readonly canvas_removePdfPage: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly canvas_reorder: (a: number, b: number, c: number, d: number) => void;
    readonly canvas_setInkThickness: (a: number, b: number, c: number, d: number) => void;
    readonly canvas_setLayoutHeight: (a: number, b: number, c: number, d: number) => number;
    readonly canvas_setLocked: (a: number, b: number, c: number, d: number) => [number, number];
    readonly canvas_setOrigins: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly canvas_setPdfText: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
    readonly canvas_setStyle: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly canvas_setWidgetState: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly canvas_stateVector: (a: number) => [number, number];
    readonly canvas_strokeOutline: (a: number, b: number, c: number, d: number) => number;
    readonly canvas_strokeSamples: (a: number, b: number, c: number) => [number, number];
    readonly canvas_takeChange: (a: number) => [number, number];
    readonly canvas_takePageChange: (a: number, b: number, c: number) => [number, number];
    readonly canvas_takeUpdate: (a: number) => [number, number, number, number];
    readonly canvas_unanchor: (a: number, b: number, c: number) => [number, number];
    readonly canvas_undo: (a: number, b: number) => number;
    readonly canvas_undoBoundary: (a: number) => void;
    readonly canvas_unsentEdits: (a: number) => number;
    readonly livestroke_new: (a: number, b: number) => number;
    readonly livestroke_outline: (a: number, b: number) => number;
    readonly livestroke_point: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly mediaReferences: (a: number, b: number) => [number, number, number, number];
    readonly mediahash_add: (a: number, b: number, c: number) => void;
    readonly mediahash_finish: (a: number) => [number, number];
    readonly mediahash_new: () => number;
    readonly penoptions_new: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly strokeoutline_color: (a: number) => number;
    readonly strokeoutline_highlight: (a: number) => number;
    readonly strokeoutline_takePoints: (a: number) => [number, number];
    readonly strokeoutline_takeStarts: (a: number) => [number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
