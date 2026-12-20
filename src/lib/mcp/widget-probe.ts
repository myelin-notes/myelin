import {
  WIDGET_CHROME_HEIGHT,
  WIDGET_DEFAULT_HEIGHT,
  WIDGET_MAX_FRAME_HEIGHT,
} from '@myelin/editor/elements/widget/element';
import {
  currentWidgetTheme,
  type WidgetTheme,
  widgetAppearance,
  widgetRenderMessage,
} from '@myelin/editor/elements/widget/protocol';

/** What loading a widget off-screen revealed; returned to the agent as `widgetCheck`. */
export interface WidgetCheck {
  /** Errors, unhandled rejections, and console.error calls while loading, deduplicated. */
  errors: string[];
  /** The last console.log, info, and warn messages. */
  logs: string[];
  /** Height the content laid out to at the card's width, in canvas px; null if never measured. */
  contentHeight: number | null;
  /** The page's visible text, truncated. Empty means it rendered no text. */
  text: string;
  /** Problems that raise no error: sizing that defeats fitting, overflow, unreadable text. */
  warnings: string[];
}

export interface WidgetProbeInput {
  html: string;
  state: string | null;
  width: number;
  /** Fixed card height, or null when the card fits its content. */
  height: number | null;
}

export type WidgetProbe = (input: WidgetProbeInput) => Promise<WidgetCheck>;

interface LowContrastSample {
  text: string;
  color: string;
  background: string;
  ratio: number;
}

interface FrameReport {
  text: string;
  logs: string[];
  lowContrast: LowContrastSample[];
}

interface ThemeRun {
  theme: WidgetTheme;
  loaded: boolean;
  errors: string[];
  contentHeight: number | null;
  report: FrameReport | null;
}

// Long enough for CDN scripts and first-render code; it holds up the MCP tool result.
const SETTLE_MS = 1500;
const LOAD_TIMEOUT_MS = 5000;
const REPORT_TIMEOUT_MS = 500;
const MAX_ERRORS = 20;
const AUTO_FRAME_HEIGHT = WIDGET_DEFAULT_HEIGHT - WIDGET_CHROME_HEIGHT;

function probeTheme(
  frameUrl: string,
  input: WidgetProbeInput,
  frameHeight: number,
  theme: WidgetTheme,
): Promise<ThemeRun> {
  return new Promise((resolve) => {
    const run: ThemeRun = {
      theme,
      loaded: false,
      errors: [],
      contentHeight: null,
      report: null,
    };
    const frame = document.createElement('iframe');
    frame.sandbox.add('allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    // Off-screen rather than display: none, so layout-dependent code runs as it would on the canvas.
    frame.style.cssText = `position: fixed; left: -100000px; top: 0; width: ${input.width}px; height: ${frameHeight}px; border: none; pointer-events: none; color-scheme: ${theme};`;
    const timers: ReturnType<typeof setTimeout>[] = [];

    const finish = () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('message', handleMessage);
      frame.remove();
      resolve(run);
    };
    const handleMessage = (event: MessageEvent) => {
      const frameWindow = frame.contentWindow;
      if (!frameWindow || event.source !== frameWindow) {
        return;
      }
      const data = event.data;
      if (data?.type === 'ready' && !run.loaded) {
        run.loaded = true;
        frameWindow.postMessage(
          widgetRenderMessage(input.html, input.state, widgetAppearance(theme)),
          '*',
        );
        timers.push(
          setTimeout(() => {
            frameWindow.postMessage({ type: 'inspect' }, '*');
            timers.push(setTimeout(finish, REPORT_TIMEOUT_MS));
          }, SETTLE_MS),
        );
      } else if (data?.type === 'height' && typeof data.height === 'number') {
        run.contentHeight = Math.round(data.height);
      } else if (data?.type === 'report') {
        run.report = {
          text: typeof data.text === 'string' ? data.text : '',
          logs: Array.isArray(data.logs) ? data.logs.map(String) : [],
          lowContrast: Array.isArray(data.lowContrast) ? data.lowContrast : [],
        };
        finish();
      } else if (
        data?.type === 'error' &&
        typeof data.message === 'string' &&
        run.errors.length < MAX_ERRORS &&
        !run.errors.includes(data.message)
      ) {
        run.errors.push(data.message);
      }
    };
    timers.push(
      setTimeout(() => {
        if (!run.loaded) {
          finish();
        }
      }, LOAD_TIMEOUT_MS),
    );

    window.addEventListener('message', handleMessage);
    frame.src = frameUrl;
    document.body.appendChild(frame);
  });
}

function sizeWarnings(
  contentHeight: number | null,
  fixedHeight: boolean,
  frameHeight: number,
): string[] {
  if (contentHeight === null) {
    return [];
  }
  if (!fixedHeight && contentHeight === frameHeight) {
    return [
      `The content is exactly as tall as the frame (${frameHeight}px), so the card cannot fit it: usually height or min-height of 100vh or 100% on html, body, or a wrapper. Let the content set its own height.`,
    ];
  }
  const visible = fixedHeight ? frameHeight : WIDGET_MAX_FRAME_HEIGHT;
  if (contentHeight > visible) {
    return [
      `The content is ${contentHeight}px tall but the card shows ${visible}px, so it scrolls inside the card.`,
    ];
  }
  return [];
}

function contrastWarning(run: ThemeRun): string | null {
  const samples = run.report?.lowContrast ?? [];
  if (samples.length === 0) {
    return null;
  }
  const examples = samples
    .slice(0, 3)
    .map((s) => `"${s.text}" (${s.color} on ${s.background}, ${s.ratio}:1)`)
    .join(', ');
  return `In the ${run.theme} theme, ${samples.length} text element(s) have contrast below 3:1, e.g. ${examples}. Use var(--myelin-text) and the other --myelin-* colors instead of fixed colors.`;
}

/**
 * Loads widget HTML in hidden off-screen frames, one per theme, and reports what it did. Nothing
 * is kept after the call: the frames are removed and nothing reaches the document.
 */
export function createWidgetProbe(frameUrl: string): WidgetProbe {
  return async (input) => {
    const fixedHeight = input.height !== null;
    const frameHeight =
      input.height === null
        ? AUTO_FRAME_HEIGHT
        : Math.max(input.height - WIDGET_CHROME_HEIGHT, 0);
    const current = currentWidgetTheme();
    const other: WidgetTheme = current === 'dark' ? 'light' : 'dark';
    const [primary, secondary] = await Promise.all(
      [current, other].map((theme) =>
        probeTheme(frameUrl, input, frameHeight, theme),
      ),
    );

    if (!primary.loaded) {
      return {
        errors: ['The widget frame did not load, so the HTML was not checked.'],
        logs: [],
        contentHeight: null,
        text: '',
        warnings: [],
      };
    }
    const errors = [...new Set([...primary.errors, ...secondary.errors])];
    const warnings = sizeWarnings(
      primary.contentHeight,
      fixedHeight,
      frameHeight,
    );
    for (const run of [primary, secondary]) {
      const warning = contrastWarning(run);
      if (warning) {
        warnings.push(warning);
      }
    }
    return {
      errors: errors.slice(0, MAX_ERRORS),
      logs: primary.report?.logs ?? [],
      contentHeight: primary.contentHeight,
      text: primary.report?.text ?? '',
      warnings,
    };
  };
}
