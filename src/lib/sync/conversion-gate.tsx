import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useMessages } from '@myelin/editor/i18n';
import type { UnconvertedReason } from '@myelin/editor/sync/repo/config';
import { Logger } from '@myelin/shared/logger';
import { Button } from '@myelin/ui/button';
import { NoteProblems } from '@/components/note-problems';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { NativeRepository } from './repo/native';
import { useRepository, useRepositoryStatus } from './repo-context';

const logger = new Logger('RepositoryConversionGate');

/** Also shown in the settings, for whoever missed the dialog. */
export function describeUnconverted(
  notes: Readonly<Record<string, UnconvertedReason>>,
  reasons: Record<UnconvertedReason, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(notes).map(([id, reason]) => [id, reasons[reason]]),
  );
}

/** Asks before converting a library from before version 1, and shows how that goes. */
export function RepositoryConversionGate() {
  const copy = useMessages().conversion;
  const repository = useRepository() as NativeRepository;
  const status = useRepositoryStatus();
  const [dismissed, setDismissed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const converting = starting || status.conversion !== null;
  const unconverted = Object.keys(status.unconvertedNotes).length > 0;
  const step = converting
    ? 'converting'
    : (finished || error) && unconverted
      ? 'result'
      : status.legacyNotes > 0 && !dismissed && !status.initializing
        ? 'ask'
        : null;
  const open = step !== null;

  useEffect(() => {
    if (!open) {
      return;
    }
    // Focus stays in the dialog, but keybinds listen on window and document. These keys still have
    // to work its buttons and focus trap.
    const block = (event: KeyboardEvent) => {
      if (!['Tab', 'Enter', ' '].includes(event.key)) {
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', block, true);
    window.addEventListener('keyup', block, true);
    return () => {
      window.removeEventListener('keydown', block, true);
      window.removeEventListener('keyup', block, true);
    };
  }, [open]);

  if (step === null) {
    return null;
  }

  const convert = async () => {
    setStarting(true);
    setError(null);
    try {
      await repository.convertLibrary();
      setFinished(true);
    } catch (failure) {
      logger.error('Could not convert the library', failure);
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setStarting(false);
    }
  };

  const progress = status.conversion;
  return (
    <Dialog open modal>
      <DialogContent showCloseButton={false} className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>
            {step === 'converting'
              ? copy.converting
              : step === 'result'
                ? copy.doneTitle
                : copy.title}
          </DialogTitle>
          <DialogDescription>
            {step === 'converting'
              ? copy.keepOpen
              : step === 'result'
                ? copy.doneDescription
                : copy.description}
          </DialogDescription>
        </DialogHeader>
        {step === 'converting' && (
          <>
            <div className="flex items-center gap-2.5 text-text-secondary text-xs">
              <Loader2 className="size-4 shrink-0 animate-spin" />
              {!progress || progress.total === 0
                ? copy.preparing
                : progress.completed === progress.total
                  ? copy.finishing
                  : copy.progress(progress.completed, progress.total)}
            </div>
            <Button
              variant="outline"
              onClick={() => void repository.cancelConversion()}
            >
              {copy.cancel}
            </Button>
          </>
        )}
        {step === 'result' && (
          <>
            <NoteProblems
              problems={describeUnconverted(
                status.unconvertedNotes,
                copy.reasons,
              )}
            />
            <Button
              onClick={() => {
                setFinished(false);
                setError(null);
              }}
            >
              {copy.done}
            </Button>
          </>
        )}
        {step === 'ask' && (
          <>
            {error && (
              <div className="wrap-anywhere grid gap-1 rounded-lg bg-destructive/5 px-4 py-2.5 text-xs">
                {status.config.kind !== 'local' && (
                  <p className="text-destructive">{copy.needsConnection}</p>
                )}
                <p
                  className={
                    status.config.kind === 'local'
                      ? 'text-destructive'
                      : 'text-text-muted'
                  }
                >
                  {error}
                </p>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDismissed(true)}>
                {copy.later}
              </Button>
              <Button onClick={() => void convert()}>
                {error ? copy.retry : copy.convert}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
