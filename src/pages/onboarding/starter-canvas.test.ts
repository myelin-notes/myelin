import type { Node as PMNode } from 'prosemirror-model';
import { describe, expect, it, vi } from 'vitest';
import type { CanvasDocument } from '@myelin/editor/canvas-core';
import { ElementType } from '@myelin/editor/elements/element-type';
import en from '@myelin/editor/i18n/messages/en';
import { testDocument } from '@myelin/editor/test/canvas-document';
import type { NativeRepository, VFSNodeId } from '@/lib/sync';
import { createStarterCanvasFile } from './starter-canvas';

function buildCanvas() {
  const createFile = vi.fn<NativeRepository['createFile']>(
    async () => 'note-1' as VFSNodeId,
  );
  const repository = { createFile } as unknown as NativeRepository;
  return { createFile, repository };
}

async function encodedCanvas(): Promise<CanvasDocument> {
  const { createFile, repository } = buildCanvas();
  await createStarterCanvasFile(repository, 'Getting started', en);
  const bytes = createFile.mock.calls[0]?.[3];
  if (!(bytes instanceof Uint8Array)) {
    throw new Error('Expected encoded canvas bytes');
  }
  return testDocument(bytes);
}

describe('createStarterCanvasFile', () => {
  it('lays out a page frame plus free-floating text and LaTeX', async () => {
    const document = await encodedCanvas();
    const types = document.elements.map((element) => element.type);

    expect(types.filter((t) => t === ElementType.PAGE_FRAME)).toHaveLength(1);
    expect(types.filter((t) => t === ElementType.LATEX)).toHaveLength(1);
    expect(
      types.filter((t) => t === ElementType.TEXT).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('keeps the canvas elements clear of the page', async () => {
    const document = await encodedCanvas();
    const frame = document.elements.find(
      (element) => element.type === ElementType.PAGE_FRAME,
    )!;
    const frameRight =
      (frame.get('offsetX') as number) + (frame.get('pageWidth') as number);

    for (const element of document.elements) {
      if (element.type === ElementType.PAGE_FRAME) {
        continue;
      }
      expect(element.get('offsetX') as number).toBeGreaterThan(frameRight);
    }
  });

  it('fills the page frame with the blocks the onboarding step promises', async () => {
    const document = await encodedCanvas();
    const frame = document.elements.find(
      (element) => element.type === ElementType.PAGE_FRAME,
    )!;
    const { doc } = document.page(frame.id);

    const blocks: PMNode[] = [];
    doc.descendants((node) => {
      blocks.push(node);
    });
    const kinds = new Set(blocks.map((block) => block.type.name));
    for (const kind of [
      'codeBlock',
      'mathBlock',
      'table_row',
      'checkListItem',
    ]) {
      expect(kinds).toContain(kind);
    }
    expect(blocks.some((block) => block.attrs.language === 'mermaid')).toBe(
      true,
    );
    expect(blocks.some((block) => block.attrs.calloutType === 'tip')).toBe(
      true,
    );
  });

  it('keeps note-link syntax out of the page', async () => {
    // `[[…]]` inside a page frame wedges the editor: the note-link resolver
    // view re-dispatches forever when the link never resolves to a node. The
    // starter page describes the syntax in prose instead.
    const document = await encodedCanvas();
    const frame = document.elements.find(
      (element) => element.type === ElementType.PAGE_FRAME,
    )!;
    const { doc } = document.page(frame.id);

    expect(doc.textContent).not.toContain('[[');
    expect(document.noteLinks()).toEqual([]);
  });
});
