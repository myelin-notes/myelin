import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Download,
  History,
  Redo2,
  Search,
  Undo2,
  WifiOff,
  X as XIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { buildCanvasPdfExportTarget } from '@myelin/editor/canvas-pdf-export';
import type { ChromeMenuItem } from '@myelin/editor/chrome-menu';
import { useCanvasCommandContext } from '@myelin/editor/command-context';
import { InsertPopover } from '@myelin/editor/components/insert-popover';
import type { DrawableCanvas } from '@myelin/editor/drawable-canvas';
import type { CanvasUiServices } from '@myelin/editor/elements/canvas-element-context';
import { ElementType } from '@myelin/editor/elements/element-type';
import { PageFrameElement } from '@myelin/editor/elements/page-frame-element';
import { PdfElement } from '@myelin/editor/elements/pdf';
import type { PdfQuoteTarget } from '@myelin/editor/elements/pdf/quote';
import {
  NOTE_LINK_OPEN_REQUEST_EVENT,
  PDF_QUOTE_OPEN_REQUEST_EVENT,
} from '@myelin/editor/events';
import type { ExportTarget } from '@myelin/editor/export/export-controller';
import { useFlagTypes } from '@myelin/editor/flag-types';
import { getMessages, useMessages } from '@myelin/editor/i18n';
import { markdownImportHandler } from '@myelin/editor/media/markdown';
import { PageFrameDomLayer } from '@myelin/editor/page-frame/dom-layer';
import {
  getNoteLinkPreview,
  type NoteLinkPreviewTarget,
} from '@myelin/editor/page-frame/note-link/preview';
import type { NoteLinkOpenRequestDetail } from '@myelin/editor/page-frame/pm/markdown/note-links';
import { usePageFrameAutocomplete } from '@myelin/editor/page-frame/use-page-frame-autocomplete';
import { PenPresetsProvider } from '@myelin/editor/pen-presets';
import { getPlatform } from '@myelin/editor/platform';
import { NOTE_FILE_TYPE } from '@myelin/editor/sync/repo/file-types';
import { regenerateThumbnailNow } from '@myelin/editor/thumbnails';
import { UserPrefs } from '@myelin/editor/user-prefs';
import { Logger } from '@myelin/shared/logger';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  useMediaQuery,
  usePresence,
} from '@myelin/ui';
import { Button } from '@myelin/ui/button';
import { VersionHistoryDialog } from '@/components/version-history-dialog';
import { WheelPicker, type WheelPickerHandle } from '@/components/wheel-picker';
import { IS_DEV } from '@/lib/env';
import { openNote, openNoteLink } from '@/lib/note/navigation';
import { useTemplates } from '@/lib/note/use-templates';
import { useRepository, type VFSNodeId } from '@/lib/sync';
import { usePaneId, useTabController } from '@/lib/tabs/context';
import type { TabId } from '@/lib/tabs/types';
import { useCanvasStyle } from '@/lib/use-canvas-style';
import { RenameReferencesDialog } from '@/pages/library/explorer/rename-references-dialog';
import { BacklinksChip } from './components/backlinks-chip';
import { CameraCapture } from './components/camera-capture';
import { CanvasSearch } from './components/canvas-search';
import { CanvasStyleButton } from './components/canvas-style-button';
import { CanvasToolbar } from './components/canvas-toolbar';
import { ChromeMenu } from './components/chrome-menu';
import { ContextInsertAnchor } from './components/context-insert-anchor';
import { EmbedComposer } from './components/embed-composer';
import { ExportDialog } from './components/export-dialog';
import { FlagsChip } from './components/flags-chip';
import { OpenError } from './components/open-error';
import { PageSetupDialog } from './components/page-setup-dialog';
import { PdfQuoteButton } from './components/pdf-quote-button';
import { PeerSyncPanel } from './components/peer-sync-panel';
import { PresetToolbar } from './components/preset-toolbar';
import { SelectionToolbar } from './components/selection-toolbar';
import { StatusBar } from './components/status-bar';
import { TemplateFieldsBar } from './components/template-fields-bar';
import { TitleBar, TitleBarTooltip } from './components/title-bar';
import { useEmbedFiles } from './hooks/use-embed-files';
import { useCanvasEngine } from './hooks/use-engine';
import { useCanvasInserts } from './hooks/use-inserts';
import { useLivePeerDiscovery } from './hooks/use-live-peer-discovery';
import { usePencilGestures } from './hooks/use-pencil-gestures';
import { useTabletEraser } from './hooks/use-tablet-eraser';
import { useToolState } from './hooks/use-tool-state';
import { useVisibleCanvasSize } from './hooks/use-visible-canvas-size';
import {
  HandwritingIndex,
  useBackgroundHandwriting,
} from './search/handwriting';
import { useCanvasSearch } from './search/use-canvas-search';

