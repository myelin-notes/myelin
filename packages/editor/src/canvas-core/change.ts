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
  /** Every element with a lock of its own. Those in a locked layer or on a locked page are not listed. */
  locked?: Id[];
  /** The canvas's own look; null fields follow this device's settings. */
  style?: CanvasLook;
}

export interface CanvasLook {
  pattern: 'grid' | 'dots' | 'lines' | 'blank' | 'image' | null;
  backgroundMode: 'theme' | 'custom' | null;
  background: string | null;
  patternMode: 'theme' | 'custom' | null;
  patternColor: string | null;
  /** 'none' hides the tile this device's settings would show. `size` is in world units. */
  tile: { blob: string; size: Point } | 'none' | null;
}

export interface CanvasStroke {
  id: Id;
  /** Left, top, right, bottom; relative to the anchor point for ink on a page. */
  bounds: [number, number, number, number];
  /** The page or PDF the ink is attached to. */
  frame?: Id;
  /** Attached ink only: from its coordinates to where it shows, as `DOMMatrix` takes it. */
  matrix?: [number, number, number, number, number, number];
  /** Whether it keeps space free in the page's text. */
  makesSpace?: boolean;
  /** The page of the PDF it is on. */
  pdfPage?: Id | null;
  /** Only the matrix changed, or whether it makes space. */
  moved?: boolean;
}

export interface CanvasBlock {
  id: Id;
  /** x, y, width, height in world units, before the transform. */
  rect: [number, number, number, number];
  translation: Point;
  scale: Point;
  radians: number;
  anchor: { frame: Id; makesSpace: boolean; pdfPage: Id | null } | null;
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
      /** Every page of the file, shown or not. The widest one spans the rect at scale 1. */
      sourceSizes: Point[];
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
      /** The device that made the block, the only one that may record into it. */
      creator: string | null;
      /** The device now transcribing it. */
      transcriber: string | null;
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

/** 0xRRGGBBAA, or null for the theme's ink. */
type Rgba = number | null;

export interface CanvasRunLook {
  /** Absent follows the box. */
  bold?: boolean;
  italic?: boolean;
  rgba?: Rgba;
  size?: number;
  family?: string;
}

/** What `Canvas.addBlock` and `Canvas.editBlock` take. An edit leaves absent fields as they are. */
export interface CanvasBlockPatch {
  rect?: CanvasBlock['rect'];
  translation?: Point;
  scale?: Point;
  radians?: number;
  /** `addBlock` needs `kind`, and `blob` for an image or PDF; `editBlock` ignores `kind`. */
  body?: {
    kind?: CanvasBlockBody['kind'];
    rgba?: Rgba;
    highlight?: boolean;
    blob?: string;
    /** Page: */
    name?: string;
    preset?: 'letter' | 'a4' | null;
    pageHeight?: number;
    margin?: number;
    layout?: 'vertical' | 'continuous';
    pageNumbers?: boolean;
    lineSpacing?: 'compact' | 'normal' | 'relaxed' | 'double';
    /** Image: */
    sourceSize?: Point;
    crop?: [number, number, number, number];
    sourceUrl?: string | null;
    /** Flag: */
    typeId?: string;
    label?: string;
    /** Text; `runs` wins over `text`: */
    text?: string;
    runs?: [text: string, look: CanvasRunLook][];
    family?: string | null;
    bold?: boolean;
    italic?: boolean;
    /** Text and shape: */
    size?: number;
    /** Shape: */
    shape?: 'line' | 'rect' | 'ellipse' | 'triangle' | 'quad';
    points?: Point[];
    dashed?: boolean;
    filled?: boolean;
    /** PDF; `pageSizes` only when adding: */
    pageSizes?: Point[];
    fileName?: string;
    horizontal?: boolean;
    /** LaTeX source, or an audio block's recording, which needs `blob`: */
    source?: string | { mimeType: string; fileName: string; duration: number };
    /** Code output: */
    live?: { frame: Id; node: Id };
    saved?: string;
    pinned?: boolean;
    /** Code output and widget: */
    manualSize?: boolean;
    /** Widget: */
    html?: string;
    state?: string | null;
  };
}
