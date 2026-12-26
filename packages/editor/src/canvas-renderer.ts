import type * as Y from 'yjs';
import {
  type CanvasStyle,
  type CanvasStyleStore,
  getCanvasStyle,
  subscribeCanvasStyle,
} from './canvas-style';
import { getCanvasPalette, onCanvasThemeChange } from './canvas-theme';
import type { CanvasViewport } from './canvas-viewport';
import type { DrawableElement } from './elements/drawable-element';
import { isBackgroundElement, isCardElement } from './elements/element-type';
import type { Vector2 } from './geometry';
import { InkTileCache } from './ink-tile-cache';
import type { PlacementController } from './placement-controller';
import type { Ruler } from './ruler';
import type { SelectionController } from './selection-controller';
import type { ITool } from './tools/tool';

/** A DOM element stacked above the canvas. Content later in the order paints on the front canvas. */
interface RaisedLayer {
  opaque: boolean;
  /** World space. */
  bounds: DOMRect;
  /** Whole device pixels, so the canvas and front canvas meet there without a seam. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Spacing of the background pattern, in world units. */
const BG_SPACING = 24;
// Below this screen spacing a level fades out and the next-coarser one takes over.
const BG_MIN_SPACING_PX = 12;

export interface BackgroundGridLevel {
  /** World spacing of the finest drawn lines; even multiples are drawn opaque. */
  step: number;
  /** Alpha of the odd multiples of `step`. */
  minorAlpha: number;
}

export function backgroundGridLevel(zoom: number): BackgroundGridLevel {
  if (!(zoom > 0)) {
    return { step: BG_SPACING, minorAlpha: 1 };
  }
  let step = BG_SPACING;
  while (step * zoom < BG_MIN_SPACING_PX) {
    step *= 2;
  }
  // 0 as this level's spacing reaches the minimum, where the next level's odd lines are exactly
  // this level's; 1 at twice the minimum, so a line's alpha never jumps across a level change.
  const minorAlpha = Math.min(
    1,
    (step * zoom - BG_MIN_SPACING_PX) / BG_MIN_SPACING_PX,
  );
  return { step, minorAlpha };
}

// Deliberately loose: strokes and glyphs paint outside their bounding box.
const CULL_MARGIN_PX = 128;

// Screen-constant, so zooming in doesn't drag a widening band of off-screen ink into frame.
export function cullMarginWorld(zoom: number): number {
  if (!(zoom > 0) || !Number.isFinite(zoom)) {
    return Number.POSITIVE_INFINITY;
  }
  return CULL_MARGIN_PX / zoom;
}

/**
 * The background is drawn as geometry on its own canvas below the DOM layers. A CSS tiled
 * background re-rasterized its whole layer on the CPU every zoom frame (40.4ms vs 19.3ms on iPad),
 * and a CanvasPattern fill of the viewport cost ~8ms; ~200 lines touch only the pixels they cover.
 */
export class CanvasRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly canvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D | null = null;
  private overlayCanvas: HTMLCanvasElement | null = null;
  private frontCanvas: HTMLCanvasElement | null = null;
  private frontCtx: CanvasRenderingContext2D | null = null;
  private frontHasContent = false;
  private bgCanvas: HTMLCanvasElement | null = null;
  private bgCtx: CanvasRenderingContext2D | null = null;
  private bgStyle: CanvasStyle;
  private bgImage: HTMLImageElement | null = null;
  private bgImagePattern: CanvasPattern | null = null;
  // The view the background canvas was last drawn for; '' forces the next frame to draw it.
  private bgDrawnKey = '';
  private unsubBgPref: (() => void) | null = null;
  private unsubTheme: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;

  // clearRect invalidates a full-viewport layer as thoroughly as drawing does, so an
  // unconditional clear re-uploads it for a transparent frame. Half of ~11ms/frame on iPad.
  private overlayHasContent = false;
  private readonly inkTiles = new InkTileCache();

