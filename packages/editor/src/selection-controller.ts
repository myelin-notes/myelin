import { getCanvasPalette } from './canvas-theme';
import type { CanvasViewport } from './canvas-viewport';
import {
  type DrawableElement,
  drawControlPoints,
  drawSelectionBounds,
  getResizeHandles,
  getRotateKnobHandle,
  hitResizeHandle,
  type ResizeHandle,
  ResizeHandles,
  ROTATE_KNOB_RADIUS,
  rotateHandle,
} from './elements/drawable-element';
import { PageFrameElement } from './elements/page-frame-element';
import { rotateVector, type Vector2 } from './geometry';

const SELECTION_HIT_MIN_PX = {
  mouse: 20,
  pen: 28,
  touch: 44,
} as const;
const SELECTION_DISPLAY_MIN_PX = 24;
const COMPACT_SELECTION_PX = 44;
const SELECTION_ANIM_SPEED = 8;
const SELECTION_MOVE_CORE_MIN_PX = {
  mouse: 12,
  pen: 16,
  touch: 24,
} as const;

function rectContainsPoint(rect: DOMRect, point: Vector2): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  );
}

export class SelectionController {
  private animatedElements: DrawableElement[] = [];
  private overlayProgress = 0;

  public constructor(
    private readonly getElements: () => readonly DrawableElement[],
    private readonly getViewportRect?: () => DOMRect,
  ) {}

  public get selectedElements(): DrawableElement[] {
    return this.getElements().filter((element) => element.isSelected);
  }

  public clear(): void {
    for (const element of this.getElements()) {
      element.unselect();
    }
  }

  public selectByUuid(uuids: readonly string[]): void {
    const selected = new Set(uuids);
    for (const element of this.getElements()) {
      if (
        selected.has(element.uuid) &&
        (uuids.length === 1 || !element.locked)
      ) {
        element.select();
      } else {
        element.unselect();
      }
    }
  }

  public selectAll(): void {
    for (const element of this.getElements()) {
      if (element.locked) {
        element.unselect();
      } else {
        element.select();
      }
    }
  }

  public getBounds(): DOMRect | null {
    const selected = this.selectedElements;
    if (selected.length === 0) {
      return null;
    }

    let left = Number.POSITIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;

    for (const element of selected) {
      const box = element.boundingBox;
      left = Math.min(left, box.left);
      top = Math.min(top, box.top);
      right = Math.max(right, box.right);
      bottom = Math.max(bottom, box.bottom);
    }

    return new DOMRect(left, top, right - left, bottom - top);
  }

  public getScreenBounds(viewport: CanvasViewport): DOMRect | null {
    let bounds = this.getBounds();
    if (!bounds) {
      return null;
    }
    // Keeps the selection toolbar, which sits above these bounds, off the knob.
    const knob = this.getHandles(viewport.zoom).find(
      (handle) => handle.control?.kind === 'rotate',
    );
    if (knob) {
      const { x, y } = knob.position;
      const r = ROTATE_KNOB_RADIUS;
      const left = Math.min(bounds.left, x - r);
      const top = Math.min(bounds.top, y - r);
      bounds = new DOMRect(
        left,
        top,
        Math.max(bounds.right, x + r) - left,
        Math.max(bounds.bottom, y + r) - top,
      );
    }

    const topLeft = viewport.worldToScreen({ x: bounds.left, y: bounds.top });
    const bottomRight = viewport.worldToScreen({
      x: bounds.right,
      y: bounds.bottom,
    });

    return new DOMRect(
      Math.min(topLeft.x, bottomRight.x),
      Math.min(topLeft.y, bottomRight.y),
      Math.abs(bottomRight.x - topLeft.x),
      Math.abs(bottomRight.y - topLeft.y),
    );
  }

  public getInteractionBounds(
    zoom: number,
    pointerType: string,
  ): DOMRect | null {
    const bounds = this.getBounds();
    if (!bounds) {
      return null;
    }
    const minPx =
      SELECTION_HIT_MIN_PX[pointerType as keyof typeof SELECTION_HIT_MIN_PX] ??
      SELECTION_HIT_MIN_PX.mouse;
    const minWorld = minPx / zoom;
    return this.expandBounds(bounds, minWorld);
  }

