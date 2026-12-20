import type * as Y from 'yjs';
import { getCanvasPalette, onCanvasThemeChange } from '../../canvas-theme';
import type { CanvasViewport } from '../../canvas-viewport';
import type { Vector2 } from '../../drawable-canvas';
import { getMessages } from '../../i18n';
import { getPlatform } from '../../platform';
import { ASYNC_RESULT_ORIGIN } from '../../ydoc-manager';
import { AnchorableElement } from '../anchorable-element';
import { type ResizeHandle, ResizeHandles } from '../drawable-element';
import { ElementType } from '../element-type';
import {
  utf8ByteLength,
  WIDGET_MAX_STATE_BYTES,
  type WidgetAppearance,
  widgetAppearance,
  widgetRenderMessage,
  widgetThemeMessage,
} from './protocol';
import { WidgetStateSync } from './state-sync';

export const WIDGET_DEFAULT_WIDTH = 640;
/** Drag strip plus the card's 1px top and bottom borders. */
export const WIDGET_CHROME_HEIGHT = 16;
/** Card height before the frame reports its content height. */
export const WIDGET_DEFAULT_HEIGHT = 400 + WIDGET_CHROME_HEIGHT;
const MIN_FRAME_HEIGHT = 24;
/** Tallest a fitted frame grows; taller content scrolls inside it. */
export const WIDGET_MAX_FRAME_HEIGHT = 800;
const MIN_WIDTH = 160;
const MIN_HEIGHT = WIDGET_CHROME_HEIGHT + MIN_FRAME_HEIGHT;

/**
 * Agent-authored HTML in the sandboxed output frame, with a small JSON state the frame reads and
 * writes through `window.myelin`. State writes use {@link ASYNC_RESULT_ORIGIN} so they stay out of
 * undo; a remote state change is pushed into the live frame, and a changed `html` reloads it.
 */
export class WidgetElement extends AnchorableElement {
  private _html = '';
  /** Height follows content until the user resizes. Fitted heights stay in memory. */
  private _autoSize = true;
  private _width = WIDGET_DEFAULT_WIDTH;
  private _height = WIDGET_DEFAULT_HEIGHT;

  private _root: HTMLDivElement | null = null;
  private _card: HTMLDivElement | null = null;
  private _frame: HTMLIFrameElement | null = null;
  private _themeUnsubscribe: (() => void) | null = null;
  private _appearance: WidgetAppearance = { theme: 'light', tokens: {} };

  private readonly _state = new WidgetStateSync(
    (state) => {
      // Disposed because the widget was deleted: there is nothing left to save into.
      if (!this.yMap?._item?.deleted) {
        this.syncToYMap({ state }, ASYNC_RESULT_ORIGIN);
      }
    },
    (state) =>
      this._frame?.contentWindow?.postMessage({ type: 'state', state }, '*'),
  );

  private _resizeBaseWidth = 0;
  private _resizeBaseHeight = 0;

  private readonly _handleMessage = (event: MessageEvent): void => {
    const frameWindow = this._frame?.contentWindow;
    if (!frameWindow || event.source !== frameWindow) {
      return;
    }
    const data = event.data;
    if (data?.type === 'ready') {
      frameWindow.postMessage(
        widgetRenderMessage(this._html, this._state.value, this._appearance),
        '*',
      );
    } else if (data?.type === 'height' && typeof data.height === 'number') {
      this.fitFrameHeight(data.height);
    } else if (data?.type === 'setState' && typeof data.state === 'string') {
      // The frame enforces the cap too, but it runs untrusted code.
      if (utf8ByteLength(data.state) > WIDGET_MAX_STATE_BYTES) {
        return;
      }
      this._state.setFromFrame(data.state);
    }
  };

  constructor(uuid: string) {
    super(uuid, ElementType.WIDGET);
  }

  public override getYMapProps(): Record<string, unknown> {
    return {
      html: this._html,
      state: this._state.value,
      autoSize: this._autoSize,
      width: this._width,
      height: this._height,
    };
  }

  public override bindToYMap(yMap: Y.Map<unknown>): void {
    super.bindToYMap(yMap);
    this.bindYFields(yMap, {
      html: (v) => {
        const html = typeof v === 'string' ? v : '';
        if (html !== this._html) {
          this._html = html;
          this.reloadFrame();
        }
      },
      // Our own writes echo back here too: their origin isn't LOCAL_ORIGIN.
      state: (v) => this._state.setFromStore(typeof v === 'string' ? v : null),
      autoSize: (v) => {
        this._autoSize = v !== false;
      },
      width: (v) => {
        this._width = typeof v === 'number' ? v : WIDGET_DEFAULT_WIDTH;
        this.updateBounds();
      },
      height: (v) => {
        this._height = typeof v === 'number' ? v : WIDGET_DEFAULT_HEIGHT;
        this.updateBounds();
      },
    });
  }

  public override get resizeHandles(): ResizeHandles {
    return ResizeHandles.All;
  }

  public override beginResize(): void {
    this._resizeBaseWidth = this._width;
    this._resizeBaseHeight = this._height;
  }

