import { Logger } from '@myelin/shared/logger';

type ShutdownTask = () => Promise<void> | void;

const logger = new Logger('Shutdown');

/** Emitted by a window that stays open because it could not save. */
export const SHUTDOWN_FAILED_EVENT = 'shutdown-failed';
/** Emitted, with the window's label, once it saves before closing. */
export const SHUTDOWN_GATE_READY_EVENT = 'shutdown-gate-ready';

const shutdownTasks = new Set<ShutdownTask>();
const farewellTasks = new Set<ShutdownTask>();

export function registerShutdownTask(task: ShutdownTask): () => void {
  shutdownTasks.add(task);
  return () => {
    shutdownTasks.delete(task);
  };
}

/** For work whose failure loses nothing. Runs only once everything else has succeeded. */
export function registerFarewellTask(task: ShutdownTask): () => void {
  farewellTasks.add(task);
  return () => {
    farewellTasks.delete(task);
  };
}

function settle(
  tasks: Set<ShutdownTask>,
): Promise<PromiseSettledResult<void>[]> {
  return Promise.allSettled(Array.from(tasks, async (task) => task()));
}

/** Resolves to why things could not be saved; empty when everything was. */
export async function runShutdownTasks(): Promise<unknown[]> {
  // Twice: one task can add edits to a note another has already saved, as stopping a recording does.
  await settle(shutdownTasks);
  const failures = (await settle(shutdownTasks)).flatMap((result) =>
    result.status === 'rejected' ? [result.reason] : [],
  );
  if (failures.length === 0) {
    await settle(farewellTasks);
  }
  return failures;
}

/** Runs `close` once everything is saved; resolves to false, without running it, when not. */
export async function closeWhenSaved(
  close: () => Promise<void>,
): Promise<boolean> {
  const failures = await runShutdownTasks();
  for (const failure of failures) {
    logger.error('Failed to run shutdown task', failure);
  }
  if (failures.length > 0) {
    return false;
  }
  await close();
  return true;
}
