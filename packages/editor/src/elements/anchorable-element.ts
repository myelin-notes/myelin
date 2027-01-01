import type { ElementRecord } from '../element-record';
import { DrawableElement } from './drawable-element';
import { ElementType } from './element-type';

/** Original PDF page index, or a blank page's id. */
export type PdfPageKey = number | string;

/** The document keeps where the element hangs and moves it with its page. */
export interface PageAnchor {
  frameId: string;
  /** Only on a PDF. */
  page?: PdfPageKey;
}

export abstract class AnchorableElement extends DrawableElement {
  private _pageAnchor: PageAnchor | null = null;
  private _makesSpace: boolean | undefined;

  public get pageAnchor(): PageAnchor | null {
    return this._pageAnchor;
  }

  public get makesSpace(): boolean {
    return this._makesSpace ?? this.type !== ElementType.STROKE;
  }

  public override bindRecord(record: ElementRecord): void {
    super.bindRecord(record);
    this.bindFields(record, {
      pageAnchor: (value) => {
        this._pageAnchor = value as PageAnchor | null;
      },
      makesSpace: (value) => {
        this._makesSpace = value as boolean;
      },
    });
  }

  public override syncFromRecord(keys: Iterable<string>): void {
    const changed = [...keys];
    super.syncFromRecord(changed);
    if (changed.includes('pageAnchor') && !this.record?.has('pageAnchor')) {
      this._pageAnchor = null;
    }
    if (changed.includes('makesSpace') && !this.record?.has('makesSpace')) {
      this._makesSpace = undefined;
    }
  }
}
