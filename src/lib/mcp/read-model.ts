import {
  type CanvasDocument,
  type CanvasRecord,
  InkRecord,
} from '@myelin/editor/canvas-core';
import { matrixOf, type Pose } from '@myelin/editor/canvas-core/pose';
import {
  getElementDescriptor,
  type SupportedExternalSummaryElementName,
} from '@myelin/editor/elements/element-descriptors';
import { ElementType } from '@myelin/editor/elements/element-type';
import {
  DEFAULT_PAGE_FRAME_DISPLAY_NAME,
  normalizePageFrameDisplayName,
  PAGE_GAP,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  type PageLayout,
} from '@myelin/editor/elements/page-frame-constants';
import {
  WIDGET_DEFAULT_HEIGHT,
  WIDGET_DEFAULT_WIDTH,
} from '@myelin/editor/elements/widget/element';
import { serializeDocToMarkdown } from '@myelin/editor/page-frame/markdown/serializer';
import { isCanvasFileType } from '@myelin/editor/sync/repo/file-types';
import type { NativeRepository, VFSFileNode, VFSNodeId } from '@/lib/sync';
import { withSavedCanvas } from '@/lib/sync/open-canvas';
import { roundBounds } from './bounds';
import type {
  McpBounds,
  McpCanvasTextContent,
  McpElementContent,
  McpElementSummary,
  McpImageSummary,
  McpIndividualElementSummary,
  McpInkBlock,
  McpLatexContent,
  McpLatexSummary,
  McpNoteElementSummary,
  McpNoteFullReadModel,
  McpNoteMetadata,
  McpNoteReadModel,
  McpPageFrameContent,
  McpPageFrameListing,
  McpPageFrameSummary,
  McpPdfSummary,
  McpStrokeGroupSummary,
  McpStrokeSummary,
  McpTextElementSummary,
  McpUnknownElementSummary,
  McpWidgetContent,
  McpWidgetSummary,
} from './types';

const MAX_SNIPPET_LENGTH = 500;
// Enough to recognise a frame by its opening line, not to read it.
const LISTING_SNIPPET_LENGTH = 120;

