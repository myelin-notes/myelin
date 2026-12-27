import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  type CanvasDocument,
  LiveStroke,
  PenOptions,
} from '@myelin/editor/canvas-core';
import { ElementType } from '@myelin/editor/elements/element-type';
import { addMarkdownPage } from '@myelin/editor/page-frame/markdown/import';
import { invoke } from '@tauri-apps/api/core';
import type { VFSFileNode } from '@/lib/sync';
import { buildCanvas, withSavedCanvas } from '@/lib/sync/open-canvas';
import { MAX_PEN_PRESETS } from '@/lib/sync/repo/config';
import {
  exportWorkspaceJson,
  noteJson,
} from '@/pages/library/export/workspace-json';
import type { LegacyNoteJson } from '@/pages/library/export/workspace-json-format';
import type { VaultFileEntry } from '@/pages/library/export/workspace-plan';
import {
  getRepositoryTestStorage,
  resetRepositoryTestDoubles,
} from '@/test/repository-test-utils';
import { TestRepository } from '@/test/test-repository';
import { resolveImportRootName } from './import-tree';
import {
  canvasFromNoteJson,
  type NoteIdResolver,
  parseNoteJson,
} from './note-json';
import { importWorkspaceJson } from './workspace-json';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
  invoke: vi.fn(),
}));

let repositories = 0;

function createTestRepository() {
  repositories += 1;
  return new TestRepository(`repositories/json-${repositories}`);
}

/** Exports a canvas as JSON and imports it into another repository. */
async function roundTrip(
  build: (document: CanvasDocument) => void | Promise<void>,
  resolve?: NoteIdResolver,
) {
  const source = createTestRepository();
  const id = await source.createFile(
    'Sample',
    'myelin',
    null,
    await buildCanvas(source, build),
  );
  const node = (await source.getNode(id)) as VFSFileNode;
  const note = parseNoteJson(await noteJson(source, node), 'Sample.json');
  const target = createTestRepository();
  const imported = await target.createFile(
    'Sample',
    'myelin',
    null,
    await canvasFromNoteJson(target, note, resolve),
  );
  return { source, id, target, imported };
}

const contents = (repository: TestRepository, id: string) =>
  withSavedCanvas(repository, id, async ({ document, media }) => {
    await media.loaded();
    return document.elements.map((element) => ({
      id: element.id,
      ...element.fields,
      ...(element.type === ElementType.PAGE_FRAME && {
        text: document.page(element.id).doc.toJSON(),
      }),
    }));
  });

