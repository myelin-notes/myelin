import type { CanvasDocument, CanvasRecord } from '@myelin/editor/canvas-core';
import { ElementType } from '@myelin/editor/elements/element-type';
import { PdfDocumentModel } from '@myelin/editor/elements/pdf/document-model';
import { getPositiveScale } from '@myelin/editor/elements/pdf/export-adapter';
import { findPdfPageAt } from '@myelin/editor/elements/pdf/layout';
import { normalizePdfPageSizes } from '@myelin/editor/pdf-renderer';
import { getMcpElementBounds } from './read-model';

/** The index of the page's first block containing `text`, or of its first block. */
function blockWith(
  document: CanvasDocument,
  page: string,
  text: string | undefined,
): number {
  if (!text) {
    return 0;
  }
  const { doc } = document.page(page);
  const index = doc.children.findIndex((block) =>
    block.textContent.includes(text),
  );
  if (index < 0) {
    throw new Error(`No block of the page frame contains: ${text}`);
  }
  return index;
}

function pdfPageUnder(
  document: CanvasDocument,
  pdf: CanvasRecord,
  element: CanvasRecord,
): string {
  const model = new PdfDocumentModel(
    pdf.get('pageLayout') === 'horizontal' ? 'horizontal' : 'vertical',
  );
  model.setPageSizes(normalizePdfPageSizes(pdf.get('pageSizes')));
  model.setPageOrder(pdf.get('pageOrder'), pdf.get('pageOrderCustom') === true);
  const bounds = getMcpElementBounds(element);
  const position = findPdfPageAt(
    model.layout,
    model.pageLayout,
    {
      x:
        (bounds.x + bounds.width / 2 - (pdf.get('offsetX') as number)) /
        getPositiveScale(pdf.get('scaleX') as number),
      y:
        (bounds.y + bounds.height / 2 - (pdf.get('offsetY') as number)) /
        getPositiveScale(pdf.get('scaleY') as number),
    },
    true,
  );
  const page = document.pdfPages(pdf.id)[position];
  if (!page) {
    throw new Error(
      `${element.id} is not over a page of the PDF; move it onto the page first.`,
    );
  }
  return page.id;
}

/**
 * Anchors `elements` to a page frame or PDF. A PDF anchor keeps each element where it is, on the page
 * under its center. A page frame anchor keeps x and moves the group so its top sits at the start of
 * the block containing `text` (the first block when omitted); the app lays that out on next render,
 * so the stored y stays stale until the note is opened.
 */
export function anchorElements(
  document: CanvasDocument,
  target: CanvasRecord,
  elements: readonly CanvasRecord[],
  text: string | undefined,
): void {
  if (
    target.type !== ElementType.PAGE_FRAME &&
    target.type !== ElementType.PDF
  ) {
    throw new Error(`${target.id} is not a page frame or PDF.`);
  }
  if (target.type === ElementType.PDF && text !== undefined) {
    throw new Error('text only applies when anchoring to a page frame.');
  }
  for (const { id, type } of elements) {
    if (type === ElementType.PAGE_FRAME || type === ElementType.PDF) {
      throw new Error(`${id} cannot be anchored.`);
    }
  }

  if (target.type === ElementType.PDF) {
    const pages = elements.map((element) =>
      pdfPageUnder(document, target, element),
    );
    document.edit((core) => {
      elements.forEach(({ id }, i) => {
        core.anchorToPdf(id, target.id, pages[i]);
      });
    });
    return;
  }
  const spot = JSON.stringify({
    node: blockWith(document, target.id, text),
    drop: 0,
  });
  const groupTop = Math.min(
    ...elements.map((element) => getMcpElementBounds(element).y),
  );
  const top =
    (groupTop - (target.get('offsetY') as number)) /
    (target.get('scaleY') as number);
  document.edit((core) => {
    for (const { id } of elements) {
      core.anchorToPage(id, target.id, spot, top, true);
    }
  });
}
