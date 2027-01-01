import {
  Crop as CropIcon,
  ExternalLink as ExternalLinkIcon,
} from 'lucide-react';
import type { DrawableCanvas, Vector2 } from '../drawable-canvas';
import type { ElementRecord } from '../element-record';
import { rotateVector } from '../geometry';
import type { Messages } from '../i18n/messages';
import type { PdfHarvestContext } from '../pdf-export/harvest';
import { getPlatform } from '../platform';
import { AnchorableElement } from './anchorable-element';
import type { CanvasElementContext } from './canvas-element-context';
import type { ResizeHandle, SelectionToolbarItem } from './drawable-element';
import { ElementType } from './element-type';

const MIN_CROP_NATURAL = 1;
const CROP_DIM_ALPHA = 0.4;

interface CropResizeBaseline {
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
}

interface CropEntrySnapshot {
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  offsetX: number;
  offsetY: number;
}

export class ImageElement extends AnchorableElement {
  private box: DOMRect = new DOMRect(0, 0, 0, 0);
  private _bitmap: ImageBitmap | null = null;
  // So a render that starts before the bitmap lands can await it instead of drawing nothing.
  // Settles (never rejects) once the decode finishes or fails.
  private _bitmapDecode: Promise<void> | null = null;
  private _disposed: boolean = false;
  private _naturalWidth: number = 0;
  private _naturalHeight: number = 0;
  private _cropX: number = 0;
  private _cropY: number = 0;
  private _cropW: number = 0;
  private _cropH: number = 0;
  private _cropMode: boolean = false;
  private _cropKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  private _cropResizeBaseline: CropResizeBaseline | null = null;
  private _cropEntrySnapshot: CropEntrySnapshot | null = null;
  private endStep: () => void = () => {};
  private _editingCropCanvas: DrawableCanvas | null = null;
  private _sourceUrl: string | null = null;

  public constructor(uuid: string) {
    super(uuid, ElementType.IMAGE);
  }

  public override initialFields(): Record<string, unknown> {
    return {
      naturalWidth: this._naturalWidth,
      naturalHeight: this._naturalHeight,
      cropX: this._cropX,
      cropY: this._cropY,
      cropW: this._cropW,
      cropH: this._cropH,
    };
  }

  public override bindRecord(record: ElementRecord): void {
    super.bindRecord(record);
    this.bindFields(record, {
      naturalWidth: (v) => {
        this._naturalWidth = v as number;
      },
      naturalHeight: (v) => {
        this._naturalHeight = v as number;
      },
      cropX: (v) => {
        this._cropX = v as number;
        this.updateBox();
      },
      cropY: (v) => {
        this._cropY = v as number;
        this.updateBox();
      },
      cropW: (v) => {
        this._cropW = v as number;
        this.updateBox();
      },
      cropH: (v) => {
        this._cropH = v as number;
        this.updateBox();
      },
      // Synced docs are untrusted, and this URL goes to openExternal.
      sourceUrl: (v) => {
        this._sourceUrl =
          typeof v === 'string' && /^https?:\/\//i.test(v) ? v : null;
      },
      imageData: (v) => {
        const blob = new Blob([(v as Uint8Array).slice()]);
        this._bitmapDecode = createImageBitmap(blob).then(
          (bmp) => {
            if (this.adoptBitmap(bmp)) {
              this.onRedrawNeeded?.();
            }
          },
          () => {
            // A corrupt blob leaves _bitmap null; draw passes already no-op.
          },
        );
      },
    });
    this.updateBox();
  }

  public get naturalWidth(): number {
    return this._naturalWidth;
  }
  public get naturalHeight(): number {
    return this._naturalHeight;
  }
  public get cropMode(): boolean {
    return this._cropMode;
  }

  public override get editable(): boolean {
    return this._bitmap !== null && this._naturalWidth !== 0;
  }

  public override get rotatable(): boolean {
    return !this._cropMode;
  }

  // Bitmaps are closed rather than left to GC, which is late to reclaim their decoded pixels.
  // Returns false if this element was disposed while the bitmap decoded.
  private adoptBitmap(bitmap: ImageBitmap): boolean {
    if (this._disposed) {
      bitmap.close();
      return false;
    }
    this._bitmap?.close();
    this._bitmap = bitmap;
    return true;
  }

  public override disposeCanvas(): void {
    this._disposed = true;
    // Crop mode entered from the toolbar has no edit session to exit it, and its document listener
    // would keep this element alive.
    this.exitCropMode();
    this._bitmap?.close();
    this._bitmap = null;
    super.disposeCanvas();
  }

  public async setImageData(data: ArrayBuffer, sourceUrl?: string) {
    const blob = new Blob([data]);
    const bitmap = await createImageBitmap(blob);
    if (!this.adoptBitmap(bitmap)) {
      return;
    }
    this._naturalWidth = bitmap.width;
    this._naturalHeight = bitmap.height;
    this._cropX = 0;
    this._cropY = 0;
    this._cropW = this._naturalWidth;
    this._cropH = this._naturalHeight;
    this._sourceUrl = sourceUrl ?? null;
    this.updateBox();
    this.writeFields({
      imageData: new Uint8Array(data),
      ...(sourceUrl ? { sourceUrl } : {}),
      naturalWidth: this._naturalWidth,
      naturalHeight: this._naturalHeight,
      cropX: 0,
      cropY: 0,
      cropW: this._naturalWidth,
      cropH: this._naturalHeight,
    });
  }

