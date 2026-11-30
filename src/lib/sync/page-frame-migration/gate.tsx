import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { useMessages } from '@myelin/editor/i18n';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { PageFrameMigrationProgress } from './migrate';

export function PageFrameMigrationDialog({
  progress,
}: {
  progress: PageFrameMigrationProgress;
}) {
  const copy = useMessages().pageFrameMigration;

  // The app may be mounted behind the dialog (a repository switch), and keybinds listen on window.
  useEffect(() => {
    const block = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') {
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', block, true);
    window.addEventListener('keyup', block, true);
    return () => {
      window.removeEventListener('keydown', block, true);
      window.removeEventListener('keyup', block, true);
    };
  }, []);

  return (
    <Dialog open modal>
      <DialogContent showCloseButton={false} className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2.5 text-text-secondary text-xs">
          <Loader2 className="size-4 shrink-0 animate-spin" />
          {copy.progress(progress.completed, progress.total)}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const DONE_KEY_PREFIX = 'page-frame-migration-v3:';

export function isPageFrameMigrationDone(identity: string): boolean {
  try {
    return localStorage.getItem(DONE_KEY_PREFIX + identity) === '1';
  } catch {
    return false;
  }
}

export function markPageFrameMigrationDone(identity: string): void {
  try {
    localStorage.setItem(DONE_KEY_PREFIX + identity, '1');
  } catch {
    // Without storage the sweep reruns next launch; already-migrated frames are skipped cheaply.
  }
}