interface LoadedMcpNote {
  note: VFSFileNode;
  metadata: McpNoteMetadata;
  document: CanvasDocument;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asUint8Array(value: unknown): Uint8Array | null {
  return value instanceof Uint8Array ? value : null;
}

function asPageLayout(value: unknown): PageLayout {
  return value === 'horizontal' || value === 'continuous' ? value : 'vertical';
}

function normalizeText(text: string): string {
  return text
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function truncateSnippet(text: string, maxLength = MAX_SNIPPET_LENGTH): string {
  const normalized = normalizeText(text);
  if (normalized.length <= maxLength) {
    return normalized;
  }

  const truncated = normalized.slice(0, maxLength - 3).trimEnd();
  const wordBoundary = truncated.lastIndexOf(' ');
  if (wordBoundary > maxLength * 0.7) {
    return `${truncated.slice(0, wordBoundary).trimEnd()}...`;
  }
  return `${truncated}...`;
}

function getScale(record: CanvasRecord): { x: number; y: number } {
  return {
    x: asNumber(record.get('scaleX')) ?? 1,
    y: asNumber(record.get('scaleY')) ?? 1,
  };
}

function scaleBounds(
  record: CanvasRecord,
  width: number,
  height: number,
  localX = 0,
  localY = 0,
): McpBounds {
  const offsetX = asNumber(record.get('offsetX')) ?? 0;
  const offsetY = asNumber(record.get('offsetY')) ?? 0;
  const scale = getScale(record);
  const x1 = localX * scale.x + offsetX;
  const y1 = localY * scale.y + offsetY;
  const x2 = (localX + width) * scale.x + offsetX;
  const y2 = (localY + height) * scale.y + offsetY;
  return roundBounds({
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  });
}

function getPageFrameBounds(record: CanvasRecord): McpBounds {
  return scaleBounds(
    record,
    asNumber(record.get('pageWidth')) ?? PAGE_WIDTH,
    asNumber(record.get('pageHeight')) ?? PAGE_HEIGHT,
  );
}

function getTextBounds(record: CanvasRecord): McpBounds {
  return scaleBounds(
    record,
    asNumber(record.get('boxWidth')) ?? 0,
    asNumber(record.get('boxHeight')) ?? 0,
  );
}

function getImageBounds(record: CanvasRecord): McpBounds {
  return scaleBounds(
    record,
    asNumber(record.get('cropW')) ?? asNumber(record.get('naturalWidth')) ?? 0,
    asNumber(record.get('cropH')) ?? asNumber(record.get('naturalHeight')) ?? 0,
  );
}

function getPdfBounds(record: CanvasRecord): McpBounds {
  const sizes = getPdfPageSizes(record);
  const layout = asPageLayout(record.get('pageLayout'));
  if (sizes.length === 0) {
    return scaleBounds(record, PAGE_WIDTH, PAGE_HEIGHT);
  }

  if (layout === 'horizontal') {
    const width =
      sizes.reduce((sum, size) => sum + size.w, 0) +
      Math.max(0, sizes.length - 1) * PAGE_GAP;
    const height = Math.max(...sizes.map((size) => size.h));
    return scaleBounds(record, width, height);
  }

  const width = Math.max(...sizes.map((size) => size.w));
  const height =
    sizes.reduce((sum, size) => sum + size.h, 0) +
    Math.max(0, sizes.length - 1) * PAGE_GAP;
  return scaleBounds(record, width, height);
}

function getWidgetBounds(record: CanvasRecord): McpBounds {
  return scaleBounds(
    record,
    asNumber(record.get('width')) ?? WIDGET_DEFAULT_WIDTH,
    asNumber(record.get('height')) ?? WIDGET_DEFAULT_HEIGHT,
  );
}

function getLatexBounds(record: CanvasRecord): McpBounds {
  return scaleBounds(record, 0, 0);
}

function getStrokeBounds(record: CanvasRecord): McpBounds {
  if (!(record instanceof InkRecord)) {
    return scaleBounds(record, 0, 0);
  }
  const [left, top, right, bottom] = record.bounds;
  const [a, b, c, d, dx, dy] = matrixOf(record.fields as unknown as Pose);
  const corners = [
    [left, top],
    [right, top],
    [left, bottom],
    [right, bottom],
  ];
  const xs = corners.map(([x, y]) => a * x + c * y + dx);
  const ys = corners.map(([x, y]) => b * x + d * y + dy);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return roundBounds({
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  });
}

function getUnknownBounds(record: CanvasRecord): McpBounds {
  return scaleBounds(record, 0, 0);
}

/** World-space bounds, the same rect read_note reports for the element. */
export function getMcpElementBounds(record: CanvasRecord): McpBounds {
  switch (record.type) {
    case ElementType.PAGE_FRAME:
      return getPageFrameBounds(record);
    case ElementType.TEXT:
      return getTextBounds(record);
    case ElementType.IMAGE:
      return getImageBounds(record);
    case ElementType.PDF:
      return getPdfBounds(record);
    case ElementType.LATEX:
      return getLatexBounds(record);
    case ElementType.STROKE:
      return getStrokeBounds(record);
    case ElementType.WIDGET:
      return getWidgetBounds(record);
    default:
      return getUnknownBounds(record);
  }
}

function getPdfPageSizes(record: CanvasRecord): { w: number; h: number }[] {
  const raw = record.get('pageSizes');
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((entry) => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }
      const candidate = entry as Record<string, unknown>;
      const w = asNumber(candidate.w);
      const h = asNumber(candidate.h);
      return w !== null && h !== null ? { w, h } : null;
    })
    .filter((entry): entry is { w: number; h: number } => entry !== null);
}

// Written by the app after pdf.js extracts it.
function getPdfPageTexts(record: CanvasRecord): string[] {
  const raw = record.get('pdfText');
  return Array.isArray(raw) ? raw.map((text) => asString(text) ?? '') : [];
}

function imageResourceUri(noteId: VFSNodeId, elementId: string): string {
  return `myelin://notes/${encodeURIComponent(noteId)}/images/${encodeURIComponent(elementId)}`;
}