  // Hydration decodes `imageData` asynchronously, so a thumbnail taken right after a document loads
  // would otherwise draw an empty box.
  public override async prepareThumbnail(): Promise<void> {
    await this._bitmapDecode;
  }

  private updateBox() {
    this.box = new DOMRect(0, 0, this._cropW, this._cropH);
  }

  protected draw2D(ctx: CanvasRenderingContext2D, _deltaTime: number): void {
    if (!this._bitmap) {
      return;
    }
    if (this._cropMode) {
      ctx.save();
      ctx.globalAlpha = CROP_DIM_ALPHA;
      ctx.drawImage(this._bitmap, -this._cropX, -this._cropY);
      ctx.restore();
    }
    ctx.drawImage(
      this._bitmap,
      this._cropX,
      this._cropY,
      this._cropW,
      this._cropH,
      0,
      0,
      this._cropW,
      this._cropH,
    );
  }

  public override drawToPdf(ctx: PdfHarvestContext): void {
    if (!this._bitmap || this._cropW <= 0 || this._cropH <= 0) {
      return;
    }
    const b64 = this.cropToPngBase64();
    if (!b64) {
      return;
    }
    // The unrotated box about the element's world center; Rust turns it back about that center.
    const box = this.orientedBox;
    const center = rotateVector(
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      this.rotation,
    );
    const p0 = ctx.worldToPagePt(
      center.x - box.width / 2,
      center.y - box.height / 2,
    );
    const p1 = ctx.worldToPagePt(
      center.x + box.width / 2,
      center.y + box.height / 2,
    );
    const imageRef = ctx.addImageBase64(b64);
    ctx.push({
      t: 'image',
      x: Math.min(p0.x, p1.x),
      y: Math.min(p0.y, p1.y),
      w: Math.abs(p1.x - p0.x),
      h: Math.abs(p1.y - p0.y),
      imageRef,
      ...(this.rotation === 0
        ? {}
        : { rotation: (this.rotation * 180) / Math.PI }),
    });
  }

