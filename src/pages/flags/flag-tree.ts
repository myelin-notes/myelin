import type { FlagType } from '@myelin/editor/sync/repo/types';
import type { VFSFileNode, VFSFolderNode, VFSNodeId } from '@/lib/sync';
import type { NoteFlag } from '@/lib/sync/repo/types';
import {
  compareExplorerNodes,
  type ExplorerSortMode,
} from '@/pages/library/explorer/explorer-model';

export interface FlagEntry {
  type: FlagType;
  flag: NoteFlag;
}

export interface FlagFolderItem {
  kind: 'folder';
  node: VFSFolderNode;
  children: FlagTreeItem[];
  /** Every flag below this folder, at any depth. */
  entries: FlagEntry[];
}

export interface FlagNoteItem {
  kind: 'note';
  node: VFSFileNode;
  /** In the order the note lists them. */
  entries: FlagEntry[];
}

export type FlagTreeItem = FlagFolderItem | FlagNoteItem;

/** Nests flags under their notes and folders, ordered like the sidebar. */
export function buildFlagTree(
  entries: readonly FlagEntry[],
  sortMode: ExplorerSortMode,
): FlagTreeItem[] {
  const root: FlagTreeItem[] = [];
  const folders = new Map<VFSNodeId, FlagFolderItem>();
  const notes = new Map<VFSNodeId, FlagNoteItem>();
  for (const entry of entries) {
    let siblings = root;
    for (const node of entry.flag.folders) {
      let folder = folders.get(node.id);
      if (!folder) {
        folder = { kind: 'folder', node, children: [], entries: [] };
        folders.set(node.id, folder);
        siblings.push(folder);
      }
      folder.entries.push(entry);
      siblings = folder.children;
    }
    let note = notes.get(entry.flag.noteId);
    if (!note) {
      note = { kind: 'note', node: entry.flag.note, entries: [] };
      notes.set(entry.flag.noteId, note);
      siblings.push(note);
    }
    note.entries.push(entry);
  }
  sortItems(root, sortMode);
  return root;
}

function sortItems(items: FlagTreeItem[], sortMode: ExplorerSortMode): void {
  items.sort((left, right) =>
    compareExplorerNodes(left.node, right.node, sortMode),
  );
  for (const item of items) {
    if (item.kind === 'folder') {
      sortItems(item.children, sortMode);
    }
  }
}