  public constructor(
    foregroundCtx: CanvasRenderingContext2D,
    foregroundCanvas: HTMLCanvasElement,
    private readonly requestRedraw: () => void,
    doc: Y.Doc | CanvasStyleStore | null,
  ) {
    this.ctx = foregroundCtx;
    this.canvas = foregroundCanvas;
    this.bgStyle = getCanvasStyle(doc);
    this.setBackgroundStyle(this.bgStyle);
    this.syncSizeToContainer();
    this.unsubBgPref = subscribeCanvasStyle(doc, () => {
      this.setBackgroundStyle(getCanvasStyle(doc));
    });
    this.unsubTheme = onCanvasThemeChange(() => {
      // The theme grid color is read at draw time.
      this.bgDrawnKey = '';
      // Adaptive ink resolves against the theme.
      this.inkTiles.clear();
      this.requestRedraw();
    });
    // Pane width also changes on sidebar toggle/resize and pane splits, not just window resize.
    this.resizeObserver = new ResizeObserver(() => {
      this.syncSizeToContainer();
    });
    this.resizeObserver.observe(this.canvas);
  }

  public setBackgroundCanvas(canvas: HTMLCanvasElement): void {
    this.bgCanvas = canvas;
    this.bgCtx = canvas.getContext('2d', { alpha: true });
    this.bgImagePattern = null;
    this.resizeBackgroundCanvas(
      this.canvas.clientWidth,
      this.canvas.clientHeight,
    );
  }

