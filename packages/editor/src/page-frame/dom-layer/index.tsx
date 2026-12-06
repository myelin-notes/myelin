import { useCallback, useEffect, useRef } from 'react';
import type { DrawableCanvas } from '../../drawable-canvas';
import type { DrawableElement } from '../../elements/drawable-element';
import { ElementType } from '../../elements/element-type';
import { FrameChrome } from '../../elements/frame/chrome';
import { getFrameChromeMenuButtonRect } from '../../elements/frame/chrome-layout';
import type { PageFrameLayout } from '../../elements/page-frame-constants';
import {
  PAGE_CORNER_RADIUS,
  PAGE_GAP,
  PAGE_HEIGHT,
  type PageFrameElement,
} from '../../elements/page-frame-element';
import {
  PDF_QUOTE_LINK_SELECTOR,
  type PdfQuoteTarget,
  parsePdfQuoteHref,
} from '../../elements/pdf/quote';
import {
  NOTE_LINK_OPEN_REQUEST_EVENT,
  PDF_QUOTE_OPEN_REQUEST_EVENT,
  PM_UPDATE_EVENT,
} from '../../events';
import { quantizeRasterZoom } from '../../raster-zoom';
import { UserPrefs } from '../../user-prefs';
import { getDevicePixelRatio } from '../../utils';
import {
  removeStyleIfPresent,
  setStyleIfChanged,
} from '../../utils/style-cache';
import { LINE_SPACING_ATTRIBUTE } from '../line-spacing';
import type {
  NoteLinkPreview,
  NoteLinkPreviewTarget,
} from '../note-link/preview';
import {
  type NoteLinkPreviewHit,
  NoteLinkPreviewPopover,
} from '../note-link/preview-popover';
import type {
  PageFrameAutocompleteController,
  PageFrameAutocompleteItem,
} from '../pm/autocomplete';
import { PageFrameAutocompletePopup } from '../pm/autocomplete/popup';
import { PM_EDITOR_CLASS } from '../pm/constants';
import { FloatingToolbar } from '../pm/floating-toolbar';
import {
  NOTE_LINK_SELECTOR,
  type NoteLinkOpenRequestDetail,
} from '../pm/markdown/note-links';
import { positionMathSources } from '../pm/math/node-view';
import { PAGE_GEOMETRY_ATTRIBUTE } from '../pm/pagination/invalidation-controller';
import {
  getPageFramePmScreenRectForNestedCaret,
  getPageFramePmScreenRectForPos,
} from '../pm/screen-rect';
import type { PageFrameAutocompleteKind } from '../use-page-frame-autocomplete';

// `clip` rather than `hidden`: hidden boxes are still programmatically scrollable, so
// caret-reveal / PM's scrollIntoView can shift the page inside its chrome. Clip boxes can't.
const FRAME_STYLE: Record<string, string> = {
  transformOrigin: '0 0',
  position: 'absolute',
  left: '0px',
  top: '0px',
  overflow: 'clip',
};

const VIEWPORT_STYLE: Record<string, string> = {
  transformOrigin: '0 0',
  position: 'absolute',
  left: '0px',
  top: '0px',
  overflow: 'clip',
};

// Holds the page sheets outside the clipped frame/viewport so their shadows can spill past the
// frame bounds; `overflow-clip-margin` would do it but WebKit doesn't support it.
const PAGE_CHROME_LAYER_STYLE: Record<string, string> = {
  transformOrigin: '0 0',
  position: 'absolute',
  left: '0px',
  top: '0px',
  pointerEvents: 'none',
};

const CONTENT_STYLE: Record<string, string> = {
  // Fill the frame so clicks anywhere on the page reach PM. With auto height an empty document
  // only covers the top ~120px and the rest of the page falls outside the contenteditable.
  position: 'absolute',
  inset: '0',
  boxSizing: 'border-box',
};

interface FrameRefs {
  frame: PageFrameElement;
  chrome: FrameChrome;
  frameDiv: HTMLDivElement;
  viewportDiv: HTMLDivElement;
  pageChromeLayer: HTMLDivElement;
  contentDiv: HTMLDivElement;
  pageChromeDivs: HTMLDivElement[];
  stopWatchingLayout: () => void;
}

