import { Node as PMNode } from 'prosemirror-model';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import * as Y from 'yjs';
import { restoreCanvasStyleOverride } from '@myelin/editor/canvas-style';
import { ElementType } from '@myelin/editor/elements/element-type';
import { parseNoteLinkTarget } from '@myelin/editor/note/link-target';
import {
  CONTENT_FORMAT_KEY,
  PAGE_FRAME_CONTENT_FORMAT,
} from '@myelin/editor/page-frame/content-format';
import { schema } from '@myelin/editor/page-frame/pm/schema';
import { YDocManager } from '@myelin/editor/ydoc-manager';
import { Logger } from '@myelin/shared/logger';
import type { PickedFolder } from '@/lib/folder-picker';
import { createFolderReader, type FolderReader } from '@/lib/folder-reader';
import {
  type FileType,
  getFileTypeForName,
  type NativeRepository,
  type VFSNodeId,
} from '@/lib/sync';
import { schemaV2 } from '@/lib/sync/page-frame-migration/schema-v2';
import { migrateDoc } from '@/lib/sync/page-frame-migration/transform';
import { MAX_PEN_PRESETS } from '@/lib/sync/repo/config';
import { normalizeCustomColor } from '@/lib/sync/repo/shared';
import {
  BYTES_MARKER,
  base64DecodeBytes,
  CUSTOM_COLOR_TOOLS,
  isEncodedBytes,
  NOTE_JSON_VERSION,
  type NodeMetaJson,
  type NoteJson,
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

/** Convert a base64-marked binary back to bytes; otherwise recurse structurally. */
function decodeJsonValue(value: unknown): unknown {
  if (isEncodedBytes(value)) {
    return base64DecodeBytes(value[BYTES_MARKER]);
  }
  if (Array.isArray(value)) {
    return value.map(decodeJsonValue);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = decodeJsonValue(inner);
    }
    return out;
  }
  return value;
}

/** Resolves a note-link title to the imported note's new id, or null. */
export type NoteIdResolver = (title: string) => VFSNodeId | null;

/**
 * Rewrite the `noteId` on every note link in a page frame's ProseMirror JSON to the id of the
 * same-named note in *this* import. Links are nodes, or marks in exports older than format 3.
 *
 * Exported ids are meaningless in the destination workspace, so baked-in ids would dangle: the
 * graph drops links whose target id is unknown, and the editor treats a set id as authoritative.
 * An unresolved link is cleared to null so live title resolution can reconnect it later; its stale
 * `pageFrameId` is dropped for the same reason.
 */
function remapNoteLinkIds(
  content: unknown,
  resolveNoteId: NoteIdResolver,
): void {
  if (Array.isArray(content)) {
    for (const child of content) {
      remapNoteLinkIds(child, resolveNoteId);
    }
    return;
  }
  if (!content || typeof content !== 'object') {
    return;
  }

  const node = content as { marks?: unknown; content?: unknown };
  for (const link of [node, ...(Array.isArray(node.marks) ? node.marks : [])]) {
    if (!link || typeof link !== 'object') {
      continue;
    }
    const { type, attrs } = link as {
      type?: unknown;
      attrs?: Record<string, unknown>;
    };
    if (type !== 'noteLink' || !attrs || typeof attrs.title !== 'string') {
      continue;
    }
    const noteId = resolveNoteId(attrs.title);
    attrs.noteId = noteId;
    if (noteId === null) {
      attrs.pageFrameId = null;
    }
  }

  remapNoteLinkIds(node.content, resolveNoteId);
}

/**
 * Rebuild every element of a note into a freshly opened session's Y.Doc.
 *
 * `type`/`uuid` are the element identity; `content` is the reserved key holding page-frame
 * ProseMirror JSON (written to the XmlFragment, not the Y.Map). Every other field is a Y.Map prop,
 * assumed scalar or base64-marked binary — nested Yjs types are not reconstructed (none exist on
 * elements today). `resolveNoteId` remaps note-link ids to the imported notes.
 */
