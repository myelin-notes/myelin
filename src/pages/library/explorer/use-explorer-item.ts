import { useEffect, useRef, useState } from 'react';
import { useMessages } from '@myelin/editor/i18n';
import { UserPrefs } from '@myelin/editor/user-prefs';
import { Logger } from '@myelin/shared/logger';
import { warnUnreadableNotes } from '@/components/unreadable-notes-toast';
import { cleanName } from '@/lib/note/name-pattern';
import { type NoteBacklink, useRepository, type VFSNodeId } from '@/lib/sync';
import { renameNoteReferences } from '@/lib/sync/repo/rename-note-references';
import { createItemDragImage, type DragItemKind } from './create-drag-image';
import { evaluateRenameDecision } from './rename-decision';
import { suppressHoverUntilPointerMove } from './suppress-hover';

const logger = new Logger('ExplorerItem');

export type RenameReferencesChoice = 'always' | 'yes' | 'no' | 'cancel';

export interface RenameReferencesPrompt {
  mentionCount: number;
  noteCount: number;
}

interface PendingRenameReferencesPrompt extends RenameReferencesPrompt {
  oldName: string;
  newName: string;
  backlinks: NoteBacklink[];
}

interface UseExplorerItemOptions {
  nodeId: string;
  name: string;
  dragKind: DragItemKind;
  /** Every node a drag or remove acts on; defaults to just `nodeId`. */
  nodeIds?: readonly string[];
  onChanged: () => void | Promise<void>;
  initialRenaming?: boolean;
  /**
   * Text the initial rename starts with, caret at the end, instead of `name` selected. The
   * committed value also drops trailing separators (see `cleanName`).
   */
  initialRenameValue?: string;
  onRenameEnd?: (nodeId: string) => void;
  renameReferencesOnRename?: boolean;
}

