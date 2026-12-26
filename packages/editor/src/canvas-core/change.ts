type Id = string;
type Point = [number, number];

/** What `Canvas.takeChange` reports. Absent fields did not change. */
export interface CanvasChange {
  /** Every layer, bottom to top. */
  layers?: { id: Id; visible: boolean; locked: boolean }[];
  /** Per layer, the one range of its bottom-to-top element order that differs. */
  orders?: { layer: Id; at: number; remove: number; insert: Id[] }[];
  /** Added strokes and those whose look changed. Read the shape with `Canvas.strokeOutline`. */
  strokes?: CanvasStroke[];
  /** Added blocks and changed ones, whole. */
  blocks?: CanvasBlock[];
  removed?: Id[];
  /** Moves whenever the text of any page may have changed. */
  blocksRevision?: number;
  /** Every custom palette entry: index and 0xRRGGBBAA. */
  colors?: [index: number, rgba: number][];
}

export interface CanvasStroke {
  id: Id;
  /** Left, top, right, bottom; relative to the anchor point for ink on a page. */
  bounds: [number, number, number, number];
  /** The page or PDF the ink is attached to. */
  frame?: Id;
}

export interface CanvasBlock {
  id: Id;
  /** x, y, width, height in world units, before the transform. */
  rect: [number, number, number, number];
  translation: Point;
  scale: Point;
  radians: number;
  anchor: { frame: Id; makesSpace: boolean } | null;
  body: CanvasBlockBody;
}

export interface CanvasMarks {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  underline: boolean;
  code: boolean;
  /** Not bold inside a bold text box. */
  unbold: boolean;
  unitalic: boolean;
  extra: {
    link: string | null;
    title: string | null;
    /** A palette index. */
    color: number | null;
    /** Points on a page, pixels in a text box. */
    size: number | null;
    family: string | null;
  } | null;
}

export type CanvasBlockBody =
  | {
      kind: 'page';
      name: string;
      preset: 'letter' | 'a4' | null;
      pageHeight: number;
      margin: number;
      layout: 'vertical' | 'continuous';
      pageNumbers: boolean;
      lineSpacing: 'compact' | 'normal' | 'relaxed' | 'double';
    }
  | {
      kind: 'image';
      blob: string;
      sourceSize: Point;
      crop: [number, number, number, number];
      sourceUrl: string | null;
    }
  | { kind: 'flag'; typeId: string; label: string }
  | {
      kind: 'text';
      text: string;
      runs: [text: string, marks: CanvasMarks][] | null;
      size: number;
      color: number;
      family: string | null;
      bold: boolean;
      italic: boolean;
    }
  | { kind: 'latex'; source: string; color: number }
  | {
      kind: 'pdf';
      blob: string;
      fileName: string | null;
      horizontal: boolean;
      /** `sourceIndex` is null for an inserted blank page. */
      pages: { id: Id; sourceIndex: number | null; size: Point }[] | null;
    }
  | {
      kind: 'shape';
      shape: 'line' | 'rect' | 'ellipse' | 'triangle' | 'quad';
      /** Corners in the unit square of the block's rect; empty for rectangles and ellipses. */
      points: Point[];
      color: number;
      size: number;
      dashed: boolean;
      filled: boolean;
    }
  | {
      kind: 'audio';
      /** Null while the recording is still on another device. */
      blob: string | null;
      source: {
        codec: string;
        mimeType: string;
        fileName: string;
        duration: number;
      } | null;
      transcript: { start: number; end: number; text: string }[];
    }
  | {
      kind: 'codeOutput';
      live: { frame: Id; node: Id } | null;
      saved: string | null;
      pinned: boolean;
      manualSize: boolean;
    }
  | {
      kind: 'widget';
      html: string;
      state: string | null;
      manualSize: boolean;
    };