  // Resize changes width/height so the frame gets room; scale stays 1.
  public override applyResize(opts: {
    handle: ResizeHandle;
    originalScale: Vector2;
    originalOffset: Vector2;
    ratioX: number;
    ratioY: number;
    anchorWorld: Vector2;
  }): void {
    const { handle: h, originalOffset, ratioX, ratioY, anchorWorld } = opts;
    if (h.scaleX) {
      this._width = Math.max(MIN_WIDTH, this._resizeBaseWidth * ratioX);
    }
    if (h.scaleY) {
      this._height = Math.max(MIN_HEIGHT, this._resizeBaseHeight * ratioY);
    }
    this._autoSize = false;
    this.syncToYMap({
      width: this._width,
      height: this._height,
      autoSize: false,
    });
    this.setOffset(
      h.scaleX
        ? anchorWorld.x - h.anchorPad.x - this._width * h.anchorFx
        : originalOffset.x,
      h.scaleY
        ? anchorWorld.y - h.anchorPad.y - this._height * h.anchorFy
        : originalOffset.y,
    );
  }

  public get localBoundingBox(): DOMRect {
    return new DOMRect(0, 0, this._width, this._height);
  }

  protected isOverLocal(x: number, y: number): boolean {
    return x >= 0 && x <= this._width && y >= 0 && y <= this._height;
  }

  protected updateBoundingBox(): void {}

  // DOM-backed card; nothing to paint on the canvas.
  protected draw2D(): void {}

  // The frame can't be rasterized, so thumbnails, screenshots and exports get a placeholder.
  public override drawThumbnail(ctx: CanvasRenderingContext2D): void {
    const palette = getCanvasPalette();
    ctx.save();
    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(0, 0, this._width, this._height, 10);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, WIDGET_CHROME_HEIGHT);
    ctx.lineTo(this._width, WIDGET_CHROME_HEIGHT);
    ctx.stroke();
    ctx.restore();
  }

  public override syncDOM(viewport: CanvasViewport, host: HTMLElement): void {
    const root = this._root ?? this.mount(host);
    const screen = viewport.worldToScreen({
      x: this.offset.x,
      y: this.offset.y,
    });
    root.style.left = `${screen.x}px`;
    root.style.top = `${screen.y}px`;
    const width = `${this._width}px`;
    if (root.style.width !== width) {
      root.style.width = width;
    }
    const height = `${this._height}px`;
    if (root.style.height !== height) {
      root.style.height = height;
    }
    // Layout at world px, GPU-scaled to the zoom, like the code output card.
    const transform = `scale(${viewport.zoom * this.scale.x}, ${viewport.zoom * this.scale.y})`;
    if (root.style.transform !== transform) {
      root.style.transform = transform;
    }
  }

  public override disposeDOM(): void {
    this._state.flush();
    window.removeEventListener('message', this._handleMessage);
    this._themeUnsubscribe?.();
    this._themeUnsubscribe = null;
    this._root?.remove();
    this._root = null;
    this._card = null;
    this._frame = null;
  }

  private mount(host: HTMLElement): HTMLDivElement {
    const root = document.createElement('div');
    root.className = 'canvas-widget';
    root.dataset.elementUuid = this.uuid;
    const card = document.createElement('div');
    card.className = 'canvas-widget__card';
    const strip = document.createElement('div');
    strip.className = 'canvas-widget__strip';
    card.appendChild(strip);
    root.appendChild(card);
    host.appendChild(root);
    this._root = root;
    this._card = card;
    this._appearance = widgetAppearance();
    window.addEventListener('message', this._handleMessage);
    this._themeUnsubscribe = onCanvasThemeChange(() => {
      const appearance = widgetAppearance();
      if (JSON.stringify(appearance) === JSON.stringify(this._appearance)) {
        return;
      }
      this._appearance = appearance;
      if (this._frame) {
        this._frame.style.colorScheme = appearance.theme;
        this._frame.contentWindow?.postMessage(
          widgetThemeMessage(appearance),
          '*',
        );
      }
    });
    this.reloadFrame();
    return root;
  }

  // A fresh frame rather than a second render: document.open() in the frame drops its listeners
  // after the first render, and old scripts must not keep running.
  private reloadFrame(): void {
    const frameUrl = getPlatform().codeRunner?.outputFrameUrl;
    if (!this._card || !frameUrl) {
      return;
    }
    this._frame?.remove();
    const frame = document.createElement('iframe');
    frame.className = 'canvas-widget__frame';
    frame.sandbox.add('allow-scripts');
    frame.title = getMessages().canvas.widget.title;
    // Matching the frame's color-scheme keeps its background transparent over the card.
    frame.style.colorScheme = this._appearance.theme;
    frame.src = frameUrl;
    this._card.appendChild(frame);
    this._frame = frame;
  }

  private fitFrameHeight(contentHeight: number): void {
    if (!this._autoSize) {
      return;
    }
    const frameHeight = Math.min(
      Math.max(contentHeight, MIN_FRAME_HEIGHT),
      WIDGET_MAX_FRAME_HEIGHT,
    );
    const height = frameHeight + WIDGET_CHROME_HEIGHT;
    if (height === this._height) {
      return;
    }
    this._height = height;
    this.updateBounds();
    this.onRedrawNeeded?.();
  }
}
