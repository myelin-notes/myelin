import type { SyncOrigin } from './ydoc-manager';

/** The stored side of one element: its fields as they are in the open document. */
export interface ElementRecord {
  get(key: string): unknown;
  has(key: string): boolean;
  write(fields: Record<string, unknown>, origin?: SyncOrigin): void;
  /** True once the element is gone from the document; writes then do nothing. */
  readonly deleted: boolean;
}

/** Field → setter that updates the element's local copy. */
export type FieldSetters = Record<string, (value: unknown) => void>;

export function applyFields(
  record: ElementRecord,
  setters: FieldSetters,
  keys: Iterable<string> = Object.keys(setters),
): void {
  for (const key of keys) {
    const value = record.get(key);
    if (value !== undefined) {
      setters[key]?.(value);
    }
  }
}
