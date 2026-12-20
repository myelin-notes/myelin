import { describe, expect, it } from 'vitest';
import { ELEMENT_DESCRIPTORS } from '@myelin/editor/elements/element-descriptors';
import { ElementType } from '@myelin/editor/elements/element-type';
import { addMarkdownPageFrameToYDoc } from '@myelin/editor/page-frame/markdown/import';
import { YDocManager } from '@myelin/editor/ydoc-manager';
import { TestRepository } from '@/test/test-repository';
import {
  buildMcpNoteReadModel,
  readMcpElement,
  readMcpNoteFull,
  readMcpPageFrame,
} from './read-model';

async function createRepositoryNote(pdfText?: string[]) {
  const repository = new TestRepository();
  await repository.initialize();
  const ydoc = new YDocManager();
  const pageFrameId = await addMarkdownPageFrameToYDoc(
    ydoc,
    '# Heading\n\nFrame body',
    { displayName: 'Main Frame' },
  );
  ydoc.createElementMap(ElementType.TEXT, 'text-1', {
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
  ydoc.createElementMap(ElementType.IMAGE, 'image-1', {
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
  ydoc.createElementMap(ElementType.PDF, 'pdf-1', {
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
  ydoc.createElementMap(ElementType.LATEX, 'latex-1', {
    offsetX: 80,
    offsetY: 90,
    scaleX: 1,
    scaleY: 1,
    latex: 'E = mc^2',
  });
  ydoc.createElementMap(ElementType.STROKE, 'stroke-1', {
    // Fractional offsets so the summarized bounds exercise coordinate rounding.
    offsetX: 12.3456789,
    offsetY: 45.6789,
    scaleX: 1,
    scaleY: 1,
    points: [0, 0, 0.5, 10, 10, 0.6, 20, 10, 0.7],
    color: '#000000',
    size: 5,
  });
  ydoc.createElementMap(ElementType.STROKE, 'stroke-2', {
    offsetX: 100,
    offsetY: 200,
    scaleX: 1,
    scaleY: 1,
    points: [0, 0, 0.5, 10, 10, 0.6, 20, 10, 0.7],
    color: '#000000',
    size: 5,
  });
  ydoc.createElementMap(999 as ElementType, 'unknown-1', {
    offsetX: 100,
    offsetY: 110,
    custom: 'value',
  });
  ydoc.createElementMap(ElementType.SHAPE, 'shape-1', {});
  ydoc.createElementMap(ElementType.AUDIO, 'audio-1', {});
  ydoc.createElementMap(ElementType.CODE_OUTPUT, 'code-output-1', {});
  ydoc.createElementMap(ElementType.WIDGET, 'widget-1', {
    offsetX: 10,
    offsetY: 20,
    html: '<p>hi</p>',
    width: 300,
    height: 200,
  });

  const noteId = await repository.createFile(
    'MCP Note',
    'mcanvas',
    null,
    ydoc.encodeState(),
  );

  return { repository, noteId, pageFrameId };
}

describe('MCP read model', () => {
  it('extracts staged note inventory from a canvas note', async () => {
    const { repository, noteId } = await createRepositoryNote();

    const note = await buildMcpNoteReadModel(repository, noteId);

    expect(note.note.title).toBe('MCP Note');
    expect(note.elements.map((element) => element.kind)).toEqual([
      'page-frame',
      'text',
      'image',
      'pdf',
      'latex',
      'stroke-group',
      'unknown',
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
    expect(note.elements[1]).toMatchObject({
      kind: 'text',
      text: 'Floating text',
    });
    expect(note.elements[3]).toMatchObject({
      kind: 'pdf',
      fileName: 'Paper.pdf',
      pageCount: 2,
      textAvailable: false,
    });
    expect(
      note.elements
        .filter((element) => element.kind === 'unknown')
        .map((element) => element.id),
    ).toEqual(['unknown-1', 'shape-1', 'audio-1', 'code-output-1']);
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
      bounds: { x: 9.8, y: 43.2, width: 112.7, height: 169.3 },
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
      readMcpElement(repository, noteId, 'text-1'),
    ).resolves.toMatchObject({
      text: 'Floating text',
    });
    await expect(
      readMcpElement(repository, noteId, 'latex-1'),
    ).resolves.toMatchObject({
      latex: 'E = mc^2',
    });
    await expect(
      readMcpElement(repository, noteId, 'pdf-1'),
    ).resolves.toMatchObject({
      fileName: 'Paper.pdf',
      textAvailable: false,
    });
  });

  it('reads extracted PDF text per page, and none for a PDF without a text layer', async () => {
    const extracted = await createRepositoryNote(['Page one', '']);
    await expect(
      readMcpElement(extracted.repository, extracted.noteId, 'pdf-1'),
    ).resolves.toMatchObject({
      textAvailable: true,
      pageTexts: ['Page one', ''],
    });

    const scanned = await createRepositoryNote(['', ' ']);
    await expect(
      readMcpElement(scanned.repository, scanned.noteId, 'pdf-1'),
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
      expect.objectContaining({ elementId: 'text-1', text: 'Floating text' }),
    ]);
    expect(full.latexBlocks).toEqual([
      expect.objectContaining({ elementId: 'latex-1', latex: 'E = mc^2' }),
    ]);
  });
});