function pdfResourceUri(noteId: VFSNodeId, elementId: string): string {
  return `myelin://notes/${encodeURIComponent(noteId)}/pdfs/${encodeURIComponent(elementId)}`;
}

/** Opens a canvas note for `use`, with the media its elements show. */
export async function withMcpNote<T>(
  repository: NativeRepository,
  noteId: VFSNodeId,
  use: (loaded: LoadedMcpNote) => T | Promise<T>,
): Promise<T> {
  const node = await repository.getNode(noteId);
  if (!node || node.type !== 'file') {
    throw new Error(`Note not found: ${noteId}`);
  }
  if (!isCanvasFileType(node.fileType)) {
    throw new Error(`Node is not a canvas note: ${noteId}`);
  }

  const folderChain = await repository.getFolderChain(node.parentId);
  return withSavedCanvas(repository, noteId, async ({ document, media }) => {
    await media.loaded();
    return use({
      note: node,
      metadata: {
        id: node.id,
        title: node.name,
        path: [...folderChain.map((folder) => folder.name), node.name],
        tags: [...node.tags],
        createdAt: node.createdAt,
        modifiedAt: node.modifiedAt,
      },
      document,
    });
  });
}

export function findElement(
  document: CanvasDocument,
  elementId: string,
): CanvasRecord {
  const record = document.record(elementId);
  if (!record || !document.order.includes(elementId)) {
    throw new Error(`Element not found: ${elementId}`);
  }
  return record;
}

function pageFrameDoc(document: CanvasDocument, pageFrameId: string) {
  findElement(document, pageFrameId);
  return document.page(pageFrameId).doc;
}

function pageFramePlainText(
  document: CanvasDocument,
  pageFrameId: string,
): string {
  const doc = pageFrameDoc(document, pageFrameId);
  return normalizeText(doc.textBetween(0, doc.content.size, '\n', ' '));
}

function pageFrameMarkdown(
  document: CanvasDocument,
  pageFrameId: string,
): string {
  return serializeDocToMarkdown(pageFrameDoc(document, pageFrameId));
}

/** Markdown of one page frame, or of every page frame in document order when no id is given. */
export function pageFrameMarkdownById(
  document: CanvasDocument,
  pageFrameId?: string,
): Map<string, string> {
  const records = pageFrameId
    ? [findElement(document, pageFrameId)]
    : document.elements;
  const markdownById = new Map<string, string>();
  for (const record of records) {
    if (record.type !== ElementType.PAGE_FRAME) {
      if (pageFrameId) {
        throw new Error(`Element is not a page frame: ${pageFrameId}`);
      }
      continue;
    }
    const id = record.id;
    markdownById.set(id, pageFrameMarkdown(document, id));
  }
  return markdownById;
}

function summarizePageFrame(
  document: CanvasDocument,
  record: CanvasRecord,
): McpPageFrameSummary {
  const id = record.id;
  return {
    kind: 'page-frame',
    id,
    type: ElementType.PAGE_FRAME,
    bounds: getPageFrameBounds(record),
    reader: 'read_element',
    displayName: normalizePageFrameDisplayName(record.get('displayName')),
    layout: asPageLayout(record.get('pageLayout')),
    snippet: truncateSnippet(pageFramePlainText(document, id)),
  };
}

function summarizeText(record: CanvasRecord): McpTextElementSummary {
  return {
    kind: 'text',
    id: record.id,
    type: ElementType.TEXT,
    bounds: getTextBounds(record),
    reader: 'read_element',
    text: asString(record.get('text')) ?? '',
    style: {
      color: asString(record.get('color')),
      fontSize: asNumber(record.get('fontSize')),
      fontFamily: asString(record.get('fontFamily')),
    },
  };
}