export function useExplorerItem({
  nodeId,
  name,
  dragKind,
  nodeIds = [nodeId],
  onChanged,
  initialRenaming,
  initialRenameValue,
  onRenameEnd,
  renameReferencesOnRename,
}: UseExplorerItemOptions) {
  const strings = useMessages();
  const repository = useRepository();
  const [renaming, setRenaming] = useState(initialRenaming ?? false);
  const [previousInitialRenaming, setPreviousInitialRenaming] =
    useState(initialRenaming);
  const [dragging, setDragging] = useState(false);
  // New rows mount with `initialRenaming` already true, so the change check below never fires.
  const [renameValue, setRenameValue] = useState(
    initialRenaming ? (initialRenameValue ?? name) : name,
  );
  const [prefilled, setPrefilled] = useState(
    !!initialRenaming && initialRenameValue !== undefined,
  );
  const [pendingReferencesPrompt, setPendingReferencesPrompt] =
    useState<PendingRenameReferencesPrompt | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const renameInFlightRef = useRef(false);

  if (initialRenaming !== previousInitialRenaming) {
    setPreviousInitialRenaming(initialRenaming);
    if (initialRenaming) {
      setRenameValue(initialRenameValue ?? name);
      setPrefilled(initialRenameValue !== undefined);
      setRenaming(true);
    }
  }

  useEffect(() => {
    const input = inputRef.current;
    if (!renaming || !input) {
      return;
    }
    input.focus();
    if (prefilled) {
      input.setSelectionRange(input.value.length, input.value.length);
    } else {
      input.select();
    }

    // A press elsewhere on the row would blur the input, ending the rename before the row's
    // click handler runs, so that click opens the item. Refocusing inside the tap also lets
    // iOS raise the keyboard, which the focus above can't (it runs outside a user gesture).
    const row = input.closest('button');
    const keepFocus = (e: MouseEvent) => {
      if (e.target !== input) {
        e.preventDefault();
        input.focus();
      }
    };
    row?.addEventListener('mousedown', keepFocus);
    return () => row?.removeEventListener('mousedown', keepFocus);
  }, [renaming, prefilled]);

  const startRenaming = () => {
    setRenameValue(name);
    setPrefilled(false);
    setRenaming(true);
  };

  const cancelRenaming = () => {
    setRenaming(false);
    setPrefilled(false);
    onRenameEnd?.(nodeId);
    setRenameValue(name);
  };

  const commitRename = async (
    trimmed: string,
    options: {
      updateReferences: boolean;
      backlinks?: readonly NoteBacklink[];
    },
  ) => {
    try {
      // First, because an unreadable note stops the whole rename.
      if (options.updateReferences) {
        await renameNoteReferences(
          repository,
          nodeId as VFSNodeId,
          trimmed,
          options.backlinks,
        );
      }
      await repository.renameNode(nodeId, trimmed);
    } catch (err) {
      if (!warnUnreadableNotes(err)) {
        logger.error('Failed to rename node', err, { nodeId, trimmed });
      }
    }
    setRenaming(false);
    setPrefilled(false);
    onRenameEnd?.(nodeId);
    await onChanged();
  };

  const loadBacklinks = async (): Promise<NoteBacklink[]> => {
    if (!renameReferencesOnRename) {
      return [];
    }
    try {
      return await repository.getBacklinks(nodeId as VFSNodeId);
    } catch (err) {
      logger.error('Failed to load backlinks before rename', err, { nodeId });
      return [];
    }
  };

  const handleRename = async () => {
    // Guards re-entry: handleRename runs on Enter and onBlur. When it sets
    // renaming=false the input unmounts, firing onBlur and re-invoking this.
    if (renameInFlightRef.current) {
      return;
    }

    const trimmed = prefilled ? cleanName(renameValue) : renameValue.trim();
    if (!trimmed || trimmed === name) {
      cancelRenaming();
      return;
    }

    renameInFlightRef.current = true;
    try {
      const backlinks = await loadBacklinks();
      const decision = evaluateRenameDecision(
        backlinks,
        UserPrefs.get('alwaysRenameNoteReferences'),
      );

      if (decision.kind === 'plain') {
        await commitRename(trimmed, { updateReferences: false });
      } else if (decision.kind === 'commit-with-refs') {
        await commitRename(trimmed, { updateReferences: true, backlinks });
      } else {
        setPendingReferencesPrompt({
          oldName: name,
          newName: trimmed,
          mentionCount: decision.mentionCount,
          noteCount: decision.noteCount,
          backlinks,
        });
        setRenaming(false);
        onRenameEnd?.(nodeId);
      }
    } finally {
      renameInFlightRef.current = false;
    }
  };

  const chooseRenameReferences = async (choice: RenameReferencesChoice) => {
    if (renameInFlightRef.current) {
      return;
    }

    const pending = pendingReferencesPrompt;
    if (!pending) {
      return;
    }

    setPendingReferencesPrompt(null);
    if (choice === 'cancel') {
      return;
    }
    if (choice === 'always') {
      UserPrefs.set('alwaysRenameNoteReferences', true);
    }

    renameInFlightRef.current = true;
    try {
      await commitRename(pending.newName, {
        updateReferences: choice !== 'no',
        backlinks: pending.backlinks,
      });
    } finally {
      renameInFlightRef.current = false;
    }
  };

  const handleRemove = async () => {
    for (const id of nodeIds) {
      try {
        await repository.deleteNode(id);
      } catch (err) {
        logger.error('Failed to delete node', err, { nodeId: id });
      }
    }
    await onChanged();
  };

  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData(
      'application/myelin-item',
      JSON.stringify({ nodeIds }),
    );
    e.dataTransfer.effectAllowed = 'move';

    const label =
      nodeIds.length > 1
        ? strings.library.explorerTree.selectedCount(nodeIds.length)
        : name;
    const { element, cleanup } = createItemDragImage(label, dragKind);
    e.dataTransfer.setDragImage(element, 16, element.offsetHeight / 2);
    requestAnimationFrame(cleanup);

    setDragging(true);
  };

  const handleDragEnd = () => {
    setDragging(false);
    suppressHoverUntilPointerMove();
  };

  const renameInputProps = {
    ref: inputRef,
    value: renameValue,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setRenameValue(e.target.value),
    onBlur: handleRename,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        handleRename();
      }
      if (e.key === 'Escape') {
        cancelRenaming();
      }
    },
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
  };

  return {
    renaming,
    dragging,
    startRenaming,
    handleRemove,
    handleDragStart,
    handleDragEnd,
    renameInputProps,
    renameReferencesPrompt: pendingReferencesPrompt
      ? {
          mentionCount: pendingReferencesPrompt.mentionCount,
          noteCount: pendingReferencesPrompt.noteCount,
        }
      : null,
    chooseRenameReferences,
  };
}
