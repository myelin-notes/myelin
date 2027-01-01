/* @ts-self-types="./canvas_wasm.d.ts" */

/**
 * The webview's copy of an open canvas. The native process holds the saved one.
 */
export class Canvas {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CanvasFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_canvas_free(ptr, 0);
    }
    /**
     * Adds a block on top of `layer` under the id it already has. False when it cannot be stored.
     * @param {string} layer
     * @param {string} id
     * @param {string} block
     * @returns {boolean}
     */
    addBlock(layer, id, block) {
        const ptr0 = passStringToWasm0(layer, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(block, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_addBlock(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2);
        return ret !== 0;
    }
    /**
     * @returns {string}
     */
    addLayer() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.canvas_addLayer(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Hangs an element in a page's text. `origin` is what its height counts from, in page units: the top
     * of its gap when it makes space, else the top of the node. False when it or the page is locked.
     * @param {string} id
     * @param {string} page
     * @param {string} spot
     * @param {number} origin
     * @param {boolean} makes_space
     * @returns {boolean}
     */
    anchorToPage(id, page, spot, origin, makes_space) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(spot, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_anchorToPage(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2, origin, makes_space);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Attaches an element to a page of a PDF. False when it or the PDF is locked.
     * @param {string} id
     * @param {string} pdf
     * @param {string} page
     * @returns {boolean}
     */
    anchorToPdf(id, pdf, page) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(pdf, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_anchorToPdf(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2);
        return ret !== 0;
    }
    /**
     * Takes an update or a whole canvas. Fails when it has another format or is damaged.
     * @param {Uint8Array} update
     */
    applyRemote(update) {
        const ptr0 = passArray8ToWasm0(update, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_applyRemote(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * False when another device made the block, or it is already being transcribed elsewhere.
     * @param {string} id
     * @returns {boolean}
     */
    claimTranscription(id) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_claimTranscription(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * Adds the stroke in the colour `rgba` (0xRRGGBBAA), or in the theme's ink without one.
     * Returns its id, or nothing when the layer is locked or missing.
     * @param {string} layer
     * @param {LiveStroke} stroke
     * @param {number | null} [rgba]
     * @returns {string | undefined}
     */
    commitStroke(layer, stroke, rgba) {
        const ptr0 = passStringToWasm0(layer, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        _assertClass(stroke, LiveStroke);
        var ptr1 = stroke.__destroy_into_raw();
        const ret = wasm.canvas_commitStroke(this.__wbg_ptr, ptr0, len0, ptr1, isLikeNone(rgba) ? 0x100000001 : (rgba) >>> 0);
        let v3;
        if (ret[0] !== 0) {
            v3 = getStringFromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v3;
    }
    /**
     * `cards` are the ids of blocks shown elsewhere than they are stored, and `rects` where, as x, y,
     * width and height each. Nothing when there is nothing to copy.
     * @param {string[]} ids
     * @param {string[]} cards
     * @param {Float32Array} rects
     * @returns {Uint8Array | undefined}
     */
    copy(ids, cards, rects) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayJsValueToWasm0(cards, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passArrayF32ToWasm0(rects, wasm.__wbindgen_malloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_copy(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2);
        let v4;
        if (ret[0] !== 0) {
            v4 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v4;
    }
    /**
     * The top layer that is shown and not locked, where new elements go.
     * @returns {string | undefined}
     */
    drawingLayer() {
        const ret = wasm.canvas_drawingLayer(this.__wbg_ptr);
        let v1;
        if (ret[0] !== 0) {
            v1 = getStringFromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v1;
    }
    /**
     * False when the block is locked or gone, or a value is not valid; then nothing changed.
     * @param {string} id
     * @param {string} patch
     * @returns {boolean}
     */
    editBlock(id, patch) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(patch, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_editBlock(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        return ret !== 0;
    }
    /**
     * Makes `edits` in order, stopping at the first one refused. False then.
     * @param {string} page
     * @param {string} edits
     * @returns {boolean}
     */
    editPage(page, edits) {
        const ptr0 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(edits, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_editPage(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * @returns {Uint8Array}
     */
    encode() {
        const ret = wasm.canvas_encode(this.__wbg_ptr);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * `circles` is x, y and radius in world units, repeated. `precise` cuts strokes and shapes at the
     * circles' edges instead of deleting whatever they touch.
     * @param {Float32Array} circles
     * @param {boolean} precise
     */
    erase(circles, precise) {
        const ptr0 = passArrayF32ToWasm0(circles, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.canvas_erase(this.__wbg_ptr, ptr0, len0, precise);
    }
    /**
     * Makes the next `takePageChange` describe the whole page again.
     * @param {string} page
     */
    forgetPage(page) {
        const ptr0 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.canvas_forgetPage(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * The rendered width in world units; nothing for ink without a pen's width.
     * @param {string} id
     * @returns {number | undefined}
     */
    inkThickness(id) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_inkThickness(this.__wbg_ptr, ptr0, len0);
        return ret === 0x100000001 ? undefined : ret;
    }
    /**
     * Returns the new page's id.
     * @param {string} id
     * @param {number} at
     * @param {number} w
     * @param {number} h
     * @returns {string | undefined}
     */
    insertPdfBlank(id, at, w, h) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_insertPdfBlank(this.__wbg_ptr, ptr0, len0, at, w, h);
        let v2;
        if (ret[0] !== 0) {
            v2 = getStringFromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v2;
    }
    /**
     * @param {string} id
     * @returns {boolean}
     */
    isLocked(id) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_isLocked(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * @returns {string[]}
     */
    layerIds() {
        const ret = wasm.canvas_layerIds(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Moves strokes and attached ink. Strokes only move by whole sixteenths; the caller has to round.
     * @param {string[]} ids
     * @param {number} dx
     * @param {number} dy
     * @returns {string[]}
     */
    moveInk(ids, dx, dy) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_moveInk(this.__wbg_ptr, ptr0, len0, dx, dy);
        var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v2;
    }
    /**
     * @param {string} id
     * @param {string} page
     * @param {number} at
     * @returns {boolean}
     */
    movePdfPage(id, page, at) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_movePdfPage(this.__wbg_ptr, ptr0, len0, ptr1, len1, at);
        return ret !== 0;
    }
    /**
     * `peer` is this device's stored id. A missing `snapshot` starts an empty canvas.
     * @param {Uint8Array | null | undefined} snapshot
     * @param {string} peer
     */
    constructor(snapshot, peer) {
        var ptr0 = isLikeNone(snapshot) ? 0 : passArray8ToWasm0(snapshot, wasm.__wbindgen_malloc);
        var len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(peer, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_new(ptr0, len0, ptr1, len1);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0] >>> 0;
        CanvasFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * The note links in pages as JSON; see `StoredNoteLink` in the editor package.
     * @returns {string}
     */
    noteLinks() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.canvas_noteLinks(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * What is attached to a page, as JSON. See `PageSlot` in the editor package.
     * @param {string} page
     * @returns {string}
     */
    pageSlots(page) {
        let deferred3_0;
        let deferred3_1;
        try {
            const ptr0 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ret = wasm.canvas_pageSlots(this.__wbg_ptr, ptr0, len0);
            var ptr2 = ret[0];
            var len2 = ret[1];
            if (ret[3]) {
                ptr2 = 0; len2 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred3_0 = ptr2;
            deferred3_1 = len2;
            return getStringFromWasm0(ptr2, len2);
        } finally {
            wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
        }
    }
    /**
     * Adds what `copy` returned on top of a layer, moved by `dx` and `dy`, as one undo step. Returns
     * the new ids; ink that came with its page is not among them.
     * @param {string} layer
     * @param {Uint8Array} copy
     * @param {number} dx
     * @param {number} dy
     * @returns {string[]}
     */
    paste(layer, copy, dx, dy) {
        const ptr0 = passStringToWasm0(layer, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArray8ToWasm0(copy, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_paste(this.__wbg_ptr, ptr0, len0, ptr1, len1, dx, dy);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v3 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v3;
    }
    /**
     * @param {string} id
     * @param {string} page
     * @returns {string | undefined}
     */
    pdfText(id, page) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_pdfText(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        let v3;
        if (ret[0] !== 0) {
            v3 = getStringFromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v3;
    }
    /**
     * Takes each stroke or attached ink from one pose to another, given as ten numbers per id: x, y,
     * scale x, scale y and radians of the first, then of the second.
     * @param {string[]} ids
     * @param {Float32Array} poses
     * @returns {string[]}
     */
    poseInk(ids, poses) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayF32ToWasm0(poses, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_poseInk(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        var v3 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v3;
    }
    /**
     * `segments` is `[{ start, end, text }]` for the recording `blob`. Refused once there is a transcript.
     * @param {string} id
     * @param {string} blob
     * @param {string} segments
     * @returns {boolean}
     */
    publishTranscript(id, blob, segments) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(blob, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(segments, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_publishTranscript(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2);
        return ret !== 0;
    }
    /**
     * `rgba` is 0xRRGGBBAA; without one the ink takes the theme's colour.
     * @param {string[]} ids
     * @param {number | null} [rgba]
     * @returns {string[]}
     */
    recolorInk(ids, rgba) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_recolorInk(this.__wbg_ptr, ptr0, len0, isLikeNone(rgba) ? 0x100000001 : (rgba) >>> 0);
        var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v2;
    }
    /**
     * @param {string} id
     * @returns {boolean}
     */
    releaseTranscription(id) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_releaseTranscription(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * Points links at other notes. `ids` is JSON with the new note id by link title, null for none.
     * @param {string} ids
     */
    relinkNotes(ids) {
        const ptr0 = passStringToWasm0(ids, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_relinkNotes(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Points the output cards of the code block `old` at `node` on `page`, unless another block still
     * has the id `old`. False when no card moved, as when it is locked.
     * @param {string} old
     * @param {string} page
     * @param {string} node
     * @returns {boolean}
     */
    relinkOutput(old, page, node) {
        const ptr0 = passStringToWasm0(old, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(node, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_relinkOutput(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2);
        return ret !== 0;
    }
    /**
     * Deleting a page or PDF deletes what is attached to it. If any of that is locked, all of it stays.
     * @param {string[]} ids
     * @returns {string[]}
     */
    remove(ids) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_remove(this.__wbg_ptr, ptr0, len0);
        var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v2;
    }
    /**
     * Takes a page out of a PDF and deletes what is attached to it. False when any of that is locked.
     * @param {string} id
     * @param {string} page
     * @returns {boolean}
     */
    removePdfPage(id, page) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_removePdfPage(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        return ret !== 0;
    }
    /**
     * One step up or down within each layer.
     * @param {string[]} ids
     * @param {boolean} higher
     */
    reorder(ids, higher) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.canvas_reorder(this.__wbg_ptr, ptr0, len0, higher);
    }
    /**
     * Gives the ink one rendered width, in world units.
     * @param {string[]} ids
     * @param {number} thickness
     */
    setInkThickness(ids, thickness) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.canvas_setInkThickness(this.__wbg_ptr, ptr0, len0, thickness);
    }
    /**
     * The height layout gives a page or text box. Outside undo.
     * @param {string} id
     * @param {number} height
     * @returns {boolean}
     */
    setLayoutHeight(id, height) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_setLayoutHeight(this.__wbg_ptr, ptr0, len0, height);
        return ret !== 0;
    }
    /**
     * @param {string[]} ids
     * @param {boolean} locked
     * @returns {string[]}
     */
    setLocked(ids, locked) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_setLocked(this.__wbg_ptr, ptr0, len0, locked);
        var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v2;
    }
    /**
     * Tells where the layout puts what the elements' heights count from, in page units. Not stored.
     * @param {string[]} ids
     * @param {Float32Array} origins
     */
    setOrigins(ids, origins) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayF32ToWasm0(origins, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        wasm.canvas_setOrigins(this.__wbg_ptr, ptr0, len0, ptr1, len1);
    }
    /**
     * Extracted text by page id; `texts` runs parallel to `pages`. Outside undo.
     * @param {string} id
     * @param {string[]} pages
     * @param {string[]} texts
     * @returns {boolean}
     */
    setPdfText(id, pages, texts) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayJsValueToWasm0(pages, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passArrayJsValueToWasm0(texts, wasm.__wbindgen_malloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_setPdfText(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2);
        return ret !== 0;
    }
    /**
     * One field of the canvas's look, named as in `CanvasChange.style`. A null value goes back to this
     * device's setting. Outside undo.
     * @param {string} field
     * @param {string} value
     * @returns {boolean}
     */
    setStyle(field, value) {
        const ptr0 = passStringToWasm0(field, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(value, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_setStyle(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        return ret !== 0;
    }
    /**
     * Saves what a running widget handed over. Works while it is locked, and is outside undo.
     * @param {string} id
     * @param {string | null} [state]
     * @returns {boolean}
     */
    setWidgetState(id, state) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        var ptr1 = isLikeNone(state) ? 0 : passStringToWasm0(state, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        var len1 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_setWidgetState(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        return ret !== 0;
    }
    /**
     * @returns {Uint8Array}
     */
    stateVector() {
        const ret = wasm.canvas_stateVector(this.__wbg_ptr);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Ink attached to a page comes back relative to its anchor point, all other ink in world units.
     * @param {string} id
     * @param {number} tolerance
     * @returns {StrokeOutline | undefined}
     */
    strokeOutline(id, tolerance) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_strokeOutline(this.__wbg_ptr, ptr0, len0, tolerance);
        return ret === 0 ? undefined : StrokeOutline.__wrap(ret);
    }
    /**
     * The centreline in the outline's coordinates: x, y, radius, and 1 where the point continues a run
     * or 0 where it starts one.
     * @param {string} id
     * @returns {Float32Array | undefined}
     */
    strokeSamples(id) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_strokeSamples(this.__wbg_ptr, ptr0, len0);
        let v2;
        if (ret[0] !== 0) {
            v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        }
        return v2;
    }
    /**
     * What changed since the last call as JSON, or nothing. The first call describes the whole canvas.
     * See `CanvasChange` in the editor package.
     * @returns {string | undefined}
     */
    takeChange() {
        const ret = wasm.canvas_takeChange(this.__wbg_ptr);
        let v1;
        if (ret[0] !== 0) {
            v1 = getStringFromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v1;
    }
    /**
     * What changed in the text of a page since the last call, as JSON, or nothing. The first call
     * describes the whole page. See `PageChange` in the editor package.
     * @param {string} page
     * @returns {string | undefined}
     */
    takePageChange(page) {
        const ptr0 = passStringToWasm0(page, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_takePageChange(this.__wbg_ptr, ptr0, len0);
        let v2;
        if (ret[0] !== 0) {
            v2 = getStringFromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v2;
    }
    /**
     * Local edits since the last call as one update, so a command reaches disk and peers whole.
     * Updates carry the header of the format, like whole canvases do.
     * @returns {Uint8Array | undefined}
     */
    takeUpdate() {
        const ret = wasm.canvas_takeUpdate(this.__wbg_ptr);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        let v1;
        if (ret[0] !== 0) {
            v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v1;
    }
    /**
     * Returns the ids that stay attached because they are locked.
     * @param {string[]} ids
     * @returns {string[]}
     */
    unanchor(ids) {
        const ptr0 = passArrayJsValueToWasm0(ids, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.canvas_unanchor(this.__wbg_ptr, ptr0, len0);
        var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v2;
    }
    /**
     * @param {boolean} redo
     * @returns {UndoResult}
     */
    undo(redo) {
        const ret = wasm.canvas_undo(this.__wbg_ptr, redo);
        return ret;
    }
    /**
     * Ends the current undo step.
     */
    undoBoundary() {
        wasm.canvas_undoBoundary(this.__wbg_ptr);
    }
    /**
     * How many local edits `takeUpdate` would return.
     * @returns {number}
     */
    unsentEdits() {
        const ret = wasm.canvas_unsentEdits(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) Canvas.prototype[Symbol.dispose] = Canvas.prototype.free;

/**
 * A stroke being drawn. Nothing reaches the canvas until `Canvas.commitStroke`.
 */
export class LiveStroke {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        LiveStrokeFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_livestroke_free(ptr, 0);
    }
    /**
     * @param {PenOptions} options
     * @param {number} first_pressure
     */
    constructor(options, first_pressure) {
        _assertClass(options, PenOptions);
        const ret = wasm.livestroke_new(options.__wbg_ptr, first_pressure);
        this.__wbg_ptr = ret >>> 0;
        LiveStrokeFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {number} tolerance
     * @returns {StrokeOutline}
     */
    outline(tolerance) {
        const ret = wasm.livestroke_outline(this.__wbg_ptr, tolerance);
        return StrokeOutline.__wrap(ret);
    }
    /**
     * World coordinates. Predicted points are dropped again when the next real one arrives.
     * @param {number} x
     * @param {number} y
     * @param {number} pressure
     * @param {number} zoom
     * @param {boolean} predicted
     */
    point(x, y, pressure, zoom, predicted) {
        wasm.livestroke_point(this.__wbg_ptr, x, y, pressure, zoom, predicted);
    }
}
if (Symbol.dispose) LiveStroke.prototype[Symbol.dispose] = LiveStroke.prototype.free;

/**
 * The name media is stored under. Takes the bytes in parts, because this module's memory never
 * shrinks again.
 */
export class MediaHash {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        MediaHashFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_mediahash_free(ptr, 0);
    }
    /**
     * @param {Uint8Array} part
     */
    add(part) {
        const ptr0 = passArray8ToWasm0(part, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.mediahash_add(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @returns {string}
     */
    finish() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ptr = this.__destroy_into_raw();
            const ret = wasm.mediahash_finish(ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    constructor() {
        const ret = wasm.mediahash_new();
        this.__wbg_ptr = ret >>> 0;
        MediaHashFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
}
if (Symbol.dispose) MediaHash.prototype[Symbol.dispose] = MediaHash.prototype.free;

export class PenOptions {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PenOptionsFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_penoptions_free(ptr, 0);
    }
    /**
     * @returns {boolean}
     */
    get dashed() {
        const ret = wasm.__wbg_get_penoptions_dashed(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {boolean}
     */
    get highlight() {
        const ret = wasm.__wbg_get_penoptions_highlight(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {boolean}
     */
    get pressure() {
        const ret = wasm.__wbg_get_penoptions_pressure(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * 0 is raw input, 10 the smoothest.
     * @returns {number}
     */
    get stabilization() {
        const ret = wasm.__wbg_get_penoptions_stabilization(this.__wbg_ptr);
        return ret;
    }
    /**
     * World units.
     * @returns {number}
     */
    get width() {
        const ret = wasm.__wbg_get_penoptions_width(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} width
     * @param {boolean} pressure
     * @param {number} stabilization
     * @param {boolean} dashed
     * @param {boolean} highlight
     */
    constructor(width, pressure, stabilization, dashed, highlight) {
        const ret = wasm.penoptions_new(width, pressure, stabilization, dashed, highlight);
        this.__wbg_ptr = ret >>> 0;
        PenOptionsFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {boolean} arg0
     */
    set dashed(arg0) {
        wasm.__wbg_set_penoptions_dashed(this.__wbg_ptr, arg0);
    }
    /**
     * @param {boolean} arg0
     */
    set highlight(arg0) {
        wasm.__wbg_set_penoptions_highlight(this.__wbg_ptr, arg0);
    }
    /**
     * @param {boolean} arg0
     */
    set pressure(arg0) {
        wasm.__wbg_set_penoptions_pressure(this.__wbg_ptr, arg0);
    }
    /**
     * 0 is raw input, 10 the smoothest.
     * @param {number} arg0
     */
    set stabilization(arg0) {
        wasm.__wbg_set_penoptions_stabilization(this.__wbg_ptr, arg0);
    }
    /**
     * World units.
     * @param {number} arg0
     */
    set width(arg0) {
        wasm.__wbg_set_penoptions_width(this.__wbg_ptr, arg0);
    }
}
if (Symbol.dispose) PenOptions.prototype[Symbol.dispose] = PenOptions.prototype.free;

/**
 * Closed polygons, to be filled together with the nonzero rule.
 */
export class StrokeOutline {
    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(StrokeOutline.prototype);
        obj.__wbg_ptr = ptr;
        StrokeOutlineFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        StrokeOutlineFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_strokeoutline_free(ptr, 0);
    }
    /**
     * The palette index; 0 is the theme's ink.
     * @returns {number}
     */
    get color() {
        const ret = wasm.strokeoutline_color(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {boolean}
     */
    get highlight() {
        const ret = wasm.strokeoutline_highlight(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * x and y alternating, in world units.
     * @returns {Float32Array}
     */
    takePoints() {
        const ret = wasm.strokeoutline_takePoints(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * The index of each polygon's first point.
     * @returns {Uint32Array}
     */
    takeStarts() {
        const ret = wasm.strokeoutline_takeStarts(this.__wbg_ptr);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
}
if (Symbol.dispose) StrokeOutline.prototype[Symbol.dispose] = StrokeOutline.prototype.free;

/**
 * @enum {0 | 1 | 2}
 */
export const UndoResult = Object.freeze({
    Applied: 0, "0": "Applied",
    Empty: 1, "1": "Empty",
    /**
     * The step would change something that is locked now, so nothing happened.
     */
    Locked: 2, "2": "Locked",
});

/**
 * SHA-256 names of the media a canvas refers to.
 * @param {Uint8Array} canvas
 * @returns {string[]}
 */
export function mediaReferences(canvas) {
    const ptr0 = passArray8ToWasm0(canvas, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.mediaReferences(ptr0, len0);
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg_Error_83742b46f01ce22d: function(arg0, arg1) {
            const ret = Error(getStringFromWasm0(arg0, arg1));
            return ret;
        },
        __wbg___wbindgen_is_function_3c846841762788c1: function(arg0) {
            const ret = typeof(arg0) === 'function';
            return ret;
        },
        __wbg___wbindgen_is_object_781bc9f159099513: function(arg0) {
            const val = arg0;
            const ret = typeof(val) === 'object' && val !== null;
            return ret;
        },
        __wbg___wbindgen_is_string_7ef6b97b02428fae: function(arg0) {
            const ret = typeof(arg0) === 'string';
            return ret;
        },
        __wbg___wbindgen_is_undefined_52709e72fb9f179c: function(arg0) {
            const ret = arg0 === undefined;
            return ret;
        },
        __wbg___wbindgen_string_get_395e606bd0ee4427: function(arg0, arg1) {
            const obj = arg1;
            const ret = typeof(obj) === 'string' ? obj : undefined;
            var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            var len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
        },
        __wbg___wbindgen_throw_6ddd609b62940d55: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbg_call_2d781c1f4d5c0ef8: function() { return handleError(function (arg0, arg1, arg2) {
            const ret = arg0.call(arg1, arg2);
            return ret;
        }, arguments); },
        __wbg_crypto_38df2bab126b63dc: function(arg0) {
            const ret = arg0.crypto;
            return ret;
        },
        __wbg_getRandomValues_a1cf2e70b003a59d: function() { return handleError(function (arg0, arg1) {
            globalThis.crypto.getRandomValues(getArrayU8FromWasm0(arg0, arg1));
        }, arguments); },
        __wbg_getRandomValues_c44a50d8cfdaebeb: function() { return handleError(function (arg0, arg1) {
            arg0.getRandomValues(arg1);
        }, arguments); },
        __wbg_length_ea16607d7b61445b: function(arg0) {
            const ret = arg0.length;
            return ret;
        },
        __wbg_msCrypto_bd5a034af96bcba6: function(arg0) {
            const ret = arg0.msCrypto;
            return ret;
        },
        __wbg_new_with_length_825018a1616e9e55: function(arg0) {
            const ret = new Uint8Array(arg0 >>> 0);
            return ret;
        },
        __wbg_node_84ea875411254db1: function(arg0) {
            const ret = arg0.node;
            return ret;
        },
        __wbg_now_e7c6795a7f81e10f: function(arg0) {
            const ret = arg0.now();
            return ret;
        },
        __wbg_performance_3fcf6e32a7e1ed0a: function(arg0) {
            const ret = arg0.performance;
            return ret;
        },
        __wbg_process_44c7a14e11e9f69e: function(arg0) {
            const ret = arg0.process;
            return ret;
        },
        __wbg_prototypesetcall_d62e5099504357e6: function(arg0, arg1, arg2) {
            Uint8Array.prototype.set.call(getArrayU8FromWasm0(arg0, arg1), arg2);
        },
        __wbg_randomFillSync_6c25eac9869eb53c: function() { return handleError(function (arg0, arg1) {
            arg0.randomFillSync(arg1);
        }, arguments); },
        __wbg_require_b4edbdcf3e2a1ef0: function() { return handleError(function () {
            const ret = module.require;
            return ret;
        }, arguments); },
        __wbg_static_accessor_GLOBAL_8adb955bd33fac2f: function() {
            const ret = typeof global === 'undefined' ? null : global;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_GLOBAL_THIS_ad356e0db91c7913: function() {
            const ret = typeof globalThis === 'undefined' ? null : globalThis;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_SELF_f207c857566db248: function() {
            const ret = typeof self === 'undefined' ? null : self;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_WINDOW_bb9f1ba69d61b386: function() {
            const ret = typeof window === 'undefined' ? null : window;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_subarray_a068d24e39478a8a: function(arg0, arg1, arg2) {
            const ret = arg0.subarray(arg1 >>> 0, arg2 >>> 0);
            return ret;
        },
        __wbg_versions_276b2795b1c6a219: function(arg0) {
            const ret = arg0.versions;
            return ret;
        },
        __wbindgen_cast_0000000000000001: function(arg0, arg1) {
            // Cast intrinsic for `Ref(Slice(U8)) -> NamedExternref("Uint8Array")`.
            const ret = getArrayU8FromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_cast_0000000000000002: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset + 0, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
        },
    };
    return {
        __proto__: null,
        "./canvas_wasm_bg.js": import0,
    };
}

const CanvasFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_canvas_free(ptr >>> 0, 1));
const LiveStrokeFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_livestroke_free(ptr >>> 0, 1));
const MediaHashFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_mediahash_free(ptr >>> 0, 1));
const PenOptionsFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_penoptions_free(ptr >>> 0, 1));
const StrokeOutlineFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_strokeoutline_free(ptr >>> 0, 1));

function addToExternrefTable0(obj) {
    const idx = wasm.__externref_table_alloc();
    wasm.__wbindgen_externrefs.set(idx, obj);
    return idx;
}

function _assertClass(instance, klass) {
    if (!(instance instanceof klass)) {
        throw new Error(`expected instance of ${klass.name}`);
    }
}

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayJsValueFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    const mem = getDataViewMemory0();
    const result = [];
    for (let i = ptr; i < ptr + 4 * len; i += 4) {
        result.push(wasm.__wbindgen_externrefs.get(mem.getUint32(i, true)));
    }
    wasm.__externref_drop_slice(ptr, len);
    return result;
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(ptr, len);
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function handleError(f, args) {
    try {
        return f.apply(this, args);
    } catch (e) {
        const idx = addToExternrefTable0(e);
        wasm.__wbindgen_exn_store(idx);
    }
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayJsValueToWasm0(array, malloc) {
    const ptr = malloc(array.length * 4, 4) >>> 0;
    for (let i = 0; i < array.length; i++) {
        const add = addToExternrefTable0(array[i]);
        getDataViewMemory0().setUint32(ptr + 4 * i, add, true);
    }
    WASM_VECTOR_LEN = array.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
    numBytesDecoded += len;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
        cachedTextDecoder.decode();
        numBytesDecoded = len;
    }
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasm;
function __wbg_finalize_init(instance, module) {
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat32ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = module.ok && expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }


    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
