import { getCanvasPalette, onCanvasThemeChange } from '../../canvas-theme';
import type { CanvasViewport } from '../../canvas-viewport';
import type { ElementRecord } from '../../element-record';
import { getMessages } from '../../i18n';
import { getPlatform } from '../../platform';
import { ASYNC_RESULT_ORIGIN } from '../../ydoc-manager';
import { ResizeHandles } from '../drawable-element';
import { ElementType } from '../element-type';
import {
  type FrameMessage,
  fitOutputFrameHeight,
  type HostMessage,
  listenToFrame,
  OUTPUT_FRAME_MIN_HEIGHT,
  postToFrame,
} from '../output-frame';
import { SizedCardElement } from '../sized-card-element';
import { type WidgetAppearance, widgetAppearance } from './appearance';
import { WIDGET_MAX_STATE_BYTES } from './limits';
import { WidgetStateSync } from './state-sync';

export const WIDGET_DEFAULT_WIDTH = 640;
/** Drag strip plus the card's 1px top and bottom borders. */
export const WIDGET_CHROME_HEIGHT = 16;
/** Card height before the frame reports its content height. */
export const WIDGET_DEFAULT_HEIGHT = 400 + WIDGET_CHROME_HEIGHT;
const MIN_WIDTH = 160;
const MIN_HEIGHT = WIDGET_CHROME_HEIGHT + OUTPUT_FRAME_MIN_HEIGHT;

/**
 * Agent-authored HTML in the sandboxed output frame, with a small JSON state the frame reads and
 * writes through `window.myelin`. State writes use {@link ASYNC_RESULT_ORIGIN} so they stay out of
 * undo; a remote state change is pushed into the live frame, and a changed `html` reloads it.
 */
export class WidgetElement extends SizedCardElement {
  private _html = '';

  private _root: HTMLDivElement | null = null;
  private _card: HTMLDivElement | null = null;
  private _frame: HTMLIFrameElement | null = null;
  private _frameUnsubscribe: (() => void) | null = null;
  private _themeUnsubscribe: (() => void) | null = null;
  private _appearance: WidgetAppearance = { theme: 'light', tokens: {} };

  private readonly _state = new WidgetStateSync(
    (state) => {
      // Disposed because the widget was deleted: there is nothing left to save into.
      if (!this.record?.deleted) {
        this.writeFields({ state }, ASYNC_RESULT_ORIGIN);
      }
    },
    (state) => this.postToFrame({ type: 'state', state }),
  );

  constructor(uuid: string) {
    super(uuid, ElementType.WIDGET, {
      defaultWidth: WIDGET_DEFAULT_WIDTH,
      defaultHeight: WIDGET_DEFAULT_HEIGHT,
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
    });
  }

  public override initialFields(): Record<string, unknown> {
    return {
      html: this._html,
      state: this._state.value,
      ...this.sizeFields(),
    };
  }

  public override bindRecord(record: ElementRecord): void {
    super.bindRecord(record);
    this.bindFields(record, {
      html: (v) => {
        const html = typeof v === 'string' ? v : '';
        if (html !== this._html) {
          this._html = html;
          this.reloadFrame();
        }
      },
      // Our own writes echo back here too: their origin isn't LOCAL_ORIGIN.
      state: (v) => this._state.setFromStore(typeof v === 'string' ? v : null),
    });
    this.bindSizeFields(record);
  }

  public override get resizeHandles(): ResizeHandles {
    return ResizeHandles.All;
  }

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
    this.placeCardRoot(root, viewport);
  }

  public override disposeDOM(): void {
    this._state.flush();
    this._frameUnsubscribe?.();
    this._frameUnsubscribe = null;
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
    this._themeUnsubscribe = onCanvasThemeChange(() => {
      const appearance = widgetAppearance();
      if (JSON.stringify(appearance) === JSON.stringify(this._appearance)) {
        return;
      }
      this._appearance = appearance;
      if (this._frame) {
        this._frame.style.colorScheme = appearance.theme;
        this.postToFrame({ type: 'theme', ...appearance });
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
    this._frameUnsubscribe?.();
    this._frame?.remove();
    const frame = document.createElement('iframe');
    frame.className = 'canvas-widget__frame';
    frame.sandbox.add('allow-scripts');
    frame.title = getMessages().canvas.widget.title;
    // Matching the frame's color-scheme keeps its background transparent over the card.
    frame.style.colorScheme = this._appearance.theme;
    frame.src = frameUrl;
    this._frameUnsubscribe = listenToFrame(frame, (message, frameWindow) =>
      this.handleFrameMessage(message, frameWindow),
    );
    this._card.appendChild(frame);
    this._frame = frame;
  }

  private handleFrameMessage(message: FrameMessage, frameWindow: Window): void {
    switch (message.type) {
      case 'ready':
        postToFrame(frameWindow, {
          type: 'render',
          html: this._html,
          widget: {
            state: this._state.value,
            maxStateBytes: WIDGET_MAX_STATE_BYTES,
            ...this._appearance,
          },
        });
        break;
      case 'height':
        this.fitFrameHeight(message.height);
        break;
      case 'setState':
        this._state.setFromFrame(message.state);
        break;
    }
  }

  private postToFrame(message: HostMessage): void {
    const frameWindow = this._frame?.contentWindow;
    if (frameWindow) {
      postToFrame(frameWindow, message);
    }
  }

  private fitFrameHeight(contentHeight: number): void {
    if (!this._autoSize) {
      return;
    }
    const height = fitOutputFrameHeight(contentHeight) + WIDGET_CHROME_HEIGHT;
    if (height === this._height) {
      return;
    }
    this._height = height;
    this.updateBounds();
    this.onRedrawNeeded?.();
  }
}
