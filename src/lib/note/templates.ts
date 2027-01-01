import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { ElementType } from '@myelin/editor/elements/element-type';
import { rewritePage } from '@myelin/editor/page-frame/markdown/import';
import { schema } from '@myelin/editor/page-frame/pm/schema';
import { getPlatform } from '@myelin/editor/platform';
import {
  isCanvasFileType,
  NOTE_FILE_TYPE,
} from '@myelin/editor/sync/repo/file-types';
import type { NativeRepository, VFSFileNode, VFSNodeId } from '@/lib/sync';
import { withSavedCanvas } from '@/lib/sync/open-canvas';
import { isTemplatesRoot } from '@/lib/sync/repo/shared';
import { noteJson } from '@/pages/library/export/workspace-json';
import { createBlankCanvasFile } from './create';
import { renderTemplateFields } from './name-pattern';

export const TEMPLATE_EXTENSION = '.myelin-template';

/** A copy of the canvas, in the current format also when the canvas itself is not converted yet. */
async function canvasBytes(
  repository: NativeRepository,
  id: VFSNodeId,
): Promise<Uint8Array | null> {
  const node = await repository.getNode(id);
  const bytes = await repository.readFileBytes(id);
  const legacy = node?.type === 'file' && node.fileType !== NOTE_FILE_TYPE;
  return bytes && legacy ? repository.convertLegacyCanvas(bytes) : bytes;
}

/** Falls back to a blank canvas when `templateId` is null or no longer exists. */
export async function createCanvasFromTemplate(
  repository: NativeRepository,
  name: string,
  parentId: VFSNodeId | null,
  templateId: VFSNodeId | null,
): Promise<VFSNodeId> {
  const bytes = templateId ? await canvasBytes(repository, templateId) : null;
  if (!bytes) {
    return createBlankCanvasFile(repository, name, parentId);
  }
  const id = await repository.createFile(name, NOTE_FILE_TYPE, parentId, bytes);
  const tags = (await repository.getNode(templateId!))?.tags ?? [];
  if (tags.length > 0) {
    await repository.setTags(id, tags);
  }
  return id;
}

// Element fields holding user-visible text: text boxes (`text`, plus `richText` PM JSON) and flags.
const FIELD_KEYS = new Set(['text', 'label']);

function fillJson(value: unknown, fill: (text: string) => string): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => fillJson(item, fill));
  }
  // Plain objects only: binary fields stay untouched.
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        typeof item === 'string' && FIELD_KEYS.has(key)
          ? fill(item)
          : fillJson(item, fill),
      ]),
    );
  }
  return value;
}

function fillPage(node: PMNode, fill: (text: string) => string): PMNode {
  if (!node.isText) {
    return node.copy(
      Fragment.fromArray(node.children.map((child) => fillPage(child, fill))),
    );
  }
  const filled = fill(node.text ?? '');
  return filled === node.text ? node : schema.text(filled, node.marks);
}

/**
 * Replaces `{title}`, `{folder}`, `{date}` etc. in every text element with the note's current
 * name, its folder's name and `date`. Runs once the name is final, so a canvas created from a template keeps its tokens until
 * then. A no-op inside the templates folder, where tokens must survive.
 */
export async function fillTemplateFields(
  repository: NativeRepository,
  nodeId: VFSNodeId,
  locale: string,
  date = new Date(),
): Promise<void> {
  const node = await repository.getNode(nodeId);
  if (node?.type !== 'file' || !isCanvasFileType(node.fileType)) {
    return;
  }
  const parent = node.parentId ? await repository.getNode(node.parentId) : null;
  if (isTemplatesRoot(parent)) {
    return;
  }
  const fill = (text: string) =>
    renderTemplateFields(text, node.name, parent?.name ?? '', date, locale);
  await withSavedCanvas(repository, nodeId, async ({ document }) => {
    for (const element of document.elements) {
      const locked = element.get('locked') === true;
      if (locked) {
        element.write({ locked: false });
      }
      const { fields } = element;
      const filled = Object.fromEntries(
        Object.entries(
          fillJson(fields, fill) as Record<string, unknown>,
        ).filter(
          ([key, value]) =>
            JSON.stringify(value) !== JSON.stringify(fields[key]),
        ),
      );
      if (Object.keys(filled).length > 0) {
        element.write(filled);
      }
      if (element.type === ElementType.PAGE_FRAME) {
        const { doc } = document.page(element.id);
        const next = fillPage(doc, fill);
        if (!next.eq(doc)) {
          rewritePage(document, element.id, next);
        }
      }
      if (locked) {
        element.write({ locked: true });
      }
    }
    const update = document.takeUpdate();
    if (update) {
      await repository.persistDocumentUpdate(nodeId, update);
    }
  });
}

export async function saveAsTemplate(
  repository: NativeRepository,
  canvas: VFSFileNode,
): Promise<void> {
  const bytes = await canvasBytes(repository, canvas.id);
  if (!bytes) {
    throw new Error(`Canvas has no stored content: ${canvas.id}`);
  }
  const rootId = await repository.ensureTemplatesRoot();
  const name = await repository.getUniqueFileName(canvas.name, rootId);
  await repository.createFile(name, NOTE_FILE_TYPE, rootId, bytes);
}

export async function exportTemplate(
  repository: NativeRepository,
  template: VFSFileNode,
): Promise<void> {
  await getPlatform().saveFile({
    suggestedName: `${template.name}${TEMPLATE_EXTENSION}`,
    filter: { name: 'Myelin template', extensions: ['myelin-template'] },
    data: noteJson(repository, template),
  });
}
