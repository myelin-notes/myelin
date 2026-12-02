import { useState } from 'react';
import { Flag, Pencil, Trash2 } from 'lucide-react';
import { useMessages } from '@myelin/editor/i18n';
import type { FlagType } from '@myelin/editor/sync/repo/types';
import { cn } from '@myelin/editor/utils';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@myelin/ui/context-menu';
import { Checkbox } from '@/components/ui/checkbox';
import type { FlagEdit, NoteFlag } from '@/lib/sync/repo/types';

const menuItemClass =
  'gap-2.5 rounded-md px-3 py-2 text-sm text-text-secondary focus:bg-surface focus:text-text-primary';

export function FlagRow({
  flag,
  type,
  types,
  selected,
  indentRem,
  onSelect,
  onOpen,
  onEdit,
  onDelete,
}: {
  flag: NoteFlag;
  type: FlagType;
  types: FlagType[];
  selected: boolean;
  indentRem: number;
  onSelect: (selected: boolean) => void;
  onOpen: () => void;
  onEdit: (edit: FlagEdit) => void;
  onDelete: () => void;
}) {
  const strings = useMessages();
  const labels = strings.flagsPage;
  const untitled = strings.canvas.flags.untitled;
  const [renameValue, setRenameValue] = useState<string | null>(null);

  const commitRename = () => {
    if (renameValue === null) {
      return;
    }
    const label = renameValue.trim();
    setRenameValue(null);
    if (label !== flag.label) {
      onEdit({ action: 'rename', label });
    }
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger
        className={cn(
          'flex items-center gap-2 rounded-md pl-2 transition-colors hover:bg-hover-tint',
          selected && 'bg-surface',
        )}
        style={{ marginLeft: `${indentRem}rem` }}
      >
        <Checkbox
          checked={selected}
          onCheckedChange={onSelect}
          aria-label={flag.label || untitled}
        />
        {renameValue === null ? (
          <button
            type="button"
            onClick={onOpen}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1 pr-2 text-left text-sm text-text-secondary transition-colors hover:text-text-primary"
          >
            <Flag
              className="size-3.5 shrink-0"
              style={{ color: type.color, fill: type.color }}
            />
            <span className="truncate">{flag.label || untitled}</span>
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2 py-1 pr-2">
            <Flag
              className="size-3.5 shrink-0"
              style={{ color: type.color, fill: type.color }}
            />
            <input
              autoFocus
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              onFocus={(event) => event.target.select()}
              onBlur={commitRename}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  commitRename();
                }
                if (event.key === 'Escape') {
                  setRenameValue(null);
                }
              }}
              placeholder={untitled}
              aria-label={strings.library.itemMenu.rename}
              className="w-full min-w-0 select-text border-primary border-b bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
            />
          </div>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent
        // Returning focus to the row would blur the rename input as soon as it opens.
        finalFocus={false}
        className="min-w-[180px] rounded-xl bg-page p-1.5 shadow-ambient"
      >
        <ContextMenuItem
          className={menuItemClass}
          onClick={() => setRenameValue(flag.label)}
        >
          <Pencil className="size-4" />
          {strings.library.itemMenu.rename}
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger
            className={cn(
              menuItemClass,
              'data-open:bg-surface data-open:text-text-primary',
            )}
          >
            <Flag className="size-4" />
            {labels.changeType}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-[160px] rounded-xl bg-page p-1.5 shadow-ambient">
            {types.map((candidate) => (
              <ContextMenuItem
                key={candidate.id}
                disabled={candidate.id === type.id}
                onClick={() =>
                  onEdit({ action: 'set-type', flagTypeId: candidate.id })
                }
                className={menuItemClass}
              >
                <Flag
                  className="size-3.5 shrink-0"
                  style={{ color: candidate.color, fill: candidate.color }}
                />
                <span className="truncate">{candidate.name}</span>
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuItem
          className="gap-2.5 rounded-md px-3 py-2 text-destructive text-sm focus:bg-destructive/10 focus:text-destructive focus:*:[svg]:text-destructive"
          onClick={onDelete}
        >
          <Trash2 className="size-4" />
          {labels.delete}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
