import { expect, it } from 'vitest';
import type { VFSFileNode, VFSFolderNode } from '@/lib/sync';
import { buildFlagTree, type FlagEntry, type FlagTreeItem } from './flag-tree';

const type = { id: 't', name: 'Flag', color: '#f00' };

function folder(name: string, modifiedAt: number): VFSFolderNode {
  return {
    id: name,
    name,
    type: 'folder',
    parentId: null,
    tags: [],
    createdAt: 0,
    modifiedAt,
  };
}

function entry(
  folders: VFSFolderNode[],
  noteName: string,
  id: string,
  modifiedAt = 0,
): FlagEntry {
  const note: VFSFileNode = {
    id: noteName,
    name: noteName,
    type: 'file',
    fileType: 'mcanvas',
    parentId: folders.at(-1)?.id ?? null,
    tags: [],
    createdAt: 0,
    modifiedAt,
  };
  return {
    type,
    flag: { noteId: note.id, note, folders, id, label: id, flagTypeId: 't' },
  };
}

function outline(items: FlagTreeItem[]): unknown[] {
  return items.map((item) =>
    item.kind === 'folder'
      ? { [item.node.name]: outline(item.children), count: item.entries.length }
      : { [item.node.name]: item.entries.map(({ flag }) => flag.id) },
  );
}

it('nests notes under shared folders, folders first, in the chosen order', () => {
  const school = folder('School', 1);
  const math = folder('Math', 2);
  const entries = [
    entry([], 'Loose', 'a', 5),
    entry([school, math], 'Lecture 2', 'b', 1),
    entry([school], 'Syllabus', 'c', 9),
    entry([school, math], 'Lecture 11', 'd', 3),
    entry([school, math], 'Lecture 2', 'e', 1),
  ];

  expect(outline(buildFlagTree(entries, 'name-asc'))).toEqual([
    {
      School: [
        {
          Math: [{ 'Lecture 2': ['b', 'e'] }, { 'Lecture 11': ['d'] }],
          count: 3,
        },
        { Syllabus: ['c'] },
      ],
      count: 4,
    },
    { Loose: ['a'] },
  ]);
  expect(outline(buildFlagTree(entries, 'modified'))).toEqual([
    {
      School: [
        {
          Math: [{ 'Lecture 11': ['d'] }, { 'Lecture 2': ['b', 'e'] }],
          count: 3,
        },
        { Syllabus: ['c'] },
      ],
      count: 4,
    },
    { Loose: ['a'] },
  ]);
});
