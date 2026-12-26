import { Anchor, Rows3, Unlink } from 'lucide-react';
import type { DrawableCanvas } from '../drawable-canvas';
import { AnchorableElement } from '../elements/anchorable-element';
import type {
  DrawableElement,
  SelectionToolbarItem,
} from '../elements/drawable-element';
import { FlagElement } from '../elements/flag-element';
import { PAGE_GAP, PageFrameElement } from '../elements/page-frame-element';
import { PdfElement } from '../elements/pdf';
import type { Vector2 } from '../geometry';
import type { Messages } from '../i18n/messages';

type AnchorTarget = PageFrameElement | PdfElement;

/** A place in a page's text that stays right while the text changes. */
export interface PageFramePasteTarget {
  frameId: string;
  position(): number;
}

function pageBounds(frame: PageFrameElement): DOMRect[] {
  return Array.from(
    { length: frame.pageLayout === 'continuous' ? 1 : frame.numPages },
    (_, page) =>
      new DOMRect(
        frame.offset.x,
        frame.offset.y +
          (frame.pageLayout === 'vertical'
            ? page * (frame.pageHeight + PAGE_GAP) * frame.scale.y
            : 0),
        frame.pageWidth * frame.scale.x,
        (frame.pageLayout === 'continuous'
          ? frame.totalHeight
          : frame.pageHeight) * frame.scale.y,
      ),
  );
}

export function pageContainsPoint(
  frame: PageFrameElement,
  point: Vector2,
): boolean {
  return pageBounds(frame).some(
    (box) =>
      point.x >= box.left &&
      point.x <= box.right &&
      point.y >= box.top &&
      point.y <= box.bottom,
  );
}

export function overlapPoint(
  frame: PageFrameElement,
  element: DrawableElement,
): Vector2 | null {
  const box = element.boundingBox;
  for (const page of pageBounds(frame)) {
    const left = Math.max(page.left, box.left);
    const right = Math.min(page.right, box.right);
    const top = Math.max(page.top, box.top);
    const bottom = Math.min(page.bottom, box.bottom);
    if (left <= right && top <= bottom) {
      return { x: (left + right) / 2, y: (top + bottom) / 2 };
    }
  }
  return null;
}

export abstract class PageFrameAnchoring {
  // Stay under the pointer while their gaps reflow the text.
  protected readonly dragging = new Set<AnchorableElement>();

  public constructor(
    protected readonly canvas: DrawableCanvas,
    protected readonly onLayoutChange: () => void = () => {},
  ) {}

  public abstract attachAtPosition(
    element: AnchorableElement,
    frame: PageFrameElement,
    position: number,
    placeAtCursor?: boolean,
  ): boolean;

  /** `position` is in the frame's current text. */
  public abstract pasteTarget(
    frame: PageFrameElement,
    position: number,
  ): PageFramePasteTarget;

  /** Reflows text live around space-making elements. `endDrag` must follow. */
  public abstract dragTransform(elements: readonly DrawableElement[]): void;

  /** Releases elements pinned by `dragTransform` back to their anchors without re-anchoring them. */
  public abstract endDrag(): void;

  /** Lays out the gaps and moves the elements with their text. Safe to call every frame. */
  public abstract refresh(): void;

  protected abstract attachToPdf(
    element: AnchorableElement,
    pdf: PdfElement,
    point: Vector2,
  ): boolean;

  protected abstract detach(element: AnchorableElement): void;

  protected abstract toggleSpace(element: AnchorableElement): void;

  protected frameFor(element: AnchorableElement): PageFrameElement | null {
    const frame = this.canvas.elements.find(
      (frame) => frame.uuid === element.pageAnchor?.frameId,
    );
    return frame instanceof PageFrameElement ? frame : null;
  }

  protected pdfFor(element: AnchorableElement): PdfElement | null {
    const pdf = this.canvas.elements.find(
      (pdf) => pdf.uuid === element.pageAnchor?.frameId,
    );
    return pdf instanceof PdfElement ? pdf : null;
  }

  // A page under the point wins over a PDF whose margin band holds it.
  public findFrame(point: Vector2): AnchorTarget | null {
    return (
      [...this.canvas.elements]
        .reverse()
        .find(
          (element): element is AnchorTarget =>
            !element.hidden &&
            ((element instanceof PageFrameElement &&
              pageContainsPoint(element, point)) ||
              (element instanceof PdfElement &&
                element.findPageAt(point, false) >= 0)),
        ) ??
      this.findPdfBand(point) ??
      null
    );
  }

  private findPdfBand(point: Vector2): PdfElement | undefined {
    return [...this.canvas.elements]
      .reverse()
      .find(
        (element): element is PdfElement =>
          element instanceof PdfElement &&
          !element.hidden &&
          element.findPageAt(point, true) >= 0,
      );
  }