describe('workspace JSON round-trip', () => {
  it('reproduces strokes, text, media and the canvas style', async () => {
    const image = new Uint8Array([0, 1, 2, 200, 254, 255]);
    const { source, id, target, imported } = await roundTrip(
      async (document) => {
        await addMarkdownPage(document, '# Title\n\nHello **world**', {
          displayName: 'Page',
        });
        document.add(ElementType.IMAGE, crypto.randomUUID(), {
          offsetX: 20,
          offsetY: 30,
          imageData: image,
          naturalWidth: 2,
          naturalHeight: 3,
          cropX: 0,
          cropY: 0,
          cropW: 2,
          cropH: 3,
        });
        const pen = new PenOptions(4, true, 0, false, false);
        const stroke = new LiveStroke(pen, 0.5);
        stroke.point(5, 6, 0.5, 1, false);
        stroke.point(15, 18, 0.7, 1, false);
        document.addStroke(stroke, 0xff0000ff);
        document.canvasStyle.set({ pattern: 'dots', patternColor: '#112233' });
      },
    );

    const elements = await contents(target, imported);
    expect(elements).toHaveLength(3);
    expect(elements).toEqual(await contents(source, id));
    expect(elements).toContainEqual(
      expect.objectContaining({ imageData: image }),
    );
    await withSavedCanvas(target, imported, ({ document }) => {
      expect(document.canvasStyle.own).toMatchObject({
        pattern: 'dots',
        patternColor: '#112233',
      });
    });
  });

  it('points note links at the imported notes and clears those to any other', async () => {
    const newId = crypto.randomUUID();
    const { target, imported } = await roundTrip(
      async (document) => {
        await addMarkdownPage(document, 'See [[Here]] and [[Elsewhere]]', {
          resolveNoteLinkId: async () => crypto.randomUUID(),
        });
      },
      (title) => (title === 'Here' ? newId : null),
    );

    await withSavedCanvas(target, imported, ({ document }) => {
      expect(
        document.noteLinks().map(({ title, targetId }) => [title, targetId]),
      ).toEqual([
        ['Here', newId],
        ['Elsewhere', null],
      ]);
    });
  });

  it('hands an export from before version 1 to the converter as the document it was', async () => {
    const link = (title: string, noteId: string | null) => ({
      type: 'noteLink',
      attrs: { title, noteId, pageFrameId: null },
    });
    const note: LegacyNoteJson = {
      version: 1,
      name: 'Old export',
      fileType: 'mcanvas',
      tags: [],
      createdAt: 1,
      modifiedAt: 2,
      canvasStyle: {
        pattern: 'dots',
        image: { src: 'https://example.com/tile.png', width: 10, height: 10 },
      },
      elements: [
        {
          type: ElementType.IMAGE,
          uuid: 'image-1',
          imageData: { __bytes__: 'AAECyP7/' },
        },
        {
          type: ElementType.PAGE_FRAME,
          uuid: 'frame-1',
          contentFormat: 2,
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                attrs: { lineSpacing: null },
                content: [
                  { type: 'text', text: 'See ' },
                  {
                    type: 'text',
                    text: '[[Target]]',
                    marks: [link('Target', 'x')],
                  },
                ],
              },
            ],
          },
        },
      ],
    };
    const repository = createTestRepository();
    const convert = vi
      .spyOn(repository, 'convertLegacyCanvas')
      .mockImplementation(async (bytes) => bytes);

    await canvasFromNoteJson(
      repository,
      parseNoteJson(JSON.stringify(note), 'Old export.json'),
      (title) => (title === 'Target' ? 'target-id' : null),
    );

    const doc = new Y.Doc();
    Y.applyUpdate(doc, convert.mock.calls[0][0]);
    const [image, frame] = doc.getArray<Y.Map<unknown>>('elements');
    expect(image.get('imageData')).toEqual(
      new Uint8Array([0, 1, 2, 200, 254, 255]),
    );
    expect(frame.get('contentFormat')).toBe(2);
    const paragraph = doc.getXmlFragment('pf-frame-1').get(0) as Y.XmlElement;
    expect(paragraph.nodeName).toBe('paragraph');
    expect((paragraph.get(0) as Y.XmlText).toDelta()).toEqual([
      { insert: 'See ' },
      {
        insert: '[[Target]]',
        attributes: { noteLink: link('Target', 'target-id').attrs },
      },
    ]);
    const style = doc.getMap('canvasStyle').toJSON();
    expect(style.pattern).toBe('dots');
    expect(style.image).toBeUndefined();
  });

  it('leaves nothing behind for a note the converter refuses', async () => {
    resetRepositoryTestDoubles();
    const storage = getRepositoryTestStorage();
    const old = { version: 1, tags: [], elements: [] };
    for (const name of ['Good', 'Damaged']) {
      await storage.writeTextFile(
        `/old/${name}.json`,
        JSON.stringify({ ...old, name }),
      );
    }
    const repository = createTestRepository();
    const good = await buildCanvas(repository, () => {});
    vi.spyOn(repository, 'convertLegacyCanvas')
      .mockRejectedValueOnce('would-lose-content')
      .mockResolvedValue(good);

    const result = await importWorkspaceJson({
      repository,
      parentId: null,
      dirPath: '/old',
    });

    expect(result).toMatchObject({ notesImported: 1, skippedFiles: 1 });
    const [, files] = await repository.listDirectory(result.rootFolderId);
    expect(files).toHaveLength(1);
  });

  it('restores folder, media and workspace settings into an existing workspace', async () => {
    resetRepositoryTestDoubles();
    const storage = getRepositoryTestStorage();
    // Stands in for the Rust vault writer.
    vi.mocked(invoke).mockImplementation(async (_command, args) => {
      const { request } = args as {
        request: {
          destDir: string;
          vaultName: string;
          folders: string[];
          files: VaultFileEntry[];
        };
      };
      const root = `${request.destDir}/${request.vaultName}`;
      for (const folder of request.folders) {
        await storage.mkdir(`${root}/${folder}`, { recursive: true });
      }
      for (const file of request.files) {
        const path = `${root}/${file.relPath}`;
        if (file.text !== undefined) {
          await storage.writeTextFile(path, file.text);
        } else {
          await storage.writeFile(path, await storage.readFile(file.copyFrom!));
        }
      }
      return root;
    });

    const source = new TestRepository('repositories/export-source');
    const folderId = await source.createFolder('Projects', null);
    const photoId = await source.createFile(
      'photo.png',
      'png',
      folderId,
      new Uint8Array([1, 2, 3]),
    );
    await source.setFolderColor(folderId, '#ff8800');
    await source.setTags(folderId, ['work']);
    await source.setTags(photoId, ['img']);
    await source.addCustomColor('#123456', 'pen');
    await source.addPenPreset({
      tool: 'pen',
      color: '#123456',
      size: 3,
      lineStyle: 'dashed',
    });
    await source.addPenPreset({
      tool: 'highlighter',
      color: '#ffee00',
      size: 9,
      lineStyle: 'solid',
    });
    await source.addRegistryTags(['archive']);

    const destination = new TestRepository('repositories/import-destination');
    await destination.addCustomColor('#abcdef', 'pen');
    for (let size = 1; size < MAX_PEN_PRESETS; size++) {
      await destination.addPenPreset({
        tool: 'pen',
        color: '#000000',
        size,
        lineStyle: 'solid',
      });
    }

    const { vaultPath } = await exportWorkspaceJson({
      repository: source,
      destDir: { kind: 'native', path: '/exports' },
      exportName: 'Backup',
    });
    const result = await importWorkspaceJson({
      repository: destination,
      parentId: null,
      dirPath: vaultPath,
    });

    expect(result.skippedFiles).toBe(0);
    const [[folder]] = await destination.listDirectory(result.rootFolderId);
    expect(folder).toMatchObject({
      name: 'Projects',
      color: '#ff8800',
      tags: ['work'],
    });
    const [, files] = await destination.listDirectory(folder.id);
    expect(files.find((file) => file.name === 'photo.png')).toMatchObject({
      tags: ['img'],
    });
    expect(await destination.getCustomColors('pen')).toEqual([
      '#abcdef',
      '#123456',
    ]);
    // Merging stops at the cap rather than failing the import.
    const presets = await destination.getPenPresets();
    expect(presets).toHaveLength(MAX_PEN_PRESETS);
    expect(presets.at(-1)).toMatchObject({
      tool: 'pen',
      color: '#123456',
      size: 3,
      lineStyle: 'dashed',
    });
    expect(await destination.getRegistryTags()).toContain('archive');
  });
});

