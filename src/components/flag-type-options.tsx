import { useState } from 'react';
import { Flag, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ColorSwatch } from '@myelin/editor/components/color-swatch';
import { resolveFlagType } from '@myelin/editor/elements/flag-element';
import { FLAG_COLORS, useFlagTypes } from '@myelin/editor/flag-types';
import { useMessages } from '@myelin/editor/i18n';
import { PLAN_LIMITS, planLimit, promptUpgrade } from '@myelin/editor/plan';
import type { FlagType } from '@myelin/editor/sync/repo/types';
import type { ToolOption } from '@myelin/editor/tools/tool';
import { cn } from '@myelin/editor/utils';
import { Logger } from '@myelin/shared/logger';
import { errorDescription } from '@/components/command-palette/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useRepository } from '@/lib/sync';
import type { NoteFlag } from '@/lib/sync/repo/types';

const logger = new Logger('FlagTypeOptions');

// No hover tint: it would stack on the row's own hover tint.
const rowButtonClass =
  'flex pointer-coarse:size-8 size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-text-muted transition-colors hover:text-text-primary';

export function useFlagTypeActions(onFlagsRemoved?: () => void) {
  const strings = useMessages();
  const labels = strings.canvas.flagTypes;
  const repository = useRepository();
  const { types, setTypes } = useFlagTypes();
  const [pendingRemoval, setPendingRemoval] = useState<{
    type: FlagType;
    flags: NoteFlag[];
    unreadNotes: string[];
  } | null>(null);

  const save = (next: FlagType[]) => {
    setTypes(next).catch((error) => {
      logger.error('Failed to save flag types', error);
    });
  };
  const update = (id: string, changes: Partial<FlagType>) =>
    save(
      types.map((type) => (type.id === id ? { ...type, ...changes } : type)),
    );
  // `null` when the plan limit sent the user to the upgrade prompt instead.
  const add = (): string | null => {
    if (types.length >= planLimit('flagTypes')) {
      promptUpgrade('limits');
      return null;
    }
    const used = new Set(types.map((type) => type.color));
    const color =
      FLAG_COLORS.find((candidate) => !used.has(candidate)) ?? FLAG_COLORS[0];
    const id = crypto.randomUUID();
    save([...types, { id, name: labels.newFlag, color }]);
    return id;
  };
  // A note that could not be read may still use the type, so the type then stays.
  const removeType = (type: FlagType, unreadNotes: readonly string[]) => {
    if (unreadNotes.length === 0) {
      save(types.filter((candidate) => candidate.id !== type.id));
      return;
    }
    toast.warning(labels.kept, {
      description: labels.keptDescription(unreadNotes.join(', ')),
    });
  };
  // Flags of a deleted type would silently resolve to the first remaining type, so they go too.
  const remove = (type: FlagType) => {
    repository.listFlags().then(
      ({ flags, unreadNotes }) => {
        const used = flags.filter(
          (flag) => resolveFlagType(types, flag.flagTypeId)?.id === type.id,
        );
        if (used.length === 0) {
          removeType(type, unreadNotes);
        } else {
          setPendingRemoval({ type, flags: used, unreadNotes });
        }
      },
      (error) => {
        logger.error('Failed to list flags', error);
      },
    );
  };
  const confirmRemoval = () => {
    if (!pendingRemoval) {
      return;
    }
    const { type, flags, unreadNotes } = pendingRemoval;
    setPendingRemoval(null);
    repository.editFlags(flags, { action: 'remove' }).then(
      (skippedNotes) => {
        removeType(type, [...new Set([...unreadNotes, ...skippedNotes])]);
        onFlagsRemoved?.();
      },
      (error) => {
        logger.error('Failed to delete flags of a removed type', error);
        toast.error(strings.flagsPage.editFailed, {
          description: errorDescription(error),
        });
      },
    );
  };

  const removalDialog = (
    <AlertDialog
      open={pendingRemoval !== null}
      onOpenChange={(open) => {
        if (!open) {
          setPendingRemoval(null);
        }
      }}
    >
      <AlertDialogContent>
        {pendingRemoval && (
          <AlertDialogHeader>
            <AlertDialogTitle>
              {labels.removeTitle(pendingRemoval.type.name)}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {labels.removeDescription(pendingRemoval.flags.length)}
            </AlertDialogDescription>
          </AlertDialogHeader>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{strings.common.cancel}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirmRemoval}>
            {labels.removeConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return {
    types,
    canAdd: types.length < PLAN_LIMITS.pro.flagTypes,
    canRemove: types.length > 1,
    add,
    update,
    remove,
    confirmingRemoval: pendingRemoval !== null,
    removalDialog,
  };
}

export function FlagTypeOptions({
  option,
}: {
  option: Extract<ToolOption, { type: 'flag' }>;
}) {
  const labels = useMessages().canvas.flagTypes;
  const { types, canAdd, canRemove, add, update, remove, removalDialog } =
    useFlagTypeActions();
  const [editingId, setEditingId] = useState<string | null>(null);
  const active = resolveFlagType(types, option.value);

  return (
    <div className="flex flex-col gap-1.5">
      <span className="select-none font-medium text-text-muted text-xs">
        {option.label}
      </span>
      <div className="flex flex-col gap-0.5">
        {types.map((type) =>
          type.id === editingId ? (
            <FlagTypeEditor
              key={type.id}
              type={type}
              onChange={(changes) => update(type.id, changes)}
              onDone={() => setEditingId(null)}
            />
          ) : (
            <div
              key={type.id}
              className={cn(
                'flex items-center gap-0.5 rounded-md transition-colors',
                type === active ? 'bg-hover-tint' : 'hover:bg-hover-tint',
              )}
            >
              <button
                type="button"
                aria-pressed={type === active}
                onClick={() => option.set(type.id)}
                className="flex pointer-coarse:min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent px-2 py-1.5 text-left font-medium text-text-primary text-xs"
              >
                <Flag
                  className="size-3.5 shrink-0"
                  style={{ color: type.color }}
                />
                <span className="truncate">{type.name}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingId(type.id)}
                aria-label={labels.edit}
                title={labels.edit}
                className={rowButtonClass}
              >
                <Pencil className="size-3" />
              </button>
              {canRemove && (
                <button
                  type="button"
                  onClick={() => remove(type)}
                  aria-label={labels.remove}
                  title={labels.remove}
                  className={rowButtonClass}
                >
                  <Trash2 className="size-3" />
                </button>
              )}
            </div>
          ),
        )}
      </div>
      {canAdd && (
        <button
          type="button"
          onClick={() => {
            const id = add();
            if (id) {
              option.set(id);
              setEditingId(id);
            }
          }}
          className="flex pointer-coarse:min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border-none bg-muted px-2.5 py-1.5 font-medium text-text-secondary text-xs transition-colors hover:bg-card-active hover:text-text-primary"
        >
          <Plus className="size-3.5 shrink-0" />
          {labels.newFlag}
        </button>
      )}
      {removalDialog}
    </div>
  );
}

function FlagTypeEditor({
  type,
  onChange,
  onDone,
}: {
  type: FlagType;
  onChange: (changes: Partial<FlagType>) => void;
  onDone: () => void;
}) {
  const labels = useMessages().canvas.flagTypes;
  const [name, setName] = useState(type.name);
  const commit = () => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== type.name) {
      onChange({ name: trimmed });
    }
    onDone();
  };

  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted p-2">
      <input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit();
          } else if (event.key === 'Escape') {
            event.stopPropagation();
            onDone();
          }
        }}
        aria-label={labels.name}
        placeholder={labels.name}
        className="w-full rounded-md bg-card px-2 py-1.5 text-text-primary text-xs outline-none"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {FLAG_COLORS.map((color) => (
          <ColorSwatch
            key={color}
            color={color}
            active={type.color === color}
            // Keeps focus in the name field so its blur doesn't close the editor first.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onChange({ color })}
          />
        ))}
      </div>
    </div>
  );
}