  /** Rasterize the cropped region to a base64 PNG (sync via toDataURL). */
  private cropToPngBase64(): string | null {
    if (!this._bitmap) {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(this._cropW));
    canvas.height = Math.max(1, Math.round(this._cropH));
    const c = canvas.getContext('2d');
    if (!c) {
      return null;
    }
    c.drawImage(
      this._bitmap,
      this._cropX,
      this._cropY,
      this._cropW,
      this._cropH,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const url = canvas.toDataURL('image/png');
    const comma = url.indexOf(',');
    return comma >= 0 ? url.slice(comma + 1) : null;
  }

  protected isOverLocal(
    x: number,
    y: number,
    _radius: number,
    _ctx: CanvasRenderingContext2D,
  ): boolean {
    const b = this.box;
    return x >= b.x && x <= b.right && y >= b.y && y <= b.bottom;
  }

  public get localBoundingBox(): DOMRect {
    return this.box;
  }

  protected updateBoundingBox(): void {
    this.updateBox();
  }

  public override configureCanvas(context: CanvasElementContext): void {
    this.endStep = context.endStep ?? this.endStep;
  }

  public enterCropMode(): void {
    if (this._cropMode || !this._bitmap || this._naturalWidth === 0) {
      return;
    }
    this.endStep();
    this._cropMode = true;
    this._cropEntrySnapshot = {
      cropX: this._cropX,
      cropY: this._cropY,
      cropW: this._cropW,
      cropH: this._cropH,
      offsetX: this.offset.x,
      offsetY: this.offset.y,
    };
    this._cropKeyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.cancelCropMode();
      }
    };
    document.addEventListener('keydown', this._cropKeyHandler);
    this.onTransformChanged?.();
  }

  public exitCropMode(): void {
    if (!this._cropMode) {
      return;
    }
    this._cropMode = false;
    if (this._cropKeyHandler) {
      document.removeEventListener('keydown', this._cropKeyHandler);
      this._cropKeyHandler = null;
    }
    this._cropResizeBaseline = null;
    this._cropEntrySnapshot = null;
    this.endStep();
    this.onTransformChanged?.();
  }

  public cancelCropMode(): void {
    if (!this._cropMode) {
      return;
    }
    const snap = this._cropEntrySnapshot;
    if (snap) {
      this._cropX = snap.cropX;
      this._cropY = snap.cropY;
      this._cropW = snap.cropW;
      this._cropH = snap.cropH;
      this.updateBox();
      this.writeFields({
        cropX: snap.cropX,
        cropY: snap.cropY,
        cropW: snap.cropW,
        cropH: snap.cropH,
      });
      this.setOffset(snap.offsetX, snap.offsetY);
    }
    this.exitCropMode();
  }

  public toggleCropMode(): void {
    if (this._cropMode) {
      // Toolbar "Apply Crop" is the only commit path. Commit first, then tear down edit mode — the
      // subsequent exitEditMode sees _cropMode === false and its cancel is a no-op.
      this.exitCropMode();
      this._editingCropCanvas?.exitElementEdit();
    } else {
      this.enterCropMode();
    }
  }

  public override enterEditMode(canvas: DrawableCanvas): HTMLElement | null {
    this._editingCropCanvas = canvas;
    this.enterCropMode();
    return null;
  }

  public override exitEditMode(): void {
    // Escape cancels via the element's own keydown handler from enterCropMode, which clears _cropMode
    // before this runs, so the exitCropMode below is a no-op on Escape.
    this.exitCropMode();
    this._editingCropCanvas = null;
  }

  public override getSelectionToolbarItems(
    strings: Messages,
  ): SelectionToolbarItem[] {
    if (!this._bitmap || this._naturalWidth === 0) {
      return [];
    }
    const items: SelectionToolbarItem[] = [
      {
        id: 'crop',
        label: this._cropMode
          ? strings.canvas.selectionToolbar.applyCrop
          : strings.canvas.selectionToolbar.crop,
        icon: CropIcon,
        active: this._cropMode,
        onClick: () => this.toggleCropMode(),
      },
    ];
    const sourceUrl = this._sourceUrl;
    if (sourceUrl) {
      items.push({
        id: 'source',
        label: strings.canvas.selectionToolbar.openSource,
        icon: ExternalLinkIcon,
        onClick: () => void getPlatform().openExternal(sourceUrl),
      });
    }
    return items;
  }

  public override unselect(): void {
    this.cancelCropMode();
    super.unselect();
  }

  public override beginResize(): void {
    if (this._cropMode) {
      this._cropResizeBaseline = {
        cropX: this._cropX,
        cropY: this._cropY,
        cropW: this._cropW,
        cropH: this._cropH,
      };
    }
  }

  public override endResize(): void {
    this._cropResizeBaseline = null;
  }

  public override applyResize(opts: {
    handle: ResizeHandle;
    originalScale: Vector2;
    originalOffset: Vector2;
    ratioX: number;
    ratioY: number;
    anchorWorld: Vector2;
  }): void {
    if (!this._cropMode) {
      super.applyResize(opts);
      return;
    }
    const baseline = this._cropResizeBaseline;
    if (!baseline) {
      return;
    }
    const { handle: h, originalScale, originalOffset, anchorWorld } = opts;
    const sx = originalScale.x;
    const sy = originalScale.y;
    const { cropX: bcx, cropY: bcy, cropW: bcw, cropH: bch } = baseline;

    // Anchor in natural-image coordinates stays fixed across the drag.
    const anchorNaturalX = bcx + bcw * h.anchorFx;
    const anchorNaturalY = bcy + bch * h.anchorFy;

    let newCw = bcw;
    let newCh = bch;
    if (h.scaleX) {
      const newWorldW = Math.abs(opts.ratioX) * Math.abs(bcw * sx);
      const maxCw =
        h.anchorFx === 1 ? anchorNaturalX : this._naturalWidth - anchorNaturalX;
      if (maxCw >= MIN_CROP_NATURAL) {
        newCw = Math.min(
          maxCw,
          Math.max(MIN_CROP_NATURAL, newWorldW / Math.abs(sx)),
        );
      }
    }
    if (h.scaleY) {
      const newWorldH = Math.abs(opts.ratioY) * Math.abs(bch * sy);
      const maxCh =
        h.anchorFy === 1
          ? anchorNaturalY
          : this._naturalHeight - anchorNaturalY;
      if (maxCh >= MIN_CROP_NATURAL) {
        newCh = Math.min(
          maxCh,
          Math.max(MIN_CROP_NATURAL, newWorldH / Math.abs(sy)),
        );
      }
    }

    const newCx =
      h.anchorFx === 1
        ? anchorNaturalX - newCw
        : h.anchorFx === 0
          ? anchorNaturalX
          : bcx;
    const newCy =
      h.anchorFy === 1
        ? anchorNaturalY - newCh
        : h.anchorFy === 0
          ? anchorNaturalY
          : bcy;

    const anchor = rotateVector(anchorWorld, -this.rotation);
    const original = rotateVector(originalOffset, -this.rotation);
    const newOffsetX = h.scaleX
      ? anchor.x - (anchorNaturalX - newCx) * sx
      : original.x;
    const newOffsetY = h.scaleY
      ? anchor.y - (anchorNaturalY - newCy) * sy
      : original.y;

    this._cropX = newCx;
    this._cropY = newCy;
    this._cropW = newCw;
    this._cropH = newCh;
    this.updateBox();
    this.writeFields({
      cropX: newCx,
      cropY: newCy,
      cropW: newCw,
      cropH: newCh,
    });
    this.setOffsetAlongAxes(newOffsetX, newOffsetY);
  }
}