  // A sole selection is boxed along its own axes (`orientedBox`), a group along the world's.
  private getAxisBounds(selected: readonly DrawableElement[]): DOMRect | null {
    return selected.length === 1 ? selected[0].orientedBox : this.getBounds();
  }

  private getAxisRotation(selected: readonly DrawableElement[]): number {
    return selected.length === 1 ? selected[0].rotation : 0;
  }

  private getDisplayBounds(
    selected: readonly DrawableElement[],
    zoom: number,
  ): DOMRect | null {
    const bounds = this.getAxisBounds(selected);
    return bounds
      ? this.expandBounds(bounds, SELECTION_DISPLAY_MIN_PX / zoom)
      : null;
  }

  private showsRotateKnob(selected: readonly DrawableElement[]): boolean {
    // Locked members stay put, as they do for group move and scale.
    const unlocked = selected.filter((element) => !element.locked);
    return (
      unlocked.length > 0 &&
      unlocked.every(
        (element) => element.rotatable && !element.hasControlPoints,
      )
    );
  }

  private expandBounds(bounds: DOMRect, minSize: number): DOMRect {
    const width = Math.max(bounds.width, minSize);
    const height = Math.max(bounds.height, minSize);
    return new DOMRect(
      bounds.x - (width - bounds.width) / 2,
      bounds.y - (height - bounds.height) / 2,
      width,
      height,
    );
  }

  private containsInteractionPoint(
    point: Vector2,
    zoom: number,
    pointerType: string,
  ): boolean {
    const bounds = this.getInteractionBounds(zoom, pointerType);
    return bounds !== null && rectContainsPoint(bounds, point);
  }

  private getHandles(zoom: number): ResizeHandle[] {
    const selected = this.selectedElements;
    if (selected.length === 1 && selected[0].hasControlPoints) {
      return selected[0].getHandles();
    }
    const bounds = this.getDisplayBounds(selected, zoom);
    if (!bounds) {
      return [];
    }
    const rotation = this.getAxisRotation(selected);
    const handles = getResizeHandles(
      bounds,
      this.getResizeHandleFlags(selected, zoom),
      this.getViewportRect?.(),
      rotation,
    );
    if (this.showsRotateKnob(selected)) {
      handles.push(getRotateKnobHandle(bounds));
    }
    return handles.map((handle) => rotateHandle(handle, rotation));
  }

  public hitHandle(
    point: Vector2,
    zoom: number,
    pointerType: string,
  ): ResizeHandle | null {
    const selected = this.selectedElements;
    if (selected.length === 1 && selected[0].hasControlPoints) {
      return selected[0].locked
        ? null
        : selected[0].hitHandle(point, zoom, pointerType === 'touch');
    }
    const bounds = this.getAxisBounds(selected);
    if (bounds) {
      const minPx =
        SELECTION_MOVE_CORE_MIN_PX[
          pointerType as keyof typeof SELECTION_MOVE_CORE_MIN_PX
        ] ?? SELECTION_MOVE_CORE_MIN_PX.mouse;
      const axisPoint = rotateVector(point, -this.getAxisRotation(selected));
      if (
        rectContainsPoint(this.expandBounds(bounds, minPx / zoom), axisPoint)
      ) {
        return null;
      }
    }
    const visualHandle = hitResizeHandle(
      this.getHandles(zoom),
      point,
      zoom,
      pointerType === 'touch',
    );
    if (!visualHandle || selected.length !== 1 || visualHandle.control) {
      return visualHandle;
    }
    return (
      selected[0]
        .getHandles()
        .find(
          (handle) =>
            handle.anchorFx === visualHandle.anchorFx &&
            handle.anchorFy === visualHandle.anchorFy,
        ) ?? null
    );
  }

