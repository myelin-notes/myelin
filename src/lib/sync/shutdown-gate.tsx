import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useMessages } from '@myelin/editor/i18n';
import { Logger } from '@myelin/shared/logger';
import { Tooltip, TooltipContent, TooltipTrigger } from '@myelin/ui';
import { Button } from '@myelin/ui/button';
import { emit } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  closeWhenSaved,
  SHUTDOWN_FAILED_EVENT,
  SHUTDOWN_GATE_READY_EVENT,
} from '@/lib/shutdown-tasks';
import { useRepository } from './repo-context';

const logger = new Logger('RepositoryShutdownGate');
const FORCE_QUIT_DELAY_MS = 10_000;

type ShutdownPhase = 'idle' | 'flushing';

interface ShutdownState {
  phase: ShutdownPhase;
  totalPending: number;
}

export function RepositoryShutdownGate() {
  const strings = useMessages();
  const copy = strings.shutdown;
  const repository = useRepository();
  const [shutdownState, setShutdownState] = useState<ShutdownState>({
    phase: 'idle',
    totalPending: 0,
  });
  const [isShuttingDown, setIsShuttingDown] = useState(false);
  const [canForceQuit, setCanForceQuit] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const shuttingDownRef = useRef(false);
  const repositoryRef = useRef(repository);
  repositoryRef.current = repository;

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;

    const register = async () => {
      try {
        const win = getCurrentWindow();
        const off = await win.onCloseRequested(async (event) => {
          event.preventDefault();
          if (shuttingDownRef.current) {
            return;
          }
          shuttingDownRef.current = true;
          setSaveFailed(false);
          setCanForceQuit(false);
          setIsShuttingDown(true);

          const totalPending =
            repositoryRef.current.getRuntimeStatus().pendingRemoteWrites;
          if (totalPending > 0) {
            setShutdownState({ phase: 'flushing', totalPending });
          }

          const closed = await closeWhenSaved(async () => {
            try {
              await repositoryRef.current.dispose();
            } catch (error) {
              logger.error('Failed to dispose repository before quit', error);
            }

            try {
              await win.destroy();
            } catch (error) {
              logger.error('Failed to destroy window after flush', error);
            }
          });
          if (!closed) {
            shuttingDownRef.current = false;
            setIsShuttingDown(false);
            setSaveFailed(true);
            await emit(SHUTDOWN_FAILED_EVENT);
          }
        });

        if (cancelled) {
          off();
          return;
        }
        unlisten = off;
        await emit(SHUTDOWN_GATE_READY_EVENT, win.label);
      } catch (error) {
        logger.error('Failed to register close handler', error);
      }
    };

    void register();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!isShuttingDown) {
      return;
    }
    const timer = window.setTimeout(() => {
      setCanForceQuit(true);
    }, FORCE_QUIT_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isShuttingDown]);

  const forceQuit = useCallback(() => {
    void getCurrentWindow()
      .destroy()
      .catch((error) => {
        logger.error('Failed to force-quit window', error);
      });
  }, []);

  if (saveFailed) {
    return (
      <Dialog open modal>
        <DialogContent showCloseButton={false} className="sm:max-w-[360px]">
          <DialogHeader>
            <DialogTitle>{copy.failedTitle}</DialogTitle>
            <DialogDescription>{copy.failedDescription}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={forceQuit}>
              {copy.forceQuit}
            </Button>
            <Button onClick={() => setSaveFailed(false)}>{copy.back}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  if (!isShuttingDown) {
    return null;
  }

  return (
    <Dialog open modal>
      <DialogContent showCloseButton={false} className="sm:max-w-[360px]">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between text-text-secondary text-xs">
          <div className="flex items-center gap-2.5">
            <Loader2 className="size-4 shrink-0 animate-spin" />
            {shutdownState.phase === 'flushing'
              ? copy.progress(shutdownState.totalPending)
              : copy.title}
          </div>
          {canForceQuit && (
            <Tooltip>
              <TooltipTrigger
                onClick={forceQuit}
                className="fade-in-0 animate-in cursor-pointer text-text-tertiary underline decoration-border-ghost underline-offset-2 duration-200 hover:text-text-secondary"
              >
                {copy.forceQuit}
              </TooltipTrigger>
              <TooltipContent>{copy.forceQuitHint}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
