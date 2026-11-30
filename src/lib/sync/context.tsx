import {
  type PropsWithChildren,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { trackEvent } from '@myelin/shared/analytics';
import { Logger } from '@myelin/shared/logger';
import { isTauri } from '@tauri-apps/api/core';
import { createSyncCompletionTracker } from './analytics';
import { RepositoryMediaMigrationGate } from './media-migration-gate';
import {
  isPageFrameMigrationDone,
  markPageFrameMigrationDone,
  PageFrameMigrationDialog,
} from './page-frame-migration/gate';
import {
  migrateRepositoryPageFrames,
  type PageFrameMigrationProgress,
} from './page-frame-migration/migrate';
import type { RepositoryConfig, RepositoryRuntimeStatus } from './repo/config';
import {
  type CredentialChange,
  subscribeCredentialChanges,
} from './repo/credential-vault';
import type { NativeRepository } from './repo/native';
import { noteContentIndex } from './repo/note-content-index';
import { credentialTokenKey } from './repo/oauth/client';
import {
  createRepository,
  getRepositoryConfigIdentity,
  getRepositoryStorageKey,
  isRepositoryFullyConfigured,
} from './repo/repository-backends';
import {
  getRepositoryConfig,
  subscribeRepositoryConfig,
} from './repo/repository-settings';
import {
  RepositoryContext,
  type RepositoryContextValue,
  type RepositoryStatus,
} from './repo-context';
import { RepositoryShutdownGate } from './shutdown-gate';

const logger = new Logger('RepositoryProvider');
const READINESS_RETRY_DELAY_MS = 30_000;

function credentialChangeAffectsConfig(
  change: CredentialChange,
  config: RepositoryConfig,
): boolean {
  if (config.kind === 'local') {
    return false;
  }

  return (
    change.clientName === config.kind &&
    change.key === credentialTokenKey(config.credentialId)
  );
}

function createRepositoryStatus(config: RepositoryConfig): RepositoryStatus {
  return {
    config,
    initializing: true,
    online: true,
    pendingRemoteWrites: 0,
    lastRemoteSyncAt: null,
    lastError: null,
    syncing: false,
    mediaMigration: null,
    dataVersion: 0,
  };
}

function mergeRuntimeStatus(
  current: RepositoryStatus,
  runtimeStatus: RepositoryRuntimeStatus,
): RepositoryStatus {
  return {
    ...current,
    online: runtimeStatus.online,
    pendingRemoteWrites: runtimeStatus.pendingRemoteWrites,
    lastRemoteSyncAt: runtimeStatus.lastRemoteSyncAt,
    lastError: runtimeStatus.lastError,
    syncing: runtimeStatus.syncing,
    mediaMigration: runtimeStatus.mediaMigration,
    dataVersion: runtimeStatus.dataVersion,
  };
}

export function RepositoryProvider({
  children,
  config,
}: PropsWithChildren<{ config?: RepositoryConfig }>) {
  const [resolvedConfig, setResolvedConfig] = useState<RepositoryConfig>(
    () => config ?? getRepositoryConfig(),
  );
  const setResolvedConfigIfChanged = useCallback(
    (nextConfig: RepositoryConfig) => {
      setResolvedConfig((current) =>
        getRepositoryConfigIdentity(current) ===
        getRepositoryConfigIdentity(nextConfig)
          ? current
          : nextConfig,
      );
    },
    [],
  );
  const repository = useMemo(
    () => createRepository(resolvedConfig),
    [resolvedConfig],
  );
  const mountedRepository = useRef<NativeRepository | null>(null);
  const [status, setStatus] = useState<RepositoryStatus>(() =>
    createRepositoryStatus(resolvedConfig),
  );
  const configIdentity = getRepositoryConfigIdentity(resolvedConfig);
  // On a cold start the app waits for page frames to reach the current format: restored tabs would
  // otherwise bind the editor to frames whose old content it would drop. Once shown it stays mounted,
  // and a later repository switch migrates behind the modal dialog instead.
  const [appReady, setAppReady] = useState(() =>
    isPageFrameMigrationDone(configIdentity),
  );
  const [pageFrameMigration, setPageFrameMigration] =
    useState<PageFrameMigrationProgress | null>(null);
  const contextValue = useMemo<RepositoryContextValue>(
    () => ({
      repository,
      status,
    }),
    [repository, status],
  );

  useEffect(() => {
    if (config) {
      setResolvedConfigIfChanged(config);
      return;
    }

    setResolvedConfigIfChanged(getRepositoryConfig());
    return subscribeRepositoryConfig(setResolvedConfigIfChanged);
  }, [config, setResolvedConfigIfChanged]);

  useEffect(
    () =>
      subscribeCredentialChanges((change) => {
        setResolvedConfig((current) =>
          credentialChangeAffectsConfig(change, current)
            ? { ...current }
            : current,
        );
      }),
    [],
  );

  useEffect(() => {
    mountedRepository.current = repository;
    let currentStatus = mergeRuntimeStatus(
      createRepositoryStatus(resolvedConfig),
      repository.getRuntimeStatus(),
    );
    const trackSyncCompletion = createSyncCompletionTracker();
    trackSyncCompletion(currentStatus);
    setStatus(currentStatus);

    const updateStatus = (patch: Partial<RepositoryStatus>) => {
      currentStatus = { ...currentStatus, ...patch };
      trackSyncCompletion(currentStatus);
      setStatus(currentStatus);
    };

    let disposed = false;
    let readinessRetryTimer: number | null = null;
    const unsubscribeStatus = repository.subscribeStatus((runtimeStatus) => {
      if (disposed) {
        return;
      }

      updateStatus(runtimeStatus);
    });

    const identity = getRepositoryConfigIdentity(resolvedConfig);
    const initialize = async (): Promise<void> => {
      try {
        const ready = await isRepositoryFullyConfigured(resolvedConfig);
        if (disposed) {
          return;
        }

        if (!ready) {
          setAppReady(true);
          updateStatus({
            initializing: false,
            online: false,
            lastError: null,
          });
          if (typeof window !== 'undefined') {
            readinessRetryTimer = window.setTimeout(() => {
              void initialize();
            }, READINESS_RETRY_DELAY_MS);
          }
          return;
        }

        updateStatus({ initializing: true });
        await repository.initialize();
        if (disposed) {
          return;
        }

        if (!isPageFrameMigrationDone(identity)) {
          const failed = await migrateRepositoryPageFrames(
            repository,
            setPageFrameMigration,
          );
          if (disposed) {
            return;
          }
          setPageFrameMigration(null);
          trackEvent('page_frame_migration_completed', {
            failed_notes: failed.length,
          });
          if (failed.length === 0) {
            markPageFrameMigrationDone(identity);
          }
        }
        setAppReady(true);

        if (isTauri()) {
          noteContentIndex.start(
            `${resolvedConfig.kind}__${getRepositoryStorageKey(resolvedConfig)}`,
            repository.getNoteIndexSource(),
            () => repository.listNoteIndexItems(),
          );
        }

        updateStatus({ initializing: false });
      } catch (error) {
        if (disposed) {
          return;
        }

        setPageFrameMigration(null);
        setAppReady(true);
        updateStatus({
          initializing: false,
          lastError: error instanceof Error ? error : new Error(String(error)),
        });
      }
    };

    void initialize();

    return () => {
      disposed = true;
      noteContentIndex.stop();
      if (readinessRetryTimer !== null) {
        window.clearTimeout(readinessRetryTimer);
      }
      unsubscribeStatus();
      mountedRepository.current = null;
      // Strict Mode replays setup with the same instance before this microtask.
      queueMicrotask(() => {
        if (mountedRepository.current !== repository) {
          void repository.dispose().catch((error) => {
            logger.error('Failed to dispose repository', error);
          });
        }
      });
    };
  }, [resolvedConfig, repository]);

  return (
    <RepositoryContext.Provider value={contextValue}>
      <RepositoryShutdownGate />
      <RepositoryMediaMigrationGate key={configIdentity} />
      {pageFrameMigration && (
        <PageFrameMigrationDialog progress={pageFrameMigration} />
      )}
      {appReady && children}
    </RepositoryContext.Provider>
  );
}
