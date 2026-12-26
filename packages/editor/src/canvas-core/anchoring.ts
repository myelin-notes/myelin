import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import type { DrawableCanvas } from '../drawable-canvas';
import type { AnchorableElement } from '../elements/anchorable-element';
import type { DrawableElement } from '../elements/drawable-element';
import { PageFrameElement } from '../elements/page-frame-element';
import type { PdfElement } from '../elements/pdf';
import type { Vector2 } from '../geometry';
import {
  overlapPoint,
  PageFrameAnchoring,
  type PageFramePasteTarget,
} from '../page-frame/anchoring';
import { type AnchorGap, setAnchorGaps } from '../page-frame/pm/anchoring';
import { schema } from '../page-frame/pm/schema';
import type { CanvasDocument, PageSlot } from './document';
import type { PageEdit } from './page/page-change';
import {
  hasLines,
  placeAt,
  positionOf,
  startOf,
  type TextPlace,
} from './page/positions';

/** A gap that is not stored, for an element that is being dragged or attached. */
interface Draft extends TextPlace {
  frame: string;
  height: number;
}

/**
 * Hangs elements in the text of pages. The document moves them with the text once it knows where the
 * layout put what they hang from, so laying out never writes to it.
 */
export class CoreAnchoring extends PageFrameAnchoring {
  /** Null while an element's stored gap has to be out of the way. */
  private readonly drafts = new Map<string, Draft | null>();

  public constructor(
    canvas: DrawableCanvas,
    private readonly document: CanvasDocument,
    onLayoutChange?: () => void,
  ) {
    super(canvas, onLayoutChange);
  }

  public attachAtPosition(
    element: AnchorableElement,
    frame: PageFrameElement,
    position: number,
    placeAtCursor = false,
  ): boolean {
    return this.hang(
      element,
      frame,
      position,
      element.makesSpace,
      placeAtCursor,
    );
  }

  private hang(
    element: AnchorableElement,
    frame: PageFrameElement,
    position: number,
    makesSpace: boolean,
    placeAtCursor: boolean,
  ): boolean {
    const view = frame.pmEditor?.view;
    if (!view || !this.localRect(frame, view.dom.getBoundingClientRect())) {
      return false;
    }
    const place = makesSpace
      ? gapPlace(view.state.doc, position)
      : textPlace(view.state.doc, position);
    // What hangs from the end of a page stays there, below what is typed later.
    if (place.node >= this.document.page(frame.uuid).ids.length) {
      const edit: PageEdit = {
        op: 'insert',
        node: place.node,
        data: { kind: { type: 'paragraph' }, runs: [], spacing: null },
      };
      const json = JSON.stringify([edit]);
      if (!this.document.edit((core) => core.editPage(frame.uuid, json))) {
        return false;
      }
    }

    this.drafts.set(
      element.uuid,
      makesSpace ? { ...place, frame: frame.uuid, height: 0 } : null,
    );
    this.layGaps(frame, view);
    const top = makesSpace
      ? this.gapTop(frame, view, element.uuid)
      : this.nodeTop(frame, view, place.node);
    const line = makesSpace ? top : this.lineTop(frame, view, place, top);
    if (placeAtCursor) {
      element.setOffset(
        frame.offset.x + frame.pageMargin * frame.scale.x,
        frame.offset.y + line * frame.scale.y,
      );
    }
    if (makesSpace) {
      // Text above the gap pushes the element down.
      const above = this.worldY(frame, top) - element.boundingBox.top;
      if (above > 0) {
        element.setOffset(element.offset.x, element.offset.y + above);
      }
    }
    const spot = JSON.stringify({ ...place, drop: line - top });
    const { uuid } = element;
    const anchored = this.document.edit((core) =>
      core.anchorToPage(uuid, frame.uuid, spot, top, makesSpace),
    );
    this.drafts.delete(uuid);
    this.refresh();
    return anchored;
  }

