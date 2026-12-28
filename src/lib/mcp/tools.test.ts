import { describe, expect, it, vi } from 'vitest';
import { ElementType } from '@myelin/editor/elements/element-type';
import { addMarkdownPage } from '@myelin/editor/page-frame/markdown/import';
import { UserPrefs } from '@myelin/editor/user-prefs';
import { buildCanvas } from '@/lib/sync/open-canvas';
import { UnreadableNotesError } from '@/lib/sync/repo/unreadable-notes';
import { TestRepository } from '@/test/test-repository';
import { McpToolService } from './tools';
import type { McpNoteReadModel, McpPageFrameContent } from './types';

let repositoryCounter = 0;

async function createEmptyRepository() {
  repositoryCounter += 1;
  const repository = new TestRepository(
    `repositories/mcp-tools-${repositoryCounter}`,
  );
  await repository.initialize();
  return repository;
}

async function createRepositoryWithNote(markdown = '# Original\n\nBody') {
  const repository = await createEmptyRepository();
  let [firstFrameId, secondFrameId] = ['', ''];
  const bytes = await buildCanvas(repository, async (document) => {
    firstFrameId = await addMarkdownPage(document, markdown, {
      displayName: 'First',
    });
    secondFrameId = await addMarkdownPage(document, 'Second body', {
      displayName: 'Second',
      offsetX: 900,
      offsetY: 80,
    });
  });
  const noteId = await repository.createFile(
    'Tool Note',
    'myelin',
    null,
    bytes,
  );
  return { repository, noteId, firstFrameId, secondFrameId };
}

async function createLinkedNotes() {
  const repository = await createEmptyRepository();
  const targetId = await repository.createFile('MCP Target', 'myelin', null);
  const bytes = await buildCanvas(repository, async (document) => {
    await addMarkdownPage(document, 'See [[MCP Target]] for context.', {
      repository,
    });
  });
  const sourceId = await repository.createFile(
    'MCP Source',
    'myelin',
    null,
    bytes,
  );
  return { repository, sourceId, targetId };
}

