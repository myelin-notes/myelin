// Served on demand by read_widget_guide so this stays out of the tool list's context.
export const WIDGET_GUIDE = `# Myelin widgets

A widget is an HTML page on a card in a canvas note. It runs in a sandboxed frame on every device the note syncs to, and reloads whenever the note opens or its HTML changes.

## The frame
- Scripts run. Styles, fonts, and images load from https URLs. On desktop and Android, scripts also load from https CDNs and fetch reaches https URLs. On iPhone and iPad both are blocked: only inline scripts and the bundled libraries below run.
- It cannot reach Myelin, the user's files, cookies, localStorage, or IndexedDB (they throw). Forms, popups, and alert/confirm/prompt are blocked.
- The card is 640px wide unless you pass width; lay out to whatever width the frame has. Its height fits the content, up to 800px, then scrolls.
- The page is transparent over the card. Leave the body background unset.

## window.myelin
- myelin.getState(): the saved JSON value, or null before the first save. Read it on load.
- myelin.setState(value): saves any JSON value up to 64 KiB, replacing the whole previous value. Call it when a change is committed (click, change, pointerup), not on every input event or animation frame.
- myelin.onState(callback): called with the new value when it changes elsewhere (another device, or update_element). Returns an unsubscribe function.
- myelin.theme: 'light' or 'dark'. <html data-theme> matches it.
- myelin.onTheme(callback): called with the new theme after it changes and the --myelin-* variables have updated.

## Colors and type
These CSS variables are defined on :root and follow the user's theme. Use them instead of fixed colors so the widget reads in both themes and matches Myelin. Text is var(--myelin-text) in var(--myelin-font) at 14px by default.
- --myelin-text, --myelin-text-secondary, --myelin-text-muted
- --myelin-surface (the card behind the page), --myelin-surface-raised (inputs, wells, table stripes)
- --myelin-border, --myelin-border-strong
- --myelin-primary with --myelin-on-primary (main buttons), --myelin-accent with --myelin-on-accent (highlights)
- --myelin-link, --myelin-success, --myelin-warning, --myelin-error
- --myelin-font, --myelin-font-mono, --myelin-radius

Canvas-drawn charts (Chart.js, ECharts, a 2D canvas) can't use CSS variables. Read them with getComputedStyle(document.documentElement).getPropertyValue('--myelin-text').trim() and redraw in myelin.onTheme.

## Math
KaTeX ships with Myelin, the same build notes use, and works offline. Load it with these relative URLs instead of a CDN:
\`\`\`html
<link rel="stylesheet" href="katex/katex.min.css">
<script src="katex/katex.min.js"></script>
<script src="katex/contrib/auto-render.min.js"></script>
\`\`\`
Then katex.render('\\\\frac{a}{b}', el, { throwOnError: false }), or renderMathInElement(document.body, { delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }] }) after the content is in the DOM. Math takes the surrounding text color, so it follows the theme.

## Charts
Chart.js 4 and Vega 6 (with Vega-Lite 6 and Vega-Embed 7) ship with Myelin and work offline and on every device. Load them with these relative URLs instead of a CDN:
\`\`\`html
<script src="chart.js/chart.umd.min.js"></script>

<script src="vega/vega.min.js"></script>
<script src="vega/vega-lite.min.js"></script>
<script src="vega/vega-embed.min.js"></script>
\`\`\`

## Template
\`\`\`html
<!doctype html>
<html>
<head>
<title>Reading tracker</title>
<style>
  body { margin: 0; padding: 12px 16px; }
  .count { font-size: 28px; font-weight: 600; }
  .muted { color: var(--myelin-text-muted); }
  button {
    font: inherit; padding: 6px 12px; border-radius: var(--myelin-radius); cursor: pointer;
    border: 1px solid var(--myelin-border-strong); background: var(--myelin-surface-raised); color: var(--myelin-text);
  }
  button.primary { background: var(--myelin-primary); color: var(--myelin-on-primary); border-color: transparent; }
</style>
</head>
<body>
  <p><span class="count" id="count"></span> <span class="muted">pages read</span></p>
  <button class="primary" id="add">+10 pages</button>
  <button id="reset">Reset</button>
<script>
  const DEFAULTS = { pages: 0 };
  // Merging over defaults keeps state saved by an older version of this HTML loading.
  const load = (saved) => ({ ...DEFAULTS, ...(saved ?? {}) });
  let state = load(myelin.getState());
  const render = () => { document.getElementById('count').textContent = state.pages; };
  const save = (next) => { state = next; myelin.setState(state); render(); };
  document.getElementById('add').onclick = () => save({ ...state, pages: state.pages + 10 });
  document.getElementById('reset').onclick = () => save({ ...DEFAULTS });
  myelin.onState((next) => { state = load(next); render(); });
  render();
</script>
</body>
</html>
\`\`\`

## Pitfalls
- Do not size html, body, or a wrapper with 100vh or height: 100%. The frame is as tall as the content, so the content then never shrinks or grows and the card stays at its starting height. Give charts, maps, and canvases a fixed pixel height instead (a 320px wrapper for a responsive chart).
- position: fixed content does not count toward the height.
- Prefer inline code and the bundled libraries. A CDN script or fetch fails offline and always fails on iPhone and iPad, so tell the user when a widget depends on one. Embed data in the HTML where you can. Pin exact CDN versions (https://cdn.jsdelivr.net/npm/d3@7.9.0), never @latest or an unversioned URL: the widget reloads for as long as the note exists.
- Keep state small and plain: what the user entered or chose, not derived or rendered data. Code that reads state must tolerate fields missing or added by other versions of the HTML.
- Give the page a <title>. read_note lists widgets by it.

## Workflow
1. create_widget with html, or with path to an HTML file you wrote. The result's widgetCheck reports what loading it did, in both themes: errors (load-time only), logs (console.log/info/warn), contentHeight, text (the visible text, so you can confirm it rendered), and warnings (sizing that stops the card fitting, content cut off by the card, unreadable text). Fix anything it reports. Errors raised later, during use, are not reported, so ask the user when something breaks.
2. For later changes, pass htmlEdits to update_element: exact find-and-replace on the HTML, without resending the rest. Pass html or path only to rewrite it. State is kept across HTML changes.
3. read_element returns the HTML and the saved state, which is how to see what the user did. screenshot_canvas shows widgets as a blank placeholder.
`;
