import type { PdfPageKey } from '../elements/anchorable-element';
import {
  DEFAULT_PAGE_FRAME_DISPLAY_NAME,
  PAGE_GAP,
  PAGE_PADDING,
} from '../elements/page-frame-constants';
import { rotateVector } from '../geometry';
import type { PdfPageOrderEntry, PdfPageSize } from '../pdf-renderer';
import type {
  CanvasBlock,
  CanvasBlockBody,
  CanvasBlockPatch,
  CanvasMarks,
  CanvasRunLook,
} from './change';
import { cssOf, type Palette, rgbaOf } from './color';

/** An element's fields under the names the element classes bind. */
export type Fields = Record<string, unknown>;
export type BlockKind = CanvasBlockBody['kind'];

type Body<K extends BlockKind> = Extract<CanvasBlockBody, { kind: K }>;
export type PdfPage = NonNullable<Body<'pdf'>['pages']>[number];
type PatchBody = NonNullable<CanvasBlockPatch['body']>;
type Pair = [number, number];

/** A formula's ink at scale 1, in Tauri's box: `top` is the space above it. */
export interface FormulaInk {
  width: number;
  height: number;
  top: number;
}

export interface FieldContext {
  palette: Palette;
  measureFormula(source: string): FormulaInk;
  /** Undefined until the bytes have been loaded. */
  media(digest: string): Uint8Array | undefined;
  /** Keeps the bytes for saving and returns their digest. */
  storeMedia(bytes: Uint8Array): string;
}

interface Placed {
  rect: CanvasBlock['rect'];
  scale: Pair;
  body: PatchBody;
}

interface Translation<K extends BlockKind> {
  /** `scale` and any fields of its own; the caller adds offset and rotation. */
  read(block: CanvasBlock, body: Body<K>, cx: FieldContext): Fields;
  /** The rect's origin is relative to the element's, before rotation. */
  write(fields: Fields, was: CanvasBlock | null, cx: FieldContext): Placed;
}

const AUDIO_SIZE: Pair = [280, 64];