function summarizeImage(
  noteId: VFSNodeId,
  record: CanvasRecord,
): McpImageSummary {
  const id = record.id;
  const data = asUint8Array(record.get('imageData'));
  const cropW = asNumber(record.get('cropW'));
  const cropH = asNumber(record.get('cropH'));
  return {
    kind: 'image',
    id,
    type: ElementType.IMAGE,
    bounds: getImageBounds(record),
    reader: 'read_element',
    naturalWidth: asNumber(record.get('naturalWidth')),
    naturalHeight: asNumber(record.get('naturalHeight')),
    crop:
      cropW !== null && cropH !== null
        ? {
            x: asNumber(record.get('cropX')) ?? 0,
            y: asNumber(record.get('cropY')) ?? 0,
            width: cropW,
            height: cropH,
          }
        : null,
    byteLength: data?.byteLength ?? null,
    resourceUri: imageResourceUri(noteId, id),
  };
}

function summarizePdf(noteId: VFSNodeId, record: CanvasRecord): McpPdfSummary {
  const id = record.id;
  const data = asUint8Array(record.get('pdfData'));
  const pageSizes = getPdfPageSizes(record);
  return {
    kind: 'pdf',
    id,
    type: ElementType.PDF,
    bounds: getPdfBounds(record),
    reader: 'read_element',
    fileName: asString(record.get('fileName')),
    pageCount: pageSizes.length > 0 ? pageSizes.length : null,
    byteLength: data?.byteLength ?? null,
    textAvailable: getPdfPageTexts(record).some((text) => text.trim() !== ''),
    resourceUri: pdfResourceUri(noteId, id),
  };
}

function summarizeLatex(record: CanvasRecord): McpLatexSummary {
  return {
    kind: 'latex',
    id: record.id,
    type: ElementType.LATEX,
    bounds: getLatexBounds(record),
    reader: 'read_element',
    latex: asString(record.get('latex')) ?? '',
  };
}

function widgetTitle(html: string): string | null {
  const match = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  const title = match?.[1].replace(/\s+/g, ' ').trim();
  return title ? title.slice(0, 120) : null;
}

function summarizeWidget(record: CanvasRecord): McpWidgetSummary {
  return {
    kind: 'widget',
    id: record.id,
    type: ElementType.WIDGET,
    title: widgetTitle(asString(record.get('html')) ?? ''),
    bounds: getWidgetBounds(record),
    reader: 'read_element',
  };
}

function summarizeStrokeGroup(
  boxes: [number, number, number, number][],
  blocks: McpInkBlock[] | null,
): McpStrokeGroupSummary {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y, width, height] of boxes) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + width);
    maxY = Math.max(maxY, y + height);
  }

  return {
    kind: 'stroke-group',
    reader: 'read_strokes',
    count: boxes.length,
    bounds: roundBounds({
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    }),
    blocks,
  };
}

function summarizeUnknown(record: CanvasRecord): McpUnknownElementSummary {
  return {
    kind: 'unknown',
    id: record.id,
    type: record.type,
    bounds: getUnknownBounds(record),
    reader: null,
    keys: Object.keys(record.fields).sort(),
  };
}

type ExternalSummaryProvider = (
  noteId: VFSNodeId,
  document: CanvasDocument,
  record: CanvasRecord,
) => McpIndividualElementSummary;

const EXTERNAL_SUMMARY_PROVIDERS = {
  'page-frame': (_noteId, document, record) =>
    summarizePageFrame(document, record),
  text: (_noteId, _document, record) => summarizeText(record),
  image: (noteId, _document, record) => summarizeImage(noteId, record),
  pdf: (noteId, _document, record) => summarizePdf(noteId, record),
  latex: (_noteId, _document, record) => summarizeLatex(record),
  widget: (_noteId, _document, record) => summarizeWidget(record),
} satisfies Readonly<
  Record<SupportedExternalSummaryElementName, ExternalSummaryProvider>
>;

function summarizeElement(
  noteId: VFSNodeId,
  document: CanvasDocument,
  record: CanvasRecord,
): McpIndividualElementSummary {
  const descriptor = getElementDescriptor(record.type);
  const provider =
    descriptor?.externalSummary === 'supported'
      ? EXTERNAL_SUMMARY_PROVIDERS[descriptor.name]
      : undefined;
  if (provider) {
    return provider(noteId, document, record);
  }
  return summarizeUnknown(record);
}

