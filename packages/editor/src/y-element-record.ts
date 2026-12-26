import type * as Y from 'yjs';
import type { ElementRecord } from './element-record';
import { LOCAL_ORIGIN, type SyncOrigin } from './ydoc-manager';

export class YElementRecord implements ElementRecord {
  public constructor(public readonly yMap: Y.Map<unknown>) {}

  public get(key: string): unknown {
    return this.yMap.get(key);
  }

  public has(key: string): boolean {
    return this.yMap.has(key);
  }

  public get deleted(): boolean {
    return this.yMap._item?.deleted ?? false;
  }

  public write(
    fields: Record<string, unknown>,
    origin: SyncOrigin = LOCAL_ORIGIN,
  ): void {
    this.yMap.doc!.transact(() => {
      for (const [key, value] of Object.entries(fields)) {
        this.yMap.set(key, value);
      }
    }, origin);
  }
}

export function yMapOf(record: ElementRecord | null): Y.Map<unknown> | null {
  return record instanceof YElementRecord ? record.yMap : null;
}