const num = (value: unknown, or = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : or;
const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';
const scaleOf = (fields: Fields): Pair => [
  num(fields.scaleX, 1),
  num(fields.scaleY, 1),
];
const scaled = (scale: Pair) => ({ scaleX: scale[0], scaleY: scale[1] });

/**
 * Splits a scale into a size and the block's transform. The transform keeps the magnitude it had,
 * since another app may have stored part of the scale there.
 */
function bake(
  scale: Pair,
  size: Pair,
  was: CanvasBlock | null,
): { size: Pair; scale: Pair } {
  const kept = scale.map((s, i) => {
    const before = Math.abs(was?.scale[i] ?? 1) || 1;
    return s < 0 ? -before : before;
  }) as Pair;
  return {
    size: size.map(
      (v, i) => (v * Math.abs(scale[i])) / Math.abs(kept[i]),
    ) as Pair,
    scale: kept,
  };
}

function shown(block: CanvasBlock, natural: Pair): Pair {
  return [0, 1].map((i) =>
    natural[i] > 0
      ? (block.rect[2 + i] / natural[i]) * block.scale[i]
      : block.scale[i],
  ) as Pair;
}

/** The key the PDF element has for a page: its place in the file, or the id of an inserted one. */
export function pdfPageKey(page: PdfPage): PdfPageKey {
  return page.sourceIndex ?? page.id;
}

function pdfExtent(heights: number[], horizontal: boolean): number {
  if (horizontal) {
    return Math.max(0, ...heights);
  }
  const gaps = PAGE_GAP * Math.max(0, heights.length - 1);
  return heights.reduce((sum, height) => sum + height, gaps);
}

const card = {
  read: (block: CanvasBlock, manualSize: boolean) => ({
    ...scaled(block.scale),
    width: block.rect[2],
    height: block.rect[3],
    autoSize: !manualSize,
  }),
  write: (fields: Fields, defaults: Pair, body: PatchBody): Placed => ({
    rect: [
      0,
      0,
      num(fields.width, defaults[0]),
      num(fields.height, defaults[1]),
    ],
    scale: scaleOf(fields),
    body: { ...body, manualSize: fields.autoSize === false },
  }),
};

const TRANSLATIONS: { [K in BlockKind]: Translation<K> } = {
  page: {
    read: (block, body) => ({
      ...scaled(block.scale),
      displayName: body.name || DEFAULT_PAGE_FRAME_DISPLAY_NAME,
      pageWidth: block.rect[2],
      pageHeight: body.pageHeight,
      pageLayout: body.layout,
      pageMargin: body.margin,
      pagePreset: body.preset,
      showPageNumbers: body.pageNumbers,
      lineSpacing: body.lineSpacing,
    }),
    write: (fields, was) => ({
      // Layout owns the height, see `setLayoutHeight`.
      rect: [
        0,
        0,
        num(fields.pageWidth),
        was?.rect[3] ?? num(fields.pageHeight),
      ],
      scale: scaleOf(fields),
      body: {
        kind: 'page',
        name: str(fields.displayName),
        pageHeight: num(fields.pageHeight),
        layout: fields.pageLayout === 'continuous' ? 'continuous' : 'vertical',
        margin: num(fields.pageMargin, PAGE_PADDING),
        preset: (fields.pagePreset as 'letter' | 'a4' | undefined) ?? null,
        pageNumbers: fields.showPageNumbers === true,
        lineSpacing:
          (fields.lineSpacing as PatchBody['lineSpacing']) ?? 'normal',
      },
    }),
  },
  image: {
    read: (block, body, cx) => ({
      ...scaled(shown(block, [body.crop[2], body.crop[3]])),
      naturalWidth: body.sourceSize[0],
      naturalHeight: body.sourceSize[1],
      cropX: body.crop[0],
      cropY: body.crop[1],
      cropW: body.crop[2],
      cropH: body.crop[3],
      sourceUrl: body.sourceUrl ?? undefined,
      imageData: cx.media(body.blob),
    }),
    write: (fields, was, cx) => {
      const crop = [fields.cropX, fields.cropY, fields.cropW, fields.cropH].map(
        (v) => num(v),
      ) as CanvasBlock['rect'];
      const { size, scale } = bake(scaleOf(fields), [crop[2], crop[3]], was);
      const url = str(fields.sourceUrl);
      return {
        rect: [0, 0, ...size],
        scale,
        body: {
          kind: 'image',
          blob: blobOf(fields.imageData, was, cx),
          sourceSize: [num(fields.naturalWidth), num(fields.naturalHeight)],
          crop,
          sourceUrl: /^https?:\/\//i.test(url) ? url : null,
        },
      };
    },
  },
  flag: {
    read: (_, body) => ({
      ...scaled([1, 1]),
      flagTypeId: body.typeId,
      label: body.label,
    }),
    write: (fields) => ({
      rect: [0, 0, 0, 0],
      scale: [1, 1],
      body: {
        kind: 'flag',
        typeId: str(fields.flagTypeId),
        label: str(fields.label),
      },
    }),
  },
  text: {
    read: (block, body, cx) => ({
      // A box's scale only widens what it wraps at, so the width already has it.
      ...scaled([1, 1]),
      boxWidth: block.rect[2],
      boxHeight: block.rect[3],
      text: body.text,
      richText: richTextOf(body, cx.palette),
      fontSize: body.size,
      color: cssOf(body.color, cx.palette),
      fontFamily: body.family ?? 'sans-serif',
      bold: body.bold,
      italic: body.italic,
    }),
    write: (fields, was) => {
      const [sx, sy] = scaleOf(fields).map((s) => Math.abs(s) || 1);
      const family = str(fields.fontFamily);
      const size = num(fields.fontSize, 24);
      const { rgba } = rgbaOf(str(fields.color) || '#1a1a1a');
      const text = str(fields.text);
      return {
        rect: [0, 0, num(fields.boxWidth) * sx, num(fields.boxHeight) * sy],
        scale: was?.scale ?? [1, 1],
        body: {
          kind: 'text',
          runs: runsOf(fields.richText) ?? (text ? [[text, {}]] : []),
          size,
          rgba,
          family: family && family !== 'sans-serif' ? family : null,
          bold: fields.bold === true,
          italic: fields.italic === true,
        },
      };
    },
  },
  latex: {
    read: (block, body, cx) => {
      const ink = cx.measureFormula(body.source);
      return {
        ...scaled(shown(block, [ink.width, ink.height])),
        latex: body.source,
      };
    },
    write: (fields, was, cx) => {
      const ink = cx.measureFormula(str(fields.latex));
      const full = scaleOf(fields);
      const { size, scale } = bake(full, [ink.width, ink.height], was);
      return {
        rect: [0, ink.top * full[1], ...size],
        scale,
        body: { kind: 'latex', source: str(fields.latex) },
      };
    },
  },
  pdf: {
    read: (block, body, cx) => {
      const width = Math.max(0, ...body.sourceSizes.map((size) => size[0]));
      const scale = width > 0 ? block.rect[2] / width : 1;
      return {
        ...scaled([scale * block.scale[0], scale * block.scale[1]]),
        pdfData: cx.media(body.blob),
        fileName: body.fileName ?? '',
        pageLayout: body.horizontal ? 'horizontal' : 'vertical',
        pageSizes: body.sourceSizes.map(([w, h]) => ({ w, h })),
        pageOrderCustom: true,
        pageOrder: body.pages?.map((page): PdfPageOrderEntry => {
          const [w, h] = page.size;
          return page.sourceIndex === null
            ? { kind: 'blank', id: page.id, size: { w, h } }
            : { kind: 'pdf', originalIndex: page.sourceIndex };
        }),
      };
    },
    write: (fields, was, cx) => {
      const horizontal = fields.pageLayout === 'horizontal';
      const pageSizes = (fields.pageSizes as PdfPageSize[] | undefined) ?? [];
      const order = fields.pageOrder as PdfPageOrderEntry[] | undefined;
      const heights = order
        ? order.map((page) =>
            page.kind === 'blank'
              ? page.size.h
              : (pageSizes[page.originalIndex]?.h ?? 0),
          )
        : pageSizes.map((size) => size.h);
      const [sx, sy] = scaleOf(fields).map((s) => Math.max(Math.abs(s), 0.001));
      const kept = Math.abs(was?.scale[0] ?? 1) || 1;
      const width = Math.max(0, ...pageSizes.map((size) => size.w));
      const uniform = sx / kept;
      return {
        rect: [0, 0, width * uniform, pdfExtent(heights, horizontal) * uniform],
        // Core scales pages evenly from the width, so a stretch is left to the transform.
        scale: [kept, sy / uniform],
        body: {
          kind: 'pdf',
          blob: blobOf(fields.pdfData, was, cx),
          fileName: str(fields.fileName),
          horizontal,
          pageSizes: pageSizes.map(({ w, h }): Pair => [w, h]),
        },
      };
    },
  },
  shape: {
    read: (block, body, cx) => {
      const [, , w, h] = block.rect;
      return {
        ...scaled(block.scale),
        shapeType: body.shape === 'quad' ? 'rect' : body.shape,
        geom:
          body.points.length > 0
            ? body.points.flatMap(([x, y]) => [x * w, y * h])
            : body.shape === 'ellipse'
              ? [0, 0, w, h]
              : [0, 0, w, 0, w, h, 0, h],
        color: cssOf(body.color, cx.palette),
        size: body.size,
        dashed: body.dashed,
        filled: body.filled,
      };
    },
    write: (fields) => {
      const type = str(fields.shapeType) as
        | 'line'
        | 'rect'
        | 'ellipse'
        | 'triangle';
      const scale = scaleOf(fields);
      const { shape, points, box } = fitShape(type, fields.geom as number[]);
      return {
        rect: [box[0] * scale[0], box[1] * scale[1], box[2], box[3]],
        scale,
        body: {
          kind: 'shape',
          shape,
          points,
          ...rgbaOf(str(fields.color)),
          size: num(fields.size, 8),
          dashed: fields.dashed === true,
          filled: type !== 'line' && fields.filled === true,
        },
      };
    },
  },
  audio: {
    read: (block, body, cx) => ({
      ...scaled(shown(block, AUDIO_SIZE)),
      audioData: body.blob ? cx.media(body.blob) : undefined,
      fileName: body.source?.fileName ?? '',
      duration: body.source?.duration ?? 0,
      mimeType: body.source?.mimeType ?? '',
      transcriptSegments: body.transcript.map((s) => ({
        startSeconds: s.start,
        endSeconds: s.end,
        text: s.text,
      })),
      creatorPeerId: body.creator ?? '',
      transcribingPeerId: body.transcriber ?? '',
    }),
    write: (fields, was, cx) => {
      const [sx, sy] = scaleOf(fields).map(Math.abs);
      const { size } = bake([sx, sy], AUDIO_SIZE, was);
      const blob =
        fields.audioData || was ? blobOf(fields.audioData, was, cx) : undefined;
      return {
        rect: [0, 0, ...size],
        // The card ignores mirroring.
        scale: was?.scale ?? [1, 1],
        body: {
          kind: 'audio',
          ...(blob && {
            blob,
            source: {
              mimeType: str(fields.mimeType),
              fileName: str(fields.fileName),
              duration: num(fields.duration),
            },
          }),
        },
      };
    },
  },
  codeOutput: {
    read: (block, body) => ({
      ...card.read(block, body.manualSize),
      frameUuid: body.live?.frame ?? '',
      blockId: body.live?.node ?? '',
      detached: body.pinned,
      savedOutput: body.saved ? JSON.parse(body.saved) : null,
    }),
    write: (fields) => {
      const [frame, node] = [str(fields.frameUuid), str(fields.blockId)];
      return card.write(fields, [360, 220], {
        kind: 'codeOutput',
        ...(fields.savedOutput
          ? { saved: JSON.stringify(fields.savedOutput) }
          : frame && node && { live: { frame, node } }),
        pinned: fields.detached === true,
      });
    },
  },
  widget: {
    read: (block, body) => ({
      ...card.read(block, body.manualSize),
      html: body.html,
      state: body.state,
    }),
    write: (fields) =>
      card.write(fields, [640, 416], {
        kind: 'widget',
        html: str(fields.html),
        state: typeof fields.state === 'string' ? fields.state : null,
      }),
  },
};

export function fieldsOf(block: CanvasBlock, cx: FieldContext): Fields {
  const { read } = TRANSLATIONS[block.body.kind] as Translation<BlockKind>;
  const fields = read(block, block.body, cx);
  const rotation = block.radians;
  let origin = {
    x: block.rect[0] + block.translation[0],
    y: block.rect[1] + block.translation[1],
  };
  if (block.body.kind === 'latex') {
    const { top } = cx.measureFormula(block.body.source);
    const down = rotateVector(
      { x: 0, y: top * num(fields.scaleY, 1) },
      rotation,
    );
    origin = { x: origin.x - down.x, y: origin.y - down.y };
  }
  return { ...fields, offsetX: origin.x, offsetY: origin.y, rotation };
}

/** The whole block these fields describe. `was` is the stored one, null for a new element. */
export function blockOf(
  kind: BlockKind,
  fields: Fields,
  was: CanvasBlock | null,
  cx: FieldContext,
): Required<CanvasBlockPatch> {
  const placed = TRANSLATIONS[kind].write(fields, was, cx);
  const radians = kind === 'pdf' || kind === 'page' ? 0 : num(fields.rotation);
  const [x, y, w, h] = placed.rect;
  const corner = rotateVector({ x, y }, radians);
  const translation: Pair = was?.translation ?? [0, 0];
  return {
    rect: [
      num(fields.offsetX) + corner.x - translation[0],
      num(fields.offsetY) + corner.y - translation[1],
      w,
      h,
    ],
    translation,
    scale: placed.scale,
    radians,
    body: placed.body,
  };
}

/**
 * What to store to get from `before` to `after`, or null. Both come from `blockOf`, so what a
 * stored block says differently from its fields (rounding, another app's formula metrics) is
 * never rewritten by an unrelated edit.
 */
export function patchBetween(
  before: Required<CanvasBlockPatch>,
  after: Required<CanvasBlockPatch>,
  stored: CanvasBlock,
): CanvasBlockPatch | null {
  const patch: CanvasBlockPatch = {};
  if (!same(before.rect, after.rect)) {
    patch.rect = after.rect.map((v, i) =>
      same(v, before.rect[i]) ? stored.rect[i] : v,
    ) as CanvasBlock['rect'];
  }
  if (!same(before.scale, after.scale)) {
    patch.scale = after.scale;
  }
  if (!same(before.radians, after.radians)) {
    patch.radians = after.radians;
  }
  const [old, body] = [before.body as Fields, after.body as Fields];
  const changed: Fields = {};
  for (const key of Object.keys(body)) {
    if (!same(old[key], body[key])) {
      changed[key] = body[key];
    }
  }
  // These are only read together.
  for (const [one, other] of [
    ['points', 'shape'],
    ['blob', 'source'],
  ]) {
    if (one in changed || other in changed) {
      for (const key of [one, other]) {
        if (key in body) {
          changed[key] = body[key];
        }
      }
    }
  }
  if (Object.keys(changed).length > 0) {
    patch.body = changed;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/** Deep equality at the precision core stores, which is `f32`. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.fround(a) === Math.fround(b);
  }
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
    return false;
  }
  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    return false;
  }
  const [left, right] = [a as Fields, b as Fields];
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => key in right && same(left[key], right[key]))
  );
}

/** Falls back to the stored blob while its bytes are still loading. */
function blobOf(
  bytes: unknown,
  was: CanvasBlock | null,
  cx: FieldContext,
): string {
  const stored = was && 'blob' in was.body ? was.body.blob : null;
  if (!(bytes instanceof Uint8Array)) {
    return stored ?? '';
  }
  return stored && cx.media(stored) === bytes ? stored : cx.storeMedia(bytes);
}

function fitShape(
  type: 'line' | 'rect' | 'ellipse' | 'triangle',
  geom: number[],
): {
  shape: PatchBody['shape'];
  points: Pair[];
  box: [number, number, number, number];
} {
  if (type === 'ellipse') {
    const [x, y, w, h] = geom;
    return {
      shape: 'ellipse',
      points: [],
      box: [x + Math.min(w, 0), y + Math.min(h, 0), Math.abs(w), Math.abs(h)],
    };
  }
  const corners: Pair[] = [];
  for (let i = 0; i + 1 < geom.length; i += 2) {
    corners.push([geom[i], geom[i + 1]]);
  }
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const min: Pair = [Math.min(...xs), Math.min(...ys)];
  const max: Pair = [Math.max(...xs), Math.max(...ys)];
  const size: Pair = [max[0] - min[0], max[1] - min[1]];
  const box: [number, number, number, number] = [...min, ...size];
  const upright = [min, [max[0], min[1]], max, [min[0], max[1]]];
  if (type === 'rect' && same(corners, upright)) {
    return { shape: 'rect', points: [], box };
  }
  return {
    shape: type === 'rect' ? 'quad' : type,
    points: corners.map(
      (p) =>
        p.map((v, i) => (size[i] > 0 ? (v - min[i]) / size[i] : 0)) as Pair,
    ),
    box,
  };
}

const RUN_KEYS = ['color', 'fontSize', 'fontFamily', 'bold', 'italic'] as const;
type RunStyle = Partial<Record<(typeof RUN_KEYS)[number], unknown>>;

interface RichTextNode {
  type: string;
  text?: string;
  marks?: { type: string; attrs?: RunStyle }[];
  content?: RichTextNode[];
}

/** The text box's ProseMirror document as JSON. */
function richTextOf(body: Body<'text'>, palette: Palette): RichTextNode {
  const runs = body.runs ?? [[body.text, null]];
  const content = runs.flatMap(([text, marks]) => {
    const style = marks && runStyle(marks as CanvasMarks, palette);
    const nodes: RichTextNode[] = [];
    text.split('\n').forEach((line, i) => {
      if (i > 0) {
        nodes.push({ type: 'hardBreak' });
      }
      if (line) {
        nodes.push({
          type: 'text',
          ...(style && { marks: [{ type: 'textStyle', attrs: style }] }),
          text: line,
        });
      }
    });
    return nodes;
  });
  return { type: 'doc', ...(content.length > 0 && { content }) };
}

function runStyle(marks: CanvasMarks, palette: Palette): RunStyle | null {
  const { extra } = marks;
  const style: RunStyle = {
    color:
      typeof extra?.color === 'number' ? cssOf(extra.color, palette) : null,
    fontSize: extra?.size ?? null,
    fontFamily: extra?.family ?? null,
    bold: marks.bold ? true : marks.unbold ? false : null,
    italic: marks.italic ? true : marks.unitalic ? false : null,
  };
  return RUN_KEYS.some((key) => style[key] !== null) ? style : null;
}

/** Null when there is no usable document, and the plain text counts instead. */
function runsOf(richText: unknown): [string, CanvasRunLook][] | null {
  const doc = richText as RichTextNode | null | undefined;
  if (doc?.type !== 'doc') {
    return null;
  }
  return (doc.content ?? []).map((node) => {
    const style = node.marks?.at(-1)?.attrs ?? {};
    const look: CanvasRunLook = {};
    if (typeof style.bold === 'boolean') {
      look.bold = style.bold;
    }
    if (typeof style.italic === 'boolean') {
      look.italic = style.italic;
    }
    if (typeof style.color === 'string' && style.color) {
      look.rgba = rgbaOf(style.color).rgba;
    }
    if (typeof style.fontSize === 'number' && style.fontSize > 0) {
      look.size = style.fontSize;
    }
    if (typeof style.fontFamily === 'string' && style.fontFamily) {
      look.family = style.fontFamily;
    }
    return [node.type === 'hardBreak' ? '\n' : (node.text ?? ''), look];
  });
}
