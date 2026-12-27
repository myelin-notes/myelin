import type { CanvasViewport } from '../canvas-viewport';
import type { Vector2 } from '../drawable-canvas';
import type { ElementRecord } from '../element-record';
import { AnchorableElement } from './anchorable-element';
import type { ResizeHandle } from './drawable-element';
import type { ElementType } from './element-type';

/** World-px card sizes. */
export interface CardSizing {
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
}

/**
 * A DOM card laid out at its own world-px width and height and GPU-scaled to the zoom. Resizing
 * changes width and height, never scale, and turns `autoSize` off so the size stops following
 * the content.
 */
export abstract class SizedCardElement extends AnchorableElement {
  /** Size follows content until the user resizes. Fitted sizes stay in memory. */
  protected _autoSize = true;
  protected _width: number;
  protected _height: number;
  private _resizeBaseWidth = 0;
  private _resizeBaseHeight = 0;

  constructor(
    uuid: string,
    type: ElementType,
    private readonly sizing: CardSizing,
  ) {
    super(uuid, type);
    this._width = sizing.defaultWidth;
    this._height = sizing.defaultHeight;
  }

  /** Runs after width or height changes in the document or in a resize drag. No-op by default. */
  protected onCardSizeChanged(): void {}

  protected sizeFields(): Record<string, unknown> {
    return {
      autoSize: this._autoSize,
      width: this._width,
      height: this._height,
    };
  }

  protected bindSizeFields(record: ElementRecord): void {
    this.bindFields(record, {
      autoSize: (v) => {
        this._autoSize = v !== false;
      },
      width: (v) => {
        this._width = typeof v === 'number' ? v : this.sizing.defaultWidth;
        this.onCardSizeChanged();
      },
      height: (v) => {
        this._height = typeof v === 'number' ? v : this.sizing.defaultHeight;
        this.onCardSizeChanged();
      },
    });
  }

  public override beginResize(): void {
    this._resizeBaseWidth = this._width;
    this._resizeBaseHeight = this._height;
  }

  public override applyResize(opts: {
    handle: ResizeHandle;
    originalScale: Vector2;
    originalOffset: Vector2;
    ratioX: number;
    ratioY: number;
    anchorWorld: Vector2;
  }): void {
    const { handle: h, originalOffset, ratioX, ratioY, anchorWorld } = opts;
    if (h.scaleX) {
      this._width = Math.max(
        this.sizing.minWidth,
        this._resizeBaseWidth * ratioX,
      );
    }
    if (h.scaleY) {
      this._height = Math.max(
        this.sizing.minHeight,
        this._resizeBaseHeight * ratioY,
      );
    }
    this._autoSize = false;
    this.writeFields({
      width: this._width,
      height: this._height,
      autoSize: false,
    });
    this.setOffset(
      h.scaleX
        ? anchorWorld.x - h.anchorPad.x - this._width * h.anchorFx
        : originalOffset.x,
      h.scaleY
        ? anchorWorld.y - h.anchorPad.y - this._height * h.anchorFy
        : originalOffset.y,
    );
    this.onCardSizeChanged();
  }

  public get localBoundingBox(): DOMRect {
    return new DOMRect(0, 0, this._width, this._height);
  }

  protected isOverLocal(x: number, y: number): boolean {
    return x >= 0 && x <= this._width && y >= 0 && y <= this._height;
  }

  protected updateBoundingBox(): void {}

  /** Positions `root` over the card's world rect: sized in world px, scaled by a transform. */
  protected placeCardRoot(root: HTMLElement, viewport: CanvasViewport): void {
    const screen = viewport.worldToScreen({
      x: this.offset.x,
      y: this.offset.y,
    });
    root.style.left = `${screen.x}px`;
    root.style.top = `${screen.y}px`;
    const width = `${this._width}px`;
    if (root.style.width !== width) {
      root.style.width = width;
    }
    const height = `${this._height}px`;
    if (root.style.height !== height) {
      root.style.height = height;
    }
    // Laying out at world px keeps measured content heights zoom-independent: a transform doesn't
    // affect offsetHeight.
    const transform = `scale(${viewport.zoom * this.scale.x}, ${viewport.zoom * this.scale.y})`;
    if (root.style.transform !== transform) {
      root.style.transform = transform;
    }
  }
}
