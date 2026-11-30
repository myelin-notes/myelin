import type { Node as PMNode } from 'prosemirror-model';
import { yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import * as Y from 'yjs';
import { ElementType } from '@myelin/editor/elements/element-type';
import {
  CONTENT_FORMAT_KEY,
  PAGE_FRAME_CONTENT_FORMAT,
} from '@myelin/editor/page-frame/content-format';
import { writeChangedBlocks } from '@myelin/editor/page-frame/markdown/import';
import type { VFSNodeId } from '@myelin/editor/sync/types';
import type { YDocManager } from '@myelin/editor/ydoc-manager';
import { Logger } from '@myelin/shared/logger';
import type { NoteSession } from '../session';
import { schemaV2 } from './schema-v2';
import { migrateDoc } from './transform';

const logger = new Logger('PageFrameMigration');

const MIGRATION_ORIGIN = 'page-frame-content-migration';

export interface PageFrameMigrationProgress {
  completed: number;
  total: number;
}

interface MigrationRepository {
  listNoteIndexItems(): Promise<Array<{ nodeId: VFSNodeId }>>;
  openSession(nodeId: VFSNodeId): Promise<NoteSession>;
}

/** Converts one frame in place. Returns whether it was below the current format. */
export function migratePageFrame(
  yMap: Y.Map<unknown>,
  fragment: Y.XmlFragment,
): boolean {
  const format = yMap.get(CONTENT_FORMAT_KEY);
  const from = typeof format === 'number' ? format : 1;
  if (from >= PAGE_FRAME_CONTENT_FORMAT) {
    return false;
  }
  const migrate = () => {
    stripFencesInPlace(fragment);
    if (fragment.length > 0) {
      // Read with the old schema: y-prosemirror deletes whatever its schema can't parse.
      const current = yXmlFragmentToProseMirrorRootNode(fragment, schemaV2);
      writeChangedBlocks(
        fragment,
        current,
        migrateDoc(current, from),
        sameJson,
      );
    }
    yMap.set(CONTENT_FORMAT_KEY, PAGE_FRAME_CONTENT_FORMAT);
  };
  if (fragment.doc) {
    fragment.doc.transact(migrate, MIGRATION_ORIGIN);
  } else {
    migrate();
  }
  return true;
}

const OPENING_FENCE_RE = /^```([^\s`]*)$/;

/**
 * Deletes code and math fence lines straight from the Y.XmlText. y-prosemirror's text diff would
 * replace the whole run when both ends change, and two devices migrating the same frame offline
 * would then each insert a copy. Deletes of the same characters merge to one.
 */
function stripFencesInPlace(parent: Y.XmlFragment | Y.XmlElement): void {
  for (const child of parent.toArray()) {
    if (!(child instanceof Y.XmlElement)) {
      continue;
    }
    if (child.nodeName === 'codeBlock' || child.nodeName === 'mathBlock') {
      const text = child.get(0);
      if (text instanceof Y.XmlText) {
        stripFenceLines(child, text);
      }
      continue;
    }
    stripFencesInPlace(child);
  }
}

function stripFenceLines(block: Y.XmlElement, text: Y.XmlText): void {
  const source = text.toString();
  const lines = source.split('\n');
  const isCode = block.nodeName === 'codeBlock';
  const opening = isCode ? lines[0].match(OPENING_FENCE_RE) : null;
  if (isCode ? !opening : lines[0] !== '$$') {
    return;
  }
  const closing = isCode
    ? lines.length > 1 && lines[lines.length - 1] === '```'
      ? lines.length - 1
      : -1
    : lines.indexOf('$$', 1);
  if (closing !== -1) {
    // With its preceding line break; the closing line is never the first.
    const start = lines.slice(0, closing).join('\n').length;
    text.delete(start, lines[closing].length + 1);
  }
  text.delete(0, Math.min(lines[0].length + 1, text.length));
  if (opening?.[1]) {
    block.setAttribute('language', opening[1]);
  }
}

function sameJson(current: PMNode, next: PMNode): boolean {
  return JSON.stringify(current.toJSON()) === JSON.stringify(next.toJSON());
}

export function migrateNoteDoc(ydoc: YDocManager): number {
  let migrated = 0;
  for (let index = 0; index < ydoc.elements.length; index++) {
    const yMap = ydoc.elements.get(index);
    const uuid = yMap.get('uuid');
    if (
      yMap.get('type') !== ElementType.PAGE_FRAME ||
      typeof uuid !== 'string'
    ) {
      continue;
    }
    if (migratePageFrame(yMap, ydoc.getXmlFragment(uuid))) {
      migrated++;
    }
  }
  return migrated;
}

/**
 * Brings every note in the repository to the current page-frame format. Notes that fail are
 * logged and returned, so the caller can retry them on the next launch.
 */
export async function migrateRepositoryPageFrames(
  repository: MigrationRepository,
  onProgress: (progress: PageFrameMigrationProgress) => void,
): Promise<VFSNodeId[]> {
  const notes = await repository.listNoteIndexItems();
  const failed: VFSNodeId[] = [];
  onProgress({ completed: 0, total: notes.length });
  for (const [index, { nodeId }] of notes.entries()) {
    let session: NoteSession | null = null;
    try {
      session = await repository.openSession(nodeId);
      // Migrate what the device already synced, so a frame converted elsewhere is left alone.
      await session.pull();
      if (migrateNoteDoc(session.ydoc) > 0) {
        await session.save();
      }
    } catch (error) {
      logger.error('Failed to migrate note page frames', error, { nodeId });
      failed.push(nodeId);
    } finally {
      await session?.close().catch(() => {});
    }
    onProgress({ completed: index + 1, total: notes.length });
  }
  return failed;
}
