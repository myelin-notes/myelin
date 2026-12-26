import * as scoped from 'tauri-plugin-scoped-storage-api';
import { Canvas, mediaDigest } from '@myelin/editor/canvas-core';
import { readCanvas } from '@myelin/editor/canvas-core/read';
import { isCanvasFileType } from '@myelin/editor/sync/repo/file-types';
import { Logger } from '@myelin/shared/logger';
import type {
  NativeDocumentSnapshot,
  NativeDocumentWriteResult,
} from '@/lib/sync/native-document-target';
import { NativeRepository } from '@/lib/sync/repo/native';
import type { MetadataPatch } from '@/lib/sync/repo/native-operations';
import { noteContentIndex } from '@/lib/sync/repo/note-content-index';
import {
  createEmptyManifest,
  getStoredFileName,
  type VFSManifest,
} from '@/lib/sync/repo/shared';
import type {
  FileImportSource,
  FileType,
  RenameReferencesResult,
  VFSFileNode,
  VFSNodeId,
} from '@/lib/sync/repo/types';
import { getRepositoryTestStorage } from './repository-test-utils';

const logger = new Logger('TestRepository');

/** Storage boundary for tests of shared repository behavior; native sync has its own tests. */
export class TestRepository extends NativeRepository {
  readonly kind = 'local-storage';

  constructor(private readonly testStorageRoot = '') {
    super({
      kind: 'local-storage',
      storageRoot: testStorageRoot,
      source: null,
      canCreateNotes: async () => true,
    });
  }

  override get nativeRepositoryHandle(): string {
    return this.testStorageRoot;
  }

  override async initialize(): Promise<void> {
    await this.loadMetadataImpl();
  }

  override async refresh(): Promise<void> {}
  override async dispose(): Promise<void> {}

  override async loadDocument(
    nodeId: VFSNodeId,
  ): Promise<NativeDocumentSnapshot> {
    return this.pullUpdates(nodeId);
  }

  override async pullUpdates(
    nodeId: VFSNodeId,
  ): Promise<NativeDocumentSnapshot> {
    const { bytes, revision } = await this.loadFileBytes(nodeId);
    const canvas = new Canvas(bytes ?? undefined, 'test');
    return {
      // A whole canvas is an update too.
      update: canvas.encode(),
      stateVector: canvas.stateVector(),
      revision,
      generation: 'test',
    };
  }

  override async persistDocumentUpdate(
    nodeId: VFSNodeId,
    update: Uint8Array,
  ): Promise<NativeDocumentWriteResult> {
    const { bytes } = await this.loadFileBytes(nodeId);
    const canvas = new Canvas(bytes ?? undefined, 'test');
    canvas.applyRemote(update);
    const node = await this.getNode(nodeId);
    if (!node || node.type !== 'file') {
      throw new Error('Repository file is missing');
    }
    const revision = await this.saveFileBytes(node, canvas.encode());
    await this.onFileSaved(nodeId);
    return {
      stateVector: canvas.stateVector(),
      revision,
      accepted: true,
      changed: true,
    };
  }

  override async storeMedia(bytes: Uint8Array): Promise<string> {
    const digest = mediaDigest(bytes);
    await getRepositoryTestStorage().writeFile(
      this.path(`media/${digest}`),
      bytes,
    );
    return digest;
  }

  override async loadMedia(digest: string): Promise<Uint8Array | null> {
    const storage = getRepositoryTestStorage();
    const path = this.path(`media/${digest}`);
    return (await storage.exists(path)) ? storage.readFile(path) : null;
  }

  override subscribeData(): () => void {
    return () => {};
  }

  override async flushDocument(): Promise<void> {}

  override async subscribeDocument(): Promise<() => Promise<void>> {
    return async () => {};
  }

  override async writeFileBytes(
    nodeId: VFSNodeId,
    bytes: Uint8Array,
  ): Promise<void> {
    await super.writeFileBytes(nodeId, bytes);
    await this.onFileSaved(nodeId);
  }

  override async importFile(
    name: string,
    fileType: FileType,
    parentId: VFSNodeId | null,
    source: FileImportSource,
  ): Promise<VFSNodeId> {
    const bytes =
      source.kind === 'scoped'
        ? await scoped.readFile(source.folderId, source.path)
        : await getRepositoryTestStorage().readFile(source.path);
    return this.createFile(name, fileType, parentId, bytes);
  }

  private path(name: string): string {
    return this.testStorageRoot ? `${this.testStorageRoot}/${name}` : name;
  }

