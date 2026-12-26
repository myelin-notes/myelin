import { useCallback, useEffect, useRef } from 'react';
import {
  ensureThumbnail,
  regenerateThumbnailNow,
  requestThumbnailRegeneration,
} from '@myelin/editor/thumbnails';
import { Logger } from '@myelin/shared/logger';
import {
  type NativeRepository,
  type NoteSession,
  useRepository,
  type VFSNodeId,
} from '@/lib/sync';
import { saveSessionAndCreateVersion } from './session-version-history';

const AUTO_SAVE_INTERVAL_MS = 10_000;
/**
 * Must stay above `POINT_FLUSH_INTERVAL_MS` (the 300ms cadence a live stroke writes points to Yjs
 * at), or the debounce expires between two flushes of one stroke and the save lands mid-stroke.
 * A save reads the note back off disk, decodes it, re-encodes it twice and writes it out, all on
 * the thread that owes the pen its next frame. Nothing is at risk for longer than before — the
 * autosave interval below still bounds what an unclean exit can lose.
 */
const SAVE_DEBOUNCE_MS = 1_000;
// Lets the opening viewport animation settle; closing sooner still flushes a render.
const MISSING_THUMBNAIL_DELAY_MS = 3_000;
const logger = new Logger('CanvasSessionSaveScheduler');

interface UseSessionSavingArgs {
  noteId: VFSNodeId | undefined;
  noteSession: NoteSession | null;
}

export function useCanvasSessionSaving({
  noteId,
  noteSession,
}: UseSessionSavingArgs) {
  const repository = useRepository();
  const repositoryRef = useRef(repository);
  repositoryRef.current = repository;

  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;

  const noteSessionRef = useRef(noteSession);
  noteSessionRef.current = noteSession;

  const saveTimerRef = useRef<number | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const savePromiseRef = useRef<Promise<boolean> | null>(null);

  const saveSession = useCallback(
    async (
      session: NoteSession,
      saveRepository: Pick<NativeRepository, 'createFileVersionIfDue'>,
      shouldContinue: () => boolean = () => true,
    ): Promise<boolean> => {
      let savedChanges = false;
      if (savePromiseRef.current) {
        savedChanges = await savePromiseRef.current;
        if (!shouldContinue() || !session.hasUnsyncedChanges()) {
          return savedChanges;
        }
      }

      const savePromise = saveSessionAndCreateVersion(
        session,
        saveRepository,
      ).finally(() => {
        if (savePromiseRef.current === savePromise) {
          savePromiseRef.current = null;
        }
      });
      savePromiseRef.current = savePromise;
      return (await savePromise) || savedChanges;
    },
    [],
  );

  const saveNow = useCallback(async (): Promise<void> => {
    const session = noteSessionRef.current;
    if (!session) {
      return;
    }
    await saveSession(
      session,
      repositoryRef.current,
      () => session === noteSessionRef.current,
    );
  }, [saveSession]);

  const clearScheduledSave = useCallback((): void => {
    if (saveTimerRef.current === null) {
      return;
    }

    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
  }, []);

  const saveSessionBeforeExit = useCallback(
    async (
      session: NoteSession,
      id: VFSNodeId | undefined,
      saveRepository: Pick<NativeRepository, 'createFileVersionIfDue'>,
    ): Promise<void> => {
      clearScheduledSave();
      const savedChanges = await saveSession(session, saveRepository);

      if (id === undefined || !savedChanges) {
        return;
      }

      void regenerateThumbnailNow(id).catch((error) => {
        logger.error('Failed to regenerate thumbnail before exit', error, {
          id,
        });
      });
    },
    [clearScheduledSave, saveSession],
  );

  const saveBeforeExit = useCallback(async (): Promise<void> => {
    const session = noteSessionRef.current;
    if (!session) {
      clearScheduledSave();
      return;
    }

    await saveSessionBeforeExit(
      session,
      noteIdRef.current,
      repositoryRef.current,
    );
  }, [clearScheduledSave, saveSessionBeforeExit]);

  const stopAutoSave = useCallback((): void => {
    if (autoSaveTimerRef.current === null) {
      return;
    }

    window.clearInterval(autoSaveTimerRef.current);
    autoSaveTimerRef.current = null;
  }, []);

  const scheduleSave = useCallback((): void => {
    clearScheduledSave();
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void saveNow().catch((error) => {
        logger.error('Failed to save canvas session', error, {
          id: noteIdRef.current,
        });
      });
    }, SAVE_DEBOUNCE_MS);
  }, [clearScheduledSave, saveNow]);

  const startAutoSave = useCallback((): void => {
    if (autoSaveTimerRef.current !== null) {
      return;
    }

    autoSaveTimerRef.current = window.setInterval(() => {
      void saveNow().catch((error) => {
        logger.error('Auto-save failed', error, {
          id: noteIdRef.current,
        });
      });
    }, AUTO_SAVE_INTERVAL_MS);
  }, [saveNow]);

  useEffect(() => {
    clearScheduledSave();
    stopAutoSave();

    if (!noteSession) {
      return;
    }

    const cleanupNoteId = noteId;
    const cleanupRepository = repository;
    const cleanupSession = noteSession;
    // Empty notes keep the library's placeholder rather than a blank image.
    if (noteSession.document.order.length > 0) {
      void ensureThumbnail(noteSession.id, {
        delayMs: MISSING_THUMBNAIL_DELAY_MS,
      }).catch((error) => {
        logger.error('Failed to check for a missing thumbnail', error, {
          id: noteSession.id,
        });
      });
    }
    const unsubscribeLocalChanges = noteSession.subscribeLocalChanges(() => {
      if (noteIdRef.current !== undefined) {
        requestThumbnailRegeneration(noteIdRef.current);
      }
      scheduleSave();
    });

    let isWriter = false;
    const syncAutoSave = () => {
      if (isWriter && document.visibilityState === 'visible') {
        startAutoSave();
        return;
      }
      stopAutoSave();
    };
    const unsubscribePeerSnapshot = noteSession.subscribePeerSnapshot(
      (snapshot) => {
        isWriter = snapshot.isWriter;
        syncAutoSave();
      },
    );

    // A backgrounded mobile app is suspended, or killed, without further notice.
    const handleVisibilityChange = () => {
      syncAutoSave();
      if (document.visibilityState !== 'hidden') {
        return;
      }
      clearScheduledSave();
      void saveNow().catch((error) => {
        logger.error('Failed to save canvas session on hide', error, {
          id: noteIdRef.current,
        });
      });
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopAutoSave();
      void saveSessionBeforeExit(
        cleanupSession,
        cleanupNoteId,
        cleanupRepository,
      ).catch((error) => {
        logger.error('Failed to save canvas session before exit', error, {
          id: cleanupNoteId,
        });
      });
      unsubscribeLocalChanges();
      unsubscribePeerSnapshot();
    };
  }, [
    clearScheduledSave,
    noteId,
    noteSession,
    repository,
    saveNow,
    scheduleSave,
    saveSessionBeforeExit,
    startAutoSave,
    stopAutoSave,
  ]);

  return {
    saveNow,
    saveBeforeExit,
    scheduleSave,
  };
}