  protected pointOnElement(element: DrawableElement): Vector2 {
    const box = element.boundingBox;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  protected localRect(
    frame: PageFrameElement,
    rect: { left: number; top: number },
  ): Vector2 | null {
    const content = frame.contentDiv;
    if (!content) {
      return null;
    }
    const bounds = content.getBoundingClientRect();
    if (!bounds.width || !content.offsetWidth) {
      return null;
    }
    const scale = content.offsetWidth / bounds.width;
    return {
      x: (rect.left - bounds.left) * scale,
      y: (rect.top - bounds.top) * scale,
    };
  }

  public attach(
    element: AnchorableElement,
    frame: AnchorTarget,
    point = this.pointOnElement(element),
  ): boolean {
    if (frame instanceof PdfElement) {
      return this.attachToPdf(element, frame, point);
    }
    const pos = this.textPositionAt(
      frame,
      element.makesSpace ? { x: point.x, y: element.boundingBox.top } : point,
      element,
    );
    return pos !== null && this.attachAtPosition(element, frame, pos);
  }

  /**
   * The frame's text position at the world `point`, held inside its page's text column; `null` while
   * the editor isn't laid out. A space-making `element` snaps to the column start, past its own gap.
   */
  public textPositionAt(
    frame: PageFrameElement,
    point: Vector2,
    element?: AnchorableElement,
  ): number | null {
    const view = frame.pmEditor?.view;
    const content = frame.contentDiv;
    if (!view || !content) {
      return null;
    }
    const bounds = content.getBoundingClientRect();
    if (!content.offsetWidth || !bounds.width) {
      return null;
    }
    const scale = bounds.width / content.offsetWidth;
    const localX = (point.x - frame.offset.x) / frame.scale.x;
    const left = bounds.left + frame.pageMargin * scale;
    const right = left + (frame.pageWidth - frame.pageMargin * 2) * scale - 1;
    const coords = {
      left: element?.makesSpace
        ? left
        : Math.min(Math.max(bounds.left + localX * scale, left), right),
      top: bounds.top + ((point.y - frame.offset.y) / frame.scale.y) * scale,
    };
    const ownGap =
      element?.makesSpace && element.pageAnchor?.frameId === frame.uuid
        ? Array.from(
            view.dom.querySelectorAll<HTMLElement>('[data-page-anchor]'),
          )
            .find((dom) => dom.dataset.pageAnchor === element.uuid)
            ?.getBoundingClientRect()
        : undefined;
    // Probe the layout without the element's own gap; otherwise a drop below it lands a gap-height early.
    if (
      ownGap &&
      coords.top >= ownGap.top &&
      ownGap.left <= coords.left + 1 &&
      coords.left < ownGap.right
    ) {
      coords.top += ownGap.height;
    }
    // posAtCoords is null outside the editor box, which anchors to the end of the document — right
    // below the content, wrong above it.
    coords.top = Math.max(coords.top, view.dom.getBoundingClientRect().top);
    return view.posAtCoords(coords)?.pos ?? view.state.doc.content.size;
  }

  /** `points` are the pen's samples in world units. */
  public autoAnchorStroke(
    stroke: AnchorableElement,
    points: readonly Vector2[],
  ): void {
    if (!points.length) {
      return;
    }
    for (const world of [points[0], points[points.length - 1]]) {
      const frame = this.findFrame(world);
      if (frame) {
        this.attach(stroke, frame, world);
        return;
      }
    }
  }

  protected movedWithoutFrame(
    elements: readonly DrawableElement[],
  ): AnchorableElement[] {
    const moved = new Set(elements.map((element) => element.uuid));
    return elements.filter(
      (element): element is AnchorableElement =>
        element instanceof AnchorableElement &&
        !!element.pageAnchor &&
        !moved.has(element.pageAnchor.frameId),
    );
  }

  public finishTransform(elements: readonly DrawableElement[]): void {
    this.canvas.transact(() => {
      for (const element of this.movedWithoutFrame(elements)) {
        // Still renders from the dropped position until attach rebinds its origin.
        this.dragging.delete(element);
        const pdf = this.pdfFor(element);
        if (pdf) {
          if (!this.attachToPdf(element, pdf, this.pointOnElement(element))) {
            this.detach(element);
          }
          continue;
        }
        const frame = this.frameFor(element);
        const point = frame && overlapPoint(frame, element);
        if (!frame || !point) {
          this.detach(element);
        } else {
          this.attach(element, frame, point);
        }
      }
    });
  }

  public toolbarItems(
    element: DrawableElement,
    strings: Messages,
  ): SelectionToolbarItem[] {
    if (!(element instanceof AnchorableElement)) {
      return [];
    }
    const frame =
      [...this.canvas.elements]
        .reverse()
        .find(
          (candidate): candidate is PageFrameElement =>
            candidate instanceof PageFrameElement &&
            !candidate.hidden &&
            overlapPoint(candidate, element) !== null,
        ) ?? this.findPdfBand(this.pointOnElement(element));
    const labels = strings.canvas.selectionToolbar;
    const anchorItem: SelectionToolbarItem = {
      id: 'page-anchor',
      label: element.pageAnchor ? labels.unanchor : labels.anchor,
      icon: element.pageAnchor ? Unlink : Anchor,
      active: !!element.pageAnchor,
      disabled: element.locked || (!element.pageAnchor && !frame),
      onClick: () =>
        this.canvas.transact(() => {
          if (element.pageAnchor) {
            this.detach(element);
            this.refresh();
          } else if (frame instanceof PdfElement) {
            this.attach(element, frame);
          } else if (frame) {
            this.attach(element, frame, overlapPoint(frame, element)!);
          }
        }),
    };
    // PDF pages don't reflow, so there is no space to make; a flag is a point marker.
    if (
      element instanceof FlagElement ||
      (element.pageAnchor
        ? this.pdfFor(element) !== null
        : frame instanceof PdfElement)
    ) {
      return [anchorItem];
    }
    return [
      anchorItem,
      {
        id: 'anchor-space',
        label: labels.makeSpace,
        icon: Rows3,
        active: element.makesSpace,
        disabled: element.locked || !element.pageAnchor,
        onClick: () => this.canvas.transact(() => this.toggleSpace(element)),
      },
    ];
  }
}
