import { describe, expect, it } from 'vitest';
import {
  type CanvasDocument,
  LiveStroke,
  PenOptions,
} from '@myelin/editor/canvas-core';
import { ELEMENT_DESCRIPTORS } from '@myelin/editor/elements/element-descriptors';
import { ElementType } from '@myelin/editor/elements/element-type';
import { addMarkdownPage } from '@myelin/editor/page-frame/markdown/import';
import { buildCanvas } from '@/lib/sync/open-canvas';
import { TestRepository } from '@/test/test-repository';
import {
  buildMcpNoteReadModel,
  readMcpElement,
  readMcpNoteFull,
  readMcpPageFrame,
} from './read-model';

const ids = {
  text: crypto.randomUUID(),
  image: crypto.randomUUID(),
  pdf: crypto.randomUUID(),
  latex: crypto.randomUUID(),
  shape: crypto.randomUUID(),
  audio: crypto.randomUUID(),
  codeOutput: crypto.randomUUID(),
  widget: crypto.randomUUID(),
};

function drawLine(document: CanvasDocument, x: number, y: number) {
  const stroke = new LiveStroke(new PenOptions(5, false, 0, false, false), 0.5);
  stroke.point(x, y, 0.5, 1, false);
  stroke.point(x + 20, y + 10, 0.5, 1, false);
  document.addStroke(stroke, 0x000000ff);
}

async function createRepositoryNote(pdfText?: string[]) {
  const repository = new TestRepository();
  await repository.initialize();
  let pageFrameId = '';
  const bytes = await buildCanvas(repository, async (document) => {
    pageFrameId = await addMarkdownPage(document, '# Heading\n\nFrame body', {
      displayName: 'Main Frame',
    });
    document.add(ElementType.TEXT, ids.text, {
      offsetX: 20,
      offsetY: 30,
      scaleX: 1,
      scaleY: 1,
      text: 'Floating text',
      color: '#123456',
      fontSize: 18,
      fontFamily: 'Inter',
      boxWidth: 180,
      boxHeight: 60,
    });
    document.add(ElementType.IMAGE, ids.image, {
      offsetX: 40,
      offsetY: 50,
      scaleX: 1,
      scaleY: 1,
      naturalWidth: 640,
      naturalHeight: 480,
      cropX: 10,
      cropY: 20,
      cropW: 300,
      cropH: 200,
      imageData: new Uint8Array([1, 2, 3, 4]),
    });
    document.add(ElementType.PDF, ids.pdf, {
      offsetX: 60,
      offsetY: 70,
      scaleX: 1,
      scaleY: 1,
      fileName: 'Paper.pdf',
      pageSizes: [
        { w: 600, h: 800 },
        { w: 600, h: 800 },
      ],
      pdfData: new Uint8Array([5, 6, 7]),
      ...(pdfText ? { pdfText } : {}),
    });
    document.add(ElementType.LATEX, ids.latex, {
      offsetX: 80,
      offsetY: 90,
      scaleX: 1,
      scaleY: 1,
      latex: 'E = mc^2',
    });
    // Fractional places so the summarized bounds exercise coordinate rounding.
    drawLine(document, 12.3456789, 45.6789);
    drawLine(document, 100, 200);
    document.add(ElementType.SHAPE, ids.shape, {
      shapeType: 'rect',
      geom: [0, 0, 10, 0, 10, 10, 0, 10],
    });
    document.add(ElementType.AUDIO, ids.audio, {});
    document.add(ElementType.CODE_OUTPUT, ids.codeOutput, {});
    document.add(ElementType.WIDGET, ids.widget, {
      offsetX: 10,
      offsetY: 20,
      html: '<p>hi</p>',
      width: 300,
      height: 200,
    });
  });
  const noteId = await repository.createFile('MCP Note', 'myelin', null, bytes);
  return { repository, noteId, pageFrameId };
}

