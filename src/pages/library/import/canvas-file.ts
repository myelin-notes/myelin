import type { CanvasDocument } from '@myelin/editor/canvas-core';
import { NOTE_FILE_TYPE } from '@myelin/editor/sync/repo/file-types';
import { Logger } from '@myelin/shared/logger';
import type { NativeRepository, VFSNodeId } from '@/lib/sync';
import { buildCanvas } from '@/lib/sync/open-canvas';

const logger = new Logger('CanvasFileImport');

export async function createCanvasFile({
  repository,
  parentId,
  title,
  label,
  build,
}: {
  repository: NativeRepository;
  parentId: VFSNodeId | null;
  /** Base name; uniquified against `parentId` before the node is created. */
  title: string;
  /** Names the source in log messages, e.g. 'Markdown'. */
  label: string;
  build: (document: CanvasDocument) => void | Promise<void>;
}): Promise<VFSNodeId> {
  try {
    const name = await repository.getUniqueFileName(title, parentId);
    const bytes = await buildCanvas(repository, build);
    return await repository.createFile(name, NOTE_FILE_TYPE, parentId, bytes);
  } catch (error) {
    logger.error(`Failed to import ${label}`, error, { title });
    throw error;
  }
}
