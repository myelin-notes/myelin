import { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutGrid, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useLocale, useMessages } from '@myelin/editor/i18n';
import { formatRelativeTime } from '@myelin/editor/i18n/format';
import { Logger } from '@myelin/shared/logger';
import { Button } from '@myelin/ui/button';
import { errorDescription } from '@/components/command-palette/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { openNote } from '@/lib/note/navigation';
import {
  createCanvasFromTemplate,
  fillTemplateFields,
} from '@/lib/note/templates';
import { useTemplates } from '@/lib/note/use-templates';
import {
  useRepository,
  useRepositoryStatus,
  type VFSFileNode,
  type VFSNodeId,
} from '@/lib/sync';
import { useTabController } from '@/lib/tabs/context';
import { BetaFeedbackBanner } from '@/pages/library/beta-feedback-banner';
import { useExplorerSetupState } from '@/pages/library/explorer/use-explorer-setup-state';
import { RecentCard } from '@/pages/library/recent-card';
import { ThemeSlot } from '@/themes/theme-slot';

const logger = new Logger('HomePage');
const RECENT_FILE_LIMIT = 6;

export function HomePage() {
  const strings = useMessages();
  const locale = useLocale();
  const repository = useRepository();
  const repositoryStatus = useRepositoryStatus();
  const setupState = useExplorerSetupState(repositoryStatus.config);
  const tabController = useTabController();
  const { templates } = useTemplates();
  const scrollRef = useRef<HTMLElement | null>(null);
  // `null` until the first load, so the empty state doesn't flash before the repository opens.
  const [recentFiles, setRecentFiles] = useState<VFSFileNode[] | null>(null);
  const recentFilesRequestRef = useRef(0);

  const loadRecentFiles = useCallback(async () => {
    const requestId = recentFilesRequestRef.current + 1;
    recentFilesRequestRef.current = requestId;

    try {
      const files = await repository.getRecentFiles(RECENT_FILE_LIMIT);
      if (requestId === recentFilesRequestRef.current) {
        setRecentFiles(files);
      }
    } catch (error) {
      if (requestId === recentFilesRequestRef.current) {
        setRecentFiles((current) => current ?? []);
        logger.error('Failed to load recent files', error);
      }
    }
  }, [repository]);

  const createCanvas = useCallback(
    async (templateId: VFSNodeId | null = null) => {
      try {
        const name = await repository.getUniqueFileName(
          strings.library.createNew.untitledCanvas,
          null,
        );
        const id = await createCanvasFromTemplate(
          repository,
          name,
          null,
          templateId,
        );
        await fillTemplateFields(repository, id, locale);
        tabController.openTab({ type: 'canvas', id }, name);
      } catch (error) {
        logger.error('Failed to create canvas', error);
        toast.error(strings.commandPalette.errors.createNote, {
          description: errorDescription(error),
        });
      }
    },
    [
      locale,
      repository,
      strings.commandPalette.errors.createNote,
      strings.library.createNew.untitledCanvas,
      tabController,
    ],
  );

  // Not `lastRemoteSyncAt`: no-op remote checks advance it every 30s, and pulls that change data
  // bump `dataVersion`.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the sync/version values are change triggers
  useEffect(() => {
    void loadRecentFiles();
  }, [loadRecentFiles, repositoryStatus.dataVersion]);

  return (
    <div className="relative flex h-full w-full bg-page">
      <a href="#home-main" data-skip-link className="skip-link">
        {strings.library.title}
      </a>

      <main
        ref={scrollRef}
        id="home-main"
        className="flex flex-1 flex-col overflow-y-auto px-6 pt-8 pb-12 sm:px-8 md:px-10 md:pt-12 lg:px-12"
      >
        <div className="mb-8 max-w-xl">
          <BetaFeedbackBanner />
        </div>

        {setupState === 'setup-required' ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <div className="flex size-16 items-center justify-center rounded-2xl bg-surface ring-1 ring-border-subtle/70">
              <LayoutGrid className="size-7 text-text-muted" />
            </div>
            <p className="mt-6 max-w-sm font-normal text-sm text-text-muted leading-relaxed">
              {strings.library.explorerTree.repositorySetupRequired}
            </p>
          </div>
        ) : recentFiles === null ? null : recentFiles.length === 0 ? (
          <div className="fade-in-0 slide-in-from-bottom-2 flex flex-1 animate-in flex-col items-center justify-center text-center duration-[250ms] ease-[cubic-bezier(0.25,0.1,0.25,1)]">
            <div className="flex size-16 items-center justify-center rounded-2xl bg-surface ring-1 ring-border-subtle/70">
              <LayoutGrid className="size-7 text-text-muted" />
            </div>

            <h1
              className="mt-6 font-extralight font-heading text-text-primary leading-[1.05]"
              style={{ fontSize: 'var(--fluid-display)' }}
            >
              {strings.library.emptyState.title}
            </h1>

            <p className="mt-3 max-w-sm font-normal text-sm text-text-muted leading-relaxed">
              {strings.library.emptyState.description}
            </p>

            {templates.length === 0 ? (
              <Button
                size="lg"
                className="mt-7"
                disabled={setupState !== 'ready'}
                onClick={() => void createCanvas()}
              >
                <Plus />
                {strings.library.emptyState.cta}
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger
                  disabled={setupState !== 'ready'}
                  render={<Button size="lg" className="mt-7" />}
                >
                  <Plus />
                  {strings.library.emptyState.cta}
                </DropdownMenuTrigger>
                <DropdownMenuContent className="min-w-[180px] rounded-xl bg-page p-1.5 shadow-ambient">
                  <DropdownMenuItem onClick={() => void createCanvas()}>
                    {strings.library.templates.blankCanvas}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {templates.map((template) => (
                    <DropdownMenuItem
                      key={template.id}
                      onClick={() => void createCanvas(template.id)}
                    >
                      {template.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        ) : (
          <div className="fade-in-0 slide-in-from-bottom-2 animate-in duration-[150ms] ease-out">
            <h1
              data-home-title
              className="font-extralight font-heading text-text-primary leading-[1.05]"
              style={{ fontSize: 'var(--fluid-display)' }}
            >
              {strings.library.title}
            </h1>
            <ThemeSlot name="home.titleAccent" fallback={null} />

            <section data-home-section className="mt-12">
              <h2
                data-home-section-title
                className="mb-4 font-medium text-[11px] text-text-muted uppercase tracking-[1.5px]"
              >
                {strings.library.recentlyOpened}
              </h2>

              <div
                data-recent-grid
                className="grid grid-cols-[repeat(auto-fill,minmax(248px,1fr))] gap-4"
              >
                {recentFiles.map((file, i) => (
                  <div
                    key={file.id}
                    className="fade-in-0 slide-in-from-bottom-3 min-w-0 animate-in fill-mode-backwards duration-[400ms] ease-[cubic-bezier(0.25,0.1,0.25,1)]"
                    style={{ animationDelay: `${i * 60}ms` }}
                  >
                    <RecentCard
                      node={file}
                      category={
                        strings.library.fileTypes[
                          file.fileType as keyof typeof strings.library.fileTypes
                        ] ?? file.fileType
                      }
                      time={formatRelativeTime(file.modifiedAt, locale, {
                        style: 'short',
                      })}
                      onClick={() => openNote(tabController, file, file.name)}
                      onChanged={loadRecentFiles}
                    />
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