  public pasteTarget(
    frame: PageFrameElement,
    position: number,
  ): PageFramePasteTarget {
    const text = this.document.page(frame.uuid);
    const place = placeAt(frame.pmEditor!.view!.state.doc, position);
    const id = text.ids[place.node];
    return {
      frameId: frame.uuid,
      position: () => {
        const node = id ? text.ids.indexOf(id) : 0;
        return positionOf(
          frame.pmEditor!.view!.state.doc,
          node < 0 ? { node: place.node } : { ...place, node },
        );
      },
    };
  }

  protected attachToPdf(
    element: AnchorableElement,
    pdf: PdfElement,
    point: Vector2,
  ): boolean {
    const pages = this.document.record(pdf.uuid)?.get('pages') as
      | { id: string }[]
      | undefined;
    const page = pages?.[pdf.findPageAt(point, true)];
    return (
      page !== undefined &&
      this.document.edit((core) =>
        core.anchorToPdf(element.uuid, pdf.uuid, page.id),
      )
    );
  }

  protected detach(element: AnchorableElement): void {
    this.document.edit((core) => core.unanchor([element.uuid]));
  }

  protected toggleSpace(element: AnchorableElement): void {
    const frame = this.frameFor(element);
    const point = this.pointOnElement(element);
    const makesSpace = !element.makesSpace;
    const position =
      frame &&
      this.textPositionAt(
        frame,
        makesSpace ? { x: point.x, y: element.boundingBox.top } : point,
        element,
      );
    if (frame && position !== null) {
      this.hang(element, frame, position, makesSpace, false);
    }
  }

  public dragTransform(elements: readonly DrawableElement[]): void {
    for (const element of this.movedWithoutFrame(elements)) {
      this.dragging.add(element);
      const frame = element.makesSpace ? this.frameFor(element) : null;
      const view = frame?.pmEditor?.view;
      const point = frame && overlapPoint(frame, element);
      const position =
        point &&
        this.textPositionAt(
          frame,
          { x: point.x, y: element.boundingBox.top },
          element,
        );
      if (!frame || !view || typeof position !== 'number') {
        continue;
      }
      const height = element.boundingBox.height / frame.scale.y;
      const draft = {
        ...gapPlace(view.state.doc, position),
        frame: frame.uuid,
        height,
      };
      this.drafts.set(element.uuid, draft);
      this.layGaps(frame, view);
      const top = this.worldY(frame, this.gapTop(frame, view, element.uuid));
      const above = (element.boundingBox.top - top) / frame.scale.y;
      if (above > 0) {
        this.drafts.set(element.uuid, { ...draft, height: height + above });
      }
    }
    this.refresh();
  }

  public endDrag(): void {
    this.dragging.clear();
    this.drafts.clear();
    this.refresh();
  }

  public refresh(): void {
    let changed = false;
    const pinned = new Set([...this.dragging].map((element) => element.uuid));
    for (const frame of this.canvas.elements) {
      const view = frame instanceof PageFrameElement && frame.pmEditor?.view;
      if (!view) {
        continue;
      }
      this.layGaps(frame, view);
      const slots = this.document.slots(frame.uuid);
      if (
        slots.length === 0 ||
        !this.localRect(frame, view.dom.getBoundingClientRect())
      ) {
        continue;
      }
      const moved = new Map<string, number>();
      const tops = new Map<string, number>();
      for (const slot of slots) {
        if (pinned.has(slot.id)) {
          continue;
        }
        const from = slot.gap === null ? slotKey(slot) : gapId(slot);
        let top = tops.get(from);
        if (top === undefined) {
          top = this.slotTop(frame, view, slot);
          tops.set(from, top);
        }
        if (slot.origin === null || Math.abs(slot.origin - top) > 0.01) {
          moved.set(slot.id, top);
        }
      }
      this.document.setOrigins(frame.uuid, moved);
      changed ||= moved.size > 0;
    }
    if (changed) {
      this.onLayoutChange();
    }
  }

  private slotTop(
    frame: PageFrameElement,
    view: EditorView,
    slot: PageSlot,
  ): number {
    if (slot.gap !== null) {
      return this.gapTop(frame, view, gapId(slot));
    }
    const top = this.nodeTop(frame, view, slot.node);
    return slot.at === undefined
      ? top
      : this.lineTop(frame, view, slot, top + slot.drop) - slot.drop;
  }

