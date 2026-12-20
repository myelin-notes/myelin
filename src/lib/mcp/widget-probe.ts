import {
  currentWidgetTheme,
  widgetRenderMessage,
} from '@myelin/editor/elements/widget/protocol';

/** Errors the widget's scripts raised while loading, deduplicated, in the order they occurred. */
export type WidgetProbe = (
  html: string,
  state: string | null,
  width: number,
) => Promise<string[]>;

// Long enough for CDN scripts and first-render code; it holds up the MCP tool result.
const SETTLE_MS = 1500;
const LOAD_TIMEOUT_MS = 5000;
const MAX_ERRORS = 20;

/**
 * Loads widget HTML in a hidden off-screen frame and collects its load-time errors. Nothing is
 * kept after the call: the frame is removed and no error reaches the document.
 */
export function createWidgetProbe(frameUrl: string): WidgetProbe {
  return (html, state, width) =>
    new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.sandbox.add('allow-scripts');
      frame.setAttribute('aria-hidden', 'true');
      frame.tabIndex = -1;
      // Off-screen rather than display: none, so layout-dependent code runs as it would on the canvas.
      frame.style.cssText = `position: fixed; left: -100000px; top: 0; width: ${width}px; height: 400px; border: none; pointer-events: none;`;
      const errors: string[] = [];
      let settleTimer: ReturnType<typeof setTimeout> | null = null;

      const finish = () => {
        clearTimeout(loadTimer);
        if (settleTimer !== null) {
          clearTimeout(settleTimer);
        }
        window.removeEventListener('message', handleMessage);
        frame.remove();
        resolve(errors);
      };
      const handleMessage = (event: MessageEvent) => {
        if (!frame.contentWindow || event.source !== frame.contentWindow) {
          return;
        }
        const data = event.data;
        if (data?.type === 'ready' && settleTimer === null) {
          frame.contentWindow.postMessage(
            widgetRenderMessage(html, state, currentWidgetTheme()),
            '*',
          );
          settleTimer = setTimeout(finish, SETTLE_MS);
        } else if (
          data?.type === 'error' &&
          typeof data.message === 'string' &&
          errors.length < MAX_ERRORS &&
          !errors.includes(data.message)
        ) {
          errors.push(data.message);
        }
      };
      const loadTimer = setTimeout(() => {
        if (settleTimer === null) {
          errors.push(
            'The widget frame did not load, so the HTML was not checked.',
          );
          finish();
        }
      }, LOAD_TIMEOUT_MS);

      window.addEventListener('message', handleMessage);
      frame.src = frameUrl;
      document.body.appendChild(frame);
    });
}
