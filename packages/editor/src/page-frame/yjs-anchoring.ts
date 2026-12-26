import {
  AnchorableElement,
  type PageFrameAnchor,
} from '../elements/anchorable-element';
import type { DrawableElement } from '../elements/drawable-element';
import { PageFrameElement } from '../elements/page-frame-element';
import { PdfElement } from '../elements/pdf';
import type { Vector2 } from '../geometry';
import {
  overlapPoint,
  PageFrameAnchoring,
  type PageFramePasteTarget,
} from './anchoring';
import {
  type AnchorGap,
  encodeAnchorPosition,
  resolveAnchorPosition,
  setAnchorGaps,
} from './pm/anchoring';
import { isMermaidBlock } from './pm/mermaid/detect';

function frameAnchor(element: AnchorableElement): PageFrameAnchor | null {
  const anchor = element.pageAnchor;
  return anchor?.kind === undefined ? anchor : null;
}

/** For canvases in the old format, whose elements keep their own anchors. */
export class YjsAnchoring extends PageFrameAnchoring {
  private origins = new Map<string, Vector2>();

  private origin(
    frame: PageFrameElement,
    pos: number,
    gap?: HTMLElement,
  ): Vector2 | null {
    const view = frame.pmEditor?.view;
    if (!view) {
      return null;
    }
    const resolved = view.state.doc.resolve(pos);
    const block = resolved.parent;
    // An uncaptioned figure's caption and a math or mermaid source are display:none outside editing,
    // so a caret there measures as an all-zero rect that ignores panning. The block's top also holds
    // still as editing reveals them.
    const blockDom =
      resolved.depth > 0 &&
      (block.type.name === 'figure' ||
        block.type.name === 'mathBlock' ||
        isMermaidBlock(block))
        ? (view.nodeDOM(resolved.before()) as HTMLElement | null)
        : null;
    const local = this.localRect(
      frame,
      (gap ?? blockDom)?.getBoundingClientRect() ?? view.coordsAtPos(pos),
    );
    if (!local) {
      return null;
    }
    return { x: 0, y: local.y };
  }

  public attachAtPosition(
    element: AnchorableElement,
    frame: PageFrameElement,
    position: number,
    placeAtCursor = false,
  ): boolean {
    const view = frame.pmEditor?.view;
    if (!view) {
      return false;
    }
    let pos = position;
    const resolved = view.state.doc.resolve(pos);
    // A figure is a textblock only for its caption; a gap there would split it from the image.
    const isSource = (name: string) =>
      name === 'codeBlock' || name === 'mathBlock' || name === 'figure';
    // Gaps inside tables, lists, and source editors would reserve only a cell or nested block.
    if (
      element.makesSpace &&
      (resolved.depth > 1 ||
        !resolved.parent.isTextblock ||
        isSource(resolved.parent.type.name))
    ) {
      pos = resolved.depth > 0 ? resolved.before(1) : pos;
    } else if (
      element.makesSpace &&
      resolved.parentOffset === resolved.parent.content.size
    ) {
      // A widget ending a textblock gets ProseMirror's trailing <br>: a blank line under the gap.
      pos = resolved.after(1);
    }
    // Between blocks a gap shares the next block's position, so pagination can only break above the
    // gap; inside the next paragraph it can break between the gap and the text.
    const next = element.makesSpace
      ? view.state.doc.resolve(pos).nodeAfter
      : null;
    if (next?.isTextblock && !isSource(next.type.name)) {
      pos += 1;
    }
    const block = view.state.doc.resolve(pos);
    const origin = this.origin(frame, pos);
    if (!origin) {
      return false;
    }
    if (placeAtCursor) {
      element.setOffset(
        frame.offset.x + (origin.x + frame.pageMargin) * frame.scale.x,
        frame.offset.y + origin.y * frame.scale.y,
      );
    }
    const offset = element.offset;
    const pinned = this.dragging.has(element);
    this.origins.set(element.uuid, origin);
    if (!pinned) {
      element.anchorOrigin = () => this.worldOrigin(element, frame);
    }
    element.setPageAnchor({
      frameId: frame.uuid,
      spaceBefore: 0,
      position: encodeAnchorPosition(view.state, pos),
      blockPosition: encodeAnchorPosition(
        view.state,
        block.depth > 0 ? block.before(1) : pos,
      ),
      x: offset.x - frame.offset.x - origin.x * frame.scale.x,
      y: offset.y - frame.offset.y - origin.y * frame.scale.y,
    });
    this.refresh();
    if (element.makesSpace) {
      const gapTop = this.worldOrigin(element, frame)?.y ?? offset.y;
      element.setPageAnchor({ ...frameAnchor(element)!, y: offset.y - gapTop });
      // Text above the gap pushes the element down only once it is dropped.
      if (!pinned) {
        element.setOffset(
          offset.x,
          Math.max(
            offset.y,
            gapTop - element.localBoundingBox.top * element.scale.y,
          ),
        );
      }
      const anchor = frameAnchor(element)!;
      element.setPageAnchor({
        ...anchor,
        spaceBefore: Math.max(
          0,
          (anchor.y + element.localBoundingBox.top * element.scale.y) /
            frame.scale.y,
        ),
      });
      this.refresh();
    } else {
      // Refresh measures the origin at the decoded position, not `pos`: an empty Y fragment (a fresh
      // page) decodes every position to 0, which lifted ink a line on pen-up.
      element.setOffset(offset.x, offset.y);
    }
    return true;
  }