export function summarizeMcpElement(
  noteId: VFSNodeId,
  document: CanvasDocument,
  record: CanvasRecord,
): McpElementSummary {
  if (record.type === ElementType.STROKE) {
    return {
      kind: 'stroke',
      id: record.id,
      type: ElementType.STROKE,
      bounds: getStrokeBounds(record),
      reader: 'read_strokes',
    } satisfies McpStrokeSummary;
  }
  return summarizeElement(noteId, document, record);
}

/** Recognized ink for a loaded note; resolves `null` when this device cannot recognize handwriting. */
export type McpInkReader = (
  noteId: VFSNodeId,
  document: CanvasDocument,
) => Promise<McpInkBlock[] | null>;

const NO_INK_READER: McpInkReader = async () => null;

async function noteReadModelFromLoaded(
  loaded: LoadedMcpNote,
  readInk: McpInkReader,
): Promise<McpNoteReadModel> {
  const elements: McpNoteElementSummary[] = [];
  const strokeBoxes: [number, number, number, number][] = [];
  // Where the first stroke sat, so the collapsed group keeps document order.
  let strokeSlot = -1;

  for (const record of loaded.document.elements) {
    if (getElementDescriptor(record.type)?.externalSummary === 'grouped') {
      const bounds = getStrokeBounds(record);
      strokeBoxes.push([bounds.x, bounds.y, bounds.width, bounds.height]);
      if (strokeSlot < 0) {
        strokeSlot = elements.length;
      }
      continue;
    }
    elements.push(
      summarizeElement(loaded.metadata.id, loaded.document, record),
    );
  }

  if (strokeBoxes.length > 0) {
    elements.splice(
      strokeSlot,
      0,
      summarizeStrokeGroup(
        strokeBoxes,
        await readInk(loaded.metadata.id, loaded.document),
      ),
    );
  }

  return {
    note: loaded.metadata,
    elements,
  };
}

export async function buildMcpNoteReadModel(
  repository: NativeRepository,
  noteId: VFSNodeId,
  readInk: McpInkReader = NO_INK_READER,
): Promise<McpNoteReadModel> {
  return withMcpNote(repository, noteId, (loaded) =>
    noteReadModelFromLoaded(loaded, readInk),
  );
}

function pageFrameContentFromRecord(
  document: CanvasDocument,
  noteId: VFSNodeId,
  pageFrameId: string,
  record: CanvasRecord,
): McpPageFrameContent {
  if (record.type !== ElementType.PAGE_FRAME) {
    throw new Error(`Element is not a page frame: ${pageFrameId}`);
  }

  return {
    noteId,
    pageFrameId,
    displayName: normalizePageFrameDisplayName(record.get('displayName')),
    bounds: getPageFrameBounds(record),
    layout: asPageLayout(record.get('pageLayout')),
    markdown: pageFrameMarkdown(document, pageFrameId),
    plainText: pageFramePlainText(document, pageFrameId),
  };
}

function pageFrameContentFromDocument(
  document: CanvasDocument,
  noteId: VFSNodeId,
  pageFrameId: string,
): McpPageFrameContent {
  return pageFrameContentFromRecord(
    document,
    noteId,
    pageFrameId,
    findElement(document, pageFrameId),
  );
}

function canvasTextContentFromRecord(
  noteId: VFSNodeId,
  elementId: string,
  record: CanvasRecord,
): McpCanvasTextContent {
  if (record.type !== ElementType.TEXT) {
    throw new Error(`Element is not canvas text: ${elementId}`);
  }
  return {
    noteId,
    elementId,
    text: asString(record.get('text')) ?? '',
    bounds: getTextBounds(record),
  };
}

function latexContentFromRecord(
  noteId: VFSNodeId,
  elementId: string,
  record: CanvasRecord,
): McpLatexContent {
  if (record.type !== ElementType.LATEX) {
    throw new Error(`Element is not LaTeX: ${elementId}`);
  }
  return {
    noteId,
    elementId,
    latex: asString(record.get('latex')) ?? '',
    bounds: getLatexBounds(record),
  };
}

