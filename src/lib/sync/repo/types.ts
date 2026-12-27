import type {
  VFSFileNode,
  VFSFolderNode,
  VFSNodeId,
} from '@myelin/editor/sync/repo/types';

export * from '@myelin/editor/sync/repo/types';

export interface NoteIndexItem {
  nodeId: VFSNodeId;
  path: string;
}

export interface NoteFlag {
  noteId: VFSNodeId;
  note: VFSFileNode;
  /** Folders above the note, outermost first. */
  folders: VFSFolderNode[];
  id: string;
  /** Empty when the flag was placed away from any PDF page or page frame. */
  label: string;
  /** Unresolved; see `resolveFlagType`. */
  flagTypeId: string;
}

export type FlagEdit =
  | { action: 'remove' }
  | { action: 'set-type'; flagTypeId: string }
  | { action: 'rename'; label: string };

export interface RenameReferencesRequest {
  sourceIds: readonly VFSNodeId[];
  targetId: string;
  newName: string;
  referenceKind: 'note' | 'page-frame';
}

export interface RenameReferencesResult {
  sourceCount: number;
  linkCount: number;
  /** Names of notes that could not be read and so keep the old title. */
  skippedNotes?: string[];
}

export interface FlagListing {
  flags: NoteFlag[];
  /** Names of notes that could not be read, so their flags are unknown. */
  unreadNotes: string[];
}

export type FileImportSource =
  | { kind: 'path'; path: string }
  | { kind: 'scoped'; folderId: string; path: string };
