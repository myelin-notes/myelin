import { EditorState } from 'prosemirror-state';
import {
  type CanvasDocument,
  type CanvasRecord,
  LiveStroke,
  PenOptions,
} from '@myelin/editor/canvas-core';
import { rgbaOf } from '@myelin/editor/canvas-core/color';
import { ADAPTIVE_INK } from '@myelin/editor/canvas-theme';
import { getElementDescriptor } from '@myelin/editor/elements/element-descriptors';
import { ElementType } from '@myelin/editor/elements/element-type';
import { LATEX_FONT_SIZE_BASE } from '@myelin/editor/elements/latex/element';
import { PdfDocumentModel } from '@myelin/editor/elements/pdf/document-model';
import {
  TextElement,
  type TextStyle,
} from '@myelin/editor/elements/text/element';
import {
  applyDocumentStyle,
  docFromJson,
  docFromText,
  textSchema,
} from '@myelin/editor/elements/text/rich-text';
import {
  WIDGET_DEFAULT_HEIGHT,
  WIDGET_DEFAULT_WIDTH,
} from '@myelin/editor/elements/widget/element';
import {
  utf8ByteLength,
  WIDGET_MAX_HTML_BYTES,
  WIDGET_MAX_STATE_BYTES,
} from '@myelin/editor/elements/widget/limits';
import type { PdfPageSize } from '@myelin/editor/pdf-renderer';
import { getMcpElementBounds } from './read-model';

// TextElement lays text out at 1.3x its font size.
const TEXT_LINE_HEIGHT = 1.3;

export const DEFAULT_TEXT_STYLE: TextStyle = {
  color: ADAPTIVE_INK,
  fontSize: 24,
  fontFamily: 'Inter',
  bold: false,
  italic: false,
};

export const DEFAULT_STROKE_COLOR = ADAPTIVE_INK;
export const DEFAULT_STROKE_SIZE = 8;

