import { parseNoteLinkTarget } from '@myelin/editor/note/link-target';
import { NOTE_FILE_TYPE } from '@myelin/editor/sync/repo/file-types';
import {
  type FileType,
  getFileViewer,
  type NativeRepository,
  type VFSNodeId,
} from '@/lib/sync';
import type { TabStateController } from '@/lib/tabs/controller';
import type { TabTarget } from '@/lib/tabs/types';
import { createBlankCanvasFile } from './create';

export interface NoteRouteTarget {
  fileType: FileType;
  id: VFSNodeId;
  pageFrameName?: string | null;
  pageFrameId?: string | null;
  flagId?: string | null;
}

export interface NoteLinkRouteTarget {
  title: string;
  noteId: VFSNodeId | null;
  pageFrameId?: string | null;
}

function noteTargetToTabTarget(target: NoteRouteTarget): TabTarget {
  switch (getFileViewer(target.fileType)) {
    case 'canvas':
      return {
        type: 'canvas',
        id: target.id,
        pageFrameName: target.pageFrameName ?? null,
        pageFrameId: target.pageFrameId ?? null,
        flagId: target.flagId ?? null,
      };
    case 'csv':
      return { type: 'csv', id: target.id };
    case 'image':
      return {
        type: 'image',
        id: target.id,
        fileType: target.fileType,
      };
    case 'unsupported':
      return {
        type: 'unsupported',
        id: target.id,
        fileType: target.fileType,
      };
  }
}

export function openNote(
  controller: TabStateController,
  target: NoteRouteTarget,
  title: string | undefined,
): void {
  const tabTarget = noteTargetToTabTarget(target);
  const tabTitle = title ?? target.id;
  controller.openTab(tabTarget, tabTitle);
}

export async function openNoteLink(
  controller: TabStateController,
  repository: NativeRepository,
  currentNoteId: VFSNodeId,
  target: NoteLinkRouteTarget,
): Promise<void> {
  const parsedTarget = parseNoteLinkTarget(target.title);
  const noteTitle = parsedTarget?.path ?? target.title;
  let noteId = target.noteId;
  if (!noteId) {
    const currentNode = await repository.getNode(currentNoteId);
    const parentId = currentNode?.type === 'file' ? currentNode.parentId : null;
    noteId = await createBlankCanvasFile(
      repository,
      noteTitle,
      parentId,
      parsedTarget?.pageFrameName,
    );
  }

  openNote(
    controller,
    {
      fileType: NOTE_FILE_TYPE,
      id: noteId,
      pageFrameName: parsedTarget?.pageFrameName ?? null,
      pageFrameId: target.pageFrameId ?? null,
    },
    noteTitle,
  );
}