const logger = new Logger('CanvasView');

// The wheel's rings sit at fixed offsets outside this radius, so the default 100 spans 478px —
// wider than any phone. 52 brings the outer ring to 382px, clearing a 390px portrait screen.
const COMPACT_WHEEL_RADIUS = 52;
// Not just phones: a tablet in split screen or a small desktop window can't fit the full wheel either.
const COMPACT_WHEEL_QUERY = '(max-width: 519px), (max-height: 519px)';

interface CanvasViewProps {
  id: VFSNodeId;
  recordingOwnerId: TabId;
  initialPageFrameName?: string | null;
  initialPageFrameId?: string | null;
  initialFlagId?: string | null;
}

export function CanvasView({
  id,
  recordingOwnerId,
  initialPageFrameName,
  initialPageFrameId,
  initialFlagId,
}: CanvasViewProps) {
  return (
    <PenPresetsProvider>
      <CanvasViewInner
        id={id}
        recordingOwnerId={recordingOwnerId}
        initialPageFrameName={initialPageFrameName}
        initialPageFrameId={initialPageFrameId}
        initialFlagId={initialFlagId}
      />
    </PenPresetsProvider>
  );
}

function CanvasViewInner({
  id,
  recordingOwnerId,
  initialPageFrameName: initialPageFrameNameProp,
  initialPageFrameId: initialPageFrameIdProp,
  initialFlagId,
}: CanvasViewProps) {
  const tabController = useTabController();
  const paneId = usePaneId();
  const repository = useRepository();
  const strings = useMessages();
  const { types: flagTypes } = useFlagTypes();
  const canvasRootRef = useRef<HTMLDivElement>(null);
  const thumbnailRootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const wheelRef = useRef<WheelPickerHandle>(null);
  const drawableCanvasRef = useRef<DrawableCanvas | null>(null);
  const domOverlayRef = useRef<HTMLDivElement>(null);
  const { registerHandlers } = useCanvasCommandContext();
  const template = useTemplates().templates.find((node) => node.id === id);
  useVisibleCanvasSize(canvasRootRef);
  const compactWheel = useMediaQuery(COMPACT_WHEEL_QUERY);
  const toolState = useToolState(drawableCanvasRef);
  usePencilGestures({
    drawableCanvasRef,
    wheelRef,
    canvasTools: toolState.canvasTools,
    selectedToolIndex: toolState.selectedToolIndex,
    toggleOptions: toolState.toggleOptions,
  });
  useTabletEraser(drawableCanvasRef);
  const handwriting = useMemo(
    () => new HandwritingIndex(repository, id),
    [repository, id],
  );
  const canvasSearch = useCanvasSearch(drawableCanvasRef, handwriting);

  const [chromeMenu, setChromeMenu] = useState<{
    anchor: DOMRect;
    items: ChromeMenuItem[];
  } | null>(null);

  const [zoomLocked, setZoomLocked] = useState(false);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [exportTarget, setExportTarget] = useState<ExportTarget | null>(null);
  const [pageSetupFrame, setPageSetupFrame] = useState<PageFrameElement | null>(
    null,
  );
  const canvasUiServices = useMemo<CanvasUiServices>(
    () => ({
      openChromeMenu: (anchor, items) => setChromeMenu({ anchor, items }),
      openExportDialog: (target) => setExportTarget(target),
      openPageSetupDialog: (frame) => setPageSetupFrame(frame),
    }),
    [],
  );
  const onToggleZoomLock = useCallback(() => {
    setZoomLocked((prev) => {
      const next = !prev;
      drawableCanvasRef.current?.viewport.setZoomLocked(next);
      return next;
    });
  }, []);
  const onFitContent = useCallback(() => {
    drawableCanvasRef.current?.viewport.animateFitContent();
  }, []);
  const onUndo = useCallback(() => {
    drawableCanvasRef.current?.undo();
  }, []);
  const onRedo = useCallback(() => {
    drawableCanvasRef.current?.redo();
  }, []);
  const onRegenerateThumbnail = useCallback(() => {
    void regenerateThumbnailNow(id);
  }, [id]);
  const onListRecognizedText = useCallback(async () => {
    const dc = drawableCanvasRef.current;
    return dc
      ? (await handwriting.collect(dc)).flatMap((source) => source.text ?? [])
      : [];
  }, [handwriting]);

  const embedFiles = useEmbedFiles(drawableCanvasRef);
  const inserts = useCanvasInserts({
    drawableCanvasRef,
    canvasTools: toolState.canvasTools,
    selectedToolIndex: toolState.selectedToolIndex,
    embedFiles,
  });

  const targetPageFrameName = initialPageFrameNameProp ?? null;
  const targetPageFrameId = initialPageFrameIdProp ?? null;

  const engine = useCanvasEngine({
    id,
    recordingOwnerId,
    thumbnailRootRef,
    canvasRef,
    bgCanvasRef,
    overlayCanvasRef,
    domOverlayRef,
    wheelRef,
    drawableCanvasRef,
    canvasTools: toolState.canvasTools,
    selectedToolIndex: toolState.selectedToolIndex,
    setSelectedToolIndex: toolState.setSelectedToolIndex,
    onCanvasPointerDown: toolState.hideOptions,
    onInsertFrame: inserts.onInsertFrame,
    onInsertEmbed: inserts.onInsertEmbed,
    embedFiles,
    uiServices: canvasUiServices,
  });
  const liveDiscoveryPauseError = useLivePeerDiscovery(engine.noteSession);
  // Keyed by canvas so a canvas swapped in for another note starts with the ruler off.
  const [rulerCanvas, setRulerCanvas] = useState<DrawableCanvas | null>(null);
  const rulerVisible =
    rulerCanvas !== null && rulerCanvas === engine.drawableCanvas;
  const onToggleRuler = useCallback(() => {
    const canvas = engine.drawableCanvas;
    if (!canvas) {
      return;
    }
    canvas.setRulerVisible(!rulerVisible);
    setRulerCanvas(rulerVisible ? null : canvas);
  }, [engine.drawableCanvas, rulerVisible]);

  useBackgroundHandwriting(engine.drawableCanvas, handwriting);

  useEffect(() => {
    engine.drawableCanvas?.setFlagTypes(flagTypes);
  }, [engine.drawableCanvas, flagTypes]);

  const onExportCanvasPdf = useCallback(() => {
    const canvas = drawableCanvasRef.current;
    if (!canvas) {
      return;
    }
    setExportTarget(
      buildCanvasPdfExportTarget(canvas, engine.fileName || 'Canvas'),
    );
  }, [engine.fileName]);

  useEffect(() => {
    // engine.fileName lags `id` during a tab switch because CanvasView is reused, not remounted, and
    // the session opens asynchronously — otherwise the previous note's name is briefly written onto
    // the new tab.
    if (engine.fileName && engine.noteSession?.id === id) {
      const pane = tabController.getPane(paneId);
      if (!pane) {
        return;
      }
      const tab = pane.tabs.find(
        (t) => t.target.type === 'canvas' && t.target.id === id,
      );
      if (tab) {
        tabController.updateTabTitle(tab.id, engine.fileName);
      }
    }
  }, [engine.fileName, engine.noteSession, tabController, paneId, id]);

  useEffect(() => {
    if (!engine.ready) {
      return;
    }
    // Same lag as the title effect above: until the loaded session matches this tab's id,
    // drawableCanvasRef.current still points at the previous note's document, so the focus/create
    // fallback below would create a page frame in the wrong canvas.
    if (engine.noteSession?.id !== id) {
      return;
    }
    if (!targetPageFrameId && !targetPageFrameName) {
      return;
    }

    const dc = drawableCanvasRef.current;
    if (!dc) {
      return;
    }
    if (targetPageFrameId && dc.focusPageFrameById(targetPageFrameId)) {
      return;
    }
    if (targetPageFrameName && dc.focusPageFrameByName(targetPageFrameName)) {
      return;
    }
    if (targetPageFrameName) {
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const dpr = window.devicePixelRatio || 1;
      const centerWorld = dc.viewport.screenToWorld({
        x: canvas.width / dpr / 2,
        y: canvas.height / dpr / 2,
      });
      const frame = dc.addElement(
        (uuid) =>
          new PageFrameElement(
            uuid,
            targetPageFrameName,
            UserPrefs.get('defaultPageLayout'),
          ),
      );
      frame.setOffset(
        centerWorld.x - frame.totalWidth / 2,
        centerWorld.y - frame.totalHeight / 2,
      );
      frame.updateBounds();
      dc.focusPageFrameById(frame.uuid);
      return;
    }
    logger.debug('Requested page frame target was not found', {
      pageFrameName: targetPageFrameName,
      pageFrameId: targetPageFrameId,
    });
  }, [
    engine.ready,
    engine.noteSession,
    id,
    targetPageFrameId,
    targetPageFrameName,
  ]);

  useEffect(() => {
    // Same session-lag guard as the page frame target above.
    if (!engine.ready || engine.noteSession?.id !== id || !initialFlagId) {
      return;
    }
    drawableCanvasRef.current?.focusFlag(initialFlagId);
  }, [engine.ready, engine.noteSession, id, initialFlagId]);

  const importMarkdownFile = useCallback(
    async (file: File) => {
      const dc = drawableCanvasRef.current;
      if (!dc) {
        throw new Error('Canvas is still loading.');
      }
      await markdownImportHandler(file, dc, { repository });
    },
    [repository],
  );
  useEffect(() => {
    if (!engine.ready) {
      return;
    }

    return registerHandlers({ importMarkdownFile });
  }, [engine.ready, importMarkdownFile, registerHandlers]);

  const activeEditorView =
    engine.editingElement?.type === ElementType.PAGE_FRAME
      ? ((engine.editingElement as PageFrameElement).pmEditor?.view ?? null)
      : null;
  const openPageFrameNoteLink = useEffectEvent(
    async (detail: NoteLinkOpenRequestDetail) => {
      if (!id) {
        return;
      }

      await engine.saveBeforeExit();
      await openNoteLink(tabController, repository, id, detail);
    },
  );
  useEffect(() => {
    const handleOpenRequest = (event: Event) => {
      const { detail } = event as CustomEvent<NoteLinkOpenRequestDetail>;
      void openPageFrameNoteLink(detail).catch((error) => {
        logger.error('Failed to open note link', error);
        toast.error(getMessages().canvas.openNoteLinkFailed, {
          description: error instanceof Error ? error.message : String(error),
        });
      });
    };

    document.addEventListener(NOTE_LINK_OPEN_REQUEST_EVENT, handleOpenRequest);
    return () => {
      document.removeEventListener(
        NOTE_LINK_OPEN_REQUEST_EVENT,
        handleOpenRequest,
      );
    };
  }, []);
  const openPdfQuote = useEffectEvent((target: PdfQuoteTarget) => {
    const dc = drawableCanvasRef.current;
    const pdf = dc?.getElementByUuid(target.pdfId);
    const bounds = pdf instanceof PdfElement ? pdf.flashQuote(target) : null;
    if (!(dc && bounds)) {
      toast.error(strings.canvas.pdfQuote.sourceMissing);
      return;
    }
    dc.clearSelection();
    dc.viewport.animateViewToFitRect(bounds, {
      widthRatio: 0.72,
      heightRatio: 0.82,
    });
  });
  useEffect(() => {
    const root = thumbnailRootRef.current;
    if (!root) {
      return;
    }
    const handleQuoteOpen = (event: Event) => {
      openPdfQuote((event as CustomEvent<PdfQuoteTarget>).detail);
    };
    root.addEventListener(PDF_QUOTE_OPEN_REQUEST_EVENT, handleQuoteOpen);
    return () =>
      root.removeEventListener(PDF_QUOTE_OPEN_REQUEST_EVENT, handleQuoteOpen);
  }, []);
  const pageFrameAutocomplete = usePageFrameAutocomplete({
    repository,
    view: activeEditorView,
  });
  const [hoverPreviewEnabled, setHoverPreviewEnabled] = useState(
    UserPrefs.get('noteLinkHoverPreview'),
  );
  useEffect(() => {
    return UserPrefs.subscribe('noteLinkHoverPreview', setHoverPreviewEnabled);
  }, []);
  // A custom canvas color overrides the theme's `bg-page` fill on the surface
  // behind the background pattern.
  const ownStyle = engine.drawableCanvas?.document.canvasStyle ?? null;
  const { style: canvasStyle } = useCanvasStyle(ownStyle);
  const surfaceStyle =
    canvasStyle.backgroundColorMode === 'custom'
      ? { backgroundColor: canvasStyle.backgroundColor }
      : undefined;
  const loadNoteLinkPreview = useCallback(
    (target: NoteLinkPreviewTarget, signal: AbortSignal) =>
      getNoteLinkPreview(repository, target, signal),
    [repository],
  );
  const openBacklinkSource = useEffectEvent(async (sourceId: VFSNodeId) => {
    await engine.saveBeforeExit();
    openNote(
      tabController,
      { fileType: NOTE_FILE_TYPE, id: sourceId },
      undefined,
    );
  });
  const handleOpenBacklinkSource = useCallback((sourceId: VFSNodeId) => {
    void openBacklinkSource(sourceId).catch((error) => {
      logger.error('Failed to open backlink source', error, {
        sourceId,
      });
      toast.error(getMessages().canvas.openBacklinkFailed, {
        description: error instanceof Error ? error.message : String(error),
      });
    });
  }, []);
  const handleBeforeVersionRestore = useCallback(async () => {
    await engine.saveBeforeExit();
  }, [engine.saveBeforeExit]);
  const handleVersionRestored = useCallback(async () => {
    await engine.reopenSession();
  }, [engine.reopenSession]);
  const titleTrailing = useMemo(() => {
    const liveSyncPausedTitle =
      liveDiscoveryPauseError?.message ?? strings.canvas.peerSync.livePaused;
    const undoLabel = strings.settings.keybinds.actions['canvas:undo'].label;
    const redoLabel = strings.settings.keybinds.actions['canvas:redo'].label;
    const findLabel = strings.settings.keybinds.actions['canvas:find'].label;

    return (
      <>
        {liveDiscoveryPauseError && (
          <span
            role="status"
            title={liveSyncPausedTitle}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-destructive/5 px-2 py-1 font-medium text-[10px] text-destructive"
          >
            <WifiOff className="size-3" />
            <span>{strings.canvas.peerSync.livePaused}</span>
          </span>
        )}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={canvasSearch.openSearch}
                  aria-label={findLabel}
                  disabled={!engine.ready}
                />
              }
            >
              <Search className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent>
              <TitleBarTooltip label={findLabel} action="canvas:find" />
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={onUndo}
                  aria-label={undoLabel}
                  disabled={!engine.ready}
                />
              }
            >
              <Undo2 className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent>
              <TitleBarTooltip label={undoLabel} action="canvas:undo" />
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={onRedo}
                  aria-label={redoLabel}
                  disabled={!engine.ready}
                />
              }
            >
              <Redo2 className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent>
              <TitleBarTooltip label={redoLabel} action="canvas:redo" />
            </TooltipContent>
          </Tooltip>
          {getPlatform().pdfExport && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={onExportCanvasPdf}
                    aria-label={strings.canvas.export.exportCanvasPdf}
                    disabled={!engine.ready}
                  />
                }
              >
                <Download className="size-3.5" />
              </TooltipTrigger>
              <TooltipContent>
                {strings.canvas.export.exportCanvasPdf}
              </TooltipContent>
            </Tooltip>
          )}
          <CanvasStyleButton store={ownStyle} />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setVersionHistoryOpen(true)}
                  aria-label={strings.versionHistory.title}
                  disabled={!id}
                />
              }
            >
              <History className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent>{strings.versionHistory.title}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <FlagsChip canvas={engine.ready ? engine.drawableCanvas : null} />
        <BacklinksChip noteId={id} onOpenSource={handleOpenBacklinkSource} />
      </>
    );
  }, [
    handleOpenBacklinkSource,
    onExportCanvasPdf,
    onUndo,
    onRedo,
    canvasSearch.openSearch,
    ownStyle,
    id,
    engine.ready,
    engine.drawableCanvas,
    liveDiscoveryPauseError,
    strings.canvas.peerSync.livePaused,
    strings.canvas.export.exportCanvasPdf,
    strings.versionHistory.title,
    strings.settings.keybinds.actions,
  ]);
  const insertPopover = useMemo(
    () => (
      <InsertPopover
        onPaste={() => {
          void engine.clipboard.paste();
          inserts.closeInsert();
        }}
        onInsertFrame={inserts.onInsertFrame}
        onInsertEmbed={inserts.onInsertEmbed}
        onInsertLatex={inserts.onInsertLatex}
        onInsertAudio={inserts.onInsertAudio}
        onTakePhoto={inserts.onTakePhoto}
        onClose={inserts.closeInsert}
      />
    ),
    [
      inserts.closeInsert,
      engine.clipboard,
      inserts.onInsertEmbed,
      inserts.onInsertFrame,
      inserts.onInsertLatex,
      inserts.onInsertAudio,
      inserts.onTakePhoto,
    ],
  );
  const embedPresence = usePresence(inserts.embedOpen);
  const embedComposer = embedPresence.mounted ? (
    <EmbedComposer
      presenceState={embedPresence.state}
      onAnimationEnd={embedPresence.onAnimationEnd}
      onEmbedFiles={inserts.submitEmbed}
      onClose={inserts.closeEmbed}
    />
  ) : null;
  const wheelCenterIcon = useMemo(
    () => <XIcon className="size-4 text-text-on-dark" />,
    [],
  );

  // overflow-clip, not -hidden: hidden boxes are still programmatically scrollable, so the browser's
  // caret-reveal for offscreen page-frame carets can scroll them and desync the DOM from the canvas.
  return (
    <div
      ref={canvasRootRef}
      data-canvas-root
      className="relative h-full w-full overflow-clip bg-page"
      style={surfaceStyle}
    >
      <input
        ref={inserts.cameraFileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={inserts.onCameraFileChange}
      />
      {inserts.cameraOpen && (
        <CameraCapture
          onCapture={inserts.onCameraCapture}
          onClose={inserts.closeCamera}
        />
      )}
      {/* Isolated: element layers take z-indexes from element order, which must never climb over
          the selection overlay, chrome controls or UI siblings that follow. */}
      <div
        ref={thumbnailRootRef}
        data-thumbnail-root="true"
        className="absolute inset-0 isolate overflow-clip bg-page"
        style={surfaceStyle}
      >
        {/* Background pattern, below the DOM layers. */}
        <canvas
          ref={bgCanvasRef}
          data-thumbnail-exclude="true"
          className="pointer-events-none absolute inset-0 block h-full w-full"
          style={{ zIndex: 0 }}
        />

        {/* DOM layer: page chrome + PM editor text */}
        <PageFrameDomLayer
          drawableCanvas={engine.drawableCanvas}
          editingElement={engine.editingElement}
          autocompleteController={pageFrameAutocomplete.controller}
          autocompleteKind={pageFrameAutocomplete.activeKind}
          onAutocompleteSelect={pageFrameAutocomplete.onSelectItem}
          loadNoteLinkPreview={
            hoverPreviewEnabled ? loadNoteLinkPreview : undefined
          }
        />

        {/* Element-owned DOM overlay */}
        <div
          ref={domOverlayRef}
          id="dom-overlay"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        />

        {/* Foreground canvas: strokes, images, element content */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 block h-full w-full touch-none"
          onDoubleClick={inserts.onCanvasDoubleClick}
        />
      </div>

      {/* Selection overlay canvas: outline + handles. Always above DOM chrome
          so selection stays visible while editing. */}
      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute inset-0 block h-full w-full"
        style={{ zIndex: 12 }}
      />

      {/* Frame chrome controls (hamburger buttons). Each control shares its
          frame’s stacking rank, so a higher element can cover a lower element’s
          controls. Pointer-events-none by default; individual buttons opt in. */}
      <div
        data-canvas-chrome-controls
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ zIndex: 20 }}
      />

      <StatusBar
        zoomLevel={engine.zoomLevel}
        fps={engine.fps}
        zoomLocked={zoomLocked}
        onToggleZoomLock={onToggleZoomLock}
        onFitContent={onFitContent}
        onRegenerateThumbnail={onRegenerateThumbnail}
        onListRecognizedText={onListRecognizedText}
      />
      {engine.ready && (
        <SelectionToolbar
          drawableCanvasRef={drawableCanvasRef}
          onCopy={engine.clipboard.copy}
          onCut={engine.clipboard.cut}
        />
      )}
      {engine.ready && <PdfQuoteButton drawableCanvasRef={drawableCanvasRef} />}
      {IS_DEV && (
        <PeerSyncPanel session={engine.noteSession} status={engine.status} />
      )}
      {id && !engine.ready && engine.error && (
        <OpenError
          noteId={id}
          error={engine.error}
          onRetry={() => void engine.reopenSession()}
        />
      )}
      <TitleBar trailing={titleTrailing} />
      {template && <TemplateFieldsBar name={template.name} />}

      {toolState.presets.length > 0 && (
        <PresetToolbar
          presets={toolState.presets}
          activePresetId={toolState.activePresetId}
          onEditPreset={toolState.editPreset}
          onDeletePreset={toolState.deletePreset}
          onReorderPresets={toolState.reorderPresets}
        />
      )}
      <CanvasToolbar
        tools={toolState.canvasTools}
        selectedToolIndex={toolState.selectedToolIndex}
        optionsVisible={toolState.optionsVisible}
        shelfOpen={toolState.shelfOpen}
        insertOpen={inserts.insertOpen}
        activeOptions={toolState.activeOptions}
        hasOptions={toolState.hasOptions}
        wheelEnabledIndices={toolState.wheelEnabledIndices}
        presets={toolState.presets}
        wheelPresetIds={toolState.wheelPresetIds}
        editingPresetId={toolState.editingPresetId}
        wheelFull={toolState.wheelFull}
        savePresetDisabledReason={toolState.savePresetDisabledReason}
        onSavePreset={toolState.saveCurrentAsPreset}
        onTogglePresetInWheel={toolState.togglePresetInWheel}
        onSelectTool={toolState.selectTool}
        onToggleOptions={toolState.toggleOptions}
        onToggleShelf={toolState.toggleShelf}
        onCloseShelf={toolState.closeShelf}
        onToggleInsert={inserts.toggleInsert}
        rulerVisible={rulerVisible}
        onToggleRuler={onToggleRuler}
        onToggleWheelTool={toolState.handleToggleWheelTool}
        insertPopover={insertPopover}
        embedComposer={embedComposer}
      />

      {inserts.contextInsert && (
        <ContextInsertAnchor
          screenX={inserts.contextInsert.screenX}
          screenY={inserts.contextInsert.screenY}
        >
          <InsertPopover
            onPaste={() => {
              void engine.clipboard.paste();
              inserts.closeContextInsert();
            }}
            onInsertFrame={inserts.onContextInsertFrame}
            onInsertEmbed={inserts.onContextInsertEmbed}
            onInsertLatex={inserts.onContextInsertLatex}
            onInsertAudio={inserts.onContextInsertAudio}
            onTakePhoto={inserts.onContextTakePhoto}
            onClose={inserts.closeContextInsert}
          />
        </ContextInsertAnchor>
      )}

      <div
        style={{ zIndex: 100 }}
        className="pointer-events-none absolute inset-0 [&>*]:pointer-events-auto"
      >
        <WheelPicker
          ref={wheelRef}
          radius={compactWheel ? COMPACT_WHEEL_RADIUS : 100}
          items={toolState.wheelItems}
        >
          {wheelCenterIcon}
        </WheelPicker>
      </div>

      {chromeMenu && (
        <ChromeMenu
          anchor={chromeMenu.anchor}
          items={chromeMenu.items}
          onClose={() => setChromeMenu(null)}
        />
      )}

      <CanvasSearch controller={canvasSearch} />

      <RenameReferencesDialog
        prompt={engine.pageFrameRenamePrompt}
        onChoice={engine.choosePageFrameRenameReferences}
      />
      <ExportDialog
        target={exportTarget}
        onClose={() => setExportTarget(null)}
      />
      <PageSetupDialog
        frame={pageSetupFrame}
        onClose={() => setPageSetupFrame(null)}
      />
      {id && (
        <VersionHistoryDialog
          open={versionHistoryOpen}
          onOpenChange={setVersionHistoryOpen}
          fileId={id}
          fileName={engine.fileName}
          fileType="mcanvas"
          onBeforeRestore={handleBeforeVersionRestore}
          onRestored={handleVersionRestored}
        />
      )}
    </div>
  );
}
