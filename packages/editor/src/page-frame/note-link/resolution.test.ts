import { describe, expect, it, vi } from 'vitest';
import { ElementType } from '../../elements/element-type';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../../elements/page-frame-constants';
import type {
  Repository,
  VFSFileNode,
  VFSFolderNode,
  VFSNode,
} from '../../sync/repo/types';
import type { DocumentSnapshot } from '../../sync/types';
import { testDocument } from '../../test/canvas-document';
import {
  resolveNoteLinkIdByTitle,
  resolveNoteLinkRefByTitle,
  searchNoteLinkAutocompleteItems,
} from './resolution';

function createFolderNode(
  id: string,
  name: string,
  parentId: string | null = null,
): VFSFolderNode {
  return {
    id,
    name,
    type: 'folder',
    parentId,
    tags: [],
    createdAt: 0,
    modifiedAt: 0,
  };
}

function createFileNode(
  id: string,
  name: string,
  parentId: string | null,
): VFSFileNode {
  return {
    id,
    name,
    type: 'file',
    fileType: 'myelin',
    parentId,
    tags: [],
    createdAt: 0,
    modifiedAt: 0,
  };
}

// searchNodes returns ranked results ({ node, score, contentSnippet }); these
// resolution tests only care about the nodes, so wrap fixtures with this.
function toResult(node: VFSNode) {
  return { node, score: 1, contentSnippet: null, matchedTerms: [] };
}

function createSnapshot(update: Uint8Array | null): DocumentSnapshot {
  return {
    update,
    stateVector: new Uint8Array(),
    revision: null,
  };
}

const FRAME_IDS = Array.from({ length: 4 }, () => crypto.randomUUID());

function createPageFrameUpdate(displayNames: readonly string[]): Uint8Array {
  const document = testDocument();
  displayNames.forEach((displayName, index) => {
    document.add(ElementType.PAGE_FRAME, FRAME_IDS[index], {
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
      displayName,
      pageWidth: PAGE_WIDTH,
      pageHeight: PAGE_HEIGHT,
    });
  });
  return document.encode();
}

describe('resolveNoteLinkIdByTitle', () => {
  it('resolves slash-delimited note targets by folder path and title', async () => {
    const projectFolder = createFolderNode('folder-projects', 'Projects');
    const archiveFolder = createFolderNode('folder-archive', 'Archive');
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-project', 'Alpha', projectFolder.id),
        createFileNode('note-archive', 'Alpha', archiveFolder.id),
      ]),
      getFolderChain: vi.fn(async (folderId: string | null) => {
        if (folderId === projectFolder.id) {
          return [projectFolder];
        }
        if (folderId === archiveFolder.id) {
          return [archiveFolder];
        }
        return [];
      }),
    } satisfies Pick<Repository, 'getNodesByName' | 'getFolderChain'>;

    await expect(
      resolveNoteLinkIdByTitle(repository, 'Archive/Alpha'),
    ).resolves.toBe('note-archive');

    expect(repository.getNodesByName).toHaveBeenCalledWith('Alpha');
  });

  it('resolves note targets with page-frame names by note title', async () => {
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-alpha', 'Alpha', null),
      ]),
      getFolderChain: vi.fn(async () => []),
    } satisfies Pick<Repository, 'getNodesByName' | 'getFolderChain'>;

    await expect(
      resolveNoteLinkIdByTitle(repository, 'Alpha#Research Notes'),
    ).resolves.toBe('note-alpha');

    expect(repository.getNodesByName).toHaveBeenCalledWith('Alpha');
    expect(repository.getFolderChain).not.toHaveBeenCalled();
  });

  it('resolves path targets with page-frame names by folder path and title', async () => {
    const archiveFolder = createFolderNode('folder-archive', 'Archive');
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-archive', 'Alpha', archiveFolder.id),
      ]),
      getFolderChain: vi.fn(async () => [archiveFolder]),
    } satisfies Pick<Repository, 'getNodesByName' | 'getFolderChain'>;

    await expect(
      resolveNoteLinkIdByTitle(repository, 'Archive/Alpha#Research Notes'),
    ).resolves.toBe('note-archive');

    expect(repository.getNodesByName).toHaveBeenCalledWith('Alpha');
  });

  it('keeps title-only resolution on exact note names', async () => {
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-first', 'Alpha', null),
        createFileNode('note-second', 'Alpha', 'folder-1'),
      ]),
      getFolderChain: vi.fn(async () => []),
    } satisfies Pick<Repository, 'getNodesByName' | 'getFolderChain'>;

    await expect(resolveNoteLinkIdByTitle(repository, 'Alpha')).resolves.toBe(
      'note-first',
    );

    expect(repository.getFolderChain).not.toHaveBeenCalled();
  });
});