function widgetContentFromRecord(
  noteId: VFSNodeId,
  elementId: string,
  record: CanvasRecord,
): McpWidgetContent {
  const state = asString(record.get('state'));
  const html = asString(record.get('html')) ?? '';
  return {
    noteId,
    elementId,
    title: widgetTitle(html),
    html,
    state: state === null ? null : JSON.parse(state),
    autoHeight: record.get('autoSize') !== false,
    bounds: getWidgetBounds(record),
  };
}

export async function readMcpPageFrame(
  repository: NativeRepository,
  noteId: VFSNodeId,
  pageFrameId: string,
): Promise<McpPageFrameContent> {
  return withMcpNote(repository, noteId, ({ document }) =>
    pageFrameContentFromDocument(document, noteId, pageFrameId),
  );
}

export async function readMcpElement(
  repository: NativeRepository,
  noteId: VFSNodeId,
  elementId: string,
): Promise<McpElementContent> {
  return withMcpNote(repository, noteId, ({ document }) =>
    elementContent(document, noteId, elementId),
  );
}

function elementContent(
  document: CanvasDocument,
  noteId: VFSNodeId,
  elementId: string,
): McpElementContent {
  const record = findElement(document, elementId);
  switch (record.type) {
    case ElementType.PAGE_FRAME:
      return pageFrameContentFromRecord(document, noteId, elementId, record);
    case ElementType.TEXT:
      return canvasTextContentFromRecord(noteId, elementId, record);
    case ElementType.LATEX:
      return latexContentFromRecord(noteId, elementId, record);
    case ElementType.WIDGET:
      return widgetContentFromRecord(noteId, elementId, record);
    case ElementType.IMAGE:
      return { noteId, ...summarizeImage(noteId, record) };
    case ElementType.PDF:
      return {
        noteId,
        ...summarizePdf(noteId, record),
        pageTexts: getPdfPageTexts(record),
      };
    case ElementType.STROKE:
      throw new Error(
        `Element is a stroke; read it with read_strokes: ${elementId}`,
      );
    default:
      throw new Error(`Element has no reader: ${elementId}`);
  }
}

export async function readMcpNoteFull(
  repository: NativeRepository,
  noteId: VFSNodeId,
  readInk: McpInkReader = NO_INK_READER,
): Promise<McpNoteFullReadModel> {
  return withMcpNote(repository, noteId, (loaded) =>
    fullReadModel(loaded, readInk),
  );
}

async function fullReadModel(
  loaded: LoadedMcpNote,
  readInk: McpInkReader,
): Promise<McpNoteFullReadModel> {
  const noteId = loaded.metadata.id;
  const note = await noteReadModelFromLoaded(loaded, readInk);

  const pageFrames = note.elements
    .filter((element) => element.kind === 'page-frame')
    .map((element) => {
      const { plainText: _, ...content } = pageFrameContentFromRecord(
        loaded.document,
        noteId,
        element.id,
        loaded.document.record(element.id)!,
      );
      return content;
    });
  const canvasTexts = note.elements
    .filter((element) => element.kind === 'text')
    .map((element) =>
      canvasTextContentFromRecord(
        noteId,
        element.id,
        loaded.document.record(element.id)!,
      ),
    );
  const latexBlocks = note.elements
    .filter((element) => element.kind === 'latex')
    .map((element) =>
      latexContentFromRecord(
        noteId,
        element.id,
        loaded.document.record(element.id)!,
      ),
    );

  return {
    ...note,
    pageFrames,
    canvasTexts,
    latexBlocks,
  };
}

export async function listMcpPageFrames(
  repository: NativeRepository,
  noteId: VFSNodeId,
): Promise<McpPageFrameListing[]> {
  return withMcpNote(repository, noteId, ({ document }) =>
    document.elements
      .filter((record) => record.type === ElementType.PAGE_FRAME)
      .map((record) => ({
        id: record.id,
        displayName: normalizePageFrameDisplayName(record.get('displayName')),
        snippet: truncateSnippet(
          pageFramePlainText(document, record.id),
          LISTING_SNIPPET_LENGTH,
        ),
      })),
  );
}

export { DEFAULT_PAGE_FRAME_DISPLAY_NAME };