describe('resolveImportRootName', () => {
  function makeRepo() {
    const deleted: string[] = [];
    return {
      deleted,
      repository: {
        deleteNode: async (id: string) => {
          deleted.push(id);
        },
        getUniqueFileName: async (name: string) => `${name} 2`,
      },
    };
  }

  it('returns the name unchanged when there is no conflict', async () => {
    const { repository, deleted } = makeRepo();
    const name = await resolveImportRootName({
      // biome-ignore lint/suspicious/noExplicitAny: minimal repository stub
      repository: repository as any,
      parentId: null,
      name: 'Workspace',
      conflictNodeId: null,
      conflictResolution: 'rename',
    });
    expect(name).toBe('Workspace');
    expect(deleted).toEqual([]);
  });

  it('deletes the existing folder and keeps the name on replace', async () => {
    const { repository, deleted } = makeRepo();
    const name = await resolveImportRootName({
      // biome-ignore lint/suspicious/noExplicitAny: minimal repository stub
      repository: repository as any,
      parentId: null,
      name: 'Workspace',
      conflictNodeId: 'existing-id',
      conflictResolution: 'replace',
    });
    expect(name).toBe('Workspace');
    expect(deleted).toEqual(['existing-id']);
  });

  it('resolves a unique sibling name (no delete) on rename', async () => {
    const { repository, deleted } = makeRepo();
    const name = await resolveImportRootName({
      // biome-ignore lint/suspicious/noExplicitAny: minimal repository stub
      repository: repository as any,
      parentId: null,
      name: 'Workspace',
      conflictNodeId: 'existing-id',
      conflictResolution: 'rename',
    });
    expect(name).toBe('Workspace 2');
    expect(deleted).toEqual([]);
  });
});
