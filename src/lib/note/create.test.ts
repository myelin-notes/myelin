import { describe, expect, it, vi } from 'vitest';
import { ElementType } from '@myelin/editor/elements/element-type';
import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
} from '@myelin/editor/elements/page-frame-constants';
import { testDocument } from '@myelin/editor/test/canvas-document';
import type { NativeRepository, VFSNodeId } from '@/lib/sync';
import { createBlankCanvasFile } from './create';

describe('createBlankCanvasFile', () => {
  it('creates a canvas containing its initial page frame', async () => {
    const createFile = vi.fn<NativeRepository['createFile']>(
      async () => 'note-1' as VFSNodeId,
    );
    const repository = { createFile } as unknown as NativeRepository;

    const id = await createBlankCanvasFile(
      repository,
      'Untitled Canvas',
      'folder-1',
    );

    expect(id).toBe('note-1');
    expect(createFile).toHaveBeenCalledTimes(1);
    const [name, fileType, parentId, bytes] = createFile.mock.calls[0];
    expect({ name, fileType, parentId }).toEqual({
      name: 'Untitled Canvas',
      fileType: 'myelin',
      parentId: 'folder-1',
    });
    expect(bytes).toBeInstanceOf(Uint8Array);
    if (!(bytes instanceof Uint8Array)) {
      throw new Error('Expected encoded canvas bytes');
    }
    const { elements } = testDocument(bytes);
    expect(elements).toHaveLength(1);
    expect(elements[0].type).toBe(ElementType.PAGE_FRAME);
    expect(elements[0].fields).toMatchObject({
      pageMargin: 48,
      offsetX: 425,
      offsetY: 110,
      scaleX: 1,
      scaleY: 1,
      displayName: 'Page Frame',
      pageWidth: PAGE_WIDTH,
      pageHeight: PAGE_HEIGHT,
      pageLayout: 'vertical',
    });
  });

  it('uses an initial page-frame name when one is provided', async () => {
    const createFile = vi.fn<NativeRepository['createFile']>(
      async () => 'note-1' as VFSNodeId,
    );
    const repository = { createFile } as unknown as NativeRepository;

    await createBlankCanvasFile(repository, 'Alpha Note', null, 'Details');

    const bytes = createFile.mock.calls[0]?.[3];
    if (!(bytes instanceof Uint8Array)) {
      throw new Error('Expected encoded canvas bytes');
    }
    const { elements } = testDocument(bytes);
    expect(elements[0].get('displayName')).toBe('Details');
  });
});
