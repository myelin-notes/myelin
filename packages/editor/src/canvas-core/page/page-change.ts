/** What `Canvas.takePageChange` reports. */
export interface PageChange {
  /** Every node in order, when that changed. */
  order?: string[];
  /** Added and changed nodes, whole. */
  nodes: PageNode[];
}

export interface TextBlock {
  kind: NodeKind;
  runs?: Run[];
}

export interface PageNode extends TextBlock {
  /** Absent on a node that is still to be inserted. */
  id?: string;
  spacing?: string | null;
}

export type NodeKind =
  | { type: 'paragraph' }
  | { type: 'heading'; level: number }
  | { type: 'quote'; callout: string | null }
  | { type: 'bullet'; level: number }
  /** `start` only counts on the first item of a run. */
  | { type: 'ordered'; level: number; start: number }
  | { type: 'task'; level: number; checked: boolean }
  /** Only code in a table cell has an id of its own; elsewhere the node's id names it. */
  | { type: 'code'; lang: string; id: string | null }
  | { type: 'math' }
  | { type: 'mermaid' }
  | FigureKind
  | { type: 'rule' }
  | { type: 'break' }
  | TableKind;

export interface FigureKind {
  type: 'figure';
  /** An address, or `blob:` and the digest of a stored file. */
  src: string;
  alt: string;
  /** The share of the column it takes; null is all of it. */
  width: number | null;
  aspect: number | null;
  caption: Run[];
}

export interface TableKind {
  type: 'table';
  ratios: number[] | null;
  /** Null where a merged cell covers the grid. */
  rows: (TableCell | null)[][];
}

export interface TableCell {
  header: boolean;
  /** Columns and rows covered. */
  span: [number, number];
  /** In px, one per covered column. */
  widths: number[] | null;
  spacing: string | null;
  blocks: TextBlock[];
}

export type RunContent =
  | { text: string }
  | { formula: string }
  | { break: true }
  | { mention: { id: string; label: string } }
  | {
      noteLink: {
        title: string;
        noteId: string | null;
        pageFrameId: string | null;
      };
    }
  /** Something a newer version put there. */
  | { unknown: number[] };

export type Run = RunContent & { marks?: RunMarks };

export interface RunMarks {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: string;
  title?: string;
  size?: number;
  family?: string;
  /** A palette index, only when reported. */
  color?: number;
  /** 0xRRGGBBAA or 0 for the theme's ink, only when written. */
  rgba?: number;
}

export type MarkChange =
  | { bold: boolean }
  | { italic: boolean }
  | { underline: boolean }
  | { strike: boolean }
  | { code: boolean }
  | { link: string | null }
  | { size: number | null }
  | { family: string | null }
  | { rgba: number | null };

/** A node, or a block of one of a table's cells given as row and column. */
export interface Place {
  node: number;
  cell?: [number, number];
  block?: number;
}

/**
 * One change for `Canvas.editPage`. `node` counts nodes at the time the change is made. Offsets are in
 * UTF-16 code units, an inline object being one.
 */
export type PageEdit =
  | { op: 'insert'; node: number; data: PageNode }
  | { op: 'remove'; node: number }
  | { op: 'move'; node: number; to: number }
  | { op: 'spacing'; node: number; value: string | null }
  | { op: 'aspect'; node: number; value: number }
  | ({ op: 'kind'; kind: NodeKind } & Place)
  | ({ op: 'replace'; from: number; to: number; runs: Run[] } & Place)
  | ({ op: 'format'; from: number; to: number; marks: MarkChange[] } & Place)
  | ({ op: 'formula'; from: number; latex: string } & Place)
  | { op: 'insertRow' | 'removeRow'; node: number; row: number }
  | { op: 'insertColumn' | 'removeColumn'; node: number; column: number }
  | { op: 'ratios'; node: number; ratios: number[] }
  | {
      op: 'cellSpacing';
      node: number;
      cell: [number, number];
      value: string | null;
    }
  | { op: 'pasteCells'; node: number; table: TableKind }
  | ({ op: 'insertBlock'; data: TextBlock } & Place)
  | ({ op: 'removeBlock' } & Place);