describe('searchNoteLinkAutocompleteItems', () => {
  it.each([
    'Alpha',
    'Alpha/Be',
    'Alpha\\/Be',
  ])('completes slash-containing names for %j and resolves the inserted target', async (query) => {
    const folder = createFolderNode('folder-projects', 'Projects');
    const note = createFileNode('note-slash', 'Alpha/Beta', folder.id);
    const repository = {
      searchNodes: vi.fn(async () => [toResult(note)]),
      getNodesByName: vi.fn(async (name: string) =>
        name === note.name ? [note] : [],
      ),
      getFolderChain: vi.fn(async () => [folder]),
    };

    const items = await searchNoteLinkAutocompleteItems(
      repository,
      query,
      8,
      new AbortController().signal,
    );

    expect(items).toHaveLength(1);
    expect(items[0].insertText).toBe(
      query === 'Alpha/Be' ? 'Projects/Alpha\\/Beta' : 'Alpha\\/Beta',
    );
    await expect(
      resolveNoteLinkIdByTitle(repository, items[0].insertText!),
    ).resolves.toBe(note.id);
  });

  it('escapes each folder and canvas name when disambiguating duplicate titles', async () => {
    const folder = createFolderNode('folder-projects', 'Work/Projects');
    const notes = [
      createFileNode('nested', 'Alpha/Beta', folder.id),
      createFileNode('archive', 'Alpha/Beta', 'archive-folder'),
    ];
    const repository = {
      searchNodes: vi.fn(async () => notes.map(toResult)),
      getNodesByName: vi.fn(async (name: string) =>
        notes.filter((note) => note.name === name),
      ),
      getFolderChain: vi.fn(async (id: string | null) =>
        id === folder.id
          ? [folder]
          : [createFolderNode('archive-folder', 'Archive')],
      ),
    };
    const items = await searchNoteLinkAutocompleteItems(
      repository,
      'Alpha',
      8,
      new AbortController().signal,
    );
    expect(items.map((item) => item.insertText)).toEqual([
      'Work\\/Projects/Alpha\\/Beta',
      'Archive/Alpha\\/Beta',
    ]);
    for (const item of items) {
      await expect(
        resolveNoteLinkIdByTitle(repository, item.insertText!),
      ).resolves.toBe(item.id);
    }
  });

  it('filters path queries by folder path and inserts the full path', async () => {
    const projectFolder = createFolderNode('folder-projects', 'Projects');
    const archiveFolder = createFolderNode('folder-archive', 'Archive');
    const repository = {
      searchNodes: vi.fn(async () =>
        [
          createFileNode('note-project', 'Alpha', projectFolder.id),
          createFileNode('note-archive', 'Alpha', archiveFolder.id),
        ].map(toResult),
      ),
      getFolderChain: vi.fn(async (folderId: string | null) => {
        if (folderId === projectFolder.id) {
          return [projectFolder];
        }
        if (folderId === archiveFolder.id) {
          return [archiveFolder];
        }
        return [];
      }),
    } satisfies Pick<Repository, 'searchNodes' | 'getFolderChain'>;

    const items = await searchNoteLinkAutocompleteItems(
      repository,
      'Projects/Al',
      8,
      new AbortController().signal,
    );

    expect(repository.searchNodes).toHaveBeenCalledWith('Al');
    expect(items).toEqual([
      {
        id: 'note-project',
        title: 'Alpha',
        subtitle: 'Projects',
        insertText: 'Projects/Alpha',
      },
    ]);
  });

  it('inserts paths for duplicate title suggestions', async () => {
    const projectFolder = createFolderNode('folder-projects', 'Projects');
    const archiveFolder = createFolderNode('folder-archive', 'Archive');
    const nodes: VFSNode[] = [
      createFileNode('note-project', 'Alpha', projectFolder.id),
      createFileNode('note-archive', 'Alpha', archiveFolder.id),
      createFileNode('note-beta', 'Beta', projectFolder.id),
    ];
    const repository = {
      searchNodes: vi.fn(async () => nodes.map(toResult)),
      getFolderChain: vi.fn(async (folderId: string | null) => {
        if (folderId === projectFolder.id) {
          return [projectFolder];
        }
        if (folderId === archiveFolder.id) {
          return [archiveFolder];
        }
        return [];
      }),
    } satisfies Pick<Repository, 'searchNodes' | 'getFolderChain'>;

    const items = await searchNoteLinkAutocompleteItems(
      repository,
      'Alpha',
      8,
      new AbortController().signal,
    );

    expect(items).toEqual([
      {
        id: 'note-project',
        title: 'Alpha',
        subtitle: 'Projects',
        insertText: 'Projects/Alpha',
      },
      {
        id: 'note-archive',
        title: 'Alpha',
        subtitle: 'Archive',
        insertText: 'Archive/Alpha',
      },
      {
        id: 'note-beta',
        title: 'Beta',
        subtitle: 'Projects',
        insertText: 'Beta',
      },
    ]);
  });

  it('completes frames in a canvas whose name contains a slash', async () => {
    const repository = {
      searchNodes: vi.fn(async () => [
        toResult(createFileNode('note-slash', 'Alpha/Beta', null)),
      ]),
      getFolderChain: vi.fn(async () => []),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Draft'])),
      ),
    };
    const items = await searchNoteLinkAutocompleteItems(
      repository,
      'Alpha\\/Beta#Dr',
      8,
      new AbortController().signal,
    );
    expect(repository.searchNodes).toHaveBeenCalledWith('Alpha/Beta');
    expect(items[0]).toMatchObject({
      insertText: 'Alpha\\/Beta#Draft',
      pageFrameId: FRAME_IDS[0],
    });
  });

  it('suggests page-frame names after a note target fragment', async () => {
    const repository = {
      searchNodes: vi.fn(async () =>
        [createFileNode('note-alpha', 'Alpha', null)].map(toResult),
      ),
      getFolderChain: vi.fn(async () => []),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Research Notes', 'Draft'])),
      ),
    };

    const items = await searchNoteLinkAutocompleteItems(
      repository,
      'Alpha#Re',
      8,
      new AbortController().signal,
    );

    expect(repository.searchNodes).toHaveBeenCalledWith('Alpha');
    expect(repository.loadDocument).toHaveBeenCalledWith('note-alpha');
    expect(items).toEqual([
      {
        id: 'note-alpha',
        title: 'Research Notes',
        subtitle: 'Alpha - Root',
        detail: 'Frame',
        insertText: 'Alpha#Research Notes',
        pageFrameId: FRAME_IDS[0],
      },
    ]);
  });

  it('escapes hash in suggested frame names but leaves pipe alone', async () => {
    const repository = {
      searchNodes: vi.fn(async () =>
        [createFileNode('note-alpha', 'Alpha', null)].map(toResult),
      ),
      getFolderChain: vi.fn(async () => []),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Plan #2 | draft'])),
      ),
    };

    const items = await searchNoteLinkAutocompleteItems(
      repository,
      'Alpha#Plan',
      8,
      new AbortController().signal,
    );

    expect(items).toEqual([
      {
        id: 'note-alpha',
        title: 'Plan #2 | draft',
        subtitle: 'Alpha - Root',
        detail: 'Frame',
        insertText: 'Alpha#Plan \\#2 | draft',
        pageFrameId: FRAME_IDS[0],
      },
    ]);
  });

  it('resolves frame queries with escaped hash in note target', async () => {
    const repository = {
      searchNodes: vi.fn(async () =>
        [createFileNode('note-alpha', 'A#B', null)].map(toResult),
      ),
      getFolderChain: vi.fn(async () => []),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Research Notes'])),
      ),
    };

    const items = await searchNoteLinkAutocompleteItems(
      repository,
      'A\\#B#Re',
      8,
      new AbortController().signal,
    );

    expect(repository.searchNodes).toHaveBeenCalledWith('A#B');
    expect(items).toEqual([
      {
        id: 'note-alpha',
        title: 'Research Notes',
        subtitle: 'A#B - Root',
        detail: 'Frame',
        insertText: 'A\\#B#Research Notes',
        pageFrameId: FRAME_IDS[0],
      },
    ]);
  });

  it('suggests page-frame names for slash-delimited note targets', async () => {
    const projectFolder = createFolderNode('folder-projects', 'Projects');
    const repository = {
      searchNodes: vi.fn(async () =>
        [createFileNode('note-project', 'Alpha', projectFolder.id)].map(
          toResult,
        ),
      ),
      getFolderChain: vi.fn(async () => [projectFolder]),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Data Frame', 'Notes'])),
      ),
    };

    const items = await searchNoteLinkAutocompleteItems(
      repository,
      'Projects/Al#Da',
      8,
      new AbortController().signal,
    );

    expect(repository.searchNodes).toHaveBeenCalledWith('Al');
    expect(items).toEqual([
      {
        id: 'note-project',
        title: 'Data Frame',
        subtitle: 'Alpha - Projects',
        detail: 'Frame',
        insertText: 'Projects/Alpha#Data Frame',
        pageFrameId: FRAME_IDS[0],
      },
    ]);
  });
});

