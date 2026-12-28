import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import type { FlagType } from '@myelin/editor/sync/repo/types';
import type { NoteFlag } from '@/lib/sync/repo/types';
import { UnreadableNotesError } from '@/lib/sync/repo/unreadable-notes';
import { useFlagTypeActions } from './flag-type-options';

const types: FlagType[] = [
  { id: 'todo', name: 'To-do', color: '#111111' },
  { id: 'review', name: 'Review', color: '#222222' },
];
const mocks = vi.hoisted(() => ({
  confirm: () => {},
  setTypes: vi.fn(async () => {}),
  warning: vi.fn(),
  repository: { listFlags: vi.fn(), editFlags: vi.fn() },
}));

vi.mock('@myelin/editor/i18n', async (original) => {
  const i18n = await original<typeof import('@myelin/editor/i18n')>();
  return { ...i18n, useMessages: i18n.getMessages };
});
vi.mock('sonner', () => ({
  toast: { warning: mocks.warning, error: vi.fn() },
}));
vi.mock('@/lib/sync', () => ({ useRepository: () => mocks.repository }));
vi.mock('@myelin/editor/flag-types', () => ({
  FLAG_COLORS: [],
  useFlagTypes: () => ({ types, setTypes: mocks.setTypes }),
}));
// The dialog is reduced to its confirm button, which the test presses.
vi.mock('@/components/ui/alert-dialog', () => {
  const Through = ({ children }: { children?: React.ReactNode }) => children;
  const Nothing = () => null;
  return {
    AlertDialog: Through,
    AlertDialogContent: Through,
    AlertDialogFooter: Through,
    AlertDialogHeader: Nothing,
    AlertDialogTitle: Nothing,
    AlertDialogDescription: Nothing,
    AlertDialogCancel: Nothing,
    AlertDialogAction: ({ onClick }: { onClick: () => void }) => {
      mocks.confirm = onClick;
      return null;
    },
  };
});

const flag = { noteId: 'a', id: 'f', flagTypeId: 'review' } as NoteFlag;

/** Deletes the "review" type as the flag type list does, confirming if asked. */
async function removeReview() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', {
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  const root = createRoot({
    nodeType: 1,
    tagName: 'DIV',
    ownerDocument: {
      nodeType: 9,
      addEventListener: () => {},
      defaultView: { document: {}, HTMLIFrameElement: class {} },
    },
    addEventListener: () => {},
  } as unknown as HTMLElement);
  let remove = (_type: FlagType) => {};
  function Actions() {
    const actions = useFlagTypeActions();
    remove = actions.remove;
    return actions.removalDialog;
  }
  await act(async () => root.render(<Actions />));
  await act(async () => remove(types[1]));
  await act(async () => mocks.confirm());
  await act(async () => root.unmount());
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.confirm = () => {};
});

it('keeps a flag type while a note that could not be read may use it, and names it', async () => {
  for (const used of [[], [flag]]) {
    mocks.repository.listFlags.mockResolvedValue({
      flags: used,
      unreadNotes: ['Damaged'],
    });
    await removeReview();
  }
  expect(mocks.repository.editFlags).not.toHaveBeenCalled();
  expect(mocks.setTypes).not.toHaveBeenCalled();
  expect(mocks.warning).toHaveBeenCalledTimes(2);
  expect(mocks.warning.mock.calls[0][1].description).toContain('Damaged');
});

it('keeps a flag type when an unreadable note stops removing its flags', async () => {
  mocks.repository.listFlags.mockResolvedValue({
    flags: [flag],
    unreadNotes: [],
  });
  mocks.repository.editFlags.mockRejectedValue(
    new UnreadableNotesError(['Damaged']),
  );
  await removeReview();
  expect(mocks.setTypes).not.toHaveBeenCalled();
});

it('deletes a flag type when every note could be read', async () => {
  mocks.repository.listFlags.mockResolvedValue({
    flags: [flag],
    unreadNotes: [],
  });
  mocks.repository.editFlags.mockResolvedValue([]);
  await removeReview();
  expect(mocks.setTypes).toHaveBeenCalledExactlyOnceWith([types[0]]);
});
