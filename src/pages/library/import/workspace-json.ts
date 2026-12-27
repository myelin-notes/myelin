import { parseNoteLinkTarget } from '@myelin/editor/note/link-target';
import {
  isCanvasFileType,
  NOTE_FILE_TYPE,
} from '@myelin/editor/sync/repo/file-types';
import { Logger } from '@myelin/shared/logger';
import type { PickedFolder } from '@/lib/folder-picker';
import { createFolderReader, type FolderReader } from '@/lib/folder-reader';
import {
  type FileType,
  getFileTypeForName,
  type NativeRepository,
  type VFSNodeId,
} from '@/lib/sync';
import { MAX_PEN_PRESETS } from '@/lib/sync/repo/config';
import { normalizeCustomColor } from '@/lib/sync/repo/shared';
import {
  CUSTOM_COLOR_TOOLS,
  type NodeMetaJson,
  WORKSPACE_JSON_FILE,
  WORKSPACE_JSON_VERSION,
  type WorkspaceJson,
} from '@/pages/library/export/workspace-json-format';
import type { ImportProgress } from './dialog';
import { importStoragePath } from './files';
import {
  createImportedFolders,
  getImportParentId,
  getPathBasename,
} from './import-tree';
import {
  type AnyNoteJson,
  canvasFromNoteJson,
  type NoteIdResolver,
  parseNoteJson,
} from './note-json';

const logger = new Logger('WorkspaceJsonImport');

const JSON_EXTENSION_RE = /\.json$/i;

export interface ImportWorkspaceJsonResult {
  rootFolderId: VFSNodeId;
  notesImported: number;
  mediaImported: number;
  skippedFiles: number;
}

export interface ImportWorkspaceJsonOptions {
  repository: NativeRepository;
  parentId: VFSNodeId | null;
  /** Selected workspace folder, or an absolute path on desktop. */
  dirPath: string | PickedFolder;
  /** Name for the created root folder; defaults to the picked folder's name. */
  rootName?: string;
  /** Pre-scanned result to avoid re-walking the directory. */
  scanned?: ScannedWorkspace;
  onProgress?: (progress: ImportProgress) => void;
}

interface ScannedNote {
  sourcePath: string;
  folderPath: string;
}

interface ScannedMedia {
  sourcePath: string;
  folderPath: string;
  name: string;
  fileType: FileType;
}

export interface ScannedWorkspace {
  /** Relative folder paths, including empty folders, '/'-separated. */
  folderPaths: Set<string>;
  notes: ScannedNote[];
  media: ScannedMedia[];
  /** The {@link WORKSPACE_JSON_FILE}; null for exports that predate it. */
  workspacePath: string | null;
  skippedFiles: number;
}

export function getPathName(path: string | PickedFolder): string {
  if (typeof path !== 'string') {
    return path.kind === 'scoped'
      ? path.handle.name || 'Workspace'
      : getPathName(path.path);
  }
  return getPathBasename(path, 'Workspace');
}

