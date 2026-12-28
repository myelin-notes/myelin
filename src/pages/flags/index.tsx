import { useEffect, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowDownZA,
  CalendarPlus,
  ChevronRight,
  Clock,
  Flag,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { resolveFlagType } from '@myelin/editor/elements/flag-element';
import { useLocale, useMessages } from '@myelin/editor/i18n';
import { formatNumber } from '@myelin/editor/i18n/format';
import { NOTE_FILE_TYPE } from '@myelin/editor/sync/repo/file-types';
import type { FlagType } from '@myelin/editor/sync/repo/types';
import { cn } from '@myelin/editor/utils';
import { Logger } from '@myelin/shared/logger';
import { errorDescription } from '@/components/command-palette/utils';
import { useFlagTypeActions } from '@/components/flag-type-options';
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
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { warnUnreadableNotes } from '@/components/unreadable-notes-toast';
import { openNote } from '@/lib/note/navigation';
import { useRepository, useRepositoryStatus } from '@/lib/sync';
import { isTemplatesRoot } from '@/lib/sync/repo/shared';
import type { FlagEdit, NoteFlag } from '@/lib/sync/repo/types';
import { useTabController } from '@/lib/tabs/context';
import type { ExplorerSortMode } from '@/pages/library/explorer/explorer-model';
import { FolderGlyph } from '@/pages/library/explorer/templates-folder';
import { setFlagsFilter, useFlagsFilter } from './filter';
import { FlagRow } from './flag-row';
import { buildFlagTree, type FlagEntry, type FlagTreeItem } from './flag-tree';
import { FlagTypePopover } from './flag-type-popover';

const logger = new Logger('FlagsPage');

const toolbarButtonClass =
  'flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 font-medium text-text-secondary text-xs transition-colors hover:bg-hover-tint hover:text-text-primary';

const chipClass =
  'flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 font-medium text-xs transition-colors';
const SORT_MODES: ExplorerSortMode[] = [
  'name-asc',
  'name-desc',
  'modified',
  'created',
];

// Matches the flag rows' ml-6.5: the 18px checkbox plus its 8px gap.
const INDENT_REM = 1.625;

const chipOffClass =
  'border-border-subtle text-text-muted hover:bg-hover-tint hover:text-text-primary';

// Duplicated notes copy their flags' ids, so an id alone is not unique.
function flagKey(flag: NoteFlag): string {
  return `${flag.noteId}/${flag.id}`;
}

export function FlagsPage() {
  const strings = useMessages();
  const labels = strings.flagsPage;
  const locale = useLocale();
  const repository = useRepository();
  const { dataVersion } = useRepositoryStatus();
  const tabController = useTabController();
  const filter = useFlagsFilter();
  const [flags, setFlags] = useState<NoteFlag[] | null>(null);
  const [unreadNotes, setUnreadNotes] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const flagTypes = useFlagTypeActions(() => setReloadKey((key) => key + 1));
  const { types } = flagTypes;
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const editingType = types.find((type) => type.id === editingTypeId);
  const [editingAnchor, setEditingAnchor] = useState<HTMLElement | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<NoteFlag[] | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: dataVersion and reloadKey are change triggers
  useEffect(() => {
    let cancelled = false;
    repository.listFlags().then(
      (next) => {
        if (!cancelled) {
          setFlags(next.flags);
          setUnreadNotes(next.unreadNotes);
          setFailed(false);
        }
      },
      (error) => {
        logger.error('Failed to list flags', error);
        if (!cancelled) {
          setFailed(true);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [repository, dataVersion, reloadKey]);

  const query = filter.query.trim().toLocaleLowerCase();
  // Ignores ids of types deleted since they were picked, which would otherwise hide every flag.
  const activeTypeIds = filter.typeIds.filter((id) =>
    types.some((type) => type.id === id),
  );
  const typeCounts = new Map<FlagType, number>();
  let matchCount = 0;
  const entries: FlagEntry[] = [];
  for (const flag of flags ?? []) {
    if (
      query &&
      ![
        flag.label,
        flag.note.name,
        ...flag.folders.map(({ name }) => name),
      ].some((text) => text.toLocaleLowerCase().includes(query))
    ) {
      continue;
    }
    const type = resolveFlagType(types, flag.flagTypeId);
    if (!type) {
      continue;
    }
    typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1);
    matchCount++;
    if (activeTypeIds.length > 0 && !activeTypeIds.includes(type.id)) {
      continue;
    }
    entries.push({ type, flag });
  }
  const tree = buildFlagTree(entries, filter.sortMode);
  const visible = entries.map(({ flag }) => flag);
  // Only what is on screen, so flags hidden by a later filter change are never edited.
  const selectedFlags = visible.filter((flag) => selected.has(flagKey(flag)));

  const select = (keys: string[], on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (on) {
          next.add(key);
        } else {
          next.delete(key);
        }
      }
      return next;
    });

  const toggleCollapsed = (id: string) => {
    const next = new Set(collapsed);
    if (!next.delete(id)) {
      next.add(id);
    }
    setCollapsed(next);
  };

  const toggleType = (id: string) =>
    setFlagsFilter({
      typeIds: activeTypeIds.includes(id)
        ? activeTypeIds.filter((active) => active !== id)
        : [...activeTypeIds, id],
    });

  const applyEdit = (targets: NoteFlag[], edit: FlagEdit) => {
    if (edit.action === 'rename') {
      // Shows the new label at once instead of the old one until the reload lands.
      setFlags(
        (current) =>
          current?.map((flag) =>
            targets.includes(flag) ? { ...flag, label: edit.label } : flag,
          ) ?? null,
      );
    }
    repository.editFlags(targets, edit).then(
      () => {
        select(targets.map(flagKey), false);
        setReloadKey((key) => key + 1);
      },
      (error) => {
        if (!warnUnreadableNotes(error)) {
          logger.error('Failed to edit flags', error, { action: edit.action });
          toast.error(labels.editFailed, {
            description: errorDescription(error),
          });
        }
        setReloadKey((key) => key + 1);
      },
    );
  };

  const renderItem = (item: FlagTreeItem, depth: number) => {
    const { node } = item;
    const keys = item.entries.map(({ flag }) => flagKey(flag));
    const isCollapsed = collapsed.has(node.id);
    const name =
      item.kind === 'folder' && isTemplatesRoot(item.node)
        ? strings.library.templates.title
        : node.name;
    return (
      <section key={node.id}>
        <div
          className="flex items-center gap-2 rounded-md pl-2 transition-colors hover:bg-hover-tint"
          style={{ marginLeft: `${depth * INDENT_REM}rem` }}
        >
          <Checkbox
            checked={keys.every((key) => selected.has(key))}
            onCheckedChange={(checked) => select(keys, checked)}
            aria-label={name}
          />
          <button
            type="button"
            aria-expanded={!isCollapsed}
            onClick={() => toggleCollapsed(node.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pr-2 text-left"
          >
            <ChevronRight
              className={cn(
                'size-3.5 shrink-0 text-text-muted transition-transform',
                !isCollapsed && 'rotate-90',
              )}
            />
            {item.kind === 'folder' && (
              <FolderGlyph folder={item.node} className="size-4 shrink-0" />
            )}
            <span className="min-w-0 flex-1 truncate font-medium text-sm text-text-primary">
              {name}
            </span>
            <span className="rounded-md bg-surface px-1.5 py-0.5 font-medium text-[11px] text-text-secondary tabular-nums">
              {formatNumber(item.entries.length, locale)}
            </span>
          </button>
        </div>
        {!isCollapsed &&
          (item.kind === 'folder'
            ? item.children.map((child) => renderItem(child, depth + 1))
            : item.entries.map(({ type, flag }, index) => (
                <FlagRow
                  key={keys[index]}
                  flag={flag}
                  type={type}
                  types={types}
                  selected={selected.has(keys[index])}
                  indentRem={(depth + 1) * INDENT_REM}
                  onSelect={(checked) => select([keys[index]], checked)}
                  onOpen={() =>
                    openNote(
                      tabController,
                      {
                        fileType: NOTE_FILE_TYPE,
                        id: flag.noteId,
                        flagId: flag.id,
                      },
                      flag.note.name,
                    )
                  }
                  onEdit={(edit) => applyEdit([flag], edit)}
                  onDelete={() => setPendingDelete([flag])}
                />
              )))}
      </section>
    );
  };

  return (
    <div className="relative flex h-full w-full bg-page">
      <main className="flex-1 overflow-y-auto px-6 pt-8 pb-12 sm:px-8 md:px-10 md:pt-12 lg:px-12">
        <div className="mx-auto w-full max-w-3xl">
          <h1
            className="mb-8 font-extralight font-heading text-text-primary tracking-tight"
            style={{ fontSize: 'var(--fluid-display)' }}
          >
            {labels.title}
          </h1>

          <div className="flex items-center gap-1.5">
            <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl bg-card px-3 ring-1 ring-border-subtle/70 focus-within:ring-accent-dark/15">
              <Search className="size-3.5 shrink-0 text-text-muted" />
              <input
                type="text"
                value={filter.query}
                onChange={(event) =>
                  setFlagsFilter({ query: event.target.value })
                }
                placeholder={labels.searchPlaceholder}
                aria-label={labels.searchPlaceholder}
                className="w-full min-w-0 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
              />
            </label>
            <button
              type="button"
              onClick={() =>
                setFlagsFilter({
                  sortMode:
                    SORT_MODES[
                      (SORT_MODES.indexOf(filter.sortMode) + 1) %
                        SORT_MODES.length
                    ],
                })
              }
              aria-label={strings.library.sortLabel(
                strings.library.sortModes[filter.sortMode],
              )}
              title={strings.library.sortLabel(
                strings.library.sortModes[filter.sortMode],
              )}
              className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-text-secondary transition-colors hover:bg-hover-tint hover:text-text-primary"
            >
              {filter.sortMode === 'name-asc' && (
                <ArrowDownAZ className="size-4" />
              )}
              {filter.sortMode === 'name-desc' && (
                <ArrowDownZA className="size-4" />
              )}
              {filter.sortMode === 'modified' && <Clock className="size-4" />}
              {filter.sortMode === 'created' && (
                <CalendarPlus className="size-4" />
              )}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={activeTypeIds.length === 0}
              onClick={() => setFlagsFilter({ typeIds: [] })}
              className={cn(
                chipClass,
                activeTypeIds.length === 0
                  ? 'border-transparent bg-accent-dark text-text-on-dark'
                  : chipOffClass,
              )}
            >
              {labels.allTypes}
              <span className="tabular-nums opacity-70">
                {formatNumber(matchCount, locale)}
              </span>
            </button>
            {types.map((type) => {
              const active = activeTypeIds.includes(type.id);
              return (
                <span
                  key={type.id}
                  ref={type.id === editingTypeId ? setEditingAnchor : undefined}
                  className="group relative inline-flex"
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleType(type.id)}
                    className={cn(
                      chipClass,
                      active ? 'text-text-primary' : chipOffClass,
                    )}
                    style={
                      active
                        ? {
                            borderColor: type.color,
                            backgroundColor: `color-mix(in srgb, ${type.color} 16%, transparent)`,
                          }
                        : undefined
                    }
                  >
                    {/* Filled only while active, so the icon carries the state too. */}
                    <Flag
                      className="size-3.5 shrink-0"
                      style={{
                        color: type.color,
                        fill: active ? type.color : 'none',
                      }}
                    />
                    <span className="max-w-40 truncate">{type.name}</span>
                    <span className="tabular-nums opacity-70">
                      {formatNumber(typeCounts.get(type) ?? 0, locale)}
                    </span>
                  </button>
                  {flagTypes.canRemove && (
                    // Always shown on touch: there's no hover to reveal it.
                    <button
                      type="button"
                      onClick={() => {
                        if (type.id === editingTypeId) {
                          setEditingTypeId(null);
                        }
                        flagTypes.remove(type);
                      }}
                      aria-label={`${strings.canvas.flagTypes.remove} ${type.name}`}
                      title={strings.canvas.flagTypes.remove}
                      className="absolute -top-1.5 -right-1.5 flex pointer-coarse:size-5 size-4 cursor-pointer items-center justify-center rounded-full bg-card p-0 text-text-secondary pointer-fine:opacity-0 transition-opacity duration-100 hover:text-text-primary pointer-fine:group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100"
                      style={{
                        boxShadow:
                          'inset 0 0 0 0.5px var(--border-ghost), 0 1px 3px rgb(var(--shadow-rgb) / 0.15)',
                      }}
                    >
                      <X className="size-2.5" strokeWidth={2.5} />
                    </button>
                  )}
                </span>
              );
            })}
            {flagTypes.canAdd && (
              <button
                type="button"
                onClick={() => {
                  const id = flagTypes.add();
                  if (id) {
                    setEditingTypeId(id);
                  }
                }}
                className={cn(chipClass, chipOffClass, 'border-dashed')}
              >
                <Plus className="size-3.5 shrink-0" />
                {strings.canvas.flagTypes.addType}
              </button>
            )}
          </div>
          {editingType && (
            <FlagTypePopover
              key={editingType.id}
              type={editingType}
              anchor={editingAnchor}
              onChange={(changes) => flagTypes.update(editingType.id, changes)}
              onClose={() => setEditingTypeId(null)}
            />
          )}
          {flagTypes.removalDialog}

          {visible.length > 0 && (
            <div className="mt-6 flex h-10 items-center gap-2 border-border-subtle border-b px-2">
              <Checkbox
                checked={selectedFlags.length === visible.length}
                onCheckedChange={(checked) =>
                  select(visible.map(flagKey), checked)
                }
                aria-label={labels.selectAll}
              />
              <span className="text-text-secondary text-xs tabular-nums">
                {selectedFlags.length > 0
                  ? labels.selected(selectedFlags.length)
                  : labels.selectAll}
              </span>
              {selectedFlags.length > 0 && (
                <div className="ml-auto flex items-center gap-1">
                  <DropdownMenu>
                    <DropdownMenuTrigger className={toolbarButtonClass}>
                      {labels.changeType}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      sideOffset={4}
                      className="min-w-[160px] rounded-xl bg-page p-1.5 shadow-ambient"
                    >
                      {types.map((type) => (
                        <DropdownMenuItem
                          key={type.id}
                          onClick={() =>
                            applyEdit(selectedFlags, {
                              action: 'set-type',
                              flagTypeId: type.id,
                            })
                          }
                          className="gap-2 rounded-md px-3 py-2 text-sm text-text-secondary focus:bg-surface focus:text-text-primary"
                        >
                          <Flag
                            className="size-3.5 shrink-0"
                            style={{ color: type.color, fill: type.color }}
                          />
                          <span className="truncate">{type.name}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(selectedFlags)}
                    className={cn(
                      toolbarButtonClass,
                      'text-destructive hover:text-destructive',
                    )}
                  >
                    {labels.delete}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    aria-label={strings.common.clear}
                    title={strings.common.clear}
                    className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-hover-tint hover:text-text-primary"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="mt-2 space-y-1">
            {failed && (
              <p className="m-0 px-2 text-destructive text-sm">
                {labels.loadFailed}
              </p>
            )}
            {!failed && unreadNotes.length > 0 && (
              <p className="wrap-anywhere m-0 px-2 text-destructive text-sm">
                {labels.unreadNotes(unreadNotes.join(', '))}
              </p>
            )}
            {!failed && flags?.length === 0 && (
              <p className="m-0 px-2 text-sm text-text-muted">{labels.empty}</p>
            )}
            {!failed && !!flags?.length && tree.length === 0 && (
              <p className="m-0 px-2 text-sm text-text-muted">
                {labels.noMatches}
              </p>
            )}
            {tree.map((item) => renderItem(item, 0))}
          </div>
        </div>
      </main>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {labels.deleteTitle(pendingDelete?.length ?? 0)}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {labels.deleteDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{strings.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingDelete) {
                  applyEdit(pendingDelete, { action: 'remove' });
                }
                setPendingDelete(null);
              }}
            >
              {labels.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
