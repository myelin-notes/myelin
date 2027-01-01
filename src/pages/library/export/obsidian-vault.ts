import { ElementType } from '@myelin/editor/elements/element-type';
import { withEmbeddedMedia } from '@myelin/editor/page-frame/markdown/embed-media';
import { serializeDocToMarkdownChunked } from '@myelin/editor/page-frame/markdown/serializer';
import { isCanvasFileType } from '@myelin/editor/sync/repo/file-types';
import { Logger } from '@myelin/shared/logger';
import type { PickedFolder } from '@/lib/folder-picker';
import type { NativeRepository, VFSFileNode, VFSNodeId } from '@/lib/sync';
import { withSavedCanvas } from '@/lib/sync/open-canvas';
import {
  type ExportPlan,
  type ExportProgress,
  type PlannedFile,
  planFolder,
  sanitizeName,
  type VaultFileEntry,
} from './workspace-plan';
import { writeVault } from './write-vault';

const logger = new Logger('ObsidianVaultExport');

export interface ExportObsidianVaultResult {
  vaultPath: string;
  notesExported: number;
  filesCopied: number;
  /** Names of the notes that cannot be opened and were left out. */
  unreadable: string[];
}

export interface ExportObsidianVaultOptions {
  repository: NativeRepository;
  /** Selected destination; the vault is created as a subfolder. */
  destDir: PickedFolder;
  /** Name of the root vault folder created under {@link destDir}. */
  vaultName: string;
  onProgress?: (progress: ExportProgress) => void;
}

function yamlScalar(value: string): string {
  if (/^[A-Za-z0-9_/.-]+$/.test(value)) {
    return value;
  }
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Obsidian-style YAML frontmatter carrying tags and timestamps. */
function buildFrontmatter(node: VFSFileNode): string {
  const lines = ['---'];
  if (node.tags.length > 0) {
    lines.push('tags:');
    for (const tag of node.tags) {
      lines.push(`  - ${yamlScalar(tag)}`);
    }
  }
  lines.push(`created: ${new Date(node.createdAt).toISOString()}`);
  lines.push(`modified: ${new Date(node.modifiedAt).toISOString()}`);
  lines.push('---', '');
  return lines.join('\n');
}

// Non-page-frame elements (embedded media, canvas text, drawings) are ignored.
async function noteMarkdownBody(
  repository: NativeRepository,
  noteId: VFSNodeId,
): Promise<string> {
  return withSavedCanvas(repository, noteId, async ({ document }) => {
    const pages: string[] = [];
    for (const element of document.elements) {
      if (element.type !== ElementType.PAGE_FRAME) {
        continue;
      }
      const { doc } = document.page(element.id);
      const complete = await withEmbeddedMedia(doc, document);
      const markdown = (await serializeDocToMarkdownChunked(complete)).trim();
      if (markdown.length > 0) {
        pages.push(markdown);
      }
    }
    return pages.join('\n\n');
  });
}

/** Build the markdown body / source path a single file contributes, or null to skip. */
async function buildFileEntry(
  repository: NativeRepository,
  file: PlannedFile,
): Promise<{ entry: VaultFileEntry; isNote: boolean } | null> {
  const relPath = [...file.segments, file.fileName].join('/');

  if (isCanvasFileType(file.node.fileType)) {
    const body = await noteMarkdownBody(repository, file.node.id);
    return {
      entry: { relPath, text: `${buildFrontmatter(file.node)}${body}\n` },
      isNote: true,
    };
  }

  // Media is mirrored on disk (local repo, or the local cache of a synced repo),
  // so the Rust side copies the stored bytes directly from this path.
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

export async function exportObsidianVault({
  repository,
  destDir,
  vaultName,
  onProgress,
}: ExportObsidianVaultOptions): Promise<ExportObsidianVaultResult> {
  const plan: ExportPlan = { folders: [], files: [] };
  await planFolder(repository, null, [], plan, 'md');

  const entries: VaultFileEntry[] = [];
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
      filesCopied += 1;
    }
  }

  const vaultPath = await writeVault({
    destDir,
    vaultName: sanitizeName(vaultName) || 'Vault',
    folders: plan.folders.map((folder) => folder.path),
    files: entries,
  });

  return { vaultPath, notesExported, filesCopied, unreadable };
}