async function scanDirectory(
  reader: FolderReader,
  sourcePath: string,
  relativeSegments: string[],
  scanned: ScannedWorkspace,
): Promise<void> {
  const entries = await reader.readDir(sourcePath);

  for (const entry of entries) {
    if (
      entry.name === WORKSPACE_JSON_FILE &&
      entry.isFile &&
      relativeSegments.length === 0
    ) {
      scanned.workspacePath = await reader.join(sourcePath, entry.name);
      continue;
    }
    if (entry.name.startsWith('.') || entry.isSymlink) {
      if (entry.isSymlink) {
        scanned.skippedFiles += 1;
      }
      continue;
    }

    const childPath = await reader.join(sourcePath, entry.name);
    const childSegments = [...relativeSegments, entry.name];

    if (entry.isDirectory) {
      scanned.folderPaths.add(childSegments.join('/'));
      await scanDirectory(reader, childPath, childSegments, scanned);
      continue;
    }

    if (!entry.isFile) {
      scanned.skippedFiles += 1;
      continue;
    }

    const folderPath = relativeSegments.join('/');
    if (JSON_EXTENSION_RE.test(entry.name)) {
      scanned.notes.push({ sourcePath: childPath, folderPath });
      continue;
    }

    const fileType = getFileTypeForName(entry.name);
    if (fileType && !isCanvasFileType(fileType)) {
      scanned.media.push({
        sourcePath: childPath,
        folderPath,
        name: entry.name,
        fileType,
      });
      continue;
    }

    scanned.skippedFiles += 1;
  }
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function isColor(value: unknown): boolean {
  return typeof value === 'string' && normalizeCustomColor(value) !== null;
}

// Rejects anything the repository would throw on mid-import, which would roll back the whole
// import. Timestamps are checked where they are applied, since notes carry their own.
function parseWorkspace(raw: string, sourcePath: string): WorkspaceJson {
  const workspace = JSON.parse(raw) as WorkspaceJson;
  if (workspace.version !== WORKSPACE_JSON_VERSION) {
    throw new Error(
      `Unsupported workspace version ${workspace.version} in ${sourcePath}`,
    );
  }
  const valid =
    [
      ...Object.values(workspace.folders),
      ...Object.values(workspace.media),
    ].every(
      (meta) =>
        isStringArray(meta.tags) &&
        (meta.color === undefined || isColor(meta.color)),
    ) &&
    CUSTOM_COLOR_TOOLS.every(
      (tool) =>
        Array.isArray(workspace.customColors[tool]) &&
        workspace.customColors[tool].every(isColor),
    ) &&
    workspace.penPresets.every(
      (preset) =>
        (preset.tool === 'pen' || preset.tool === 'highlighter') &&
        isColor(preset.color) &&
        Number.isFinite(preset.size) &&
        (preset.lineStyle === undefined ||
          preset.lineStyle === 'solid' ||
          preset.lineStyle === 'dashed'),
    ) &&
    isStringArray(workspace.tagRegistry);
  if (!valid) {
    throw new Error(`Malformed workspace metadata in ${sourcePath}`);
  }
  return workspace;
}

async function restoreNodeMeta(
  repository: NativeRepository,
  nodeId: VFSNodeId,
  meta: NodeMetaJson,
): Promise<void> {
  if (meta.tags.length > 0) {
    await repository.setTags(nodeId, meta.tags);
  }
  if (meta.color) {
    await repository.setFolderColor(nodeId, meta.color);
  }
}

// Merges into the destination's settings, which are kept; presets stop at the cap.
async function mergeWorkspaceSettings(
  repository: NativeRepository,
  workspace: WorkspaceJson,
): Promise<void> {
  for (const tool of CUSTOM_COLOR_TOOLS) {
    for (const color of workspace.customColors[tool]) {
      await repository.addCustomColor(color, tool);
    }
  }
  await repository.addRegistryTags(workspace.tagRegistry);
  let presets = await repository.getPenPresets();
  for (const { tool, color, size, lineStyle } of workspace.penPresets) {
    if (presets.length >= MAX_PEN_PRESETS) {
      break;
    }
    presets = await repository.addPenPreset({
      tool,
      color,
      size,
      lineStyle: lineStyle ?? 'solid',
    });
  }
}

interface PreparedNote {
  note: AnyNoteJson;
  nodeId: VFSNodeId;
  /** Name links target this note by, before any uniqueness renaming. */
  baseName: string;
  /** '/'-separated source folder path, used to key path-qualified links. */
  folderPath: string;
}

async function createImportedNote({
  note,
  repository,
  parentId,
  folderPath,
  fallbackName,
}: {
  note: AnyNoteJson;
  repository: NativeRepository;
  parentId: VFSNodeId | null;
  folderPath: string;
  fallbackName: string;
}): Promise<PreparedNote> {
  const baseName = note.name?.trim() || fallbackName;
  const name = await repository.getUniqueFileName(baseName, parentId);
  const nodeId = await repository.createFile(name, NOTE_FILE_TYPE, parentId);
  return { note, nodeId, baseName, folderPath };
}

async function writeImportedNote(
  repository: NativeRepository,
  { note, nodeId }: PreparedNote,
  resolveNoteId: NoteIdResolver,
): Promise<void> {
  await repository.writeFileBytes(
    nodeId,
    await canvasFromNoteJson(repository, note, resolveNoteId),
  );
  if (note.tags?.length > 0) {
    await repository.setTags(nodeId, note.tags);
  }
}

// Mirrors the live resolver ({@link parseNoteLinkTarget}): path-qualified titles match on the
// source folder path, bare titles on note name (first import wins on collision).
function createImportNoteLinkResolver(
  prepared: readonly PreparedNote[],
): NoteIdResolver {
  const byPath = new Map<string, VFSNodeId>();
  const byName = new Map<string, VFSNodeId>();
  for (const { nodeId, baseName, folderPath } of prepared) {
    const path = folderPath ? `${folderPath}/${baseName}` : baseName;
    if (!byPath.has(path)) {
      byPath.set(path, nodeId);
    }
    if (!byName.has(baseName)) {
      byName.set(baseName, nodeId);
    }
  }

  return (title) => {
    const parsed = parseNoteLinkTarget(title);
    if (!parsed) {
      return null;
    }
    const match = parsed.isPath
      ? byPath.get(parsed.path)
      : byName.get(parsed.noteName);
    return match ?? null;
  };
}

export async function scanWorkspaceJson(
  dirPath: string | PickedFolder,
): Promise<ScannedWorkspace> {
  const scanned: ScannedWorkspace = {
    folderPaths: new Set(),
    notes: [],
    media: [],
    workspacePath: null,
    skippedFiles: 0,
  };
  const reader = createFolderReader(dirPath);
  await scanDirectory(reader, reader.root, [], scanned);
  return scanned;
}

export async function importWorkspaceJson({
  repository,
  parentId,
  dirPath,
  rootName = getPathName(dirPath),
  scanned: preScanned,
  onProgress,
}: ImportWorkspaceJsonOptions): Promise<ImportWorkspaceJsonResult> {
  const reader = createFolderReader(dirPath);
  const scanned = preScanned ?? (await scanWorkspaceJson(dirPath));

  if (scanned.notes.length === 0 && scanned.media.length === 0) {
    throw new Error('No JSON notes or media found in the selected folder.');
  }

  let rootFolderId: VFSNodeId | null = null;
  let current = 0;
  let notesImported = 0;
  let mediaImported = 0;
  let failedFiles = 0;
  const total = scanned.notes.length + scanned.media.length;

  // Bad metadata costs only the metadata: the notes and media still import.
  let workspace: WorkspaceJson | null = null;
  if (scanned.workspacePath) {
    try {
      workspace = parseWorkspace(
        await reader.readTextFile(scanned.workspacePath),
        scanned.workspacePath,
      );
    } catch (error) {
      failedFiles += 1;
      logger.warn('Skipping workspace metadata that failed to parse', {
        path: scanned.workspacePath,
        error,
      });
    }
  }
  // Maps, not the parsed records, so a folder named e.g. "constructor" can't hit the prototype.
  const folderMeta = new Map(Object.entries(workspace?.folders ?? {}));
  const mediaMeta = new Map(Object.entries(workspace?.media ?? {}));
  // Restored last, since tag, color and content writes all reset `modifiedAt`.
  const timestamps = new Map<
    VFSNodeId,
    { createdAt: number; modifiedAt: number }
  >();

  // Every folder and note lands on one manifest, saved once when the batch closes. Fatal setup
  // aborts and rolls back; per-file failures are isolated so one bad file can't discard the rest.
  try {
    await repository.batchMetadataWrites(async () => {
      const root = await repository.createFolder(rootName, parentId);
      rootFolderId = root;
      const folderIds = await createImportedFolders(
        repository,
        root,
        scanned.folderPaths,
      );
      for (const [path, folderId] of folderIds) {
        const meta = folderMeta.get(path);
        if (meta) {
          await restoreNodeMeta(repository, folderId, meta);
          timestamps.set(folderId, meta);
        }
      }
      if (workspace) {
        await mergeWorkspaceSettings(repository, workspace);
      }

      // Two passes: create every file first so note-link ids can be remapped to the new nodes (links
      // may point forward), then rebuild content.
      const prepared: PreparedNote[] = [];
      for (const file of scanned.notes) {
        const fallbackName =
          file.sourcePath
            .replace(/\\/g, '/')
            .split('/')
            .pop()
            ?.replace(JSON_EXTENSION_RE, '') || 'Untitled';
        try {
          const note = parseNoteJson(
            await reader.readTextFile(file.sourcePath),
            file.sourcePath,
          );
          prepared.push(
            await createImportedNote({
              note,
              repository,
              parentId: getImportParentId(root, folderIds, file.folderPath),
              folderPath: file.folderPath,
              fallbackName,
            }),
          );
        } catch (error) {
          // Notes that fail to create never reach pass 2, so advance progress
          // here to keep the counter reaching `total` (pass 2 reports the rest).
          failedFiles += 1;
          onProgress?.({ current: ++current, total, fileName: fallbackName });
          logger.warn('Skipping note that failed to import', {
            path: file.sourcePath,
            error,
          });
        }
      }

      const resolveNoteId = createImportNoteLinkResolver(prepared);
      for (const preparedNote of prepared) {
        onProgress?.({
          current: ++current,
          total,
          fileName: preparedNote.baseName,
        });
        try {
          await writeImportedNote(repository, preparedNote, resolveNoteId);
          timestamps.set(preparedNote.nodeId, preparedNote.note);
          notesImported += 1;
        } catch (error) {
          failedFiles += 1;
          logger.warn('Skipping note that failed to rebuild', {
            nodeId: preparedNote.nodeId,
            error,
          });
          // Left in place it would be a blank note under the name of the one that failed.
          await repository.deleteNode(preparedNote.nodeId);
        }
      }

      for (const file of scanned.media) {
        onProgress?.({ current: ++current, total, fileName: file.name });
        try {
          const mediaId = await importStoragePath({
            path: file.sourcePath,
            name: file.name,
            fileType: file.fileType,
            parentId: getImportParentId(root, folderIds, file.folderPath),
            repository,
            reader,
          });
          const meta = mediaMeta.get(
            file.folderPath ? `${file.folderPath}/${file.name}` : file.name,
          );
          if (meta) {
            await restoreNodeMeta(repository, mediaId, meta);
            timestamps.set(mediaId, meta);
          }
          mediaImported += 1;
        } catch (error) {
          failedFiles += 1;
          logger.warn('Skipping media that failed to import', {
            path: file.sourcePath,
            error,
          });
        }
      }
    });
  } catch (error) {
    logger.error('Failed to import workspace JSON', error, {
      dirPath,
      rootFolderId,
    });
    if (rootFolderId) {
      await repository.deleteNode(rootFolderId).catch((deleteError) => {
        logger.error('Failed to clean up failed JSON import', deleteError, {
          rootFolderId,
        });
      });
    }
    throw error;
  }

  if (rootFolderId === null) {
    throw new Error('Workspace import did not create a root folder.');
  }

  return {
    rootFolderId,
    notesImported,
    mediaImported,
    skippedFiles: scanned.skippedFiles + failedFiles,
  };
}
