import {
  type CanvasDocument,
  type CanvasRecord,
  InkRecord,
  mediaDigest,
  mediaReferences,
} from '@myelin/editor/canvas-core';
import { getElementDescriptor } from '@myelin/editor/elements/element-descriptors';
import { ElementType } from '@myelin/editor/elements/element-type';
import { isCanvasFileType } from '@myelin/editor/sync/repo/file-types';
import { Logger } from '@myelin/shared/logger';
import type { PickedFolder } from '@/lib/folder-picker';
import type { NativeRepository, VFSFileNode, VFSNode } from '@/lib/sync';
import { withSavedCanvas } from '@/lib/sync/open-canvas';
import {
  BYTES_MARKER,
  base64EncodeBytes,
  type EncodedBytes,
  NOTE_JSON_VERSION,
  type NodeMetaJson,
  type NoteJson,
  WORKSPACE_JSON_FILE,
  WORKSPACE_JSON_VERSION,
  type WorkspaceJson,
} from './workspace-json-format';
import {
  type ExportPlan,
  type ExportProgress,
  type PlannedFile,
  planFolder,
  sanitizeName,
  type VaultFileEntry,
} from './workspace-plan';
import { writeVault } from './write-vault';

const logger = new Logger('WorkspaceJsonExport');

export interface ExportWorkspaceJsonResult {
  vaultPath: string;
  notesExported: number;
  filesCopied: number;
  /** Names of the notes that cannot be opened and were left out. */
  unreadable: string[];
}

export interface ExportWorkspaceJsonOptions {
  repository: NativeRepository;
  /** Selected destination; the export is created as a subfolder. */
  destDir: PickedFolder;
  /** Name of the root folder created under {@link destDir}. */
  exportName: string;
  onProgress?: (progress: ExportProgress) => void;
}

const encodeBytes = (bytes: Uint8Array): EncodedBytes => ({
  [BYTES_MARKER]: base64EncodeBytes(bytes),
});

/** An element as readable JSON. Files it shows are named by their key in {@link NoteJson.media}. */
function contentOf(
  document: CanvasDocument,
  element: CanvasRecord,
): Record<string, unknown> {
  const content: Record<string, unknown> = {
    id: element.id,
    type: getElementDescriptor(element.type)?.name,
  };
  for (const [key, value] of Object.entries(element.fields)) {
    content[key] = value instanceof Uint8Array ? mediaDigest(value) : value;
  }
  if (element instanceof InkRecord) {
    content.color = element.get('color');
    content.size = element.get('size');
    // x, y and radius of each point, and 0 where a line starts.
    content.points = [...element.samples()];
  }
  if (element.type === ElementType.PAGE_FRAME) {
    content.content = document.page(element.id).doc.toJSON();
  }
  return content;
}

/** A canvas note as a JSON document. */
export async function noteJson(
  repository: NativeRepository,
  node: VFSFileNode,
): Promise<string> {
  return withSavedCanvas(repository, node.id, async ({ document, media }) => {
    const canvas = document.encode();
    const files: NoteJson['media'] = {};
    for (const digest of mediaReferences(canvas)) {
      const bytes = await media.load(digest);
      if (bytes) {
        files[digest] = encodeBytes(bytes);
      }
    }
    const note: NoteJson = {
      version: NOTE_JSON_VERSION,
      name: node.name,
      fileType: node.fileType,
      tags: node.tags,
      createdAt: node.createdAt,
      modifiedAt: node.modifiedAt,
      canvas: encodeBytes(canvas),
      media: files,
      contents: document.elements.map((element) =>
        contentOf(document, element),
      ),
    };
    return `${JSON.stringify(note, null, 2)}\n`;
  });
}

function nodeMeta(node: VFSNode): NodeMetaJson {
  return {
    tags: node.tags,
    createdAt: node.createdAt,
    modifiedAt: node.modifiedAt,
    color: node.type === 'folder' ? node.color : undefined,
  };
}

async function workspaceJson(
  repository: NativeRepository,
  plan: ExportPlan,
  media: Record<string, NodeMetaJson>,
): Promise<string> {
  const [pen, highlighter, text, folder, penPresets, tagRegistry] =
    await Promise.all([
      repository.getCustomColors('pen'),
      repository.getCustomColors('highlighter'),
      repository.getCustomColors('text'),
      repository.getCustomColors('folder'),
      repository.getPenPresets(),
      repository.getRegistryTags(),
    ]);
  const workspace: WorkspaceJson = {
    version: WORKSPACE_JSON_VERSION,
    folders: Object.fromEntries(
      plan.folders.map((planned) => [planned.path, nodeMeta(planned.node)]),
    ),
    media,
    customColors: { pen, highlighter, text, folder },
    penPresets: penPresets.map(({ tool, color, size, lineStyle }) => ({
      tool,
      color,
      size,
      lineStyle,
    })),
    tagRegistry,
  };
  return `${JSON.stringify(workspace, null, 2)}\n`;
}

/** Build the JSON body / source path a single file contributes, or null to skip. */
async function buildFileEntry(
  repository: NativeRepository,
  file: PlannedFile,
): Promise<{ entry: VaultFileEntry; isNote: boolean } | null> {
  const relPath = [...file.segments, file.fileName].join('/');

  if (isCanvasFileType(file.node.fileType)) {
    return {
      entry: { relPath, text: await noteJson(repository, file.node) },
      isNote: true,
    };
  }

  // Standalone media is mirrored on disk, so the Rust side copies the stored
  // bytes directly from this path (matching the Obsidian vault export).
  const sourcePath = await repository.getStoredAbsolutePath(file.node.id);
  if (!sourcePath) {
    logger.warn('Skipping file with no stored path', {
      nodeId: file.node.id,
      name: file.node.name,
    });
    return null;
  }
  return { entry: { relPath, copyFrom: sourcePath }, isNote: false };
}

export async function exportWorkspaceJson({
  repository,
  destDir,
  exportName,
  onProgress,
}: ExportWorkspaceJsonOptions): Promise<ExportWorkspaceJsonResult> {
  const plan: ExportPlan = { folders: [], files: [] };
  await planFolder(repository, null, [], plan, 'json');

  const entries: VaultFileEntry[] = [];
  const media: Record<string, NodeMetaJson> = {};
  const unreadable: string[] = [];
  let notesExported = 0;
  let filesCopied = 0;
  const total = plan.files.length;
  let current = 0;

  for (const file of plan.files) {
    onProgress?.({ current: ++current, total, name: file.node.name });
    let built: Awaited<ReturnType<typeof buildFileEntry>>;
    try {
      built = await buildFileEntry(repository, file);
    } catch (error) {
      logger.error('Could not export a file', error, { nodeId: file.node.id });
      unreadable.push(file.node.name);
      continue;
    }
    if (!built) {
      continue;
    }
    entries.push(built.entry);
    if (built.isNote) {
      notesExported += 1;
    } else {
      media[built.entry.relPath] = nodeMeta(file.node);
      filesCopied += 1;
    }
  }
  entries.push({
    relPath: WORKSPACE_JSON_FILE,
    text: await workspaceJson(repository, plan, media),
  });

  // Reuses the Obsidian vault writer: it creates the folders, writes `text`
  // files and copies `copyFrom` media into the user-picked destination.
  const vaultPath = await writeVault({
    destDir,
    vaultName: sanitizeName(exportName) || 'Workspace',
    folders: plan.folders.map((folder) => folder.path),
    files: entries,
  });

  return { vaultPath, notesExported, filesCopied, unreadable };
}