interface PageFrameNoteLinkHit extends NoteLinkPreviewHit {
  openRequest: NoteLinkOpenRequestDetail;
}

const PAGE_CHROME_STYLE: Record<string, string> = {
  position: 'absolute',
  left: '0px',
  height: `${PAGE_HEIGHT}px`,
  background: 'var(--bg-card)',
  borderRadius: `${PAGE_CORNER_RADIUS}px`,
  boxShadow:
    '0 0 0 0.5px rgb(var(--shadow-rgb) / 0.14), 0 1px 2px rgb(var(--shadow-rgb) / 0.10), 0 6px 14px -4px rgb(var(--shadow-rgb) / 0.12), 0 24px 48px -16px rgb(var(--shadow-rgb) / 0.22)',
  border: '1px solid var(--border-ghost)',
  pointerEvents: 'none',
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  boxSizing: 'border-box',
  color: 'var(--text-secondary)',
  fontSize: '12px',
  lineHeight: '1',
};

// Half the page number's line box, so it sits centered in the bottom margin.
const PAGE_NUMBER_BASELINE_OFFSET = 6;

interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function snapToDevicePixel(value: number): number {
  const dpr = getDevicePixelRatio();
  return Math.round(value * dpr) / dpr;
}

function getScreenRect(
  rect: DOMRect,
  offset: { x: number; y: number },
  zoom: number,
): ScreenRect {
  const left = snapToDevicePixel((rect.x + offset.x) * zoom);
  const top = snapToDevicePixel((rect.y + offset.y) * zoom);
  return {
    left,
    top,
    right: left + rect.width * zoom,
    bottom: top + rect.height * zoom,
  };
}

function rectsIntersect(a: ScreenRect, b: ScreenRect): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

function isFrameMenuCoveredByHigherElement(
  elementIndex: number,
  elements: readonly DrawableElement[],
  menuRect: ScreenRect,
  offset: { x: number; y: number },
  zoom: number,
): boolean {
  for (let i = elementIndex + 1; i < elements.length; i++) {
    const element = elements[i];
    if (element.hidden) {
      continue;
    }
    if (
      rectsIntersect(menuRect, getScreenRect(element.boundingBox, offset, zoom))
    ) {
      return true;
    }
  }
  return false;
}

function syncPageChrome(
  refs: FrameRefs,
  numPages: number,
  pageWidth: number,
  pageHeight: number,
  pageLayout: PageFrameLayout,
  stripHeight: number,
): void {
  // Continuous layout is a single uninterrupted sheet sized to the whole strip,
  // not a run of fixed-height pages.
  const chromeCount = pageLayout === 'continuous' ? 1 : numPages;
  while (refs.pageChromeDivs.length < chromeCount) {
    const div = document.createElement('div');
    Object.assign(div.style, PAGE_CHROME_STYLE);
    refs.pageChromeLayer.appendChild(div);
    refs.pageChromeDivs.push(div);
  }
  while (refs.pageChromeDivs.length > chromeCount) {
    refs.pageChromeDivs.pop()!.remove();
  }
  // These are world-space, so they do not change with pan or zoom at all —
  // only when the page count or page size does.
  for (let p = 0; p < chromeCount; p++) {
    const div = refs.pageChromeDivs[p];
    setStyleIfChanged(div, 'top', `${p * (pageHeight + PAGE_GAP)}px`);
    setStyleIfChanged(div, 'width', `${pageWidth}px`);
    const pageNumber =
      refs.frame.showPageNumbers && pageLayout !== 'continuous'
        ? `${p + 1}`
        : '';
    if (div.textContent !== pageNumber) {
      div.textContent = pageNumber;
    }
    setStyleIfChanged(
      div,
      'padding-bottom',
      `${refs.frame.pageMargin / 2 - PAGE_NUMBER_BASELINE_OFFSET}px`,
    );
    setStyleIfChanged(
      div,
      'height',
      pageLayout === 'continuous' ? `${stripHeight}px` : `${pageHeight}px`,
    );
  }
}

