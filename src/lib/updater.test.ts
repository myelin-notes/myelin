import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogs } from '@myelin/editor/i18n/messages';
import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater';

type OnEvent = (event: DownloadEvent) => void;

const getVersion = vi.fn(async () => '1.0.0');
const check = vi.fn();
const relaunch = vi.fn(async () => {});
const download = vi.fn(async (_onEvent: OnEvent) => {});
const install = vi.fn(async () => {});
const otherWindows: { label: string; close: () => Promise<void> }[] = [];
let shutdownFailed: () => void = () => {};

vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => getVersion() }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (_event: string, handler: () => void) => {
    shutdownFailed = handler;
    return () => {};
  },
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ label: 'main' }),
  getAllWebviewWindows: async () => [{ label: 'main' }, ...otherWindows],
}));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: () => relaunch() }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: () => check() }));

const fakeUpdate = {
  version: '1.2.0',
  download,
  install,
} as unknown as Update;

// installUpdate keeps the in-flight download in module state, so each test
// gets a fresh copy of the module.
async function loadUpdater() {
  vi.resetModules();
  return import('./updater');
}

describe('checkForUpdate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getVersion.mockResolvedValue('1.0.0');
    check.mockResolvedValue(fakeUpdate);
  });

  it('skips dev builds pinned to 0.0.0', async () => {
    getVersion.mockResolvedValue('0.0.0');
    const { checkForUpdate } = await loadUpdater();

    await expect(checkForUpdate()).resolves.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it('returns null when no release is available', async () => {
    check.mockResolvedValue(null);
    const { checkForUpdate } = await loadUpdater();

    await expect(checkForUpdate()).resolves.toBeNull();
  });

  it('returns null when the check throws', async () => {
    check.mockRejectedValue(new Error('offline'));
    const { checkForUpdate } = await loadUpdater();

    await expect(checkForUpdate()).resolves.toBeNull();
  });

  it('returns the available release', async () => {
    const { checkForUpdate } = await loadUpdater();

    await expect(checkForUpdate()).resolves.toBe(fakeUpdate);
  });
});