  public setOverlayCanvas(canvas: HTMLCanvasElement): void {
    this.overlayCanvas = canvas;
    this.overlayCtx = canvas.getContext('2d', { alpha: true });
    this.resizeOverlayCanvas(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  public setBackgroundStyle(style: CanvasStyle): void {
    this.bgStyle = style;
    const src = style.pattern === 'image' ? style.image?.src : undefined;
    if (src && this.bgImage?.src !== src) {
      const image = new Image();
      image.onload = () => {
        if (this.bgImage === image) {
          this.bgDrawnKey = '';
          this.requestRedraw();
        }
      };
      image.src = src;
      this.bgImage = image;
      this.bgImagePattern = null;
    }
    this.bgDrawnKey = '';
    this.requestRedraw();
  }

  public redraw(
    deltaTime: number,
    viewport: CanvasViewport,
    elements: DrawableElement[],
    editingElement: DrawableElement | null,
    toolSelected: ITool,
    screenPosition: Vector2,
    placementController: PlacementController,
    domOverlayHost: HTMLElement | null,
    selection: SelectionController,
    ruler: Ruler,
  ): boolean {
    const dpr = window.devicePixelRatio || 1;
    const logicalW = this.canvas.width / dpr;
    const logicalH = this.canvas.height / dpr;

    const zoom = viewport.zoom;
    const offset = viewport.offset;

    this.drawBackground(viewport);

    const viewRect = viewport.getWorldRect();
    const cullMargin = cullMarginWorld(zoom);
    const visibleElements = elements.filter((element) =>
      element.intersectsWorldRect(viewRect, cullMargin),
    );
    let raised: ReadonlySet<string> = new Set();
    if (domOverlayHost) {
      domOverlayHost.toggleAttribute(
        'data-select-tool',
        toolSelected.id === 'select' && !placementController.isActive,
      );
      for (const element of elements) {
        element.syncDOM(viewport, domOverlayHost, visibleElements);
      }
      raised = reorderDomOverlay(
        domOverlayHost,
        this.canvas,
        elements,
        visibleElements,
      );
    }

    // Foreground canvas: element content + tool cursor
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, logicalW, logicalH);

    const tiles = this.inkTiles.beginFrame(
      elements,
      zoom,
      offset,
      dpr,
      this.canvas.width,
      this.canvas.height,
    );
    const drawOffset = tiles?.offset ?? offset;
    this.ctx.save();
    this.ctx.scale(zoom, zoom);
    this.ctx.translate(drawOffset.x, drawOffset.y);

    const raisedLayers = new Map<string, RaisedLayer>();
    let drawsFront = false;
    let tilesDrawn = false;
    this.ctx.save();
    for (let index = 0; index < elements.length; index++) {
      const element = elements[index];
      if (!element.intersectsWorldRect(viewRect, cullMargin)) {
        continue;
      }
      if (raised.has(element.uuid)) {
        element.draw(this.ctx, deltaTime);
        const layer = createRaisedLayer(element, drawOffset, zoom * dpr);
        raisedLayers.set(element.uuid, layer);
        // The front canvas paints what follows here; painting both would double translucent ink.
        clipOutLayer(this.ctx, layer);
        continue;
      }
      if (!drawsFront && !element.hidden) {
        for (const layer of raisedLayers.values()) {
          if (element.intersectsWorldRect(layer.bounds, cullMargin)) {
            drawsFront = true;
            break;
          }
        }
      }
      if (tiles?.ready && index >= tiles.start && index < tiles.end) {
        if (!tilesDrawn) {
          this.inkTiles.blit(this.ctx);
          tilesDrawn = true;
        }
        continue;
      }
      element.draw(this.ctx, deltaTime);
    }
    this.ctx.restore();
    // Cursor: compute fresh from screen position so it's correct even if
    // the user wheel-zoomed without moving the mouse since.
    const mouseWorld = viewport.screenToWorld(screenPosition);
    const drawCursor = (ctx: CanvasRenderingContext2D) => {
      if (placementController.isActive) {
        placementController.drawGhost(ctx, mouseWorld);
      } else {
        toolSelected.drawCursor(ctx, mouseWorld);
      }
    };
    drawCursor(this.ctx);
    this.ctx.restore();

    for (const { opaque, bounds } of raisedLayers.values()) {
      drawsFront ||=
        opaque &&
        mouseWorld.x >= bounds.left - cullMargin &&
        mouseWorld.x <= bounds.right + cullMargin &&
        mouseWorld.y >= bounds.top - cullMargin &&
        mouseWorld.y <= bounds.bottom + cullMargin;
    }
    if (drawsFront || this.frontHasContent) {
      const front = this.prepareFrontCanvas(elements.length);
      if (front && drawsFront) {
        front.save();
        front.scale(dpr * zoom, dpr * zoom);
        front.translate(drawOffset.x, drawOffset.y);
        drawFrontLayers(
          front,
          visibleElements,
          raisedLayers,
          cullMargin,
          drawCursor,
        );
        front.restore();
      }
      this.frontHasContent = drawsFront;
    }

    selection.advanceOverlay(deltaTime);
    const overlayHasContent = selection.hasOverlay || ruler.visible;
    if (
      this.overlayCtx &&
      this.overlayCanvas &&
      (overlayHasContent || this.overlayHasContent)
    ) {
      const overlayW = this.overlayCanvas.width / dpr;
      const overlayH = this.overlayCanvas.height / dpr;
      this.overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.overlayCtx.clearRect(0, 0, overlayW, overlayH);
      this.overlayCtx.save();
      this.overlayCtx.scale(zoom, zoom);
      this.overlayCtx.translate(offset.x, offset.y);
      selection.drawOverlay(this.overlayCtx, editingElement, zoom);
      ruler.draw(this.overlayCtx, zoom);
      this.overlayCtx.restore();
      this.overlayHasContent = overlayHasContent;
    }

    return selection.isOverlayAnimating || this.inkTiles.pending;
  }

  /** The front canvas sized and cleared, above every DOM element. Created on first use. */
  private prepareFrontCanvas(
    elementCount: number,
  ): CanvasRenderingContext2D | null {
    if (!this.frontCanvas) {
      this.frontCanvas = document.createElement('canvas');
      Object.assign(this.frontCanvas.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      });
      this.frontCtx = this.frontCanvas.getContext('2d', { alpha: true });
      this.canvas.parentElement?.appendChild(this.frontCanvas);
    }
    const ctx = this.frontCtx;
    if (!ctx) {
      return null;
    }
    const { width, height } = this.canvas;
    if (
      this.frontCanvas.width !== width ||
      this.frontCanvas.height !== height
    ) {
      this.frontCanvas.width = width;
      this.frontCanvas.height = height;
      ctx.imageSmoothingQuality = 'high';
    }
    this.frontCanvas.style.zIndex = String(elementCount * 2 + 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return ctx;
  }

  private drawBackground(viewport: CanvasViewport): void {
    const ctx = this.bgCtx;
    const canvas = this.bgCanvas;
    if (!ctx || !canvas) {
      return;
    }
    const { zoom, offset } = viewport;
    // Skipped when only content changed: an inking frame shouldn't redraw the whole background.
    const key = `${zoom} ${offset.x} ${offset.y} ${canvas.width} ${canvas.height}`;
    if (key === this.bgDrawnKey) {
      return;
    }
    this.bgDrawnKey = key;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const style = this.bgStyle;
    if (style.pattern === 'blank') {
      return;
    }
    if (style.pattern === 'image') {
      this.drawBackgroundImage(ctx, zoom, offset, width, height);
      return;
    }
    const color =
      style.patternColorMode === 'custom'
        ? style.patternColor
        : getCanvasPalette().grid;
    drawBackgroundPattern(
      ctx,
      style.pattern,
      color,
      viewport.getWorldRect(),
      zoom,
      offset,
    );
  }

  private drawBackgroundImage(
    ctx: CanvasRenderingContext2D,
    zoom: number,
    offset: Vector2,
    width: number,
    height: number,
  ): void {
    const tile = this.bgStyle.image;
    const image = this.bgImage;
    if (!tile || !image?.complete || image.naturalWidth === 0) {
      return;
    }
    this.bgImagePattern ??= ctx.createPattern(image, 'repeat');
    if (!this.bgImagePattern) {
      return;
    }
    this.bgImagePattern.setTransform(
      new DOMMatrix([
        (tile.width * zoom) / image.naturalWidth,
        0,
        0,
        (tile.height * zoom) / image.naturalHeight,
        offset.x * zoom,
        offset.y * zoom,
      ]),
    );
    ctx.fillStyle = this.bgImagePattern;
    ctx.fillRect(0, 0, width, height);
  }

  // DPR changes (e.g. moving the window between monitors) fire a window resize without
  // necessarily changing the element's CSS box, so the ResizeObserver alone misses them.
  public refreshSize(): void {
    this.syncSizeToContainer();
  }

  public destroy(): void {
    this.unsubBgPref?.();
    this.unsubBgPref = null;
    this.unsubTheme?.();
    this.unsubTheme = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.inkTiles.destroy();
    this.frontCanvas?.remove();
  }

  // The canvas is stretched to its pane by CSS, so clientWidth/Height is the visible viewport
  // with the sidebar already excluded.
  private syncSizeToContainer(): void {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width === 0 || height === 0) {
      return;
    }
    this.resizeCanvas(width, height);
    this.resizeOverlayCanvas(width, height);
    this.resizeBackgroundCanvas(width, height);
    // Resizing a canvas clears it.
    this.requestRedraw();
  }