  public pasteTarget(
    frame: PageFrameElement,
    position: number,
  ): PageFramePasteTarget {
    const { state } = frame.pmEditor!.view!;
    const resolved = state.doc.resolve(position);
    const at = encodeAnchorPosition(state, position);
    const block = encodeAnchorPosition(
      state,
      resolved.depth > 0 ? resolved.before(1) : position,
    );
    return {
      frameId: frame.uuid,
      position: () =>
        resolveAnchorPosition(frame.pmEditor!.view!.state, at, block),
    };
  }

  protected attachToPdf(
    element: AnchorableElement,
    pdf: PdfElement,
    point: Vector2,
  ): boolean {
    const position = pdf.findPageAt(point, true);
    const page = position < 0 ? null : pdf.getAnchorPageKey(position);
    const origin = page === null ? null : pdf.getPageOrigin(page);
    if (page === null || !origin) {
      return false;
    }
    const offset = { ...element.offset };
    const scale = { ...element.scale };
    element.anchorOrigin = () => pdf.getAnchorOrigin(element.pageAnchor);
    element.setPageAnchor({
      kind: 'pdf',
      frameId: pdf.uuid,
      page,
      x: (offset.x - origin.x) / origin.scale.x,
      y: (offset.y - origin.y) / origin.scale.y,
      scaleX: scale.x / origin.scale.x,
      scaleY: scale.y / origin.scale.y,
    });
    return true;
  }

  protected detach(element: AnchorableElement): void {
    element.setPageAnchor(null);
  }

  protected toggleSpace(element: AnchorableElement): void {
    const parent = this.frameFor(element);
    const point = this.pointOnElement(element);
    const offset = { ...element.offset };
    element.setMakesSpace(!element.makesSpace);
    if (parent) {
      this.attach(element, parent, point);
    }
    if (!element.makesSpace) {
      element.setOffset(offset.x, offset.y);
    }
  }

  private worldOrigin(
    element: AnchorableElement,
    frame: PageFrameElement,
  ): Vector2 | null {
    const origin = this.origins.get(element.uuid);
    return origin
      ? {
          x: frame.offset.x + origin.x * frame.scale.x,
          y: frame.offset.y + origin.y * frame.scale.y,
        }
      : null;
  }