  protected override async loadMetadataImpl(): Promise<{
    manifest: VFSManifest;
    revision: string;
  }> {
    const storage = getRepositoryTestStorage();
    const manifest = createEmptyManifest();
    const settings = this.path('repository.json');
    if (await storage.exists(settings)) {
      Object.assign(
        manifest,
        JSON.parse(await storage.readTextFile(settings)),
        { version: 3 },
      );
    } else {
      await storage.writeTextFile(
        settings,
        JSON.stringify({
          version: 1,
          colors: manifest.colors,
          tagRegistry: manifest.tagRegistry,
          penPresets: manifest.penPresets,
          flagTypes: manifest.flagTypes,
        }),
      );
    }
    for (const entry of await storage.readDir(this.path('files'))) {
      if (!entry.name.endsWith('.meta.json')) {
        continue;
      }
      const record = JSON.parse(
        await storage.readTextFile(this.path(`files/${entry.name}`)),
      );
      if (record.deleted) {
        continue;
      }
      manifest.nodes[record.node.id] = record.node;
      if (record.links.length) {
        manifest.linksBySource[record.node.id] = record.links;
      }
    }
    return { manifest, revision: '' };
  }

  protected override async saveMetadataImpl(
    patch: MetadataPatch,
  ): Promise<string> {
    const storage = getRepositoryTestStorage();
    for (const { node, links: providedLinks } of patch.nodes) {
      // MCP link tests need the links the native engine would derive from saved bytes.
      let links = providedLinks;
      if (
        node.type === 'file' &&
        isCanvasFileType(node.fileType) &&
        !node.system
      ) {
        const path = this.path(`files/${getStoredFileName(node)}`);
        if (await storage.exists(path)) {
          links =
            (await readCanvas(await storage.readFile(path), (document) =>
              document.noteLinks(),
            )) ?? [];
        }
      }
      await storage.writeTextFile(
        this.path(`files/${node.id}.meta.json`),
        JSON.stringify({ version: 1, node, links }),
      );
    }
    for (const id of patch.deletedNodeIds) {
      await storage.writeTextFile(
        this.path(`files/${id}.meta.json`),
        JSON.stringify({
          version: 1,
          id,
          deleted: true,
          deletionId: crypto.randomUUID(),
        }),
      );
    }
    if (patch.settings) {
      await storage.writeTextFile(
        this.path('repository.json'),
        JSON.stringify({ ...patch.settings, version: 1 }),
      );
    }
    return '';
  }

  protected override async loadFileBytes(nodeId: VFSNodeId): Promise<{
    bytes: Uint8Array | null;
    revision: string | null;
  }> {
    const { manifest } = await this.loadMetadataImpl();
    const node = manifest.nodes[nodeId];
    if (node?.type !== 'file') {
      return { bytes: null, revision: null };
    }
    const storage = getRepositoryTestStorage();
    const path = this.path(`files/${getStoredFileName(node)}`);
    const bytes = (await storage.exists(path))
      ? await storage.readFile(path)
      : null;
    return {
      bytes: bytes?.length ? bytes : null,
      revision: null,
    };
  }

  protected override async saveFileBytes(
    node: VFSFileNode,
    bytes: Uint8Array,
  ): Promise<string> {
    await getRepositoryTestStorage().writeFile(
      this.path(`files/${getStoredFileName(node)}`),
      bytes,
    );
    return '';
  }

  protected override async deleteFileBytes(
    nodeId: VFSNodeId,
    fileType?: FileType,
  ): Promise<void> {
    const { manifest } = await this.loadMetadataImpl();
    const node = manifest.nodes[nodeId];
    if (node?.type !== 'file' && !fileType) {
      return;
    }
    const path = this.path(
      `files/${getStoredFileName(node?.type === 'file' ? node : { id: nodeId, fileType: fileType! })}`,
    );
    const storage = getRepositoryTestStorage();
    if (await storage.exists(path)) {
      await storage.remove(path);
    }
  }

  override async renameReferences(): Promise<RenameReferencesResult> {
    throw new Error('Reference rewrites require the native repository.');
  }

  override async restoreFileVersion(): Promise<void> {
    throw new Error('Version restores require the native repository.');
  }

  override async getStoredAbsolutePath(
    nodeId: VFSNodeId,
  ): Promise<string | null> {
    const { manifest } = await this.loadMetadataImpl();
    const node = manifest.nodes[nodeId];
    const storage = getRepositoryTestStorage();
    return node?.type === 'file'
      ? storage.join(
          await storage.appDataDir(),
          this.path(`files/${getStoredFileName(node)}`),
        )
      : null;
  }

  protected async onFileSaved(nodeId: VFSNodeId): Promise<void> {
    let indexable = false;
    await this.mutateMetadata('Touch file', { nodes: [nodeId] }, (manifest) => {
      const node = manifest.nodes[nodeId];
      if (node && node.type === 'file') {
        node.modifiedAt = Date.now();
        indexable = isCanvasFileType(node.fileType) && !node.system;
      }
    });
    if (indexable) {
      noteContentIndex.invalidate(this, nodeId);
      void this.getStoredAbsolutePath(nodeId)
        .then((path) => {
          if (path) {
            noteContentIndex.queueSaved(this, nodeId, path);
          }
        })
        .catch((error) => {
          logger.error('Could not queue note for indexing', error, { nodeId });
        });
    }
  }
}
