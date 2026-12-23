import type { WidgetAppearance } from './widget/appearance';
import { utf8ByteLength, WIDGET_MAX_STATE_BYTES } from './widget/limits';

/** Frame heights in world px: the least a frame shrinks to, and the most it grows before scrolling. */
export const OUTPUT_FRAME_MIN_HEIGHT = 24;
export const OUTPUT_FRAME_MAX_HEIGHT = 800;

export function fitOutputFrameHeight(contentHeight: number): number {
  return Math.min(
    Math.max(contentHeight, OUTPUT_FRAME_MIN_HEIGHT),
    OUTPUT_FRAME_MAX_HEIGHT,
  );
}

export interface WidgetFrameInit extends WidgetAppearance {
  /** The stored JSON string, or null when the widget has none. */
  state: string | null;
  /** `myelin.setState` rejects state larger than this, in UTF-8 bytes of its JSON. */
  maxStateBytes: number;
  /** Also install the inspector that answers `inspect`. Only the off-screen probe sets it. */
  inspect?: boolean;
}

export interface LowContrastSample {
  text: string;
  color: string;
  background: string;
  ratio: number;
}

/** The widget frame's answer to `inspect`. */
export interface FrameReport {
  text: string;
  logs: string[];
  lowContrast: LowContrastSample[];
}

/** Messages the app sends into the output frame. */
export type HostMessage =
  /** Answers `ready`. `widget` installs `window.myelin`, the theme tokens, and error reporting. */
  | { type: 'render'; html: string; widget?: WidgetFrameInit }
  | { type: 'state'; state: string | null }
  | ({ type: 'theme' } & WidgetAppearance)
  | { type: 'inspect' };

/** Messages the output frame sends to the app, after {@link parseFrameMessage} has checked them. */
export type FrameMessage =
  | { type: 'ready' }
  | { type: 'height'; height: number }
  /** `state` is valid JSON within {@link WIDGET_MAX_STATE_BYTES}. */
  | { type: 'setState'; state: string }
  | { type: 'error'; message: string }
  | { type: 'report'; report: FrameReport };

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function lowContrastSamples(value: unknown): LowContrastSample[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (s): s is LowContrastSample =>
      typeof s?.text === 'string' &&
      typeof s.color === 'string' &&
      typeof s.background === 'string' &&
      typeof s.ratio === 'number',
  );
}

/**
 * The frame runs untrusted code that can post anything, bypassing the runtime's own checks, so
 * every field is checked here. Null for anything malformed.
 */
export function parseFrameMessage(data: unknown): FrameMessage | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case 'ready':
      return { type: 'ready' };
    case 'height':
      return typeof message.height === 'number' &&
        Number.isFinite(message.height)
        ? { type: 'height', height: message.height }
        : null;
    case 'setState':
      // Stored state that isn't JSON would stop the widget runtime from starting on every reload.
      return typeof message.state === 'string' &&
        utf8ByteLength(message.state) <= WIDGET_MAX_STATE_BYTES &&
        isJson(message.state)
        ? { type: 'setState', state: message.state }
        : null;
    case 'error':
      return typeof message.message === 'string'
        ? { type: 'error', message: message.message }
        : null;
    case 'report':
      return {
        type: 'report',
        report: {
          text: typeof message.text === 'string' ? message.text : '',
          logs: stringArray(message.logs),
          lowContrast: lowContrastSamples(message.lowContrast),
        },
      };
    default:
      return null;
  }
}

export function postToFrame(frameWindow: Window, message: HostMessage): void {
  frameWindow.postMessage(message, '*');
}

/**
 * Delivers checked messages from whatever document `frame` currently holds; returns the
 * unsubscribe. Messages from any other window are dropped.
 */
export function listenToFrame(
  frame: HTMLIFrameElement,
  onMessage: (message: FrameMessage, frameWindow: Window) => void,
): () => void {
  const handleMessage = (event: MessageEvent) => {
    const frameWindow = frame.contentWindow;
    if (!frameWindow || event.source !== frameWindow) {
      return;
    }
    const message = parseFrameMessage(event.data);
    if (message) {
      onMessage(message, frameWindow);
    }
  };
  window.addEventListener('message', handleMessage);
  return () => window.removeEventListener('message', handleMessage);
}