describe('installUpdate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    download.mockImplementation(async () => {});
    otherWindows.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports progress against the content length, then relaunches', async () => {
    download.mockImplementation(async (onEvent: OnEvent) => {
      onEvent({ event: 'Started', data: { contentLength: 100 } });
      onEvent({ event: 'Progress', data: { chunkLength: 25 } });
      onEvent({ event: 'Progress', data: { chunkLength: 25 } });
      onEvent({ event: 'Finished' });
    });
    const { installUpdate } = await loadUpdater();
    const progress: number[] = [];

    await installUpdate(fakeUpdate, (fraction) => progress.push(fraction));

    expect(progress).toEqual([0.25, 0.5, 1]);
    expect(relaunch).toHaveBeenCalledTimes(1);
  });

  it('stays silent about progress when the size is unknown', async () => {
    download.mockImplementation(async (onEvent: OnEvent) => {
      onEvent({ event: 'Started', data: { contentLength: undefined } });
      onEvent({ event: 'Progress', data: { chunkLength: 25 } });
    });
    const { installUpdate } = await loadUpdater();
    const progress: number[] = [];

    await installUpdate(fakeUpdate, (fraction) => progress.push(fraction));

    expect(progress).toEqual([]);
  });

  it('shares one download across concurrent callers', async () => {
    const { installUpdate } = await loadUpdater();

    await Promise.all([
      installUpdate(fakeUpdate, () => {}),
      installUpdate(fakeUpdate, () => {}),
    ]);

    expect(download).toHaveBeenCalledTimes(1);
    expect(relaunch).toHaveBeenCalledTimes(1);
  });

  it('allows a retry after a failed download', async () => {
    download.mockRejectedValueOnce(new Error('network down'));
    const { installUpdate } = await loadUpdater();

    await expect(installUpdate(fakeUpdate, () => {})).rejects.toThrow(
      'network down',
    );
    expect(relaunch).not.toHaveBeenCalled();

    await installUpdate(fakeUpdate, () => {});
    expect(download).toHaveBeenCalledTimes(2);
    expect(relaunch).toHaveBeenCalledTimes(1);
  });

  it('installs only after every window has closed and this one has saved', async () => {
    const { installUpdate } = await loadUpdater();
    const { registerShutdownTask } = await import('./shutdown-tasks');
    const steps: string[] = [];
    otherWindows.push({
      label: 'second',
      close: async () => {
        setTimeout(() => {
          steps.push('second window gone');
          otherWindows.length = 0;
        }, 20);
      },
    });
    registerShutdownTask(() => {
      steps.push('save');
    });
    install.mockImplementationOnce(async () => {
      steps.push('install');
    });
    relaunch.mockImplementationOnce(async () => {
      steps.push('relaunch');
    });

    await installUpdate(fakeUpdate, () => {});

    // The tasks run twice each time, and once more where install returns.
    expect(steps.filter((step, i) => step !== steps[i - 1])).toEqual([
      'second window gone',
      'save',
      'install',
      'save',
      'relaunch',
    ]);
  });

  it('does not install when this window cannot save', async () => {
    const { installUpdate } = await loadUpdater();
    const { registerShutdownTask } = await import('./shutdown-tasks');
    registerShutdownTask(() => Promise.reject(new Error('disk full')));

    await expect(installUpdate(fakeUpdate, () => {})).rejects.toThrow();
    expect(install).not.toHaveBeenCalled();
    expect(relaunch).not.toHaveBeenCalled();
  });

  async function giveUp(installing: Promise<void>, message: string) {
    const rejected = expect(installing).rejects.toThrow(message);
    await vi.advanceTimersByTimeAsync(60_100);
    await rejected;
  }

  it('gives up on a window that never closes, and a retry installs the same download', async () => {
    vi.useFakeTimers();
    const { installUpdate } = await loadUpdater();
    otherWindows.push({ label: 'second', close: async () => {} });

    await giveUp(
      installUpdate(fakeUpdate, () => {}),
      catalogs.en.updater.windowStillOpen,
    );

    // It closes late, which must not finish the abandoned update.
    otherWindows.length = 0;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(install).not.toHaveBeenCalled();
    expect(relaunch).not.toHaveBeenCalled();

    // The button may have remounted and checked again since.
    await installUpdate({ ...fakeUpdate } as Update, () => {});
    expect(download).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledTimes(1);
    expect(relaunch).toHaveBeenCalledTimes(1);
  });

  it('gives up when this window does not finish saving', async () => {
    vi.useFakeTimers();
    const { installUpdate } = await loadUpdater();
    const { registerShutdownTask } = await import('./shutdown-tasks');
    registerShutdownTask(() => new Promise<void>(() => {}));

    await giveUp(
      installUpdate(fakeUpdate, () => {}),
      catalogs.en.updater.saveTimedOut,
    );
    expect(install).not.toHaveBeenCalled();
    expect(relaunch).not.toHaveBeenCalled();
  });

  it('waits for a slow save that does finish', async () => {
    vi.useFakeTimers();
    const { installUpdate } = await loadUpdater();
    const { registerShutdownTask } = await import('./shutdown-tasks');
    registerShutdownTask(
      () => new Promise<void>((resolve) => setTimeout(resolve, 20_000)),
    );

    const installing = installUpdate(fakeUpdate, () => {});
    await vi.advanceTimersByTimeAsync(120_000);
    await installing;
    expect(relaunch).toHaveBeenCalledTimes(1);
  });

  it('does not install when another window cannot save', async () => {
    const { installUpdate } = await loadUpdater();
    otherWindows.push({
      label: 'second',
      close: async () => shutdownFailed(),
    });

    await expect(installUpdate(fakeUpdate, () => {})).rejects.toThrow();
    expect(install).not.toHaveBeenCalled();
  });
});