  private layGaps(frame: PageFrameElement, view: EditorView): void {
    const { doc } = view.state;
    const gaps = new Map<string, AnchorGap>();
    for (const slot of this.document.slots(frame.uuid)) {
      if (slot.gap !== null && !this.drafts.has(slot.id)) {
        const id = gapId(slot);
        gaps.set(id, { id, pos: gapPosition(doc, slot), height: slot.gap });
      }
    }
    for (const [id, draft] of this.drafts) {
      if (draft?.frame === frame.uuid) {
        gaps.set(id, {
          id,
          pos: gapPosition(doc, draft),
          height: draft.height,
        });
      }
    }
    setAnchorGaps(view, [...gaps.values()], []);
  }

  private worldY(frame: PageFrameElement, y: number): number {
    return frame.offset.y + y * frame.scale.y;
  }

  private localTop(
    frame: PageFrameElement,
    rect: { left: number; top: number } | undefined,
  ): number | null {
    return (rect && this.localRect(frame, rect)?.y) ?? null;
  }

  private gapTop(
    frame: PageFrameElement,
    view: EditorView,
    id: string,
  ): number {
    const gap = Array.from(
      view.dom.querySelectorAll<HTMLElement>('[data-page-anchor]'),
    ).find((dom) => dom.dataset.pageAnchor === id);
    return this.localTop(frame, gap?.getBoundingClientRect()) ?? 0;
  }

  /** Of the node's first line, below a gap that opens there. */
  private nodeTop(
    frame: PageFrameElement,
    view: EditorView,
    index: number,
  ): number {
    const { doc } = view.state;
    const last = doc.childCount - 1;
    const node = Math.min(index, last);
    const start = startOf(doc, node);
    // Text that is not shown measures as an all-zero rect.
    const rect = hasLines(doc.child(node))
      ? view.coordsAtPos(start + 1)
      : (view.nodeDOM(start) as HTMLElement | null)?.getBoundingClientRect();
    return this.localTop(frame, rect) ?? 0;
  }

  private lineTop(
    frame: PageFrameElement,
    view: EditorView,
    place: TextPlace,
    otherwise: number,
  ): number {
    if (place.at === undefined) {
      return otherwise;
    }
    const rect = view.coordsAtPos(positionOf(view.state.doc, place));
    return this.localTop(frame, rect) ?? otherwise;
  }
}

const gapId = (slot: PageSlot) => slot.shared ?? slot.id;
const slotKey = ({ node, cell, block, at, drop }: PageSlot) =>
  [node, cell, block, at, drop].join();

/** Where something that keeps no space hangs. */
function textPlace(doc: PMNode, position: number): TextPlace {
  const place = placeAt(doc, position);
  if (place.node < doc.childCount) {
    return place;
  }
  // Below the text, so from its last line.
  const node = doc.childCount - 1;
  const last = doc.child(node);
  return hasLines(last)
    ? placeAt(doc, startOf(doc, node) + 1 + last.content.size)
    : { node };
}

/** Whether a gap can open between the lines of a block, or inside it at its start. */
function splits(block: PMNode): boolean {
  return hasLines(block) && block.type !== schema.nodes.codeBlock;
}

/** Where a gap opens: gaps inside tables, sources and figures would only reserve part of the width. */
function gapPlace(doc: PMNode, position: number): TextPlace {
  const $pos = doc.resolve(position);
  const node = $pos.index(0);
  if ($pos.depth !== 1 || !splits($pos.parent) || $pos.parentOffset === 0) {
    return { node };
  }
  // A widget ending a textblock gets ProseMirror's trailing <br>: a blank line under the gap.
  return $pos.parentOffset === $pos.parent.content.size
    ? { node: node + 1 }
    : placeAt(doc, position);
}

function gapPosition(doc: PMNode, place: TextPlace): number {
  const block = place.node < doc.childCount ? doc.child(place.node) : null;
  if (!block || !splits(block)) {
    return positionOf(doc, { node: place.node });
  }
  // Between blocks a gap shares the next block's position, so pagination can only break above the
  // gap; inside the next paragraph it can break between the gap and the text.
  return positionOf(doc, { ...place, at: place.at ?? 0 });
}