function syncEditorLayout(refs: FrameRefs, pageLayout: PageFrameLayout): void {
  const { contentDiv, frame } = refs;
  // Same-value guard: this runs every frame, and the pagination plugin (plus code-block node
  // views) watch these attributes with MutationObservers — unguarded, that repaginates every frame.
  if (contentDiv.dataset.pageLayout !== pageLayout) {
    contentDiv.dataset.pageLayout = pageLayout;
  }
  const { contentHeight } = frame.pageGeometry;
  const geometry = `${contentHeight}:${frame.pageMargin}`;
  if (contentDiv.getAttribute(PAGE_GEOMETRY_ATTRIBUTE) !== geometry) {
    contentDiv.setAttribute(PAGE_GEOMETRY_ATTRIBUTE, geometry);
  }
  if (contentDiv.getAttribute(LINE_SPACING_ATTRIBUTE) !== frame.lineSpacing) {
    contentDiv.setAttribute(LINE_SPACING_ATTRIBUTE, frame.lineSpacing);
  }
  setStyleIfChanged(contentDiv, 'padding', `${frame.pageMargin}px`);
  setStyleIfChanged(contentDiv, '--pm-content-height', `${contentHeight}px`);
}

function createFrameRefs(
  frame: PageFrameElement,
  container: HTMLDivElement,
  requestRedraw: () => void,
): FrameRefs {
  const chrome = new FrameChrome(
    {
      getMenuItems: () => frame.getMenuItems(),
      openChromeMenu: frame.uiServices?.openChromeMenu,
      onTitleCommit: (title) => {
        frame.setDisplayName(title);
        return frame.displayName;
      },
    },
    container,
  );
  chrome.setFileName(frame.displayName);

  const frameDiv = document.createElement('div');
  Object.assign(frameDiv.style, FRAME_STYLE);

  const viewportDiv = document.createElement('div');
  Object.assign(viewportDiv.style, VIEWPORT_STYLE);

  const contentDiv = document.createElement('div');
  Object.assign(contentDiv.style, CONTENT_STYLE);
  contentDiv.classList.add(PM_EDITOR_CLASS);
  // Lets DOM under this editor (code blocks) be resolved back to its frame element.
  contentDiv.dataset.frameUuid = frame.uuid;

  viewportDiv.appendChild(contentDiv);
  frameDiv.appendChild(viewportDiv);
  const pageChromeLayer = document.createElement('div');
  Object.assign(pageChromeLayer.style, PAGE_CHROME_LAYER_STYLE);

  chrome.contentSlot.appendChild(pageChromeLayer);
  chrome.contentSlot.appendChild(frameDiv);
  container.appendChild(chrome.root);

  frame.mountDOM(frameDiv, contentDiv);
  const view = frame.pmEditor?.createView(
    contentDiv,
    (pageCount, contentHeight) => {
      frame.numPages = pageCount;
      frame.setMeasuredContentHeight(contentHeight);
    },
    () => frame.pageGeometry,
  );

  // Anchoring reads this editor's layout on canvas frames, and the canvas only draws on demand.
  // Page-break and anchor-gap decorations move text without touching the Y doc, and late images or
  // math resize it. Capture phase because PM_UPDATE_EVENT doesn't bubble.
  contentDiv.addEventListener(PM_UPDATE_EVENT, requestRedraw, true);
  const resizeObserver = new ResizeObserver(requestRedraw);
  if (view) {
    resizeObserver.observe(view.dom);
  }

  return {
    frame,
    chrome,
    frameDiv,
    viewportDiv,
    pageChromeLayer,
    contentDiv,
    pageChromeDivs: [],
    stopWatchingLayout: () => {
      contentDiv.removeEventListener(PM_UPDATE_EVENT, requestRedraw, true);
      resizeObserver.disconnect();
    },
  };
}

function disposeFrameRefs(refs: FrameRefs): void {
  refs.stopWatchingLayout();
  refs.frame.pmEditor?.destroyView();
  refs.chrome.dispose();
}

function removeStaleFrames(
  frameMap: Map<string, FrameRefs>,
  activeFrames: ReadonlyMap<string, PageFrameElement>,
): void {
  for (const [uuid, refs] of frameMap) {
    if (activeFrames.get(uuid) !== refs.frame) {
      disposeFrameRefs(refs);
      frameMap.delete(uuid);
    }
  }
}

function shouldPreserveExternalFocus(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.closest('[role="dialog"]') !== null ||
    target.closest('[data-page-frame-preserve-focus]') !== null
  );
}