  private resizeCanvas(width: number, height: number): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    // Assigning width/height resets context state; re-apply smoothing quality
    // so downscaled images (screenshots, photos) don't alias when zoomed out.
    this.ctx.imageSmoothingQuality = 'high';
  }

  private resizeOverlayCanvas(width: number, height: number): void {
    if (!this.overlayCanvas) {
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    this.overlayCanvas.width = width * dpr;
    this.overlayCanvas.height = height * dpr;
  }

  private resizeBackgroundCanvas(width: number, height: number): void {
    if (!this.bgCanvas || width === 0 || height === 0) {
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    this.bgCanvas.width = width * dpr;
    this.bgCanvas.height = height * dpr;
    this.bgDrawnKey = '';
  }
}

function drawBackgroundPattern(
  ctx: CanvasRenderingContext2D,
  pattern: 'grid' | 'dots' | 'lines',
  color: string,
  view: DOMRect,
  zoom: number,
  offset: Vector2,
): void {
  const { step, minorAlpha } = backgroundGridLevel(zoom);
  // Screen-constant below 100% zoom, so zoomed-out lines don't thin into nothing.
  const scale = Math.max(zoom, 1);
  // Dots sit mid-tile, lines on the tile edges.
  const phase = pattern === 'dots' ? BG_SPACING / 2 : 0;
  const first = (min: number) => Math.ceil((min - phase) / step);
  const last = (max: number) => Math.floor((max - phase) / step);
  const toScreenX = (n: number) => (n * step + phase + offset.x) * zoom;
  const toScreenY = (n: number) => (n * step + phase + offset.y) * zoom;
  const right = view.width * zoom;
  const bottom = view.height * zoom;
  const x0 = first(view.x);
  const x1 = last(view.x + view.width);
  const y0 = first(view.y);
  const y1 = last(view.y + view.height);

  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.5 * scale;
  const radius = 0.75 * scale;
  // Pass 0 draws the opaque even multiples, pass 1 the fading odd ones.
  for (const minor of [false, true]) {
    const alpha = minor ? minorAlpha : 1;
    if (alpha <= 0) {
      continue;
    }
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    if (pattern === 'dots') {
      for (let i = x0; i <= x1; i++) {
        for (let j = y0; j <= y1; j++) {
          if ((i % 2 !== 0 || j % 2 !== 0) !== minor) {
            continue;
          }
          const x = toScreenX(i);
          const y = toScreenY(j);
          ctx.moveTo(x + radius, y);
          ctx.arc(x, y, radius, 0, Math.PI * 2);
        }
      }
      ctx.fill();
      continue;
    }
    if (pattern === 'grid') {
      for (let i = x0; i <= x1; i++) {
        if ((i % 2 !== 0) === minor) {
          ctx.moveTo(toScreenX(i), 0);
          ctx.lineTo(toScreenX(i), bottom);
        }
      }
    }
    for (let j = y0; j <= y1; j++) {
      if ((j % 2 !== 0) === minor) {
        ctx.moveTo(0, toScreenY(j));
        ctx.lineTo(right, toScreenY(j));
      }
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function createRaisedLayer(
  element: DrawableElement,
  offset: Readonly<Vector2>,
  scale: number,
): RaisedLayer {
  const bounds = element.boundingBox;
  const x = Math.floor((bounds.left + offset.x) * scale);
  const y = Math.floor((bounds.top + offset.y) * scale);
  return {
    opaque: isCardElement(element.type),
    bounds,
    x,
    y,
    width: Math.ceil((bounds.right + offset.x) * scale) - x,
    height: Math.ceil((bounds.bottom + offset.y) * scale) - y,
  };
}

function clipOutLayer(ctx: CanvasRenderingContext2D, layer: RaisedLayer): void {
  const transform = ctx.getTransform();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
  // Wound the other way so a layer reaching past the canvas edge doesn't clip itself back in.
  ctx.moveTo(layer.x, layer.y);
  ctx.lineTo(layer.x, layer.y + layer.height);
  ctx.lineTo(layer.x + layer.width, layer.y + layer.height);
  ctx.lineTo(layer.x + layer.width, layer.y);
  ctx.closePath();
  ctx.clip();
  ctx.setTransform(transform);
}

function clipToLayers(
  ctx: CanvasRenderingContext2D,
  layers: readonly RaisedLayer[],
): void {
  const transform = ctx.getTransform();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  for (const { x, y, width, height } of layers) {
    ctx.rect(x, y, width, height);
  }
  ctx.clip();
  ctx.setTransform(transform);
}

// Repaints content over the raised layers it follows, clipped to them. An opaque layer erases what
// was painted before it, so content between two overlapping cards stays under the later one.
function drawFrontLayers(
  ctx: CanvasRenderingContext2D,
  visibleElements: readonly DrawableElement[],
  raisedLayers: ReadonlyMap<string, RaisedLayer>,
  margin: number,
  drawCursor: (ctx: CanvasRenderingContext2D) => void,
): void {
  const passed: RaisedLayer[] = [];
  for (const element of visibleElements) {
    const layer = raisedLayers.get(element.uuid);
    if (layer) {
      if (layer.opaque) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(layer.x, layer.y, layer.width, layer.height);
        ctx.restore();
      }
      passed.push(layer);
      continue;
    }
    const covered = passed.filter(({ bounds }) =>
      element.intersectsWorldRect(bounds, margin),
    );
    if (covered.length > 0) {
      ctx.save();
      clipToLayers(ctx, covered);
      // The main pass already advanced this frame's animations.
      element.draw(ctx, 0);
      ctx.restore();
    }
  }
  // Elsewhere the cursor on the main canvas shows through.
  ctx.save();
  clipToLayers(
    ctx,
    passed.filter(({ opaque }) => opaque),
  );
  drawCursor(ctx);
  ctx.restore();
}

// DOM roots and page-frame chrome stack at `index + 1`, and the foreground canvas above all of them,
// except cards and DOM elements that cover earlier canvas content, which stack above the canvas
// instead. Returns the uuids of those visible.
export function reorderDomOverlay(
  host: HTMLElement,
  canvas: HTMLElement,
  elements: readonly DrawableElement[],
  visibleElements: readonly DrawableElement[],
): ReadonlySet<string> {
  const nodes = new Map<string, HTMLElement>();
  for (const child of host.children) {
    const node = child as HTMLElement;
    const uuid = node.dataset.elementUuid;
    if (uuid) {
      nodes.set(uuid, node);
    }
  }
  const cardNodes = new Set<HTMLElement>();
  for (const element of elements) {
    const node = nodes.get(element.uuid);
    if (node && isCardElement(element.type)) {
      cardNodes.add(node);
    }
  }
  const canvasZIndex = String(elements.length + 1);
  if (canvas.style.zIndex !== canvasZIndex) {
    canvas.style.zIndex = canvasZIndex;
  }
  const aboveCanvas = domElementsAboveCanvas(visibleElements, nodes);
  let prev: HTMLElement | null = null;
  for (let index = 0; index < elements.length; index++) {
    const element = elements[index];
    const node = nodes.get(element.uuid);
    if (!node) {
      continue;
    }
    const zIndex = String(
      // An offscreen card still needs pointer input: its transcript can overflow into view.
      aboveCanvas.has(element.uuid) || isCardElement(element.type)
        ? elements.length + 2 + index
        : index + 1,
    );
    if (node.style.zIndex !== zIndex) {
      node.style.zIndex = zIndex;
    }
    element.setDomZIndex(zIndex);
    // Moving a card would reload its iframes and reset its scroll, and z-index alone stacks it.
    if (isCardElement(element.type)) {
      continue;
    }
    let expected = (
      prev ? prev.nextElementSibling : host.firstElementChild
    ) as HTMLElement | null;
    while (expected && cardNodes.has(expected)) {
      expected = expected.nextElementSibling as HTMLElement | null;
    }
    if (node !== expected) {
      host.insertBefore(node, expected);
    }
    prev = node;
  }
  return aboveCanvas;
}

// One canvas paints all non-DOM content, so a DOM element with canvas content on both sides of it
// in the order can't be stacked exactly. It stays above, so earlier ink and images can't hide it,
// and the front canvas paints the later content over it.
// Backdrops never count: they're DOM, and the order keeps them below everything else.
function domElementsAboveCanvas(
  visibleElements: readonly DrawableElement[],
  domNodes: ReadonlyMap<string, HTMLElement>,
): Set<string> {
  const above = new Set<string>();
  const raised: DrawableElement[] = [];
  const canvasContent: DrawableElement[] = [];
  for (const element of visibleElements) {
    if (element.hidden) {
      continue;
    }
    if (domNodes.has(element.uuid)) {
      const box = element.boundingBox;
      if (
        isCardElement(element.type) ||
        canvasContent.some((content) => content.intersectsWorldRect(box, 0)) ||
        raised.some((other) => other.intersectsWorldRect(box, 0))
      ) {
        above.add(element.uuid);
        raised.push(element);
      }
    } else if (!isBackgroundElement(element.type)) {
      canvasContent.push(element);
    }
  }
  return above;
}
