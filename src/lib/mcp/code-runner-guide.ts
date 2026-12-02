// Served on demand by read_code_runner_guide so this stays out of the tool list's context.
export const CODE_RUNNER_GUIDE = `# Myelin code runner

The user can run fenced code blocks in page frames. Supported fence languages: python, javascript, typescript, ruby, bash, go, rust, c, cpp. Code runs on the user's own machine with their installed toolchains and packages (python3, node, ...), so only use libraries they are likely to have, and name any they need to install.

Output appears in a card beside the page frame. Only Python gets rich output; other languages show stdout/stderr as text.

## Python
Each block runs as a one-shot script, like a single Jupyter cell in a fresh process:
- The final bare expression is displayed, unless it ends with ";". display(obj) is available without an import.
- pandas DataFrame/Series render as tables, matplotlib figures as images (plt.show() is optional), Plotly and Altair charts as interactive HTML, and any object with _repr_html_ / _repr_png_ / _repr_svg_ / _repr_mimebundle_ as that.
- There is no live kernel. stdin is closed (no input()), and nothing in Python runs after the script exits.

## Interactive output
Because there is no kernel, anything that calls back into Python on user interaction does not work: ipywidgets (interact, sliders with .observe), ipympl / "%matplotlib widget", Plotly FigureWidget, Altair JupyterChart, Bokeh server or Panel apps. Interactivity must run in the browser instead:
- Altair (preferred for sliders/controls): bind params to inputs with alt.param(bind=alt.binding_range(...)) and compute derived values with transform_calculate expressions that reference the params by name. Any number of sliders works.
- Plotly: hover, zoom, pan, and legend toggling work out of the box. Its built-in sliders only switch between precomputed frames, so they suit one parameter with few steps, not several combined.
Do not use Bokeh: its show() is not hooked up here, so it produces no output.

When the user asks for something like an ipywidgets slider demo, write it with Altair (or Plotly) and tell them why: Myelin runs code as a script without a Jupyter kernel, so Python callbacks can't run, but these libraries do their interactivity in the browser.
`;