describe('MCP read model', () => {
  it('extracts staged note inventory from a canvas note', async () => {
    const { repository, noteId } = await createRepositoryNote();

    const note = await buildMcpNoteReadModel(repository, noteId);

    expect(note.note.title).toBe('MCP Note');
    expect(note.elements.map((element) => element.kind)).toEqual([
      'page-frame',
      'pdf',
      'text',
      'image',
      'latex',
      'stroke-group',
      'unknown',
      'unknown',
      'unknown',
      'widget',
    ]);
    expect(note.elements[0]).toMatchObject({
      kind: 'page-frame',
      displayName: 'Main Frame',
      snippet: 'Heading\nFrame body',
    });
    expect(note.elements[2]).toMatchObject({
      kind: 'text',
      text: 'Floating text',
    });
    expect(note.elements[1]).toMatchObject({
      kind: 'pdf',
      fileName: 'Paper.pdf',
      pageCount: 2,
      textAvailable: false,
    });
    expect(
      note.elements
        .filter((element) => element.kind === 'unknown')
        .map((element) => element.id),
    ).toEqual([ids.shape, ids.audio, ids.codeOutput]);
  });

  it('summarizes every element declared externally supported', async () => {
    const { repository, noteId } = await createRepositoryNote();
    const note = await buildMcpNoteReadModel(repository, noteId);
    const supportedNames = ELEMENT_DESCRIPTORS.filter(
      (descriptor) => descriptor.externalSummary === 'supported',
    )
      .map((descriptor) => descriptor.name)
      .sort();
    const summarizedKinds = [
      ...new Set(
        note.elements
          .map((element) => element.kind)
          .filter((kind) => kind !== 'unknown' && kind !== 'stroke-group'),
      ),
    ].sort();

    expect(summarizedKinds).toEqual(supportedNames);
  });

  // A note can hold hundreds of strokes, so anything the model cannot act on is
  // pure context cost. Exact equality here is the point: it fails if per-stroke
  // ids, styles or wrapper objects creep back in.
  it('collapses every stroke into one group, at one-decimal precision', async () => {
    const { repository, noteId } = await createRepositoryNote();

    const note = await buildMcpNoteReadModel(repository, noteId);

    expect(note.elements[5]).toEqual({
      kind: 'stroke-group',
      reader: 'read_strokes',
      count: 2,
      bounds: { x: 9.9, y: 43.2, width: 112.6, height: 169.3 },
      blocks: null,
    });
  });

  it('reads full page-frame markdown by id', async () => {
    const { repository, noteId, pageFrameId } = await createRepositoryNote();

    const frame = await readMcpPageFrame(repository, noteId, pageFrameId);

    expect(frame.displayName).toBe('Main Frame');
    expect(frame.markdown).toContain('# Heading');
    expect(frame.plainText).toBe('Heading\nFrame body');
  });

  it('reads targeted non-page-frame elements', async () => {
    const { repository, noteId } = await createRepositoryNote();

    await expect(
      readMcpElement(repository, noteId, ids.text),
    ).resolves.toMatchObject({
      text: 'Floating text',
    });
    await expect(
      readMcpElement(repository, noteId, ids.latex),
    ).resolves.toMatchObject({
      latex: 'E = mc^2',
    });
    await expect(
      readMcpElement(repository, noteId, ids.pdf),
    ).resolves.toMatchObject({
      fileName: 'Paper.pdf',
      textAvailable: false,
    });
  });

  it('reads extracted PDF text per page, and none for a PDF without a text layer', async () => {
    const extracted = await createRepositoryNote(['Page one', '']);
    await expect(
      readMcpElement(extracted.repository, extracted.noteId, ids.pdf),
    ).resolves.toMatchObject({
      textAvailable: true,
      pageTexts: ['Page one', ''],
    });

    const scanned = await createRepositoryNote(['', ' ']);
    await expect(
      readMcpElement(scanned.repository, scanned.noteId, ids.pdf),
    ).resolves.toMatchObject({ textAvailable: false });
  });

  it('reads the full note model in one pass', async () => {
    const { repository, noteId, pageFrameId } = await createRepositoryNote();

    const full = await readMcpNoteFull(repository, noteId);

    expect(full.pageFrames).toEqual([
      expect.objectContaining({
        pageFrameId,
        markdown: expect.stringContaining('Frame body'),
      }),
    ]);
    expect(full.pageFrames[0]).not.toHaveProperty('plainText');
    expect(full.canvasTexts).toEqual([
      expect.objectContaining({ elementId: ids.text, text: 'Floating text' }),
    ]);
    expect(full.latexBlocks).toEqual([
      expect.objectContaining({ elementId: ids.latex, latex: 'E = mc^2' }),
    ]);
  });
});