function rectContainsPoint(
  rect: DOMRect,
  clientX: number,
  clientY: number,
): boolean {
  return (
    clientX >= rect.left &&
    clientX <= rect.right &&
    clientY >= rect.top &&
    clientY <= rect.bottom
  );
}

function getVisualRectForContentRect(refs: FrameRefs, rect: DOMRect): DOMRect {
  const contentRect = refs.contentDiv.getBoundingClientRect();
  const frameRect = refs.frameDiv.getBoundingClientRect();
  const scaleX =
    contentRect.width > 0 ? frameRect.width / contentRect.width : 1;
  const scaleY =
    contentRect.height > 0 ? frameRect.height / contentRect.height : 1;

  return new DOMRect(
    frameRect.left + (rect.left - contentRect.left) * scaleX,
    frameRect.top + (rect.top - contentRect.top) * scaleY,
    rect.width * scaleX,
    rect.height * scaleY,
  );
}

function unionRects(rects: DOMRect[]): DOMRect {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const rect of rects) {
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }
  return new DOMRect(left, top, right - left, bottom - top);
}

function findLinkAtPoint(
  frameMap: ReadonlyMap<string, FrameRefs>,
  selector: string,
  clientX: number,
  clientY: number,
): { link: HTMLElement; rects: DOMRect[] } | null {
  for (const refs of frameMap.values()) {
    const contentRect = getVisualRectForContentRect(
      refs,
      refs.contentDiv.getBoundingClientRect(),
    );
    if (!rectContainsPoint(contentRect, clientX, clientY)) {
      continue;
    }

    for (const link of refs.contentDiv.querySelectorAll<HTMLElement>(
      selector,
    )) {
      const rects = Array.from(link.getClientRects()).map((rect) =>
        getVisualRectForContentRect(refs, rect),
      );
      if (rects.some((rect) => rectContainsPoint(rect, clientX, clientY))) {
        return { link, rects };
      }
    }
  }

  return null;
}

function getNoteLinkPreviewTargetAtPoint(
  frameMap: ReadonlyMap<string, FrameRefs>,
  clientX: number,
  clientY: number,
): PageFrameNoteLinkHit | null {
  const hit = findLinkAtPoint(frameMap, NOTE_LINK_SELECTOR, clientX, clientY);
  const title = hit?.link.getAttribute('data-note-link-title') ?? null;
  if (!hit || title === null) {
    return null;
  }

  const target: NoteLinkPreviewTarget = {
    title,
    noteId: hit.link.getAttribute('data-note-id') || null,
  };
  return {
    target,
    rect: unionRects(hit.rects),
    openRequest: {
      ...target,
      pageFrameId: hit.link.getAttribute('data-page-frame-id') || null,
    },
  };
}

interface PageFrameDomLayerProps {
  drawableCanvas: DrawableCanvas | null;
  editingElement: DrawableElement | null;
  autocompleteController?: PageFrameAutocompleteController | null;
  autocompleteKind?: PageFrameAutocompleteKind | null;
  onAutocompleteSelect?: (item: PageFrameAutocompleteItem) => void;
  loadNoteLinkPreview?: (
    target: NoteLinkPreviewTarget,
    signal: AbortSignal,
  ) => Promise<NoteLinkPreview | null>;
}