function numberField(
  record: CanvasRecord,
  key: string,
  fallback: number,
): number {
  const value = record.get(key);
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function insertElement(
  document: CanvasDocument,
  type: ElementType,
  placement: { x: number; y: number; scale?: number },
  fields: Record<string, unknown>,
): CanvasRecord {
  const scale = placement.scale ?? 1;
  const id = crypto.randomUUID();
  document.add(type, id, {
    offsetX: placement.x,
    offsetY: placement.y,
    scaleX: scale,
    scaleY: scale,
    ...fields,
  });
  return stored(document, id);
}

function stored(document: CanvasDocument, id: string | null): CanvasRecord {
  const record = id && document.order.includes(id) && document.record(id);
  if (!record) {
    throw new Error('The canvas cannot store this element.');
  }
  return record;
}

export function insertCanvasText(
  document: CanvasDocument,
  input: {
    text: string;
    x: number;
    y: number;
    width?: number;
    style: TextStyle;
  },
): CanvasRecord {
  // The canvas grows a box to fit its text but never persists that, so size it to the line count.
  const lines = input.text.split('\n').length;
  const element = new TextElement(
    '',
    input.text,
    input.style,
    input.width,
    lines * input.style.fontSize * TEXT_LINE_HEIGHT,
  );
  return insertElement(
    document,
    ElementType.TEXT,
    { x: input.x, y: input.y },
    element.initialFields(),
  );
}

export function insertLatex(
  document: CanvasDocument,
  input: { latex: string; x: number; y: number; fontSize?: number },
): CanvasRecord {
  return insertElement(
    document,
    ElementType.LATEX,
    {
      x: input.x,
      y: input.y,
      scale: (input.fontSize ?? LATEX_FONT_SIZE_BASE) / LATEX_FONT_SIZE_BASE,
    },
    { latex: input.latex },
  );
}

export function insertImage(
  document: CanvasDocument,
  input: {
    bytes: Uint8Array;
    naturalWidth: number;
    naturalHeight: number;
    x: number;
    y: number;
    width?: number;
  },
): CanvasRecord {
  return insertElement(
    document,
    ElementType.IMAGE,
    {
      x: input.x,
      y: input.y,
      scale: input.width === undefined ? 1 : input.width / input.naturalWidth,
    },
    {
      imageData: input.bytes,
      naturalWidth: input.naturalWidth,
      naturalHeight: input.naturalHeight,
      cropX: 0,
      cropY: 0,
      cropW: input.naturalWidth,
      cropH: input.naturalHeight,
    },
  );
}

export function insertPdf(
  document: CanvasDocument,
  input: {
    bytes: Uint8Array;
    fileName: string;
    pageSizes: PdfPageSize[];
    x: number;
    y: number;
  },
): CanvasRecord {
  const model = new PdfDocumentModel();
  model.setBytes(input.bytes);
  model.setFileName(input.fileName);
  model.setPageSizes(input.pageSizes);
  return insertElement(
    document,
    ElementType.PDF,
    { x: input.x, y: input.y },
    model.initialFields(),
  );
}

function assertWidgetHtmlSize(html: string): void {
  const bytes = utf8ByteLength(html);
  if (bytes > WIDGET_MAX_HTML_BYTES) {
    throw new Error(
      `Widget HTML is ${Math.ceil(bytes / 1024)} KiB; the limit is ${WIDGET_MAX_HTML_BYTES / 1024} KiB. Load libraries from a CDN with <script src> instead of inlining them. Nothing was changed.`,
    );
  }
}

function widgetStateJson(state: unknown): string | null {
  if (state === null) {
    return null;
  }
  const json = JSON.stringify(state);
  if (utf8ByteLength(json) > WIDGET_MAX_STATE_BYTES) {
    throw new Error(
      `Widget state is over ${WIDGET_MAX_STATE_BYTES / 1024} KiB as JSON. Nothing was changed.`,
    );
  }
  return json;
}

function applyHtmlEdits(
  html: string,
  edits: { oldText: string; newText: string }[],
): string {
  return edits.reduce((current, edit, index) => {
    const first = current.indexOf(edit.oldText);
    if (first === -1) {
      throw new Error(
        `htmlEdits[${index}].oldText was not found in the widget HTML${index > 0 ? ' after the earlier edits' : ''}. It must match exactly, including whitespace; read_element shows the HTML. Nothing was changed.`,
      );
    }
    if (current.indexOf(edit.oldText, first + 1) !== -1) {
      throw new Error(
        `htmlEdits[${index}].oldText matches more than once in the widget HTML; include more surrounding text so it matches once. Nothing was changed.`,
      );
    }
    return (
      current.slice(0, first) +
      edit.newText +
      current.slice(first + edit.oldText.length)
    );
  }, html);
}

/** Widget fields resolved from {@link McpElementChanges}, ready to store. */
interface WidgetWrites {
  html?: string;
  state?: string | null;
  height?: number;
}

function prepareWidgetWrites(
  record: CanvasRecord,
  changes: McpElementChanges,
): WidgetWrites {
  if (changes.html !== undefined && changes.htmlEdits !== undefined) {
    throw new Error('Pass html or htmlEdits, not both. Nothing was changed.');
  }
  const currentHtml = record.get('html');
  const html =
    changes.htmlEdits !== undefined
      ? applyHtmlEdits(
          typeof currentHtml === 'string' ? currentHtml : '',
          changes.htmlEdits,
        )
      : changes.html;
  if (html !== undefined) {
    assertWidgetHtmlSize(html);
  }
  return {
    html,
    state:
      changes.state !== undefined ? widgetStateJson(changes.state) : undefined,
    height:
      changes.height !== undefined
        ? changes.height / Math.abs(numberField(record, 'scaleY', 1))
        : undefined,
  };
}

function applyWidgetWrites(record: CanvasRecord, writes: WidgetWrites): void {
  if (writes.html !== undefined) {
    record.write({ html: writes.html });
  }
  if (writes.state !== undefined) {
    record.write({ state: writes.state });
  }
  if (writes.height !== undefined) {
    record.write({ height: writes.height });
    record.write({ autoSize: false });
  }
}

export function insertWidget(
  document: CanvasDocument,
  input: {
    html: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
  },
): CanvasRecord {
  assertWidgetHtmlSize(input.html);
  return insertElement(
    document,
    ElementType.WIDGET,
    { x: input.x, y: input.y },
    {
      html: input.html,
      state: null,
      autoSize: input.height === undefined,
      width: input.width ?? WIDGET_DEFAULT_WIDTH,
      height: input.height ?? WIDGET_DEFAULT_HEIGHT,
    },
  );
}

export interface McpStrokeInput {
  /** Flat `[x, y, pressure, ...]` in canvas coordinates. */
  points: number[];
  hasPressure: boolean;
  color: string;
  size: number;
}

export function insertStrokes(
  document: CanvasDocument,
  strokes: readonly McpStrokeInput[],
): CanvasRecord[] {
  return strokes.map(({ points, hasPressure, color, size }) => {
    const { rgba, highlight } = rgbaOf(color);
    // No stabilization: the points are deliberate, so they render where they were placed.
    const pen = new PenOptions(size, hasPressure, 0, false, highlight);
    const stroke = new LiveStroke(pen, points[2]);
    for (let i = 0; i < points.length; i += 3) {
      stroke.point(points[i], points[i + 1], points[i + 2], 1, false);
    }
    pen.free();
    // Takes the stroke with it.
    return stored(document, document.addStroke(stroke, rgba));
  });
}

export interface McpElementChanges {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  latex?: string;
  html?: string;
  /** Find-and-replace on the stored HTML, applied in order, all or nothing. */
  htmlEdits?: { oldText: string; newText: string }[];
  /** Any JSON value; null clears it. */
  state?: unknown;
  fontSize?: number;
  color?: string;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
}

const TEXT_STYLE_KEYS = [
  'color',
  'fontSize',
  'fontFamily',
  'bold',
  'italic',
] as const;

const EDITABLE_FIELDS: Partial<
  Record<ElementType, readonly (keyof McpElementChanges)[]>
> = {
  [ElementType.TEXT]: ['x', 'y', 'width', 'text', ...TEXT_STYLE_KEYS],
  [ElementType.LATEX]: ['x', 'y', 'latex', 'fontSize'],
  [ElementType.IMAGE]: ['x', 'y', 'width'],
  [ElementType.PDF]: ['x', 'y', 'width'],
  [ElementType.STROKE]: ['x', 'y'],
  [ElementType.WIDGET]: [
    'x',
    'y',
    'width',
    'height',
    'html',
    'htmlEdits',
    'state',
  ],
};

function updateTextContent(
  record: CanvasRecord,
  changes: McpElementChanges,
): void {
  const styleUpdates: Partial<TextStyle> = {};
  for (const key of TEXT_STYLE_KEYS) {
    if (changes[key] !== undefined) {
      Object.assign(styleUpdates, { [key]: changes[key] });
    }
  }
  if (changes.text === undefined && Object.keys(styleUpdates).length === 0) {
    return;
  }

  const currentText = record.get('text');
  let doc =
    changes.text !== undefined
      ? docFromText(changes.text)
      : docFromJson(
          record.get('richText'),
          typeof currentText === 'string' ? currentText : '',
        );
  // Same pass as TextElement.setWholeDocumentStyle: per-run marks are overwritten, not left to
  // shadow the new document style.
  if (Object.keys(styleUpdates).length > 0) {
    const state = EditorState.create({ schema: textSchema, doc });
    doc = state.apply(applyDocumentStyle(state, styleUpdates)).doc;
  }

  if (changes.text !== undefined) {
    record.write({ text: changes.text });
  }
  for (const [key, value] of Object.entries(styleUpdates)) {
    record.write({ [key]: value });
  }
  record.write({ richText: doc.toJSON() });
}

function updateWidth(record: CanvasRecord, width: number): void {
  const { type } = record;
  const scaleX = numberField(record, 'scaleX', 1);
  if (type === ElementType.TEXT) {
    record.write({ boxWidth: width / Math.abs(scaleX) });
    return;
  }
  if (type === ElementType.WIDGET) {
    record.write({ width: width / Math.abs(scaleX) });
    return;
  }

  const current = getMcpElementBounds(record).width;
  if (current <= 0) {
    throw new Error('Element has no width to scale from.');
  }
  const ratio = width / current;
  record.write({ scaleX: scaleX * ratio });
  record.write({ scaleY: numberField(record, 'scaleY', 1) * ratio });
}

// Moves the bounds' top-left.
function moveTo(record: CanvasRecord, x?: number, y?: number): void {
  const bounds = getMcpElementBounds(record);
  const dx = x === undefined ? 0 : x - bounds.x;
  const dy = y === undefined ? 0 : y - bounds.y;
  if (dx === 0 && dy === 0) {
    return;
  }
  record.write({
    offsetX: numberField(record, 'offsetX', 0) + dx,
    offsetY: numberField(record, 'offsetY', 0) + dy,
  });
}

export function assertUnlocked(record: CanvasRecord): void {
  if (record.get('locked') === true) {
    throw new Error(
      `${record.id} is locked, so it cannot be changed until someone unlocks it in the app. Nothing was changed.`,
    );
  }
}

/** `records` and what is anchored to them, which is deleted with them. */
export function withAttached(
  document: CanvasDocument,
  records: readonly CanvasRecord[],
): CanvasRecord[] {
  const ids = new Set(records.map(({ id }) => id));
  return document.elements.filter((record) => {
    const anchor = record.get('pageAnchor') as { frameId: string } | null;
    return ids.has(record.id) || (anchor && ids.has(anchor.frameId));
  });
}

export function removeElements(
  document: CanvasDocument,
  records: readonly CanvasRecord[],
): void {
  withAttached(document, records).forEach(assertUnlocked);
  document.remove(records.map(({ id }) => id));
}

export function updateElement(
  document: CanvasDocument,
  record: CanvasRecord,
  changes: McpElementChanges,
): void {
  assertUnlocked(record);
  const { type } = record;
  const kind = getElementDescriptor(type)?.name ?? 'unknown';
  const allowed = EDITABLE_FIELDS[type];
  if (!allowed) {
    throw new Error(
      kind === 'page-frame'
        ? 'Page frames are edited with edit_page_frame or replace_page_frame_markdown.'
        : `${kind} elements cannot be edited through MCP.`,
    );
  }
  const given = (Object.keys(changes) as (keyof McpElementChanges)[]).filter(
    (key) => changes[key] !== undefined,
  );
  if (given.length === 0) {
    throw new Error('update_element needs at least one field to change.');
  }
  const rejected = given.filter((key) => !allowed.includes(key));
  if (rejected.length > 0) {
    throw new Error(
      `${rejected.join(', ')} ${rejected.length === 1 ? 'does' : 'do'} not apply to ${kind} elements; editable fields are ${allowed.join(', ')}.`,
    );
  }

  // Validated before the transaction so a bad edit or oversized value changes nothing.
  const widgetWrites =
    type === ElementType.WIDGET ? prepareWidgetWrites(record, changes) : null;

  document.transact(() => {
    if (type === ElementType.TEXT) {
      updateTextContent(record, changes);
    }
    if (widgetWrites) {
      applyWidgetWrites(record, widgetWrites);
    }
    if (changes.latex !== undefined) {
      record.write({ latex: changes.latex });
    }
    if (type === ElementType.LATEX && changes.fontSize !== undefined) {
      const scale = changes.fontSize / LATEX_FONT_SIZE_BASE;
      record.write({ scaleX: scale });
      record.write({ scaleY: scale });
    }
    if (changes.width !== undefined) {
      updateWidth(record, changes.width);
    }
    moveTo(record, changes.x, changes.y);
  });
}