export function rebuildNote(
  ydoc: YDocManager,
  note: NoteJson,
  resolveNoteId?: NoteIdResolver,
): void {
  restoreCanvasStyleOverride(ydoc.doc, note.canvasStyle);
  for (const element of note.elements) {
    const { type, uuid, content, ...rest } = element as {
      type?: unknown;
      uuid?: unknown;
      content?: unknown;
    } & Record<string, unknown>;

    if (typeof type !== 'number' || typeof uuid !== 'string') {
      logger.warn('Skipping element with missing type/uuid', { type, uuid });
      continue;
    }

    const props = decodeJsonValue(rest) as Record<string, unknown>;
    const yMap = ydoc.createElementMap(type, uuid, props);

    // Page-frame text lives in the XmlFragment keyed by uuid, mirroring export.
    if (type === ElementType.PAGE_FRAME && content) {
      if (resolveNoteId) {
        remapNoteLinkIds(content, resolveNoteId);
      }
      const fragment = ydoc.getXmlFragment(uuid);
      const format = props[CONTENT_FORMAT_KEY];
      const doc =
        typeof format === 'number' && format >= PAGE_FRAME_CONTENT_FORMAT
          ? PMNode.fromJSON(schema, content)
          : migrateDoc(
              PMNode.fromJSON(schemaV2, content),
              typeof format === 'number' ? format : 1,
            );
      ydoc.transact(() => {
        prosemirrorToYXmlFragment(doc, fragment);
        yMap.set(CONTENT_FORMAT_KEY, PAGE_FRAME_CONTENT_FORMAT);
      });
    }
  }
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
    if (fileType && fileType !== 'mcanvas') {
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

function parseNote(raw: string, sourcePath: string): NoteJson {
  const note = JSON.parse(raw) as NoteJson;
  if (note.version !== NOTE_JSON_VERSION) {
    throw new Error(
      `Unsupported note version ${note.version} in ${sourcePath}`,
    );
  }
  if (!Array.isArray(note.elements)) {
    throw new Error(`Malformed note (no elements) in ${sourcePath}`);
  }
  return note;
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
  note: NoteJson;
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
  note: NoteJson;
  repository: NativeRepository;
  parentId: VFSNodeId | null;
  folderPath: string;
  fallbackName: string;
}): Promise<PreparedNote> {
  const baseName = note.name?.trim() || fallbackName;
  const name = await repository.getUniqueFileName(baseName, parentId);
  const nodeId = await repository.createFile(name, 'mcanvas', parentId);
  return { note, nodeId, baseName, folderPath };
}

/**
 * Build the note document in memory, then write it once.
 *
 * The target is a file this run just created, so there is no remote revision to reconcile and no
 * peer to sync with. Opening a session would read the empty placeholder back twice before writing
 * the same bytes. Mirrors what `NoteSession.save` does — sweep orphans, then encode — without the
 * round trips.
 */
async function rebuildImportedNote(
  repository: NativeRepository,
  prepared: PreparedNote,
  resolveNoteId: NoteIdResolver,
): Promise<void> {
  const ydoc = new YDocManager();
  rebuildNote(ydoc, prepared.note, resolveNoteId);
  ydoc.sweepOrphanPageFrameFragments();
  await repository.writeFileBytes(
    prepared.nodeId,
    Y.encodeStateAsUpdate(ydoc.doc),
  );

  if (prepared.note.tags?.length > 0) {
    await repository.setTags(prepared.nodeId, prepared.note.tags);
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
          const note = parseNote(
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
          await rebuildImportedNote(repository, preparedNote, resolveNoteId);
          timestamps.set(preparedNote.nodeId, preparedNote.note);
          notesImported += 1;
        } catch (error) {
          failedFiles += 1;
          logger.warn('Skipping note that failed to rebuild', {
            nodeId: preparedNote.nodeId,
            error,
          });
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