  // Unselected elements don't claim the finger: on a page of notes nearly every point is inside
  // some stroke's bounds, so one-finger panning kept grabbing ink. A tap still selects them.
  public shouldUseSelectToolForTouch(point: Vector2, zoom: number): boolean {
    return (
      this.containsInteractionPoint(point, zoom, 'touch') ||
      this.hitHandle(point, zoom, 'touch') !== null
    );
  }

  public get hasOverlay(): boolean {
    return this.selectedElements.some(
      (element) => !element.hidden && this.overlayProgress > 0,
    );
  }

  public get isOverlayAnimating(): boolean {
    return (
      this.overlayProgress < 1 &&
      this.selectedElements.some((element) => !element.hidden)
    );
  }

  public advanceOverlay(deltaTime: number): void {
    const selected = this.selectedElements;
    const changed =
      selected.length !== this.animatedElements.length ||
      selected.some(
        (element, index) => element !== this.animatedElements[index],
      );
    if (changed) {
      this.animatedElements = selected;
      this.overlayProgress = 0;
    }
    if (selected.some((element) => !element.hidden)) {
      this.overlayProgress = Math.min(
        1,
        this.overlayProgress + deltaTime * SELECTION_ANIM_SPEED,
      );
    } else {
      this.overlayProgress = 0;
    }
  }

  public drawOverlay(
    ctx: CanvasRenderingContext2D,
    editingElement: DrawableElement | null,
    zoom: number,
  ): void {
    const selected = this.selectedElements;
    if (selected.length === 0) {
      return;
    }
    const visible = selected.filter((element) => !element.hidden);
    const bounds = this.getDisplayBounds(selected, zoom);
    if (visible.length === 0 || !bounds) {
      return;
    }
    if (selected.length > 1) {
      ctx.strokeStyle = getCanvasPalette().selectionStroke;
      ctx.lineWidth = 1 / zoom;
      ctx.globalAlpha = this.overlayProgress * 0.55;
      ctx.setLineDash([]);
      for (const element of visible) {
        const box = element.orientedBox;
        ctx.save();
        ctx.rotate(element.rotation);
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, box.width, box.height, 2 / zoom);
        ctx.stroke();
        ctx.restore();
      }
    }
    const isEditing = selected.length === 1 && selected[0] === editingElement;
    ctx.save();
    const rotation = this.getAxisRotation(selected);
    ctx.rotate(rotation);
    drawSelectionBounds(
      ctx,
      bounds,
      this.overlayProgress,
      isEditing,
      selected.length === 1 && selected[0].hasControlPoints
        ? ResizeHandles.None
        : this.getResizeHandleFlags(selected, zoom),
      !isEditing && this.showsRotateKnob(selected),
      this.getViewportRect?.(),
      rotation,
    );
    ctx.restore();
    if (
      selected.length === 1 &&
      selected[0].hasControlPoints &&
      !selected[0].locked
    ) {
      drawControlPoints(ctx, selected[0].getHandles(), this.overlayProgress);
    }
  }

  private getResizeHandleFlags(
    selected: readonly DrawableElement[],
    zoom: number,
  ): ResizeHandles {
    if (selected.length !== 1) {
      return selected.some((element) => !element.locked)
        ? ResizeHandles.Corners
        : ResizeHandles.None;
    }
    if (selected[0].locked) {
      return ResizeHandles.None;
    }
    const flags = selected[0].resizeHandles;
    const bounds = this.getAxisBounds(selected);
    if (
      bounds &&
      (bounds.width * zoom < COMPACT_SELECTION_PX ||
        bounds.height * zoom < COMPACT_SELECTION_PX) &&
      (flags & ResizeHandles.Corners) !== 0
    ) {
      return flags & ResizeHandles.Corners;
    }
    return flags;
  }

  public findPageFrameByName(displayName: string): PageFrameElement | null {
    return (
      this.getElements().find(
        (element): element is PageFrameElement =>
          element instanceof PageFrameElement &&
          element.displayName === displayName,
      ) ?? null
    );
  }

  public findPageFrameById(uuid: string): PageFrameElement | null {
    return (
      this.getElements().find(
        (element): element is PageFrameElement =>
          element instanceof PageFrameElement && element.uuid === uuid,
      ) ?? null
    );
  }
}
