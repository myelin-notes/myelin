import { toast } from 'sonner';
import { getMessages } from '@myelin/editor/i18n';

/** Names the notes a change across notes had to leave out. */
export function warnSkippedNotes(names: readonly string[] | undefined): void {
  if (!names?.length) {
    return;
  }
  const copy = getMessages().skippedNotes;
  toast.warning(copy.title, {
    description: copy.description(names.join(', ')),
  });
}
