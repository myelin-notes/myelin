/** Largest widget HTML accepted, in UTF-8 bytes. It lives inline in the note's Yjs doc. */
export const WIDGET_MAX_HTML_BYTES = 256 * 1024;
/** Largest widget state, in UTF-8 bytes of its JSON. Must match MAX_STATE_BYTES in output_frame.html. */
export const WIDGET_MAX_STATE_BYTES = 64 * 1024;

export type WidgetTheme = 'light' | 'dark';

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function currentWidgetTheme(): WidgetTheme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/**
 * Reply to the output frame's `ready`. The `widget` field installs `window.myelin` and error
 * reporting in the frame; `state` is the stored JSON string, or null when the widget has none.
 */
export function widgetRenderMessage(
  html: string,
  state: string | null,
  theme: WidgetTheme,
) {
  return { type: 'render', html, widget: { state, theme } };
}
