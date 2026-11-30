import {
  absolutePositionToRelativePosition,
  initProseMirrorDoc,
} from 'y-prosemirror';
import * as Y from 'yjs';
import type {
  PageFrameAnchor,
  PdfPageAnchor,
} from '@myelin/editor/elements/anchorable-element';
import { ElementType } from '@myelin/editor/elements/element-type';
import { PdfDocumentModel } from '@myelin/editor/elements/pdf/document-model';
import { getPositiveScale } from '@myelin/editor/elements/pdf/export-adapter';
import {
  findPdfPageAt,
  getPdfPageKey,
} from '@myelin/editor/elements/pdf/layout';
import { migrateLegacyPageFrameContent } from '@myelin/editor/page-frame/markdown/legacy-content';
import { schema } from '@myelin/editor/page-frame/pm/schema';
import { normalizePdfPageSizes } from '@myelin/editor/pdf-renderer';
import type { YDocManager } from '@myelin/editor/ydoc-manager';
import { getMcpElementBounds } from './read-model';

const ANCHORABLE_TYPES = new Set([
  ElementType.STROKE,
  ElementType.TEXT,
  ElementType.IMAGE,
  ElementType.SHAPE,
  ElementType.LATEX,
  ElementType.AUDIO,
  ElementType.CODE_OUTPUT,
  ElementType.FLAG,
]);

function numberField(yMap: Y.Map<unknown>, key: string, fallback: number) {
  const value = yMap.get(key);
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Where `text` starts a top-level block of the frame, mirroring PageFrameAnchoring.attachAtPosition. */
function blockAnchorPositions(
  fragment: Y.XmlFragment,
  text: string | undefined,
): Pick<PageFrameAnchor, 'position' | 'blockPosition'> {
  const { doc, mapping } = initProseMirrorDoc(fragment, schema);
  let blockStart = -1;
  let pos = 0;
  doc.forEach((block, offset) => {
    if (blockStart >= 0 || (text && !block.textContent.includes(text))) {
      return;
    }
    blockStart = offset;
    // A figure is a textblock only for its caption; the gap goes above it like other source blocks.
    const source = ['codeBlock', 'mathBlock', 'figure'].includes(
      block.type.name,
    );
    pos = block.isTextblock && !source ? offset + 1 : offset;
  });
  if (blockStart < 0) {
    if (text) {
      throw new Error(`No block of the page frame contains: ${text}`);
    }
    blockStart = 0;
  }
  const encode = (at: number) =>
    Array.from(
      Y.encodeRelativePosition(
        absolutePositionToRelativePosition(at, fragment, mapping),
      ),
    );
  return { position: encode(pos), blockPosition: encode(blockStart) };
}

function pdfModel(pdf: Y.Map<unknown>): PdfDocumentModel {
  const model = new PdfDocumentModel(
    pdf.get('pageLayout') === 'horizontal' ? 'horizontal' : 'vertical',
  );
  model.setPageSizes(normalizePdfPageSizes(pdf.get('pageSizes')));
  model.setPageOrder(pdf.get('pageOrder'), pdf.get('pageOrderCustom') === true);
  return model;
}

function pdfAnchor(
  pdf: Y.Map<unknown>,
  element: Y.Map<unknown>,
  elementId: string,
): PdfPageAnchor {
  const model = pdfModel(pdf);
  const scale = {
    x: getPositiveScale(numberField(pdf, 'scaleX', 1)),
    y: getPositiveScale(numberField(pdf, 'scaleY', 1)),
  };
  const pdfX = numberField(pdf, 'offsetX', 0);
  const pdfY = numberField(pdf, 'offsetY', 0);
  const bounds = getMcpElementBounds(element);
  const position = findPdfPageAt(
    model.layout,
    model.pageLayout,
    {
      x: (bounds.x + bounds.width / 2 - pdfX) / scale.x,
      y: (bounds.y + bounds.height / 2 - pdfY) / scale.y,
    },
    true,
  );
  const page = model.layout.pages[position];
  if (!page) {
    throw new Error(
      `${elementId} is not over a page of the PDF; move it onto the page first.`,
    );
  }
  let key = getPdfPageKey(page);
  if (key === undefined) {
    // Blank pages get an id only once something anchors to them, as PdfElement.getAnchorPageKey does.
    key = model.ensureBlankPageId(position)!;
    pdf.set('pageOrder', model.pageEntries);
    pdf.set('pageOrderCustom', true);
  }
  return {
    kind: 'pdf',
    frameId: pdf.get('uuid') as string,
    page: key,
    x:
      (numberField(element, 'offsetX', 0) - (pdfX + page.localLeft * scale.x)) /
      scale.x,
    y:
      (numberField(element, 'offsetY', 0) - (pdfY + page.localTop * scale.y)) /
      scale.y,
    scaleX: numberField(element, 'scaleX', 1) / scale.x,
    scaleY: numberField(element, 'scaleY', 1) / scale.y,
  };
}

/**
 * Anchors `elements` to a page frame or PDF. A PDF anchor keeps each element where it is, on the page
 * under its center. A page frame anchor keeps x and moves the group so its top sits at the start of
 * the block containing `text` (the first block when omitted); the app lays that out on next render,
 * so the stored y stays stale until the note is opened.
 */
export function anchorElements(
  ydoc: YDocManager,
  target: Y.Map<unknown>,
  elements: readonly { id: string; yMap: Y.Map<unknown> }[],
  text: string | undefined,
): void {
  const targetType = target.get('type');
  const targetId = target.get('uuid') as string;
  if (targetType !== ElementType.PAGE_FRAME && targetType !== ElementType.PDF) {
    throw new Error(`${targetId} is not a page frame or PDF.`);
  }
  if (targetType === ElementType.PDF && text !== undefined) {
    throw new Error('text only applies when anchoring to a page frame.');
  }
  for (const { id, yMap } of elements) {
    if (!ANCHORABLE_TYPES.has(yMap.get('type') as ElementType)) {
      throw new Error(`${id} cannot be anchored.`);
    }
  }

  ydoc.transact(() => {
    if (targetType === ElementType.PDF) {
      for (const { id, yMap } of elements) {
        yMap.set('pageAnchor', pdfAnchor(target, yMap, id));
      }
      return;
    }
    const fragment = ydoc.getXmlFragment(targetId);
    migrateLegacyPageFrameContent(target, fragment);
    const positions = blockAnchorPositions(fragment, text);
    const frameX = numberField(target, 'offsetX', 0);
    const frameScaleY = Math.abs(numberField(target, 'scaleY', 1)) || 1;
    const groupTop = Math.min(
      ...elements.map(({ yMap }) => getMcpElementBounds(yMap).y),
    );
    for (const { yMap } of elements) {
      const offsetY = numberField(yMap, 'offsetY', 0);
      const top = getMcpElementBounds(yMap).y;
      yMap.set('pageAnchor', {
        frameId: targetId,
        ...positions,
        spaceBefore: (top - groupTop) / frameScaleY,
        x: numberField(yMap, 'offsetX', 0) - frameX,
        y: offsetY - groupTop,
      } satisfies PageFrameAnchor);
    }
  });
}
