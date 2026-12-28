import { toast } from 'sonner';
import { getMessages } from '@myelin/editor/i18n';
import { UnreadableNotesError } from '@/lib/sync/repo/unreadable-notes';

/** Names the notes that stopped a change across notes. False if `error` is something else. */
export function warnUnreadableNotes(error: unknown): boolean {
  if (!(error instanceof UnreadableNotesError)) {
    return false;
  }
  const copy = getMessages().unreadableNotes;
  toast.warning(copy.title, {
    description: copy.description(error.names.join(', ')),
  });
  return true;
}
