/** Largest widget HTML accepted, in UTF-8 bytes. It lives inline in the note's Yjs doc. */
export const WIDGET_MAX_HTML_BYTES = 256 * 1024;
/** Largest widget state, in UTF-8 bytes of its JSON. Must match MAX_STATE_BYTES in output_frame.html. */
export const WIDGET_MAX_STATE_BYTES = 64 * 1024;

export type WidgetTheme = 'light' | 'dark';

/** The theme and the `--myelin-*` CSS variables the frame defines on its root. */
export interface WidgetAppearance {
  theme: WidgetTheme;
  tokens: Record<string, string>;
}

/** Frame variable → app variable. read_widget_guide documents these names, so keep them stable. */
const THEME_TOKENS: Record<string, string> = {
  '--myelin-text': '--text-primary',
  '--myelin-text-secondary': '--text-secondary',
  '--myelin-text-muted': '--text-muted',
  '--myelin-surface': '--bg-card',
  '--myelin-surface-raised': '--bg-input',
  '--myelin-border': '--border-divider',
  '--myelin-border-strong': '--border-strong',
  '--myelin-primary': '--primary',
  '--myelin-on-primary': '--primary-foreground',
  '--myelin-accent': '--accent',
  '--myelin-on-accent': '--accent-foreground',
  '--myelin-link': '--text-link',
  '--myelin-success': '--text-success',
  '--myelin-warning': '--bg-accent-amber-strong',
  '--myelin-error': '--text-error',
};

// The app's own fonts are served from its origin, which the frame's CSP can't load.
const FIXED_TOKENS: Record<string, string> = {
  '--myelin-font': 'system-ui, -apple-system, "Segoe UI", sans-serif',
  '--myelin-font-mono': 'ui-monospace, "SF Mono", Menlo, monospace',
  '--myelin-radius': '8px',
};

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function currentWidgetTheme(): WidgetTheme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/**
 * Tokens for `theme`. The current theme reads the document root; the other one reads a detached
 * probe element with that theme's class, so a custom theme's overrides on the root don't carry over.
 */
export function widgetAppearance(
  theme: WidgetTheme = currentWidgetTheme(),
): WidgetAppearance {
  let source = document.documentElement;
  let probe: HTMLElement | null = null;
  if (theme !== currentWidgetTheme()) {
    probe = document.createElement('div');
    probe.className = theme === 'dark' ? 'dark' : 'theme-light';
    probe.hidden = true;
    document.body.appendChild(probe);
    source = probe;
  }
  const styles = getComputedStyle(source);
  const tokens: Record<string, string> = {};
  for (const [name, appVar] of Object.entries(THEME_TOKENS)) {
    const value = styles.getPropertyValue(appVar).trim();
    if (value) {
      tokens[name] = value;
    }
  }
  probe?.remove();
  return { theme, tokens: { ...tokens, ...FIXED_TOKENS } };
}

/**
 * Reply to the output frame's `ready`. The `widget` field installs `window.myelin`, the theme
 * tokens, and error reporting in the frame; `state` is the stored JSON string, or null when the
 * widget has none.
 */
export function widgetRenderMessage(
  html: string,
  state: string | null,
  appearance: WidgetAppearance,
) {
  return { type: 'render', html, widget: { state, ...appearance } };
}

/** Pushes a theme change into a loaded frame. */
export function widgetThemeMessage(appearance: WidgetAppearance) {
  return { type: 'theme', ...appearance };
}