export function PageFrameDomLayer({
  drawableCanvas,
  editingElement: rawEditingElement,
  autocompleteController = null,
  autocompleteKind = null,
  onAutocompleteSelect,
  loadNoteLinkPreview,
}: PageFrameDomLayerProps) {
  const editingElement =
    rawEditingElement?.type === ElementType.PAGE_FRAME
      ? (rawEditingElement as PageFrameElement)
      : null;

  const containerRef = useRef<HTMLDivElement>(null);
  const frameMap = useRef<Map<string, FrameRefs>>(new Map());
  const getPreviewTargetAtPoint = useCallback(
    (clientX: number, clientY: number) =>
      getNoteLinkPreviewTargetAtPoint(frameMap.current, clientX, clientY),
    [],
  );
  // Views are created eagerly in createFrameRefs, so by the time editingElement is set the view
  // exists. Read inline rather than tracking in state.
  const activeView = editingElement?.pmEditor?.view ?? null;

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (editingElement || !(event.target instanceof HTMLCanvasElement)) {
        return;
      }

      if (
        UserPrefs.get('linkRequireModifier') &&
        !event.metaKey &&
        !event.ctrlKey
      ) {
        return;
      }

      const hit = getPreviewTargetAtPoint(event.clientX, event.clientY);
      if (hit) {
        event.preventDefault();
        document.dispatchEvent(
          new CustomEvent<NoteLinkOpenRequestDetail>(
            NOTE_LINK_OPEN_REQUEST_EVENT,
            { detail: hit.openRequest },
          ),
        );
        return;
      }

      const quoteLink = findLinkAtPoint(
        frameMap.current,
        PDF_QUOTE_LINK_SELECTOR,
        event.clientX,
        event.clientY,
      );
      const quote = parsePdfQuoteHref(
        quoteLink?.link.getAttribute('href') ?? '',
      );
      if (quote) {
        event.preventDefault();
        event.target.dispatchEvent(
          new CustomEvent<PdfQuoteTarget>(PDF_QUOTE_OPEN_REQUEST_EVENT, {
            bubbles: true,
            detail: quote,
          }),
        );
      }
    };

    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, [editingElement, getPreviewTargetAtPoint]);

  // Create/remove/position frame containers on every canvas frame.
  useEffect(() => {
    const container = containerRef.current;
    if (!(drawableCanvas && container)) {
      return;
    }
    const dc = drawableCanvas;
    const requestRedraw = () => dc.requestRedraw();

    const sync = () => {
      const zoom = dc.viewport.zoom;
      const offset = dc.viewport.offset;
      const viewAnimating = dc.viewport.isAnimatingView;
      const elements = dc.elements;
      const frames = elements.filter(
        (element): element is PageFrameElement =>
          element.type === ElementType.PAGE_FRAME,
      );
      const activeFrames = new Map<string, PageFrameElement>();

      for (const frame of frames) {
        activeFrames.set(frame.uuid, frame);

        let refs = frameMap.current.get(frame.uuid);
        if (refs && refs.frame !== frame) {
          disposeFrameRefs(refs);
          frameMap.current.delete(frame.uuid);
          refs = undefined;
        }
        if (!refs) {
          refs = createFrameRefs(frame, container, requestRedraw);
          frameMap.current.set(frame.uuid, refs);
        }
        const screenX = snapToDevicePixel((frame.offset.x + offset.x) * zoom);
        const screenY = snapToDevicePixel((frame.offset.y + offset.y) * zoom);

        const pageWidth = frame.pageWidth;
        const pageHeight = frame.pageHeight;
        const contentWidth = frame.totalWidth;
        const contentHeight = frame.totalHeight;
        const pageLayout = frame.pageLayout;
        refs.chrome.setZIndex(`${elements.indexOf(frame) + 1}`);
        if (dc.editingElement === frame) {
          dc.syncViewportEditModePan();
        }
        const menuRect = getFrameChromeMenuButtonRect({
          screenX,
          screenY,
          zoom,
        });
        refs.chrome.setFileName(frame.displayName);
        refs.chrome.sync({
          screenX,
          screenY,
          contentWidth,
          contentHeight,
          zoom,
          controlsVisible: !isFrameMenuCoveredByHigherElement(
            elements.indexOf(frame),
            elements,
            menuRect,
            offset,
            zoom,
          ),
        });

        // Sized for the quantized zoom rather than the exact one because resizing repaints the promoted
        // layer it sits in; at steps, a run of zoom frames reuses one painting.
        const rasterZoom = quantizeRasterZoom(zoom);
        setStyleIfChanged(
          refs.frameDiv,
          'width',
          `${contentWidth * rasterZoom}px`,
        );
        setStyleIfChanged(
          refs.frameDiv,
          'height',
          `${contentHeight * rasterZoom}px`,
        );
        removeStyleIfPresent(refs.frameDiv, 'transform');

        // Rasterize at device resolution; CSS zoom by DPR made one blank page a 9.6MP layer
        // on a 2x iPad, which is expensive to rescale during a pinch.
        setStyleIfChanged(refs.viewportDiv, 'width', `${contentWidth}px`);
        setStyleIfChanged(refs.viewportDiv, 'height', `${contentHeight}px`);
        setStyleIfChanged(refs.pageChromeLayer, 'width', `${contentWidth}px`);
        setStyleIfChanged(refs.pageChromeLayer, 'height', `${contentHeight}px`);
        setStyleIfChanged(
          refs.pageChromeLayer,
          'transform',
          `scale(${rasterZoom})`,
        );
        // Quantized like the boxes above: the chrome root supplies the remainder, so between two steps
        // this transform holds still and its subtree is not repainted.
        setStyleIfChanged(
          refs.viewportDiv,
          'transform',
          `scale(${rasterZoom})`,
        );

        if (frame.editing) {
          setStyleIfChanged(refs.frameDiv, 'pointer-events', 'auto');
        } else {
          removeStyleIfPresent(refs.frameDiv, 'pointer-events');
        }
        // Editing chrome (the math source panel) is display:none while the view animates: painting it
        // mid-zoom roughly doubles the edit-enter hitch, and it isn't readable until the camera lands.
        if ('viewAnimating' in refs.contentDiv.dataset !== viewAnimating) {
          if (viewAnimating) {
            refs.contentDiv.dataset.viewAnimating = '';
          } else {
            delete refs.contentDiv.dataset.viewAnimating;
            // The panel skipped its clamp while hidden (offsetHeight was 0);
            // re-clamp now that it's visible. No-op when nothing is editing.
            const editorDom = refs.frame.pmEditor?.view?.dom;
            if (editorDom instanceof HTMLElement) {
              positionMathSources(editorDom);
            }
          }
        }
        syncEditorLayout(refs, pageLayout);
        syncPageChrome(
          refs,
          frame.numPages,
          pageWidth,
          pageHeight,
          pageLayout,
          contentHeight,
        );
      }

      removeStaleFrames(frameMap.current, activeFrames);
    };

    const stopSyncing = dc.onFrame(sync);
    const fontSet = document.fonts;
    fontSet.addEventListener('loadingdone', requestRedraw);

    // The browser may scrollIntoView the focused contentEditable on its own. Zero those out, but
    // DON'T convert them into a canvas pan — the follow-cursor effect below is the single source
    // of truth. Driven by the scroll event rather than polled: reading scrollTop right after the
    // sync loop wrote the chrome's transform forced a synchronous layout flush every frame.
    const resetScroll = () => {
      if (container.scrollTop !== 0 || container.scrollLeft !== 0) {
        container.scrollTop = 0;
        container.scrollLeft = 0;
      }
    };
    container.addEventListener('scroll', resetScroll);

    return () => {
      stopSyncing();
      fontSet.removeEventListener('loadingdone', requestRedraw);
      container.removeEventListener('scroll', resetScroll);
      for (const refs of frameMap.current.values()) {
        disposeFrameRefs(refs);
      }
      frameMap.current.clear();
    };
  }, [drawableCanvas]);

  // Keep the caret inside a margin-padded viewport while editing. Fires on every PM transaction
  // and on browser-driven selectionchange (drag-select).
  useEffect(() => {
    if (!editingElement) {
      return;
    }
    const view = editingElement.pmEditor?.view;
    if (!view) {
      return;
    }

    let pendingRaf = 0;
    // Follow only when the caret actually moved. PM also fires for layout-only transactions;
    // panning on those yanks the viewport back to the caret while the user scrolls elsewhere.
    let lastHead = -1;
    let lastDoc = view.state.doc;
    // Pointer-placed selections don't pan: the user is pointing at something already on screen.
    // Without this, clicking a math block near the edge yanks the canvas — the click parks the caret
    // at the END of the LaTeX source, in a panel that opens below the block and off-screen. Tracked
    // here rather than via PM's `pointer` meta because nested CodeMirror editors emit native
    // selectionchange, not PM transactions.
    let pointerActive = false;
    let lastPointerUp = 0;
    const handlePointerDown = () => {
      pointerActive = true;
    };
    const handlePointerEnd = () => {
      pointerActive = false;
      lastPointerUp = performance.now();
    };
    // Grace period after pointerup: the click's selectionchange can land a
    // frame or two later.
    const POINTER_GRACE_MS = 150;
    const followCursor = () => {
      pendingRaf = 0;
      const dc = drawableCanvas;
      if (!dc || dc.viewport.isAnimatingView) {
        return;
      }
      const sel = view.state.selection;
      if (sel.head === lastHead && view.state.doc === lastDoc) {
        return;
      }
      if (
        pointerActive ||
        performance.now() - lastPointerUp < POINTER_GRACE_MS
      ) {
        // The async math-source attach that follows a click re-fires selectionchange with the same head
        // after the grace expires, and must not replay this move as a follow.
        lastHead = sel.head;
        lastDoc = view.state.doc;
        return;
      }
      // Anchored on the editor's own frame DOM so the caret rect lands in true screen pixels. Returns
      // null if the position is stale (mid-transaction) or the DOM isn't mounted — commit
      // lastHead/lastDoc only after a successful measure so the next update retries. Inside a nested
      // CodeMirror editor, measure the native selection: PM's coordsAtPos degrades to the block
      // boundary and would pan the canvas to the block.
      const screenRect =
        getPageFramePmScreenRectForNestedCaret(view) ??
        getPageFramePmScreenRectForPos(view, sel.head);
      if (!screenRect) {
        return;
      }
      lastHead = sel.head;
      lastDoc = view.state.doc;

      const zoom = dc.viewport.zoom;
      const screenBottom = screenRect.bottom;
      const screenTop = screenRect.top;

      const margin = 120;
      const viewportTop = margin;
      const viewportBottom = window.innerHeight - margin;

      let dy = 0;
      if (screenBottom > viewportBottom) {
        dy = (viewportBottom - screenBottom) / zoom;
      } else if (screenTop < viewportTop) {
        dy = (viewportTop - screenTop) / zoom;
      }
      if (dy !== 0) {
        dc.viewport.panBy(0, dy);
      }
    };

    const schedule = () => {
      if (pendingRaf === 0) {
        pendingRaf = requestAnimationFrame(followCursor);
      }
    };

    view.dom.addEventListener(PM_UPDATE_EVENT, schedule);
    document.addEventListener('selectionchange', schedule);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('pointerup', handlePointerEnd, true);
    document.addEventListener('pointercancel', handlePointerEnd, true);

    return () => {
      if (pendingRaf !== 0) {
        cancelAnimationFrame(pendingRaf);
      }
      view.dom.removeEventListener(PM_UPDATE_EVENT, schedule);
      document.removeEventListener('selectionchange', schedule);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointerup', handlePointerEnd, true);
      document.removeEventListener('pointercancel', handlePointerEnd, true);
    };
  }, [editingElement, drawableCanvas]);

  useEffect(() => {
    if (!editingElement) {
      return;
    }

    let pendingRaf = 0;
    const scheduleFocusCheck = () => {
      if (pendingRaf !== 0) {
        return;
      }
      pendingRaf = requestAnimationFrame(() => {
        pendingRaf = 0;
        if (!document.hasFocus()) {
          return;
        }
        if (shouldPreserveExternalFocus(document.activeElement)) {
          return;
        }
        editingElement.ensureEditorFocused();
      });
    };

    scheduleFocusCheck();
    document.addEventListener('focusin', scheduleFocusCheck, true);
    document.addEventListener('pointerup', scheduleFocusCheck, true);
    window.addEventListener('focus', scheduleFocusCheck);

    return () => {
      if (pendingRaf !== 0) {
        cancelAnimationFrame(pendingRaf);
      }
      document.removeEventListener('focusin', scheduleFocusCheck, true);
      document.removeEventListener('pointerup', scheduleFocusCheck, true);
      window.removeEventListener('focus', scheduleFocusCheck);
    };
  }, [editingElement]);

  return (
    <>
      <div
        id="page-frame-overlay"
        ref={containerRef}
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          overflow: 'clip',
        }}
      />
      {activeView && <FloatingToolbar view={activeView} />}
      {activeView && autocompleteController && (
        <PageFrameAutocompletePopup
          controller={autocompleteController}
          view={activeView}
          onSelectItem={onAutocompleteSelect}
          showItemIcons={autocompleteKind !== 'slash'}
          enablePreview={autocompleteKind === 'note-link'}
          loadPreview={loadNoteLinkPreview}
        />
      )}
      <NoteLinkPreviewPopover
        getTargetAtPoint={getPreviewTargetAtPoint}
        loadPreview={loadNoteLinkPreview}
        suppressed={autocompleteKind !== null}
      />
    </>
  );
}
