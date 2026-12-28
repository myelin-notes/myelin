import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useMessages } from '@myelin/editor/i18n';
import { NOTE_FILE_TYPE } from '@myelin/editor/sync/repo/file-types';
import { Button } from '@myelin/ui/button';
import { useRepository, useRepositoryStatus, type VFSNodeId } from '@/lib/sync';

interface OpenErrorProps {
  noteId: VFSNodeId;
  error: Error;
  onRetry: () => void;
}

/** Stands in for a note that could not be opened, which would otherwise look like an empty one. */
export function OpenError({ noteId, error, onRetry }: OpenErrorProps) {
  const copy = useMessages().conversion;
  const repository = useRepository();
  const { config, unconvertedNotes } = useRepositoryStatus();
  const problem = unconvertedNotes[noteId];
  const [legacy, setLegacy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void repository.getNode(noteId).then((node) => {
      if (!cancelled) {
        setLegacy(node?.type === 'file' && node.fileType !== NOTE_FILE_TYPE);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [repository, noteId]);

  const convert = (retry = false) => {
    setFailure(null);
    repository.convertLibrary(retry).then(onRetry, (cause: unknown) => {
      const message = cause instanceof Error ? cause.message : String(cause);
      setFailure(
        config.kind === 'local'
          ? message
          : `${copy.needsConnection} ${message}`,
      );
    });
  };

  // The other problems are not why a note stays closed.
  const reason =
    problem === 'version' || problem === 'missing-media' ? undefined : problem;
  const description = reason
    ? copy.reasons[reason]
    : legacy
      ? copy.notConverted
      : error.message;
  return (
    <div
      className="absolute inset-0 flex items-center justify-center bg-page px-6 py-8"
      style={{ zIndex: 30 }}
    >
      <div className="flex max-w-sm items-start gap-3 rounded-xl bg-surface px-4 py-3 text-text-secondary shadow-ambient">
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-text-muted" />
        <div className="grid justify-items-start gap-3">
          <div>
            <p className="m-0 font-medium text-sm text-text-primary">
              {copy.cannotOpen}
            </p>
            <p className="wrap-anywhere mt-1 mb-0 text-sm">
              {failure ?? description}
            </p>
          </div>
          {legacy && !reason ? (
            <Button onClick={() => convert()}>{copy.convert}</Button>
          ) : (
            <Button
              variant="outline"
              onClick={reason ? () => convert(true) : onRetry}
            >
              {copy.retry}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
