import { ElementType } from '@myelin/editor/elements/element-type';
import {
  normalizePageFrameDisplayName,
  PAGE_HEIGHT,
  PAGE_WIDTH,
} from '@myelin/editor/elements/page-frame-constants';
import { NOTE_FILE_TYPE } from '@myelin/editor/sync/repo/file-types';
import { UserPrefs } from '@myelin/editor/user-prefs';
import type { NativeRepository, VFSNodeId } from '@/lib/sync';
import { buildCanvas } from '@/lib/sync/open-canvas';

export async function createBlankCanvasFile(
  repository: NativeRepository,
  name: string,
  parentId: VFSNodeId | null,
  initialPageFrameName?: string | null,
): Promise<VFSNodeId> {
  const bytes = await buildCanvas(repository, (document) => {
    document.add(ElementType.PAGE_FRAME, crypto.randomUUID(), {
      offsetX: 425,
      offsetY: 110,
      scaleX: 1,
      scaleY: 1,
      displayName: normalizePageFrameDisplayName(initialPageFrameName),
      pageWidth: PAGE_WIDTH,
      pageHeight: PAGE_HEIGHT,
      pageLayout: UserPrefs.get('defaultPageLayout'),
    });
  });
  return repository.createFile(name, NOTE_FILE_TYPE, parentId, bytes);
}