describe('resolveNoteLinkRefByTitle', () => {
  it('returns noteId only when target has no page-frame fragment', async () => {
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-alpha', 'Alpha', null),
      ]),
      getFolderChain: vi.fn(async () => []),
    };

    await expect(
      resolveNoteLinkRefByTitle(repository, 'Alpha'),
    ).resolves.toEqual({ noteId: 'note-alpha', pageFrameId: null });
  });

  it('resolves both noteId and pageFrameId by matching displayName', async () => {
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-alpha', 'Alpha', null),
      ]),
      getFolderChain: vi.fn(async () => []),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Research Notes', 'Draft'])),
      ),
    };

    await expect(
      resolveNoteLinkRefByTitle(repository, 'Alpha#Draft'),
    ).resolves.toEqual({ noteId: 'note-alpha', pageFrameId: FRAME_IDS[1] });
  });

  it('matches frame names containing hash via escape and pipe as literal', async () => {
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-alpha', 'Alpha', null),
      ]),
      getFolderChain: vi.fn(async () => []),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Plan #2 | draft'])),
      ),
    };

    await expect(
      resolveNoteLinkRefByTitle(repository, 'Alpha#Plan \\#2 | draft'),
    ).resolves.toEqual({ noteId: 'note-alpha', pageFrameId: FRAME_IDS[0] });
  });

  it('returns null pageFrameId when no displayName matches', async () => {
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-alpha', 'Alpha', null),
      ]),
      getFolderChain: vi.fn(async () => []),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Research Notes'])),
      ),
    };

    await expect(
      resolveNoteLinkRefByTitle(repository, 'Alpha#Missing'),
    ).resolves.toEqual({ noteId: 'note-alpha', pageFrameId: null });
  });

  it('caches loadDocument results across repeated lookups', async () => {
    const repository = {
      getNodesByName: vi.fn(async () => [
        createFileNode('note-alpha', 'Alpha', null),
      ]),
      getFolderChain: vi.fn(async () => []),
      loadDocument: vi.fn(async () =>
        createSnapshot(createPageFrameUpdate(['Draft'])),
      ),
    };
    const cache = new Map();

    await resolveNoteLinkRefByTitle(repository, 'Alpha#Draft', cache);
    await resolveNoteLinkRefByTitle(repository, 'Alpha#Draft', cache);

    expect(repository.loadDocument).toHaveBeenCalledTimes(1);
  });
});