  /** Re-anchors space-making elements on every move so text reflows live. `endDrag` must follow. */
  public dragTransform(elements: readonly DrawableElement[]): void {
    this.canvas.transact(() => {
      for (const element of this.movedWithoutFrame(elements)) {
        // PDF pages don't reflow, so there's nothing to pin against; a null origin would also drop the
        // PDF anchor's scale.
        if (element.pageAnchor?.kind === 'pdf') {
          continue;
        }
        if (!this.dragging.has(element)) {
          // Syncs the base offset the pinned element renders from.
          element.setOffset(element.offset.x, element.offset.y);
          element.anchorOrigin = null;
          this.dragging.add(element);
        }
        const frame = this.frameFor(element);
        const point = frame && overlapPoint(frame, element);
        if (element.makesSpace && frame && point) {
          this.attach(element, frame, point);
        }
      }
    });
  }

  /** Releases elements pinned by `dragTransform` back to their anchors without re-anchoring them. */
  public endDrag(): void {
    this.dragging.clear();
    this.refresh();
  }

  public refresh(): void {
    let changed = false;
    const anchored = this.canvas.elements.filter(
      (element): element is AnchorableElement =>
        element instanceof AnchorableElement && element.pageAnchor !== null,
    );
    const activeIds = new Set(anchored.map((element) => element.uuid));
    for (const id of this.origins.keys()) {
      if (!activeIds.has(id)) {
        this.origins.delete(id);
      }
    }
    for (const frame of this.canvas.elements) {
      if (!(frame instanceof PageFrameElement) || !frame.pmEditor?.view) {
        continue;
      }
      const view = frame.pmEditor.view;
      const children = anchored.filter(
        (element) => frameAnchor(element)?.frameId === frame.uuid,
      );
      const positions = new Map(
        children.map((element) => [
          element.uuid,
          resolveAnchorPosition(
            view.state,
            frameAnchor(element)!.position,
            frameAnchor(element)!.blockPosition,
          ),
        ]),
      );
      const gaps = new Map<string, AnchorGap>();
      for (const element of children) {
        if (!element.makesSpace) {
          continue;
        }
        const anchor = frameAnchor(element)!;
        const id = anchor.sharedGap?.id ?? element.uuid;
        gaps.set(id, {
          id,
          pos: positions.get(element.uuid)!,
          height:
            anchor.sharedGap?.height ??
            element.boundingBox.height / frame.scale.y + anchor.spaceBefore,
        });
      }
      const previousEnd = view.state.doc.content.size;
      if (setAnchorGaps(view, [...gaps.values()], positions.values())) {
        for (const element of children) {
          const pos = positions.get(element.uuid)!;
          if (pos >= previousEnd - 1) {
            const resolved = view.state.doc.resolve(pos);
            element.setPageAnchor({
              ...frameAnchor(element)!,
              position: encodeAnchorPosition(view.state, pos),
              blockPosition: encodeAnchorPosition(
                view.state,
                resolved.depth > 0 ? resolved.before(1) : pos,
              ),
            });
          }
        }
      }
      const widgets = new Map(
        Array.from(
          view.dom.querySelectorAll<HTMLElement>('[data-page-anchor]'),
          (dom) => [dom.dataset.pageAnchor!, dom],
        ),
      );
      for (const element of children) {
        const origin = this.origin(
          frame,
          positions.get(element.uuid)!,
          widgets.get(frameAnchor(element)!.sharedGap?.id ?? element.uuid),
        );
        if (origin) {
          const previous = this.origins.get(element.uuid);
          if (
            !previous ||
            Math.abs(previous.x - origin.x) > 0.01 ||
            Math.abs(previous.y - origin.y) > 0.01
          ) {
            this.origins.set(element.uuid, origin);
            changed = true;
          }
        }
        if (!this.dragging.has(element)) {
          element.anchorOrigin = () => this.worldOrigin(element, frame);
        }
      }
    }
    const pdfs = new Map(
      this.canvas.elements.flatMap((pdf) =>
        pdf instanceof PdfElement ? [[pdf.uuid, pdf] as const] : [],
      ),
    );
    for (const element of anchored) {
      const anchor = element.pageAnchor!;
      const pdf = anchor.kind === 'pdf' ? pdfs.get(anchor.frameId) : undefined;
      if (pdf) {
        element.anchorOrigin = () => pdf.getAnchorOrigin(element.pageAnchor);
      }
    }
    if (changed) {
      this.onLayoutChange();
    }
  }
}
