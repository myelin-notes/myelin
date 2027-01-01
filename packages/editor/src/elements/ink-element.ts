import type { InkRecord } from '../canvas-core/document';
import type { LiveStroke } from '../canvas-core/generated/canvas_wasm.js';
import { resolveInkColor } from '../canvas-theme';
import type { ElementRecord } from '../element-record';
import { parseCssColor } from '../pdf-export/color';
import type { PdfHarvestContext } from '../pdf-export/harvest';
import { AnchorableElement } from './anchorable-element';
import { ElementType } from './element-type';

/** Finer than stored ink's, which would show as wobble at the moving tip. */
const LIVE_TOLERANCE = 0.02;

export interface InkOutline {
  /** x and y alternating. */
  points: Float32Array;
  /** The index of each polygon's first point. Polygons are filled together, nonzero. */
  starts: Uint32Array;
}

const NOTHING: InkOutline = {
  points: new Float32Array(),
  starts: new Uint32Array(),
};

export class InkElement extends AnchorableElement {
  private ink: InkRecord | null = null;
  private path: Path2D | null = null;
  private box = new DOMRect();
  private liveOutline: InkOutline = NOTHING;

  public constructor(
    uuid: string,
    /** For ink still being drawn: how it looks until it is stored. */
    private readonly live: { stroke: LiveStroke; color: string } | null = null,
  ) {
    super(uuid, ElementType.STROKE);
  }

  /** Being drawn, so its shape changes with every sample. */
  public get isLive(): boolean {
    return this.live !== null;
  }

  public override get rotatable(): boolean {
    return true;
  }

  /** `size` is the width at scale 1. */
  public get strokeStyle(): { color: string; size: number } {
    return {
      color: this.live?.color ?? (this.ink?.get('color') as string),
      size: (this.ink?.get('size') as number | undefined) ?? 0,
    };
  }

  public setStrokeStyle(updates: { color?: string; size?: number }): void {
    this.writeFields(updates);
    this.onTransformChanged?.();
  }

  /** The centreline in local coordinates: x, y, radius, and 0 where a run starts. */
  public samples(): Float32Array {
    return this.ink?.samples() ?? new Float32Array();
  }

  public override initialFields(): Record<string, unknown> {
    return {};
  }

  public override bindRecord(record: ElementRecord): void {
    this.ink = record as InkRecord;
    super.bindRecord(record);
    this.reshape();
  }

  public override syncFromRecord(keys: Iterable<string>): void {
    const changed = [...keys];
    super.syncFromRecord(changed);
    if (changed.includes('outline')) {
      this.reshape();
    }
    this.onTransformChanged?.();
  }

  private reshape(): void {
    this.path = null;
    this.updateBoundingBox();
  }

  /** Shows the samples `live` has got since the last call. */
  public refreshLive(): void {
    if (!this.live) {
      return;
    }
    const outline = this.live.stroke.outline(LIVE_TOLERANCE);
    this.liveOutline = {
      points: outline.takePoints(),
      starts: outline.takeStarts(),
    };
    outline.free();
    this.reshape();
    this.onRedrawNeeded?.();
  }

  private get outline(): InkOutline {
    return this.live ? this.liveOutline : (this.ink?.outline ?? NOTHING);
  }

  /** Replaced whenever the shape changes, so its identity shows a cached paint is stale. */
  public get paintPath(): Path2D {
    this.path ??= pathOf(this.outline);
    return this.path;
  }

  public get localBoundingBox(): DOMRect {
    return this.box;
  }

  protected updateBoundingBox(): void {
    if (this.ink) {
      const [left, top, right, bottom] = this.ink.bounds;
      this.box = new DOMRect(left, top, right - left, bottom - top);
      return;
    }
    const { points } = this.liveOutline;
    if (points.length === 0) {
      return;
    }
    let [left, top, right, bottom] = [
      points[0],
      points[1],
      points[0],
      points[1],
    ];
    for (let i = 2; i < points.length; i += 2) {
      left = Math.min(left, points[i]);
      right = Math.max(right, points[i]);
      top = Math.min(top, points[i + 1]);
      bottom = Math.max(bottom, points[i + 1]);
    }
    this.box = new DOMRect(left, top, right - left, bottom - top);
  }

  protected draw2D(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = resolveInkColor(this.strokeStyle.color);
    // One fill per stroke on purpose. Merging same-colored strokes into one Path2D took a dense note
    // from 47 to 16 fps in WKWebView.
    ctx.fill(this.paintPath);
  }

  public override drawToPdf(ctx: PdfHarvestContext): void {
    const { rgb, opacity } = parseCssColor(this.strokeStyle.color);
    const { points, starts } = this.outline;
    const pts: number[] = [];
    for (let i = 0; i < points.length; i += 2) {
      const world = this.localToWorld(points[i], points[i + 1]);
      const at = ctx.worldToPagePt(world.x, world.y);
      pts.push(at.x, at.y);
    }
    if (pts.length > 0) {
      ctx.push({
        t: 'path',
        pts,
        starts: [...starts],
        closed: true,
        fill: rgb,
        opacity,
      });
    }
  }

  protected isOverLocal(x: number, y: number, radius: number): boolean {
    const box = this.box;
    return (
      x >= box.left - radius &&
      x <= box.right + radius &&
      y >= box.top - radius &&
      y <= box.bottom + radius &&
      outlineHit(this.outline, x, y, radius)
    );
  }
}

function pathOf({ points, starts }: InkOutline): Path2D {
  const path = new Path2D();
  for (let i = 0; i < starts.length; i++) {
    const end = (starts[i + 1] ?? points.length / 2) * 2;
    let at = starts[i] * 2;
    path.moveTo(points[at], points[at + 1]);
    for (at += 2; at < end; at += 2) {
      path.lineTo(points[at], points[at + 1]);
    }
    path.closePath();
  }
  return path;
}

/** Whether the circle touches the filled outline. */
export function outlineHit(
  { points, starts }: InkOutline,
  x: number,
  y: number,
  radius: number,
): boolean {
  const reach = radius * radius;
  let winding = 0;
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i] * 2;
    const end = (starts[i + 1] ?? points.length / 2) * 2;
    let ax = points[end - 2] - x;
    let ay = points[end - 1] - y;
    for (let at = start; at < end; at += 2) {
      const bx = points[at] - x;
      const by = points[at + 1] - y;
      const [dx, dy] = [bx - ax, by - ay];
      const length = dx * dx + dy * dy;
      const t =
        length > 0
          ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length))
          : 0;
      if ((ax + t * dx) ** 2 + (ay + t * dy) ** 2 <= reach) {
        return true;
      }
      if (ay <= 0 !== by <= 0) {
        const side = ax * by - bx * ay;
        winding += ay <= 0 ? Number(side > 0) : -Number(side < 0);
      }
      [ax, ay] = [bx, by];
    }
  }
  return winding !== 0;
}
