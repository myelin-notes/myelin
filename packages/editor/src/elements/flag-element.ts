import type { ElementRecord } from '../element-record';
import type { FlagType } from '../sync/repo/types';
import { CollisionHelper } from '../utils/collision-helper';
import { AnchorableElement } from './anchorable-element';
import type { CanvasElementContext } from './canvas-element-context';
import { ResizeHandles } from './drawable-element';
import { ElementType } from './element-type';

const DEFAULT_FLAG_COLOR = '#ef4444';
// Screen px around the pole's foot, which sits at the element's offset.
// Lucide `flag` (24-unit grid), the icon the UIs use; its pole foot is at (4, 22).
const FLAG_ICON_PATH = new Path2D(
  'M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528',
);
const FLAG_ICON_SCALE = 1.2;
const FLAG_BOX = new DOMRect(-1.5, -25.5, 22.5, 27);

/**
 * Unknown ids (types deleted on another device, flags from before types) fall back to the first
 * type. `undefined` only when `types` is empty.
 */
export function resolveFlagType(
  types: readonly FlagType[],
  flagTypeId: string,
): FlagType | undefined {
  return types.find((type) => type.id === flagTypeId) ?? types[0];
}

/** A review marker. Drawn at a constant screen size so it stays findable when zoomed out. */
export class FlagElement extends AnchorableElement {
  private _label: string;
  private _flagTypeId: string;
  private getZoom: () => number = () => 1;
  private getFlagColor: (flagTypeId: string) => string | undefined = () =>
    undefined;

  constructor(uuid: string, label = '', flagTypeId = '') {
    super(uuid, ElementType.FLAG);
    this._label = label;
    this._flagTypeId = flagTypeId;
  }

  /** Empty when no context was found at placement; the UI shows a generic name. */
  public get label(): string {
    return this._label;
  }

  public setLabel(label: string): void {
    this._label = label;
    this.writeFields({ label });
  }

  /**
   * May name a deleted type, or be empty on flags placed before types existed; resolve it with
   * `DrawableCanvas.resolveFlagType`.
   */
  public get flagTypeId(): string {
    return this._flagTypeId;
  }

  public setFlagTypeId(flagTypeId: string): void {
    this._flagTypeId = flagTypeId;
    this.writeFields({ flagTypeId });
  }

  public override get makesSpace(): boolean {
    return false;
  }

  public override get resizeHandles(): ResizeHandles {
    return ResizeHandles.None;
  }

  public override configureCanvas(context: CanvasElementContext): void {
    if (context.getZoom) {
      this.getZoom = context.getZoom;
    }
    if (context.getFlagColor) {
      this.getFlagColor = context.getFlagColor;
    }
  }

  public override initialFields(): Record<string, unknown> {
    return { label: this._label, flagTypeId: this._flagTypeId };
  }

  public override bindRecord(record: ElementRecord): void {
    super.bindRecord(record);
    this.bindFields(record, {
      label: (v) => {
        this._label = typeof v === 'string' ? v : '';
      },
      flagTypeId: (v) => {
        this._flagTypeId = typeof v === 'string' ? v : '';
      },
    });
  }

  public override get localBoundingBox(): DOMRect {
    const s = 1 / this.getZoom();
    return new DOMRect(
      FLAG_BOX.x * s,
      FLAG_BOX.y * s,
      FLAG_BOX.width * s,
      FLAG_BOX.height * s,
    );
  }

  // Markers are UI, not content: kept out of thumbnails (PDF export already skips non-overlays).
  public override drawThumbnail(): void {}

  protected override isOverLocal(
    x: number,
    y: number,
    radius: number,
  ): boolean {
    const box = this.localBoundingBox;
    return CollisionHelper.inBox(
      { x, y },
      new DOMRect(
        box.x - radius,
        box.y - radius,
        box.width + radius * 2,
        box.height + radius * 2,
      ),
    );
  }

  protected override updateBoundingBox(): void {}

  protected override draw2D(ctx: CanvasRenderingContext2D): void {
    const s = 1 / this.getZoom();
    const color = this.getFlagColor(this._flagTypeId) ?? DEFAULT_FLAG_COLOR;
    ctx.scale(s, s);
    ctx.scale(FLAG_ICON_SCALE, FLAG_ICON_SCALE);
    ctx.translate(-4, -22);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.fill(FLAG_ICON_PATH);
    ctx.stroke(FLAG_ICON_PATH);
  }
}
