import { useEffect, useState } from 'react';
import { getMessages } from '@myelin/editor/i18n';
import { withTimeout } from '@myelin/editor/utils/with-timeout';
import { Logger } from '@myelin/shared/logger';
import { getVersion } from '@tauri-apps/api/app';
import { listen } from '@tauri-apps/api/event';
import {
  getAllWebviewWindows,
  getCurrentWebviewWindow,
} from '@tauri-apps/api/webviewWindow';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { IS_DEV, MOBILE_PLATFORM } from '@/lib/env';
import { runShutdownTasks, SHUTDOWN_FAILED_EVENT } from '@/lib/shutdown-tasks';

const logger = new Logger('Updater');

// A window offers to quit anyway after 10 s. Six times that leaves a large media write, or the
// sync upload a closing window waits for, time to finish.
const SAVE_TIMEOUT_MS = 60_000;

// Desktop-only: the updater and process plugins are registered under #[cfg(desktop)], so there is
// nothing to call on mobile.
export async function checkForUpdate(): Promise<Update | null> {
  if (MOBILE_PLATFORM !== null) {
    return null;
  }

  try {
    // Dev is pinned to 0.0.0; real versions set by CI
    if ((await getVersion()) === '0.0.0') {
      return null;
    }
    return await check();
  } catch (error) {
    if (!IS_DEV) {
      return null;
    }
    logger.warn('Update check failed', error);
    return null;
  }
}

/** The release waiting to be installed, or null when there is nothing to do. */
export function useUpdate(): Update | null {
  const [update, setUpdate] = useState<Update | null>(null);

  useEffect(() => {
    let cancelled = false;
    void checkForUpdate().then((found) => {
      if (!cancelled) {
        setUpdate(found);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return update;
}

let inFlight: Promise<void> | null = null;
/** Holds its downloaded bytes until installed. A remounted button has a new `Update` without them. */
let downloaded: Update | null = null;

export function installUpdate(
  update: Update,
  onProgress: (fraction: number) => void,
): Promise<void> {
  // The download outlives the button, which unmounts whenever the top-right tab bar changes identity
  // (splitting or closing a pane). Sharing the in-flight promise keeps a remount from starting a
  // second download.
  inFlight ??= downloadAndInstall(update, onProgress);
  return inFlight;
}

async function saveThisWindow(): Promise<void> {
  const failures = await withTimeout(runShutdownTasks(), SAVE_TIMEOUT_MS).catch(
    () => {
      throw new Error(getMessages().updater.saveTimedOut);
    },
  );
  if (failures.length > 0) {
    logger.error('Could not save before updating', failures[0]);
    throw new Error(getMessages().shutdown.failedTitle);
  }
}

// Each window saves as it closes, and stays open when it cannot.
async function closeOtherWindows(): Promise<void> {
  let failed = false;
  const unlisten = await listen(SHUTDOWN_FAILED_EVENT, () => {
    failed = true;
  });
  try {
    const { label } = getCurrentWebviewWindow();
    const others = async () =>
      (await getAllWebviewWindows()).filter((win) => win.label !== label);
    await Promise.all((await others()).map((win) => win.close()));
    const deadline = Date.now() + SAVE_TIMEOUT_MS;
    while ((await others()).length > 0) {
      if (failed) {
        throw new Error(getMessages().shutdown.failedTitle);
      }
      if (Date.now() >= deadline) {
        throw new Error(getMessages().updater.windowStillOpen);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } finally {
    unlisten();
  }
}

async function download(
  update: Update,
  onProgress: (fraction: number) => void,
): Promise<void> {
  let received = 0;
  let total = 0;
  await update.download((event) => {
    switch (event.event) {
      case 'Started':
        total = event.data.contentLength ?? 0;
        break;
      case 'Progress':
        received += event.data.chunkLength;
        if (total > 0) {
          onProgress(Math.min(received / total, 1));
        }
        break;
      case 'Finished':
        onProgress(1);
        break;
    }
  });
  downloaded = update;
}

async function downloadAndInstall(
  update: Update,
  onProgress: (fraction: number) => void,
): Promise<void> {
  try {
    if (downloaded?.version !== update.version) {
      await download(update, onProgress);
    }
    await closeOtherWindows();
    await saveThisWindow();
    // The process exits inside install on Windows.
    await downloaded!.install();
    downloaded = null;
    // Whatever was edited while it installed.
    await saveThisWindow();
    await relaunch();
  } catch (error) {
    inFlight = null;
    logger.error('Failed to install update', error, {
      version: update.version,
    });
    throw error;
  }
}