describe('MCP tool service', () => {
  it('lists and reads notes through staged tools', async () => {
    const { repository, noteId, firstFrameId } =
      await createRepositoryWithNote();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => false,
    });

    await expect(service.callTool('list_notes', {})).resolves.toMatchObject({
      notes: [
        {
          id: noteId,
          title: 'Tool Note',
          preview: null,
        },
      ],
    });
    const note = await service.callTool('read_note', { noteId });
    expect(
      (note as { elements: Array<{ kind: string; id: string }> }).elements,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'page-frame', id: firstFrameId }),
        expect.objectContaining({ kind: 'page-frame' }),
      ]),
    );
    await expect(
      service.callTool('read_element', {
        noteId,
        elementId: firstFrameId,
      }),
    ).resolves.toMatchObject({
      displayName: 'First',
      plainText: 'Original\nBody',
    });
  });

  it('searches notes, lists recent notes, and lists tags', async () => {
    const repository = await createEmptyRepository();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    const alpha = (await service.callTool('create_note', {
      title: 'Alpha Knowledge',
      markdown: '# Alpha\n\nBody',
    })) as { note: { id: string } };
    const beta = (await service.callTool('create_note', {
      title: 'Beta Research',
    })) as { note: { id: string } };
    await service.callTool('edit_tags', {
      nodeId: alpha.note.id,
      set: ['knowledge/project'],
    });

    await expect(
      service.callTool('search_notes', {
        query: 'Alpha',
        tag: 'knowledge/project',
      }),
    ).resolves.toMatchObject({
      matches: [
        {
          note: {
            id: alpha.note.id,
            title: 'Alpha Knowledge',
          },
          pageFrames: [{ snippet: 'Alpha\nBody' }],
        },
      ],
    });
    await expect(
      service.callTool('list_notes', { sort: 'recent', limit: 10 }),
    ).resolves.toMatchObject({
      notes: expect.arrayContaining([
        expect.objectContaining({ id: alpha.note.id }),
        expect.objectContaining({ id: beta.note.id }),
      ]),
    });
    const folder = (await service.callTool('create_folder', {
      name: 'Nested',
    })) as { id: string };
    const nested = (await service.callTool('create_note', {
      title: 'Nested Note',
      parentId: folder.id,
    })) as { note: { id: string } };
    await expect(
      service.callTool('list_notes', { sort: 'recent', folderId: folder.id }),
    ).resolves.toEqual({
      notes: [expect.objectContaining({ id: nested.note.id })],
    });

    const tags = (await service.callTool('list_tags', {
      includeAncestors: true,
    })) as { tags: Array<{ tag: string; count: number }> };
    const tagsByName = new Map(
      tags.tags.map((entry) => [entry.tag, entry.count]),
    );
    expect(tagsByName.get('knowledge')).toBe(1);
    expect(tagsByName.get('knowledge/project')).toBe(1);
  });

  it('applies tag filters before the limit in list_notes', async () => {
    const repository = await createEmptyRepository();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    await service.callTool('create_note', { title: 'Untagged A' });
    await service.callTool('create_note', { title: 'Untagged B' });
    const tagged = (await service.callTool('create_note', {
      title: 'Tagged',
    })) as { note: { id: string } };
    await service.callTool('edit_tags', {
      nodeId: tagged.note.id,
      set: ['focus'],
    });

    await expect(
      service.callTool('list_notes', { tag: 'focus', limit: 1 }),
    ).resolves.toMatchObject({
      notes: [expect.objectContaining({ id: tagged.note.id })],
    });
  });

  it('scopes list_notes queries to a folder', async () => {
    const repository = await createEmptyRepository();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    const folder = (await service.callTool('create_folder', {
      name: 'Scoped',
    })) as { id: string };
    const inside = (await service.callTool('create_note', {
      title: 'Match Inside',
      parentId: folder.id,
    })) as { note: { id: string } };
    await service.callTool('create_note', { title: 'Match Outside' });

    await expect(
      service.callTool('list_notes', { query: 'Match', folderId: folder.id }),
    ).resolves.toMatchObject({
      notes: [expect.objectContaining({ id: inside.note.id })],
    });
  });

  it('reads links and backlinks and requests native reference updates on rename', async () => {
    const { repository, sourceId, targetId } = await createLinkedNotes();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    await expect(
      service.callTool('read_links', { noteId: sourceId }),
    ).resolves.toMatchObject({
      noteId: sourceId,
      links: [
        {
          targetId,
          targetTitle: 'MCP Target',
          targetName: 'MCP Target',
          targetPath: ['MCP Target'],
          targetExists: true,
          snippet: 'See MCP Target for context.',
        },
      ],
    });
    await expect(
      service.callTool('read_links', {
        noteId: targetId,
        direction: 'incoming',
      }),
    ).resolves.toMatchObject({
      noteId: targetId,
      backlinks: [
        {
          sourceId,
          sourceName: 'MCP Source',
          sourcePath: ['MCP Source'],
          targetId,
          targetTitle: 'MCP Target',
        },
      ],
    });

    const renameReferences = vi
      .spyOn(repository, 'renameReferences')
      .mockResolvedValue({ sourceCount: 1, linkCount: 1 });
    await expect(
      service.callTool('rename_node', {
        nodeId: targetId,
        newName: 'Renamed MCP Target',
      }),
    ).resolves.toMatchObject({
      node: {
        id: targetId,
        name: 'Renamed MCP Target',
      },
      referenceUpdates: {
        sourceCount: 1,
        linkCount: 1,
      },
    });
    expect(renameReferences).toHaveBeenCalledWith({
      sourceIds: [sourceId],
      targetId,
      newName: 'Renamed MCP Target',
      referenceKind: 'note',
    });

    renameReferences.mockRejectedValue(new UnreadableNotesError(['Broken']));
    await expect(
      service.callTool('rename_node', { nodeId: targetId, newName: 'Again' }),
    ).rejects.toThrow('Broken');
    expect((await repository.getNode(targetId))?.name).toBe(
      'Renamed MCP Target',
    );
  });

  it('blocks write tools unless direct writes are allowed', async () => {
    const { repository, noteId } = await createRepositoryWithNote();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => false,
    });

    await expect(
      service.callTool('create_page_frame', {
        noteId,
        markdown: '# Blocked',
      }),
    ).rejects.toThrow('Direct MCP writes are disabled');
  });

  it('creates a page frame with parsed markdown', async () => {
    const { repository, noteId } = await createRepositoryWithNote();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    const result = await service.callTool('create_page_frame', {
      noteId,
      markdown: '# Added\n\nNew body',
      displayName: 'Added',
    });

    expect(result).toMatchObject({
      noteId,
      displayName: 'Added',
    });

    const note = await service.callTool('read_note', { noteId });
    expect(
      (note as { elements: Array<{ kind: string }> }).elements.filter(
        (element) => element.kind === 'page-frame',
      ),
    ).toHaveLength(3);
    expect(
      await service.callTool('read_element', {
        noteId,
        elementId: (result as { pageFrameId: string }).pageFrameId,
      }),
    ).toMatchObject({
      plainText: 'Added\nNew body',
    });
  });

  it('auto-places created page frames clear of existing frames', async () => {
    const { repository, noteId } = await createRepositoryWithNote();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    for (let i = 0; i < 3; i++) {
      await service.callTool('create_page_frame', { noteId, markdown: 'Body' });
    }

    const note = (await service.callTool('read_note', {
      noteId,
    })) as McpNoteReadModel;
    const frames = note.elements
      .filter((element) => element.kind === 'page-frame')
      .map((element) => element.bounds);
    expect(frames).toHaveLength(5);
    for (const [i, a] of frames.entries()) {
      for (const b of frames.slice(i + 1)) {
        const overlaps =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        expect(overlaps).toBe(false);
      }
    }
  });

  it('creates page frames with the default page layout pref', async () => {
    const { repository, noteId } = await createRepositoryWithNote();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });
    UserPrefs.set('defaultPageLayout', 'continuous');

    try {
      const frame = (await service.callTool('create_page_frame', {
        noteId,
        markdown: 'Body',
      })) as McpPageFrameContent;
      expect(frame.layout).toBe('continuous');

      const note = (await service.callTool('create_note', {
        title: 'Layout Note',
        markdown: 'Body',
      })) as McpNoteReadModel;
      expect(note.elements).toMatchObject([
        { kind: 'page-frame', layout: 'continuous' },
      ]);
    } finally {
      UserPrefs.set('defaultPageLayout', 'vertical');
    }
  });

  it('creates folders and notes and lists directories', async () => {
    const repository = await createEmptyRepository();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    const folder = (await service.callTool('create_folder', {
      name: 'Projects',
    })) as { id: string };
    const note = (await service.callTool('create_note', {
      title: 'MCP Created',
      parentId: folder.id,
      markdown: '# Created\n\nBody',
    })) as {
      note: { id: string; title: string; path: string[] };
      elements: Array<{ kind: string }>;
    };

    expect(note).toMatchObject({
      note: {
        title: 'MCP Created',
        path: ['Projects', 'MCP Created'],
      },
    });
    expect(note.elements).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'page-frame' })]),
    );

    const rootListing = (await service.callTool('list_directory', {})) as {
      folders: Array<{ id: string; name: string; type: string }>;
    };
    expect(rootListing.folders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: folder.id,
          name: 'Projects',
          type: 'folder',
        }),
      ]),
    );
    await expect(
      service.callTool('list_directory', { folderId: folder.id }),
    ).resolves.toMatchObject({
      folder: expect.objectContaining({ id: folder.id }),
      files: [
        expect.objectContaining({
          id: note.note.id,
          name: 'MCP Created',
          type: 'file',
          fileType: 'myelin',
        }),
      ],
    });
  });

  it('moves nodes and edits tags', async () => {
    const repository = await createEmptyRepository();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    const source = (await service.callTool('create_folder', {
      name: 'Source',
    })) as { id: string };
    const destination = (await service.callTool('create_folder', {
      name: 'Destination',
    })) as { id: string };
    const note = (await service.callTool('create_note', {
      title: 'Move Me',
      parentId: source.id,
    })) as { note: { id: string } };

    await expect(
      service.callTool('move_node', {
        nodeId: note.note.id,
        newParentId: destination.id,
      }),
    ).resolves.toMatchObject({
      id: note.note.id,
      parentId: destination.id,
      path: ['Destination', 'Move Me'],
    });

    await expect(
      service.callTool('edit_tags', {
        nodeId: note.note.id,
        set: ['alpha', ' alpha ', ''],
        add: ['beta'],
        remove: ['alpha'],
      }),
    ).resolves.toMatchObject({
      id: note.note.id,
      tags: ['beta'],
    });
    await expect(
      service.callTool('edit_tags', { nodeId: note.note.id }),
    ).rejects.toThrow('edit_tags requires set, add, or remove');
  });

  it('guards destructive deletes', async () => {
    const repository = await createEmptyRepository();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    const folder = (await service.callTool('create_folder', {
      name: 'Delete Me',
    })) as { id: string };
    const note = (await service.callTool('create_note', {
      title: 'Nested Note',
      parentId: folder.id,
    })) as { note: { id: string } };

    await expect(
      service.callTool('delete_node', {
        nodeId: note.note.id,
        confirm: false,
      }),
    ).rejects.toThrow('delete_node requires confirm=true');
    await expect(
      service.callTool('delete_node', {
        nodeId: folder.id,
        confirm: true,
      }),
    ).rejects.toThrow(
      'delete_node requires recursive=true to delete a non-empty folder',
    );

    await expect(
      service.callTool('delete_node', {
        nodeId: folder.id,
        confirm: true,
        recursive: true,
      }),
    ).resolves.toMatchObject({
      deleted: expect.objectContaining({
        id: folder.id,
        type: 'folder',
      }),
    });
    await expect(repository.getNode(folder.id)).resolves.toBeNull();
    await expect(repository.getNode(note.note.id)).resolves.toBeNull();
  });

  it('replaces only the target page frame', async () => {
    const { repository, noteId, firstFrameId, secondFrameId } =
      await createRepositoryWithNote();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    await service.callTool('replace_page_frame_markdown', {
      noteId,
      pageFrameId: firstFrameId,
      markdown: '# Replacement',
    });

    await expect(
      service.callTool('read_element', {
        noteId,
        elementId: firstFrameId,
      }),
    ).resolves.toMatchObject({
      plainText: 'Replacement',
    });
    await expect(
      service.callTool('read_element', {
        noteId,
        elementId: secondFrameId,
      }),
    ).resolves.toMatchObject({
      plainText: 'Second body',
    });
  });

  it('edits page frame text in place and applies nothing when any edit fails', async () => {
    const { repository, noteId, firstFrameId, secondFrameId } =
      await createRepositoryWithNote('# Original\n\nBody with **bold** text');
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });
    const plainText = async (pageFrameId: string) =>
      (
        (await service.callTool('read_element', {
          noteId,
          elementId: pageFrameId,
        })) as McpPageFrameContent
      ).plainText;

    await expect(
      service.callTool('edit_page_frame', {
        noteId,
        edits: [
          { oldText: 'Second', newText: 'Changed' },
          { oldText: 'Body', newText: 'Missing' },
          { oldText: 'not present', newText: 'x' },
        ],
      }),
    ).rejects.toThrow('edits[2].oldText was not found');
    expect(await plainText(firstFrameId)).toBe('Original\nBody with bold text');
    expect(await plainText(secondFrameId)).toBe('Second body');

    await expect(
      service.callTool('edit_page_frame', {
        noteId,
        edits: [{ oldText: 'o', newText: '0' }],
      }),
    ).rejects.toThrow('matches');

    await expect(
      service.callTool('edit_page_frame', {
        noteId,
        edits: [
          { oldText: '**bold**', newText: '*italic* $&' },
          { oldText: 'Second', newText: 'Changed' },
        ],
      }),
    ).resolves.toMatchObject({
      editedPageFrameIds: expect.arrayContaining([firstFrameId, secondFrameId]),
    });
    expect(await plainText(firstFrameId)).toBe(
      'Original\nBody with italic $& text',
    );
    expect(await plainText(secondFrameId)).toBe('Changed body');
  });

  it('clears a page frame with empty markdown', async () => {
    const { repository, noteId, firstFrameId } =
      await createRepositoryWithNote();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    await service.callTool('replace_page_frame_markdown', {
      noteId,
      pageFrameId: firstFrameId,
      markdown: '',
    });

    await expect(
      service.callTool('read_element', {
        noteId,
        elementId: firstFrameId,
      }),
    ).resolves.toMatchObject({
      plainText: '',
    });
  });

  it('deletes page frames only with confirmation', async () => {
    const { repository, noteId, firstFrameId } =
      await createRepositoryWithNote();
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => true,
    });

    await expect(
      service.callTool('delete_page_frame', {
        noteId,
        pageFrameId: firstFrameId,
        confirm: false,
      }),
    ).rejects.toThrow('delete_page_frame requires confirm=true');

    await expect(
      service.callTool('delete_page_frame', {
        noteId,
        pageFrameId: firstFrameId,
        confirm: true,
      }),
    ).resolves.toMatchObject({
      deleted: {
        noteId,
        pageFrameId: firstFrameId,
        plainText: 'Original\nBody',
      },
    });

    const note = await service.callTool('read_note', { noteId });
    expect(
      (note as { elements: Array<{ kind: string; id: string }> }).elements,
    ).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'page-frame', id: firstFrameId }),
      ]),
    );
    await expect(
      service.callTool('read_element', {
        noteId,
        elementId: firstFrameId,
      }),
    ).rejects.toThrow('Element not found');
  });

  it('exposes non-page-frame readers', async () => {
    const { repository, noteId } = await createRepositoryWithNote();
    const session = await repository.openSession(noteId);
    const elementId = crypto.randomUUID();
    session.document.add(ElementType.LATEX, elementId, {
      latex: 'x^2',
    });
    await session.save();
    await session.close();

    const service = new McpToolService({
      repository,
      allowDirectWrites: () => false,
    });

    await expect(
      service.callTool('read_element', { noteId, elementId }),
    ).resolves.toMatchObject({
      latex: 'x^2',
    });
  });
});
