import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import type * as Y from 'yjs';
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
import { schema } from '@myelin/editor/page-frame/pm/schema';
import { YDocManager } from '@myelin/editor/ydoc-manager';
import type { ReadableRepository, VFSFileNode, VFSNodeId } from '@/lib/sync';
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
  ydoc: YDocManager;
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

function getElementId(yMap: Y.Map<unknown>): string {
  return asString(yMap.get('uuid')) ?? '';
}

function getElementType(yMap: Y.Map<unknown>): number | null {
  return asNumber(yMap.get('type'));
}

function getScale(yMap: Y.Map<unknown>): { x: number; y: number } {
  return {
    x: asNumber(yMap.get('scaleX')) ?? 1,
    y: asNumber(yMap.get('scaleY')) ?? 1,
  };
}

function scaleBounds(
  yMap: Y.Map<unknown>,
  width: number,
  height: number,
  localX = 0,
  localY = 0,
): McpBounds {
  const offsetX = asNumber(yMap.get('offsetX')) ?? 0;
  const offsetY = asNumber(yMap.get('offsetY')) ?? 0;
  const scale = getScale(yMap);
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

function getPageFrameBounds(yMap: Y.Map<unknown>): McpBounds {
  return scaleBounds(
    yMap,
    asNumber(yMap.get('pageWidth')) ?? PAGE_WIDTH,
    asNumber(yMap.get('pageHeight')) ?? PAGE_HEIGHT,
  );
}

function getTextBounds(yMap: Y.Map<unknown>): McpBounds {
  return scaleBounds(
    yMap,
    asNumber(yMap.get('boxWidth')) ?? 0,
    asNumber(yMap.get('boxHeight')) ?? 0,
  );
}

function getImageBounds(yMap: Y.Map<unknown>): McpBounds {
  return scaleBounds(
    yMap,
    asNumber(yMap.get('cropW')) ?? asNumber(yMap.get('naturalWidth')) ?? 0,
    asNumber(yMap.get('cropH')) ?? asNumber(yMap.get('naturalHeight')) ?? 0,
  );
}

function getPdfBounds(yMap: Y.Map<unknown>): McpBounds {
  const sizes = getPdfPageSizes(yMap);
  const layout = asPageLayout(yMap.get('pageLayout'));
  if (sizes.length === 0) {
    return scaleBounds(yMap, PAGE_WIDTH, PAGE_HEIGHT);
  }

  if (layout === 'horizontal') {
    const width =
      sizes.reduce((sum, size) => sum + size.w, 0) +
      Math.max(0, sizes.length - 1) * PAGE_GAP;
    const height = Math.max(...sizes.map((size) => size.h));
    return scaleBounds(yMap, width, height);
  }

  const width = Math.max(...sizes.map((size) => size.w));
  const height =
    sizes.reduce((sum, size) => sum + size.h, 0) +
    Math.max(0, sizes.length - 1) * PAGE_GAP;
  return scaleBounds(yMap, width, height);
}

function getWidgetBounds(yMap: Y.Map<unknown>): McpBounds {
  return scaleBounds(
    yMap,
    asNumber(yMap.get('width')) ?? WIDGET_DEFAULT_WIDTH,
    asNumber(yMap.get('height')) ?? WIDGET_DEFAULT_HEIGHT,
  );
}

function getLatexBounds(yMap: Y.Map<unknown>): McpBounds {
  return scaleBounds(yMap, 0, 0);
}

function getStrokeBounds(yMap: Y.Map<unknown>): McpBounds {
  const points = getNumberArray(yMap.get('points'));
  if (points.length < 2) {
    return scaleBounds(yMap, 0, 0);
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let index = 0; index + 1 < points.length; index += 3) {
    const x = points[index];
    const y = points[index + 1];
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  const pad = (asNumber(yMap.get('size')) ?? 0) / 2;
  return scaleBounds(
    yMap,
    maxX - minX + pad * 2,
    maxY - minY + pad * 2,
    minX - pad,
    minY - pad,
  );
}

function getUnknownBounds(yMap: Y.Map<unknown>): McpBounds {
  return scaleBounds(yMap, 0, 0);
}

/** World-space bounds, the same rect read_note reports for the element. */
export function getMcpElementBounds(yMap: Y.Map<unknown>): McpBounds {
  switch (getElementType(yMap)) {
    case ElementType.PAGE_FRAME:
      return getPageFrameBounds(yMap);
    case ElementType.TEXT:
      return getTextBounds(yMap);
    case ElementType.IMAGE:
      return getImageBounds(yMap);
    case ElementType.PDF:
      return getPdfBounds(yMap);
    case ElementType.LATEX:
      return getLatexBounds(yMap);
    case ElementType.STROKE:
      return getStrokeBounds(yMap);
    case ElementType.WIDGET:
      return getWidgetBounds(yMap);
    default:
      return getUnknownBounds(yMap);
  }
}

function getNumberArray(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((item): item is number => typeof item === 'number')
    : [];
}

function getPdfPageSizes(yMap: Y.Map<unknown>): { w: number; h: number }[] {
  const raw = yMap.get('pageSizes');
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
function getPdfPageTexts(yMap: Y.Map<unknown>): string[] {
  const raw = yMap.get('pdfText');
  return Array.isArray(raw) ? raw.map((text) => asString(text) ?? '') : [];
}

function imageResourceUri(noteId: VFSNodeId, elementId: string): string {
  return `myelin://notes/${encodeURIComponent(noteId)}/images/${encodeURIComponent(elementId)}`;
}

function pdfResourceUri(noteId: VFSNodeId, elementId: string): string {
  return `myelin://notes/${encodeURIComponent(noteId)}/pdfs/${encodeURIComponent(elementId)}`;
}

export async function loadMcpNote(
  repository: ReadableRepository,
  noteId: VFSNodeId,
): Promise<LoadedMcpNote> {
  const node = await repository.getNode(noteId);
  if (!node || node.type !== 'file') {
    throw new Error(`Note not found: ${noteId}`);
  }
  if (node.fileType !== 'mcanvas') {
    throw new Error(`Node is not a canvas note: ${noteId}`);
  }

  const folderChain = await repository.getFolderChain(node.parentId);
  const snapshot = await repository.loadDocument(noteId);
  const ydoc = snapshot.update
    ? YDocManager.fromUpdate(snapshot.update)
    : new YDocManager();

  return {
    note: node,
    metadata: {
      id: node.id,
      title: node.name,
      path: [...folderChain.map((folder) => folder.name), node.name],
      tags: [...node.tags],
      createdAt: node.createdAt,
      modifiedAt: node.modifiedAt,
    },
    ydoc,
  };
}

export function findElementMap(
  ydoc: YDocManager,
  elementId: string,
): Y.Map<unknown> {
  for (let index = 0; index < ydoc.elements.length; index++) {
    const yMap = ydoc.elements.get(index);
    if (getElementId(yMap) === elementId) {
      return yMap;
    }
  }
  throw new Error(`Element not found: ${elementId}`);
}

function pageFrameDoc(ydoc: YDocManager, pageFrameId: string) {
  findElementMap(ydoc, pageFrameId);
  return yXmlFragmentToProseMirrorRootNode(
    ydoc.getXmlFragment(pageFrameId),
    schema,
  );
}

function pageFramePlainText(ydoc: YDocManager, pageFrameId: string): string {
  const doc = pageFrameDoc(ydoc, pageFrameId);
  return normalizeText(doc.textBetween(0, doc.content.size, '\n', ' '));
}

function pageFrameMarkdown(ydoc: YDocManager, pageFrameId: string): string {
  return serializeDocToMarkdown(pageFrameDoc(ydoc, pageFrameId));
}

/** Markdown of one page frame, or of every page frame in document order when no id is given. */
export function pageFrameMarkdownById(
  ydoc: YDocManager,
  pageFrameId?: string,
): Map<string, string> {
  const yMaps = pageFrameId
    ? [findElementMap(ydoc, pageFrameId)]
    : ydoc.elements.toArray();
  const markdownById = new Map<string, string>();
  for (const yMap of yMaps) {
    if (getElementType(yMap) !== ElementType.PAGE_FRAME) {
      if (pageFrameId) {
        throw new Error(`Element is not a page frame: ${pageFrameId}`);
      }
      continue;
    }
    const id = getElementId(yMap);
    markdownById.set(id, pageFrameMarkdown(ydoc, id));
  }
  return markdownById;
}

function summarizePageFrame(
  ydoc: YDocManager,
  yMap: Y.Map<unknown>,
): McpPageFrameSummary {
  const id = getElementId(yMap);
  return {
    kind: 'page-frame',
    id,
    type: ElementType.PAGE_FRAME,
    bounds: getPageFrameBounds(yMap),
    reader: 'read_element',
    displayName: normalizePageFrameDisplayName(yMap.get('displayName')),
    layout: asPageLayout(yMap.get('pageLayout')),
    snippet: truncateSnippet(pageFramePlainText(ydoc, id)),
  };
}

function summarizeText(yMap: Y.Map<unknown>): McpTextElementSummary {
  return {
    kind: 'text',
    id: getElementId(yMap),
    type: ElementType.TEXT,
    bounds: getTextBounds(yMap),
    reader: 'read_element',
    text: asString(yMap.get('text')) ?? '',
    style: {
      color: asString(yMap.get('color')),
      fontSize: asNumber(yMap.get('fontSize')),
      fontFamily: asString(yMap.get('fontFamily')),
    },
  };
}

function summarizeImage(
  noteId: VFSNodeId,
  yMap: Y.Map<unknown>,
): McpImageSummary {
  const id = getElementId(yMap);
  const data = asUint8Array(yMap.get('imageData'));
  const cropW = asNumber(yMap.get('cropW'));
  const cropH = asNumber(yMap.get('cropH'));
  return {
    kind: 'image',
    id,
    type: ElementType.IMAGE,
    bounds: getImageBounds(yMap),
    reader: 'read_element',
    naturalWidth: asNumber(yMap.get('naturalWidth')),
    naturalHeight: asNumber(yMap.get('naturalHeight')),
    crop:
      cropW !== null && cropH !== null
        ? {
            x: asNumber(yMap.get('cropX')) ?? 0,
            y: asNumber(yMap.get('cropY')) ?? 0,
            width: cropW,
            height: cropH,
          }
        : null,
    byteLength: data?.byteLength ?? null,
    resourceUri: imageResourceUri(noteId, id),
  };
}

function summarizePdf(noteId: VFSNodeId, yMap: Y.Map<unknown>): McpPdfSummary {
  const id = getElementId(yMap);
  const data = asUint8Array(yMap.get('pdfData'));
  const pageSizes = getPdfPageSizes(yMap);
  return {
    kind: 'pdf',
    id,
    type: ElementType.PDF,
    bounds: getPdfBounds(yMap),
    reader: 'read_element',
    fileName: asString(yMap.get('fileName')),
    pageCount: pageSizes.length > 0 ? pageSizes.length : null,
    byteLength: data?.byteLength ?? null,
    textAvailable: getPdfPageTexts(yMap).some((text) => text.trim() !== ''),
    resourceUri: pdfResourceUri(noteId, id),
  };
}

function summarizeLatex(yMap: Y.Map<unknown>): McpLatexSummary {
  return {
    kind: 'latex',
    id: getElementId(yMap),
    type: ElementType.LATEX,
    bounds: getLatexBounds(yMap),
    reader: 'read_element',
    latex: asString(yMap.get('latex')) ?? '',
  };
}

function widgetTitle(html: string): string | null {
  const match = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  const title = match?.[1].replace(/\s+/g, ' ').trim();
  return title ? title.slice(0, 120) : null;
}

function summarizeWidget(yMap: Y.Map<unknown>): McpWidgetSummary {
  return {
    kind: 'widget',
    id: getElementId(yMap),
    type: ElementType.WIDGET,
    title: widgetTitle(asString(yMap.get('html')) ?? ''),
    bounds: getWidgetBounds(yMap),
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

function summarizeUnknown(yMap: Y.Map<unknown>): McpUnknownElementSummary {
  return {
    kind: 'unknown',
    id: getElementId(yMap),
    type: getElementType(yMap),
    bounds: getUnknownBounds(yMap),
    reader: null,
    keys: [...yMap.keys()].sort(),
  };
}

type ExternalSummaryProvider = (
  noteId: VFSNodeId,
  ydoc: YDocManager,
  yMap: Y.Map<unknown>,
) => McpIndividualElementSummary;

const EXTERNAL_SUMMARY_PROVIDERS = {
  'page-frame': (_noteId, ydoc, yMap) => summarizePageFrame(ydoc, yMap),
  text: (_noteId, _ydoc, yMap) => summarizeText(yMap),
  image: (noteId, _ydoc, yMap) => summarizeImage(noteId, yMap),
  pdf: (noteId, _ydoc, yMap) => summarizePdf(noteId, yMap),
  latex: (_noteId, _ydoc, yMap) => summarizeLatex(yMap),
  widget: (_noteId, _ydoc, yMap) => summarizeWidget(yMap),
} satisfies Readonly<
  Record<SupportedExternalSummaryElementName, ExternalSummaryProvider>
>;

function summarizeElement(
  noteId: VFSNodeId,
  ydoc: YDocManager,
  yMap: Y.Map<unknown>,
): McpIndividualElementSummary {
  const descriptor = getElementDescriptor(getElementType(yMap));
  const provider =
    descriptor?.externalSummary === 'supported'
      ? EXTERNAL_SUMMARY_PROVIDERS[descriptor.name]
      : undefined;
  if (provider) {
    return provider(noteId, ydoc, yMap);
  }
  return summarizeUnknown(yMap);
}

export function summarizeMcpElement(
  noteId: VFSNodeId,
  ydoc: YDocManager,
  yMap: Y.Map<unknown>,
): McpElementSummary {
  if (getElementType(yMap) === ElementType.STROKE) {
    return {
      kind: 'stroke',
      id: getElementId(yMap),
      type: ElementType.STROKE,
      bounds: getStrokeBounds(yMap),
      reader: 'read_strokes',
    } satisfies McpStrokeSummary;
  }
  return summarizeElement(noteId, ydoc, yMap);
}

/** Recognized ink for a loaded note; resolves `null` when this device cannot recognize handwriting. */
export type McpInkReader = (
  noteId: VFSNodeId,
  ydoc: YDocManager,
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

  for (let index = 0; index < loaded.ydoc.elements.length; index++) {
    const yMap = loaded.ydoc.elements.get(index);
    if (
      getElementDescriptor(getElementType(yMap))?.externalSummary === 'grouped'
    ) {
      const bounds = getStrokeBounds(yMap);
      strokeBoxes.push([bounds.x, bounds.y, bounds.width, bounds.height]);
      if (strokeSlot < 0) {
        strokeSlot = elements.length;
      }
      continue;
    }
    elements.push(summarizeElement(loaded.metadata.id, loaded.ydoc, yMap));
  }

  if (strokeBoxes.length > 0) {
    elements.splice(
      strokeSlot,
      0,
      summarizeStrokeGroup(
        strokeBoxes,
        await readInk(loaded.metadata.id, loaded.ydoc),
      ),
    );
  }

  return {
    note: loaded.metadata,
    elements,
  };
}

export async function buildMcpNoteReadModel(
  repository: ReadableRepository,
  noteId: VFSNodeId,
  readInk: McpInkReader = NO_INK_READER,
): Promise<McpNoteReadModel> {
  return noteReadModelFromLoaded(
    await loadMcpNote(repository, noteId),
    readInk,
  );
}

function pageFrameContentFromYMap(
  ydoc: YDocManager,
  noteId: VFSNodeId,
  pageFrameId: string,
  yMap: Y.Map<unknown>,
): McpPageFrameContent {
  if (getElementType(yMap) !== ElementType.PAGE_FRAME) {
    throw new Error(`Element is not a page frame: ${pageFrameId}`);
  }

  return {
    noteId,
    pageFrameId,
    displayName: normalizePageFrameDisplayName(yMap.get('displayName')),
    bounds: getPageFrameBounds(yMap),
    layout: asPageLayout(yMap.get('pageLayout')),
    markdown: pageFrameMarkdown(ydoc, pageFrameId),
    plainText: pageFramePlainText(ydoc, pageFrameId),
  };
}

function pageFrameContentFromYDoc(
  ydoc: YDocManager,
  noteId: VFSNodeId,
  pageFrameId: string,
): McpPageFrameContent {
  return pageFrameContentFromYMap(
    ydoc,
    noteId,
    pageFrameId,
    findElementMap(ydoc, pageFrameId),
  );
}

function canvasTextContentFromYMap(
  noteId: VFSNodeId,
  elementId: string,
  yMap: Y.Map<unknown>,
): McpCanvasTextContent {
  if (getElementType(yMap) !== ElementType.TEXT) {
    throw new Error(`Element is not canvas text: ${elementId}`);
  }
  return {
    noteId,
    elementId,
    text: asString(yMap.get('text')) ?? '',
    bounds: getTextBounds(yMap),
  };
}

function latexContentFromYMap(
  noteId: VFSNodeId,
  elementId: string,
  yMap: Y.Map<unknown>,
): McpLatexContent {
  if (getElementType(yMap) !== ElementType.LATEX) {
    throw new Error(`Element is not LaTeX: ${elementId}`);
  }
  return {
    noteId,
    elementId,
    latex: asString(yMap.get('latex')) ?? '',
    bounds: getLatexBounds(yMap),
  };
}

function widgetContentFromYMap(
  noteId: VFSNodeId,
  elementId: string,
  yMap: Y.Map<unknown>,
): McpWidgetContent {
  const state = asString(yMap.get('state'));
  const html = asString(yMap.get('html')) ?? '';
  return {
    noteId,
    elementId,
    title: widgetTitle(html),
    html,
    state: state === null ? null : JSON.parse(state),
    autoHeight: yMap.get('autoSize') !== false,
    bounds: getWidgetBounds(yMap),
  };
}

export async function readMcpPageFrame(
  repository: ReadableRepository,
  noteId: VFSNodeId,
  pageFrameId: string,
): Promise<McpPageFrameContent> {
  const { ydoc } = await loadMcpNote(repository, noteId);
  return pageFrameContentFromYDoc(ydoc, noteId, pageFrameId);
}

export async function readMcpElement(
  repository: ReadableRepository,
  noteId: VFSNodeId,
  elementId: string,
): Promise<McpElementContent> {
  const { ydoc } = await loadMcpNote(repository, noteId);
  const yMap = findElementMap(ydoc, elementId);
  switch (getElementType(yMap)) {
    case ElementType.PAGE_FRAME:
      return pageFrameContentFromYMap(ydoc, noteId, elementId, yMap);
    case ElementType.TEXT:
      return canvasTextContentFromYMap(noteId, elementId, yMap);
    case ElementType.LATEX:
      return latexContentFromYMap(noteId, elementId, yMap);
    case ElementType.WIDGET:
      return widgetContentFromYMap(noteId, elementId, yMap);
    case ElementType.IMAGE:
      return { noteId, ...summarizeImage(noteId, yMap) };
    case ElementType.PDF:
      return {
        noteId,
        ...summarizePdf(noteId, yMap),
        pageTexts: getPdfPageTexts(yMap),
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
  repository: ReadableRepository,
  noteId: VFSNodeId,
  readInk: McpInkReader = NO_INK_READER,
): Promise<McpNoteFullReadModel> {
  const loaded = await loadMcpNote(repository, noteId);
  const note = await noteReadModelFromLoaded(loaded, readInk);

  // Index every element yMap once so the per-element content builders below
  // don't each re-scan ydoc.elements (which would be O(elements²)).
  const yMapsById = new Map<string, Y.Map<unknown>>();
  for (let index = 0; index < loaded.ydoc.elements.length; index++) {
    const yMap = loaded.ydoc.elements.get(index);
    yMapsById.set(getElementId(yMap), yMap);
  }

  const pageFrames = note.elements
    .filter((element) => element.kind === 'page-frame')
    .map((element) => {
      const { plainText: _, ...content } = pageFrameContentFromYMap(
        loaded.ydoc,
        noteId,
        element.id,
        yMapsById.get(element.id)!,
      );
      return content;
    });
  const canvasTexts = note.elements
    .filter((element) => element.kind === 'text')
    .map((element) =>
      canvasTextContentFromYMap(noteId, element.id, yMapsById.get(element.id)!),
    );
  const latexBlocks = note.elements
    .filter((element) => element.kind === 'latex')
    .map((element) =>
      latexContentFromYMap(noteId, element.id, yMapsById.get(element.id)!),
    );

  return {
    ...note,
    pageFrames,
    canvasTexts,
    latexBlocks,
  };
}

export async function listMcpPageFrames(
  repository: ReadableRepository,
  noteId: VFSNodeId,
): Promise<McpPageFrameListing[]> {
  const { ydoc } = await loadMcpNote(repository, noteId);
  return ydoc.elements
    .toArray()
    .filter((yMap) => getElementType(yMap) === ElementType.PAGE_FRAME)
    .map((yMap) => {
      const id = getElementId(yMap);
      return {
        id,
        displayName: normalizePageFrameDisplayName(yMap.get('displayName')),
        snippet: truncateSnippet(
          pageFramePlainText(ydoc, id),
          LISTING_SNIPPET_LENGTH,
        ),
      };
    });
}

export { DEFAULT_PAGE_FRAME_DISPLAY_NAME };
