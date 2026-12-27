import type { DocumentSource } from '../types';
import type { Repository } from './types';

export type RepositoryConfig =
  | { kind: 'local' }
  | {
      kind: 'github';
      owner: string;
      repo: string;
      branch?: string;
      credentialId: string;
    }
  | {
      kind: 'google-drive';
      /** Display name of the app-created Drive folder; the user may rename it. */
      folderName: string;
      /** Drive id of that folder, resolved once during setup. */
      folderId: string;
      credentialId: string;
    };

export type UnconvertedReason =
  | 'missing'
  | 'damaged'
  | 'newer'
  | 'would-lose-content'
  | 'failed'
  // The app died while converting it; only a retry takes it again.
  | 'crashed'
  // These two can be said of a note that was converted.
  | 'version'
  | 'missing-media';

export interface RepositoryRuntimeStatus {
  online: boolean;
  pendingRemoteWrites: number;
  /** Last time a sync confirmed the remote, including checks that found nothing to transfer. */
  lastRemoteSyncAt: number | null;
  lastError: Error | null;
  /** True while a sync has been running for over a second; quick checks never set it. */
  syncing: boolean;
  /** How many canvases from before version 1 a conversion would take. */
  legacyNotes: number;
  /** Set while the library is converted. A `total` of 0 means still preparing. */
  conversion: { completed: number; total: number } | null;
  /** Notes that conversion could not do completely, by id. */
  unconvertedNotes: Readonly<Record<string, UnconvertedReason>>;
  /** Why each note that a sync left out could not take part, by id. */
  skippedNotes: Readonly<Record<string, string>>;
  /**
   * Incremented on every local repository mutation — including ones made outside the current view,
   * such as the tab bar creating a file for a new tab. Unlike `lastRemoteSyncAt`, this advances for
   * local repositories too.
   */
  dataVersion: number;
}

/** A repository that can be read and have its note documents loaded. */
export type ReadableRepository = Repository & DocumentSource;

export const DEFAULT_REPOSITORY_CONFIG: RepositoryConfig = { kind: 'local' };

export const DEFAULT_GOOGLE_DRIVE_FOLDER_NAME = 'Myelin';

export const MAX_CUSTOM_COLORS = 8;

export const MAX_PEN_PRESETS = 16;
